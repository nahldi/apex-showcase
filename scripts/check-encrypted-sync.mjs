import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const sync = read('electron/sync.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const settings = read('src/components/SettingsPage.tsx');
const pkg = read('package.json');

assert(/ENCRYPTED_SYNC_EXCLUDE/.test(sync), 'sync core must define explicit exclusions');
assert(/tokens\.bin/.test(sync) && /Local State/.test(sync), 'sync core must exclude OAuth token material');
assert(/identities\.bin/.test(sync) && /totp\.bin/.test(sync), 'sync core must exclude encrypted credential blobs');
assert(/apiKey/.test(sync), 'sync core must sanitize settings apiKey');
assert(/createEncryptedSyncArchive/.test(sync), 'sync core must create encrypted archives');
assert(/importEncryptedSyncArchive/.test(sync), 'sync core must import encrypted archives');
assert(/aes-256-gcm/.test(sync), 'sync archives must use AES-256-GCM');
assert(/scrypt/.test(sync), 'sync archives must use a memory-hard passphrase KDF');
assert(/apex-encrypted-sync-v1/.test(sync), 'sync archive must include a stable format id');

const legacySyncStatusAbsent = (mainSource, preloadSource) =>
  !/ipcMain\.handle\('sync:status'/.test(mainSource) && !/\bstatus:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('sync:status'/.test(preloadSource);
assert(legacySyncStatusAbsent(main, preload), 'proven-dead sync.status bridge must stay removed');
assert(!legacySyncStatusAbsent(`${main}\nipcMain.handle('sync:status', () => ({}));`, preload),
  'dead-bridge mutation tooth must detect a resurrected sync:status handler');
assert(/sync:exportEncrypted/.test(main), 'main must expose sync:exportEncrypted');
assert(/sync:importEncrypted/.test(main), 'main must expose sync:importEncrypted');
assert(/recoverPendingEncryptedSyncImports/.test(main), 'main must import encrypted-sync crash recovery');
const syncRecoveryCall = main.indexOf('recoverPendingEncryptedSyncImports(userDataDir)');
const firstStoreConstruction = main.indexOf('const sessionStore = new SessionMessageStore(userDataDir)');
assert(syncRecoveryCall >= 0 && firstStoreConstruction > syncRecoveryCall,
  'main must recover interrupted imports before constructing userData-backed stores');
assert(/sync:\s*\{[\s\S]*exportEncrypted:[\s\S]*importEncrypted:/.test(preload), 'preload must expose the live encrypted-sync API');
assert(/sync:/.test(types) && /exportEncrypted/.test(types), 'renderer types must expose sync API');

assert(/Encrypted sync/.test(settings), 'Settings must expose encrypted sync');
assert(/window\.api\.sync\.exportEncrypted/.test(settings), 'Settings must call encrypted sync export');
assert(/window\.api\.sync\.importEncrypted/.test(settings), 'Settings must call encrypted sync import');
assert(/S3\/Dropbox/.test(settings), 'Settings must explain S3/Dropbox credential requirement');

assert(/"check:encrypted-sync": "node scripts\/check-encrypted-sync\.mjs"/.test(pkg), 'package.json must register check:encrypted-sync');

assert(/prepareArchiveFiles\(root, payload\)/.test(sync), 'sync import must validate every archive entry before staging');
assert(/const transactionRoot = fs\.mkdtempSync/.test(sync), 'sync import must use an isolated transaction tree');
assert(/const snapshots: LiveSnapshot\[\]/.test(sync), 'sync import must snapshot prior live files');
assert(/for \(const snapshot of \[\.\.\.applied\]\.reverse\(\)\)/.test(sync), 'sync import must roll back applied replacements in reverse order');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-sync-transaction-'));
const makeEnvelope = (files, passphrase) => {
  const format = 'apex-encrypted-sync-v1';
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kdf = { name: 'scrypt', salt: salt.toString('base64'), keyLength: 32, N: 32768, r: 8, p: 1 };
  const key = crypto.scryptSync(passphrase, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 64 * 1024 * 1024 });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const payload = { format, createdAt: new Date(0).toISOString(), files };
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')), cipher.final()]);
  return {
    format,
    version: 1,
    createdAt: new Date(0).toISOString(),
    kdf,
    cipher: { name: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') },
    payload: encrypted.toString('base64'),
  };
};
const writeCustomArchive = (file, entries, passphrase) => {
  fs.writeFileSync(file, JSON.stringify(makeEnvelope(entries, passphrase)));
};
const b64 = (value) => Buffer.from(value).toString('base64');

try {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const compiled = path.join(temp, 'sync.mjs');
  execFileSync('npx', [
    'esbuild',
    path.join(repoRoot, 'electron/sync.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    `--outfile=${compiled}`,
  ], { stdio: 'pipe', shell: process.platform === 'win32' });
  const runtime = await import(pathToFileURL(compiled).href);
  const passphrase = 'transaction-test-passphrase';
  const source = path.join(temp, 'source');
  fs.mkdirSync(path.join(source, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(source, 'projects.json'), 'new projects');
  fs.writeFileSync(path.join(source, 'settings.json'), JSON.stringify({ theme: 'light', apiKey: 'must-be-scrubbed' }));
  fs.writeFileSync(path.join(source, 'store.json'), 'new store');
  fs.writeFileSync(path.join(source, 'sessions', 'one.jsonl'), 'new transcript\n');
  const archive = path.join(temp, 'valid.apexsync');
  runtime.createEncryptedSyncArchive(source, archive, passphrase);

  const success = path.join(temp, 'success');
  fs.mkdirSync(success);
  runtime.importEncryptedSyncArchive(success, archive, passphrase);
  assert(fs.readFileSync(path.join(success, 'store.json'), 'utf8') === 'new store', 'transactional import must apply staged root files');
  assert(fs.readFileSync(path.join(success, 'sessions', 'one.jsonl'), 'utf8') === 'new transcript\n', 'transactional import must apply staged nested files');
  assert(!fs.readFileSync(path.join(success, 'settings.json'), 'utf8').includes('must-be-scrubbed'), 'settings secret scrubbing must remain intact');

  const rollback = path.join(temp, 'rollback');
  fs.mkdirSync(rollback);
  fs.writeFileSync(path.join(rollback, 'settings.json'), 'old settings');
  fs.writeFileSync(path.join(rollback, 'store.json'), 'old store');
  const oldTime = new Date('2020-01-02T03:04:05.000Z');
  fs.utimesSync(path.join(rollback, 'settings.json'), oldTime, oldTime);
  fs.utimesSync(path.join(rollback, 'store.json'), oldTime, oldTime);
  const settingsBefore = fs.readFileSync(path.join(rollback, 'settings.json'));
  const storeBefore = fs.readFileSync(path.join(rollback, 'store.json'));
  const settingsMtimeBefore = fs.statSync(path.join(rollback, 'settings.json')).mtimeMs;
  const storeMtimeBefore = fs.statSync(path.join(rollback, 'store.json')).mtimeMs;
  const failTarget = path.resolve(path.join(rollback, 'store.json'));
  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (path.resolve(to) === failTarget && String(from).includes('.sync-import-')) {
      throw new Error('simulated sync apply failure');
    }
    return realRename(from, to);
  };
  let applyRejected = false;
  try { runtime.importEncryptedSyncArchive(rollback, archive, passphrase); }
  catch (error) { applyRejected = /simulated sync apply failure/.test(String(error)); }
  finally { fs.renameSync = realRename; }
  assert(applyRejected, 'injected apply failure must reach the sync importer caller');
  assert(Buffer.compare(fs.readFileSync(path.join(rollback, 'settings.json')), settingsBefore) === 0, 'apply rollback must restore the prior settings bytes');
  assert(Buffer.compare(fs.readFileSync(path.join(rollback, 'store.json')), storeBefore) === 0, 'failed target must retain the prior store bytes');
  assert(fs.statSync(path.join(rollback, 'settings.json')).mtimeMs === settingsMtimeBefore, 'apply rollback must restore prior settings metadata');
  assert(fs.statSync(path.join(rollback, 'store.json')).mtimeMs === storeMtimeBefore, 'failed target must retain prior store metadata');
  assert(!fs.existsSync(path.join(rollback, 'projects.json')), 'apply rollback must remove a newly imported file that was absent before');
  assert(!fs.existsSync(path.join(rollback, 'sessions')), 'apply rollback must remove newly created empty directories');
  assert(!fs.readdirSync(temp).some((name) => name.startsWith('.rollback.sync-import-')), 'successful rollback must clean its transaction tree');

                                                                           
                                                                         
                                                                            
  const crashDest = path.join(temp, 'crash-dest');
  fs.mkdirSync(crashDest);
  fs.writeFileSync(path.join(crashDest, 'settings.json'), 'crash prior settings');
  fs.writeFileSync(path.join(crashDest, 'store.json'), 'crash prior store');
  const crashScript = path.join(temp, 'crash-import.mjs');
  fs.writeFileSync(crashScript, `
    import fs from 'node:fs';
    import path from 'node:path';
    import { pathToFileURL } from 'node:url';
    const [compiled, dest, archive, passphrase] = process.argv.slice(2);
    const runtime = await import(pathToFileURL(compiled).href);
    const realRename = fs.renameSync;
    let liveRenames = 0;
    fs.renameSync = (from, to) => {
      const result = realRename(from, to);
      const relative = path.relative(path.resolve(dest), path.resolve(to));
      if (relative && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
        liveRenames++;
        if (liveRenames === 2) process.exit(86);
      }
      return result;
    };
    runtime.importEncryptedSyncArchive(dest, archive, passphrase);
    process.exit(87);
  `);
  const crashRun = spawnSync(process.execPath, [crashScript, compiled, crashDest, archive, passphrase], { encoding: 'utf8' });
  assert(crashRun.status === 86, `crash fixture must exit after its second live rename, got ${crashRun.status}: ${crashRun.stderr}`);
  assert(fs.readdirSync(temp).some((name) => name.startsWith('.crash-dest.sync-import-')), 'hard exit must leave a recoverable transaction manifest');
  assert(runtime.recoverPendingEncryptedSyncImports(crashDest) === 1, 'next sync operation must recover one interrupted transaction');
  assert(fs.readFileSync(path.join(crashDest, 'settings.json'), 'utf8') === 'crash prior settings', 'crash recovery must retain prior settings bytes');
  assert(fs.readFileSync(path.join(crashDest, 'store.json'), 'utf8') === 'crash prior store', 'crash recovery must retain prior store bytes');
  assert(!fs.existsSync(path.join(crashDest, 'projects.json')), 'crash recovery must remove a newly introduced root file');
  assert(!fs.existsSync(path.join(crashDest, 'sessions')), 'crash recovery must remove a newly introduced nested file and empty directory');
  assert(!fs.readdirSync(temp).some((name) => name.startsWith('.crash-dest.sync-import-')), 'crash recovery must clean its transaction tree');

  const stageFail = path.join(temp, 'stage-fail');
  fs.mkdirSync(stageFail);
  fs.writeFileSync(path.join(stageFail, 'store.json'), 'stage prior store');
  const stageBefore = fs.readFileSync(path.join(stageFail, 'store.json'));
  const realWrite = fs.writeSync;
  fs.writeSync = () => { throw new Error('simulated sync staging failure'); };
  let stageRejected = false;
  try { runtime.importEncryptedSyncArchive(stageFail, archive, passphrase); }
  catch (error) { stageRejected = /simulated sync staging failure/.test(String(error)); }
  finally { fs.writeSync = realWrite; }
  assert(stageRejected, 'staging failure must reach the sync importer caller');
  assert(Buffer.compare(fs.readFileSync(path.join(stageFail, 'store.json')), stageBefore) === 0, 'staging failure must leave prior live bytes intact');
  assert(!fs.readdirSync(temp).some((name) => name.startsWith('.stage-fail.sync-import-')), 'staging failure must clean its transaction tree');

  const invariantDest = path.join(temp, 'invariant-dest');
  fs.mkdirSync(invariantDest);
  fs.writeFileSync(path.join(invariantDest, 'store.json'), 'invariant prior store');
  const invariantBefore = fs.readFileSync(path.join(invariantDest, 'store.json'));
  const excludedArchive = path.join(temp, 'excluded.apexsync');
  writeCustomArchive(excludedArchive, [
    { rel: 'store.json', data: b64('should never apply') },
    { rel: 'tokens.bin', data: b64('secret') },
  ], passphrase);
  let excludedRejected = false;
  try { runtime.importEncryptedSyncArchive(invariantDest, excludedArchive, passphrase); }
  catch (error) { excludedRejected = /excluded sync path/.test(String(error)); }
  assert(excludedRejected, 'excluded archive entries must reject the whole import before apply');
  assert(Buffer.compare(fs.readFileSync(path.join(invariantDest, 'store.json')), invariantBefore) === 0, 'excluded entry rejection must leave earlier valid entries unapplied');
  assert(!fs.existsSync(path.join(invariantDest, 'tokens.bin')), 'excluded credential path must never be imported');

  const traversalArchive = path.join(temp, 'traversal.apexsync');
  const outside = path.join(temp, 'outside.txt');
  writeCustomArchive(traversalArchive, [
    { rel: 'store.json', data: b64('should never apply') },
    { rel: 'sessions/../../outside.txt', data: b64('escape') },
  ], passphrase);
  let traversalRejected = false;
  try { runtime.importEncryptedSyncArchive(invariantDest, traversalArchive, passphrase); }
  catch (error) { traversalRejected = /Unsafe sync path/.test(String(error)); }
  assert(traversalRejected, 'traversal archive entries must reject the whole import before apply');
  assert(Buffer.compare(fs.readFileSync(path.join(invariantDest, 'store.json')), invariantBefore) === 0, 'traversal rejection must leave earlier valid entries unapplied');
  assert(!fs.existsSync(outside), 'traversal entry must not escape the destination');

  const invalidArchives = [
    {
      name: 'case-fold-duplicate',
      entries: [
        { rel: 'sessions/One.jsonl', data: b64('one') },
        { rel: 'sessions/one.jsonl', data: b64('two') },
      ],
      error: /Duplicate sync path/,
    },
    {
      name: 'file-descendant-collision',
      entries: [
        { rel: 'sessions/node', data: b64('file') },
        { rel: 'sessions/node/child.jsonl', data: b64('child') },
      ],
      error: /descendant path collision/,
    },
    {
      name: 'windows-ads',
      entries: [{ rel: 'sessions/note.jsonl:secret', data: b64('ads') }],
      error: /Unsafe sync path/,
    },
    {
      name: 'windows-device',
      entries: [{ rel: 'sessions/CON.txt', data: b64('device') }],
      error: /Unsafe sync path/,
    },
    {
      name: 'unsupported-root',
      entries: [{ rel: 'other/file.json', data: b64('other') }],
      error: /Unsupported sync path/,
    },
  ];
  for (const fixture of invalidArchives) {
    const fixturePath = path.join(temp, fixture.name + '.apexsync');
    writeCustomArchive(fixturePath, fixture.entries, passphrase);
    let rejected = false;
    try { runtime.importEncryptedSyncArchive(invariantDest, fixturePath, passphrase); }
    catch (error) { rejected = fixture.error.test(String(error)); }
    assert(rejected, `${fixture.name} archive must reject before apply`);
    assert(Buffer.compare(fs.readFileSync(path.join(invariantDest, 'store.json')), invariantBefore) === 0, `${fixture.name} rejection must leave live bytes intact`);
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

console.log('encrypted sync contract OK');
