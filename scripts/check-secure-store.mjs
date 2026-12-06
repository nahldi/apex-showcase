import { build } from 'esbuild';
import {
  mkdtemp,
  mkdir,
  open,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fail = (message) => { throw new Error(`check-secure-store: FAIL - ${message}`); };
const check = (condition, message) => { if (!condition) fail(message); };
const parseResult = async (promise) => JSON.parse(await promise);

async function bundle(entry, outfile) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
}

const MAGIC = 'APEX-TEST-ENC:';
const cryptoSeam = {
  encryptionAvailable: () => true,
  encrypt: (plaintext) => Buffer.from(MAGIC + Buffer.from(plaintext, 'utf8').toString('base64'), 'utf8'),
  decrypt: (ciphertext) => {
    const raw = ciphertext.toString('utf8');
    if (!raw.startsWith(MAGIC)) throw new Error('not encrypted by the test seam');
    return Buffer.from(raw.slice(MAGIC.length), 'base64').toString('utf8');
  },
};

function decodeListStore(raw) {
  check(raw && typeof raw === 'object' && !Array.isArray(raw), 'list decoder received a non-object');
  check(Object.keys(raw).every((key) => key === 'version' || key === 'entries'), 'list store has unknown fields');
  check(raw.version === 1, 'list store version is invalid');
  check(Array.isArray(raw.entries) && raw.entries.every((entry) => typeof entry === 'string'), 'list entries are invalid');
  return { value: { version: 1, entries: [...raw.entries] } };
}

const emptyList = () => ({ version: 1, entries: [] });

function optionsFor(secure, file, dependencies) {
  return {
    file,
    ...cryptoSeam,
    decode: decodeListStore,
    ...(dependencies ? { dependencies } : {}),
  };
}

function wrappedHandle(handle, write) {
  return {
    write,
    sync: () => handle.sync(),
    close: () => handle.close(),
  };
}

async function expectMutationFailure(secure, options, expectedState) {
  try {
    await secure.mutateSecureJson(options, emptyList, (store) => {
      store.entries.push('must-not-land');
      return { write: true, value: store, result: true };
    });
    fail(`mutation unexpectedly succeeded instead of ${expectedState}`);
  } catch (error) {
    check(error?.state === expectedState, `mutation surfaced '${error?.state}' instead of '${expectedState}'`);
  }
}

async function main() {
  const source = await readFile('electron/secureStore.ts', 'utf8');
  const mainSource = await readFile('electron/main.ts', 'utf8');
  check(source.includes("open(temp, 'wx', 0o600)"), 'temp file is not exclusively created with mode 0600');
  check(source.includes('while (offset < payload.length)'), 'atomic writer does not loop until all bytes are written');
  check(source.includes('await handle.sync()'), 'atomic writer does not fsync the new generation');
  check(source.includes('WINDOWS_RENAME_DELAYS_MS'), 'bounded Windows rename retry is missing');
  check(source.includes('mutationTails'), 'canonical-path mutation serialization is missing');
  check(
    (mainSource.match(/\.\.\.ELXR_CREDENTIAL_CRYPTO/g) || []).length === 4,
    'all four live ELXR credential contexts do not share the strict safeStorage adapter',
  );
  check(
    mainSource.includes("throw new Error('OS credential encryption is unavailable; ELXR credentials were not saved')")
      && mainSource.includes("throw new Error('OS credential encryption is unavailable; ELXR credentials cannot be read')"),
    'ELXR encrypt/decrypt adapters do not fail closed when safeStorage is unavailable',
  );
  check(
    !mainSource.includes('safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : s')
      && !mainSource.includes("safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf-8')"),
    'an ELXR credential context still falls back to plaintext',
  );

  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-secure-store-'));
  try {
    const built = path.join(root, 'built');
    await mkdir(built);
    const secure = await bundle('electron/secureStore.ts', path.join(built, 'secure-store.mjs'));
    const email = await bundle('electron/tools/elxrEmail.ts', path.join(built, 'email.mjs'));
    const platforms = await bundle('electron/tools/elxrPlatforms.ts', path.join(built, 'platforms.mjs'));
    const cloud = await bundle('electron/tools/elxrCloudLab.ts', path.join(built, 'cloud.mjs'));

    const missingFile = path.join(root, 'missing', 'store.cred');
    const missing = await secure.readSecureJson(optionsFor(secure, missingFile));
    check(missing.state === 'missing', 'missing file did not return the explicit missing state');

    const concurrentDir = path.join(root, 'concurrent');
    await mkdir(concurrentDir);
    const concurrentFile = path.join(concurrentDir, 'store.cred');
    const concurrentOptions = optionsFor(secure, concurrentFile);
    await Promise.all(Array.from({ length: 32 }, (_, index) => secure.mutateSecureJson(
      concurrentOptions,
      emptyList,
      async (store) => {
        await new Promise((resolve) => setTimeout(resolve, index % 4));
        store.entries.push(`entry-${index}`);
        return { write: true, value: store, result: index };
      },
    )));
    const concurrent = await secure.readSecureJson(concurrentOptions);
    check(concurrent.state === 'ready', 'concurrent store did not remain readable');
    check(concurrent.value.entries.length === 32, `same-process mutations lost updates (${concurrent.value.entries.length}/32 survived)`);
    check(new Set(concurrent.value.entries).size === 32, 'same-process mutations duplicated an update');
    check((await readFile(concurrentFile, 'utf8')).startsWith(MAGIC), 'store generation was not passed through encryption');
    if (process.platform !== 'win32') {
      check(((await stat(concurrentFile)).mode & 0o777) === 0o600, 'installed credential file mode is not 0600');
    }

    const corruptDir = path.join(root, 'corrupt');
    await mkdir(corruptDir);
    const corruptFile = path.join(corruptDir, 'store.cred');
    await writeFile(corruptFile, cryptoSeam.encrypt('{broken-json'), { mode: 0o600 });
    const corruptBefore = await readFile(corruptFile);
    const corrupt = await secure.readSecureJson(optionsFor(secure, corruptFile));
    check(corrupt.state === 'corrupt', `invalid decrypted JSON surfaced '${corrupt.state}' instead of 'corrupt'`);
    await expectMutationFailure(secure, optionsFor(secure, corruptFile), 'corrupt');
    check((await readFile(corruptFile)).equals(corruptBefore), 'corrupt generation was overwritten by a mutation');

    const semanticFile = path.join(corruptDir, 'semantic.cred');
    await writeFile(semanticFile, JSON.stringify({ parsed_json_but_wrong_schema: true }), 'utf8');
    const semanticBefore = await readFile(semanticFile);
    const semantic = await secure.readSecureJson(optionsFor(secure, semanticFile));
    check(semantic.state === 'encryption-failure', 'decrypt failure plus schema-invalid plaintext was accepted');
    check((await readFile(semanticFile)).equals(semanticBefore), 'schema-invalid plaintext was rewritten');

    const shortDir = path.join(root, 'short-write');
    await mkdir(shortDir);
    const shortFile = path.join(shortDir, 'store.cred');
    let shortWrites = 0;
    let directorySyncAttempted = false;
    const shortOptions = optionsFor(secure, shortFile, {
      io: {
        open: async (file, flags, mode) => {
          if (file === shortDir && flags === 'r') {
            directorySyncAttempted = true;
            const error = new Error('directory handles unsupported');
            error.code = 'EACCES';
            throw error;
          }
          const handle = await open(file, flags, mode);
          return wrappedHandle(handle, async (buffer, offset, length, position) => {
            shortWrites += 1;
            const limited = Math.max(1, Math.floor(length / 3));
            return handle.write(buffer, offset, limited, position);
          });
        },
      },
    });
    await secure.mutateSecureJson(shortOptions, emptyList, (store) => {
      store.entries.push('complete-despite-short-writes');
      return { write: true, value: store, result: true };
    });
    const shortRead = await secure.readSecureJson(optionsFor(secure, shortFile));
    check(shortWrites > 1, 'short-write injector did not force write-all looping');
    check(shortRead.state === 'ready' && shortRead.value.entries[0] === 'complete-despite-short-writes', 'write-all loop produced a truncated generation');
    check(directorySyncAttempted, 'directory fsync was not attempted after rename');

    const writeFailureDir = path.join(root, 'write-failure');
    await mkdir(writeFailureDir);
    const writeFailureFile = path.join(writeFailureDir, 'store.cred');
    const writeFailureBase = optionsFor(secure, writeFailureFile);
    await secure.mutateSecureJson(writeFailureBase, emptyList, (store) => {
      store.entries.push('last-good');
      return { write: true, value: store, result: true };
    });
    const writeFailureBefore = await readFile(writeFailureFile);
    let injectedWrites = 0;
    const writeFailureOptions = optionsFor(secure, writeFailureFile, {
      io: {
        open: async (file, flags, mode) => {
          const handle = await open(file, flags, mode);
          if (flags !== 'wx') return wrappedHandle(handle, (...args) => handle.write(...args));
          return wrappedHandle(handle, async (buffer, offset, length, position) => {
            injectedWrites += 1;
            if (injectedWrites > 1) {
              const error = new Error('injected write failure');
              error.code = 'EIO';
              throw error;
            }
            return handle.write(buffer, offset, Math.max(1, Math.floor(length / 2)), position);
          });
        },
      },
    });
    await expectMutationFailure(secure, writeFailureOptions, 'io-failure');
    check((await readFile(writeFailureFile)).equals(writeFailureBefore), 'partial temp write changed the last good target');
    check(!(await readdir(writeFailureDir)).some((name) => name.endsWith('.tmp')), 'failed partial-write temp was not cleaned up');

    const renameFailureDir = path.join(root, 'rename-failure');
    await mkdir(renameFailureDir);
    const renameFailureFile = path.join(renameFailureDir, 'store.cred');
    const renameFailureBase = optionsFor(secure, renameFailureFile);
    await secure.mutateSecureJson(renameFailureBase, emptyList, (store) => {
      store.entries.push('rename-last-good');
      return { write: true, value: store, result: true };
    });
    const renameFailureBefore = await readFile(renameFailureFile);
    let renameAttempts = 0;
    let renameSleeps = 0;
    const renameFailureOptions = optionsFor(secure, renameFailureFile, {
      platform: 'win32',
      sleep: async () => { renameSleeps += 1; },
      io: {
        rename: async () => {
          renameAttempts += 1;
          const error = new Error('injected busy destination');
          error.code = 'EPERM';
          throw error;
        },
      },
    });
    await expectMutationFailure(secure, renameFailureOptions, 'io-failure');
    check(renameAttempts === 6 && renameSleeps === 5, `Windows rename retry was not bounded (attempts=${renameAttempts}, sleeps=${renameSleeps})`);
    check((await readFile(renameFailureFile)).equals(renameFailureBefore), 'rename failure changed the last good target');
    check(!(await readdir(renameFailureDir)).some((name) => name.endsWith('.tmp')), 'failed rename temp was not cleaned up');

    const unavailableDir = path.join(root, 'unavailable');
    await mkdir(unavailableDir);
    const unavailableFile = path.join(unavailableDir, 'store.cred');
    await writeFile(unavailableFile, JSON.stringify(emptyList()), 'utf8');
    const unavailableBefore = await readFile(unavailableFile);
    let unavailableCryptoCalls = 0;
    const unavailableOptions = {
      file: unavailableFile,
      encryptionAvailable: () => false,
      encrypt: () => { unavailableCryptoCalls += 1; throw new Error('must not encrypt'); },
      decrypt: () => { unavailableCryptoCalls += 1; throw new Error('must not decrypt'); },
      decode: decodeListStore,
    };
    const unavailable = await secure.readSecureJson(unavailableOptions);
    check(unavailable.state === 'encryption-failure', `plaintext with unavailable encryption surfaced '${unavailable.state}'`);
    await expectMutationFailure(secure, unavailableOptions, 'encryption-failure');
    check(unavailableCryptoCalls === 0, 'crypto callbacks ran after availability reported false');
    check((await readFile(unavailableFile)).equals(unavailableBefore), 'plaintext was changed while encryption was unavailable');

    const legacyEmailDir = path.join(root, 'legacy-email');
    await mkdir(legacyEmailDir);
    const legacyEmailFile = path.join(legacyEmailDir, 'email.cred');
    const legacyEmail = {
      user: 'legacy@example.test',
      pass: 'legacy-app-password',
      imap_host: 'imap.example.test',
      smtp_host: 'smtp.example.test',
    };
    await writeFile(legacyEmailFile, JSON.stringify(legacyEmail), 'utf8');
    const legacyEmailCtx = { credFile: legacyEmailFile, ...cryptoSeam };
    const legacyStatus = await parseResult(email.runElxrEmailTool('elxr_email', { action: 'status' }, legacyEmailCtx));
    check(legacyStatus.ok === true && legacyStatus.data.accounts.length === 1, 'valid legacy plaintext email shape did not load');
    const legacyId = legacyStatus.data.accounts[0].id;
    check(typeof legacyId === 'string' && legacyId, 'legacy email migration did not assign an account id');
    const migratedEmailBytes = await readFile(legacyEmailFile);
    check(migratedEmailBytes.toString('utf8').startsWith(MAGIC), 'legacy plaintext email store was not re-encrypted');
    const migratedEmail = JSON.parse(cryptoSeam.decrypt(migratedEmailBytes));
    check(migratedEmail.version === 2 && migratedEmail.accounts[0].id === legacyId, 'legacy email shape was not upgraded to version 2');
    const setLegacyDefault = await parseResult(email.runElxrEmailTool('elxr_email', { action: 'set_default', id: legacyId }, legacyEmailCtx));
    check(setLegacyDefault.ok === true && setLegacyDefault.data.default_id === legacyId, 'migrated legacy account id was not stable across roundtrip');

    const encryptedLegacyFile = path.join(legacyEmailDir, 'encrypted-legacy.cred');
    await writeFile(encryptedLegacyFile, cryptoSeam.encrypt(JSON.stringify(legacyEmail)));
    const encryptedLegacyCtx = { credFile: encryptedLegacyFile, ...cryptoSeam };
    const encryptedLegacyStatus = await parseResult(email.runElxrEmailTool('elxr_email', { action: 'status' }, encryptedLegacyCtx));
    check(encryptedLegacyStatus.ok === true && encryptedLegacyStatus.data.accounts.length === 1, 'encrypted legacy email shape did not load');
    const encryptedLegacyDisk = JSON.parse(cryptoSeam.decrypt(await readFile(encryptedLegacyFile)));
    check(encryptedLegacyDisk.version === 2 && encryptedLegacyDisk.accounts.length === 1, 'encrypted legacy email shape was not persisted as version 2');

    const concurrentEmailFile = path.join(root, 'email-concurrent.cred');
    const concurrentEmailCtx = { credFile: concurrentEmailFile, ...cryptoSeam };
    const emailWrites = await Promise.all(Array.from({ length: 12 }, (_, index) => parseResult(email.runElxrEmailTool(
      'elxr_email',
      { action: 'config', user: `account-${index}@example.test`, pass: `pass-${index}`, provider: 'gmail' },
      concurrentEmailCtx,
    ))));
    check(emailWrites.every((result) => result.ok === true), 'a concurrent email config failed');
    const emailStatus = await parseResult(email.runElxrEmailTool('elxr_email', { action: 'status' }, concurrentEmailCtx));
    check(emailStatus.ok === true && emailStatus.data.accounts.length === 12, `email configs lost updates (${emailStatus.data.accounts.length}/12 survived)`);

    const concurrentPlatformFile = path.join(root, 'platform-concurrent.cred');
    const concurrentPlatformCtx = { credFile: concurrentPlatformFile, ...cryptoSeam };
    const platformIds = ['hackerone', 'bugcrowd', 'intigriti', 'huntr'];
    const platformWrites = await Promise.all(platformIds.map((platform, index) => parseResult(platforms.runElxrPlatformTool(
      'elxr_platform',
      { action: 'config', platform, token: `token-${index}`, ...(platform === 'hackerone' ? { username: 'identifier' } : {}) },
      concurrentPlatformCtx,
    ))));
    check(platformWrites.every((result) => result.ok === true), 'a concurrent platform config failed');
    const platformStatus = await parseResult(platforms.runElxrPlatformTool('elxr_platform', { action: 'status' }, concurrentPlatformCtx));
    check(platformStatus.ok === true && /4\/4/.test(platformStatus.summary), 'platform configs lost a concurrent update');

    const concurrentCloudFile = path.join(root, 'cloud-concurrent.cred');
    const concurrentCloudCtx = { credFile: concurrentCloudFile, ...cryptoSeam };
    check((await parseResult(cloud.runElxrCloudLabTool('elxr_cloud_lab', {
      action: 'config',
      endpoint: 'https://example.test/run',
    }, concurrentCloudCtx))).ok === true, 'cloud seed config failed');
    const cloudWrites = await Promise.all([
      parseResult(cloud.runElxrCloudLabTool('elxr_cloud_lab', { action: 'config', api_key: 'cloud-secret' }, concurrentCloudCtx)),
      parseResult(cloud.runElxrCloudLabTool('elxr_cloud_lab', { action: 'config', kind: 'custom-test' }, concurrentCloudCtx)),
    ]);
    check(cloudWrites.every((result) => result.ok === true), 'a concurrent cloud config failed');
    const cloudDisk = JSON.parse(cryptoSeam.decrypt(await readFile(concurrentCloudFile)));
    check(cloudDisk.endpoint === 'https://example.test/run' && cloudDisk.api_key === 'cloud-secret' && cloudDisk.kind === 'custom-test', 'cloud partial configs lost a concurrent field update');

    const invalidCloudFile = path.join(root, 'invalid-cloud.cred');
    await writeFile(invalidCloudFile, JSON.stringify({ valid_json_wrong_shape: true }), 'utf8');
    const invalidCloudBefore = await readFile(invalidCloudFile);
    const invalidCloud = await parseResult(cloud.runElxrCloudLabTool('elxr_cloud_lab', { action: 'status' }, { credFile: invalidCloudFile, ...cryptoSeam }));
    check(invalidCloud.ok === false && /decrypt/i.test(invalidCloud.error || ''), 'cloud validator accepted arbitrary JSON as legacy plaintext');
    check((await readFile(invalidCloudFile)).equals(invalidCloudBefore), 'invalid cloud plaintext was overwritten');
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  console.log('check-secure-store: PASS');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
