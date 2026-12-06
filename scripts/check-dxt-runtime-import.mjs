#!/usr/bin/env node

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleImport } from './check-context-conservation.mjs';
import {
  acquireVerifiedUvRuntime,
  verifyUvArchiveBytes,
  verifyUvRuntimeDirectory,
} from './uv-runtime-acquire.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const moduleRel = 'electron/dxtRuntimeImport.ts';
const modulePath = path.join(root, moduleRel);
const secureModuleRel = 'electron/dxtSecureStore.ts';
const secureModulePath = path.join(root, secureModuleRel);
const packagePath = path.join(root, 'scripts', 'package.mjs');
const lockPath = path.join(root, 'scripts', 'uv-runtime-lock.json');
const scratch = path.join(tmpdir(), `apex-dxt-runtime-${process.pid}-${Date.now()}`);
const failures = [];
const results = [];
const disposers = [];

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function check(name, run) {
  try {
    await run();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, message });
    failures.push(`${name}: ${message}`);
    console.error(`FAIL ${name}: ${message}`);
  }
}

function makeResources() {
  const resourcesPath = path.join(scratch, 'resources');
  const targetDir = path.join(resourcesPath, 'uv', 'win32-x64');
  mkdirSync(targetDir, { recursive: true });
  const uv = Buffer.from('fixture-uv-binary-v1');
  const uvx = Buffer.from('fixture-uvx-binary-v1');
  writeFileSync(path.join(targetDir, 'uv.exe'), uv);
  writeFileSync(path.join(targetDir, 'uvx.exe'), uvx);
  writeFileSync(path.join(resourcesPath, 'uv', 'runtime-manifest.json'), JSON.stringify({
    schemaVersion: 'apex_uv_runtime_v1',
    version: '0.11.32',
    targets: {
      'win32-x64': {
        uv: { file: 'uv.exe', sha256: sha256(uv) },
        uvx: { file: 'uvx.exe', sha256: sha256(uvx) },
      },
    },
  }, null, 2));
  return { resourcesPath, targetDir };
}

const secret = 'DXT_SECRET_7f6b_NEVER_PUBLIC';
const extensionDir = path.join(scratch, 'installed', 'fixture-uv');
const manifest = {
  manifest_version: '0.4',
  name: 'fixture-uv',
  version: '1.2.3',
  server: {
    type: 'uv',
    entry_point: 'server/main.py',
    mcp_config: {
      command: 'uv',
      args: ['run', '--directory', '${__dirname}', '${__dirname}/server/main.py'],
      env: { API_TOKEN: '${user_config.API_TOKEN}', MODE: 'fixture' },
      platform_overrides: {
        win32: {
          command: 'uvx',
          args: [
            'run', '--directory', '${__dirname}', '${__dirname}/server/main.py',
            '--timeout', '${user_config.TIMEOUT}', '--read-only', '${user_config.READ_ONLY}',
          ],
          env: { WINDOWS_ONLY: 'true' },
        },
      },
    },
  },
  user_config: {
    API_TOKEN: {
      type: 'string', title: 'Fixture API key', description: 'Secret fixture credential',
      required: true, sensitive: true, default: secret,
    },
    TIMEOUT: { type: 'number', title: 'Timeout', required: true, default: 30, min: 1, max: 60 },
    READ_ONLY: { type: 'boolean', title: 'Read only', default: true },
  },
};

let api;
let secureApi;
let resources;

await check('D1 DXT runtime importer exists and exports the package-owned contract', async () => {
  assert.equal(existsSync(modulePath), true, `${moduleRel} is missing`);
  assert.equal(existsSync(secureModulePath), true, `${secureModuleRel} is missing`);
  const loaded = await bundleImport(moduleRel);
  disposers.push(loaded.dispose);
  api = loaded.module;
  const secureLoaded = await bundleImport(secureModuleRel);
  disposers.push(secureLoaded.dispose);
  secureApi = secureLoaded.module;
  assert.equal(typeof api.prepareDxtConnectorImport, 'function');
  assert.equal(typeof api.describeDxtUserConfig, 'function');
  assert.equal(typeof api.sanitizeDxtManifestForPublic, 'function');
  assert.equal(typeof api.resolvePackagedUvExecutable, 'function');
  assert.equal(typeof secureApi.DxtSecretStore, 'function');
  assert.equal(typeof secureApi.redactDxtConfigText, 'function');
  assert.equal(typeof api.DXT_RUNTIME_SCHEMA_VERSION, 'string');
});

await check('D2 v0.4 server.mcp_config becomes one stopped connector without public secret echo', async () => {
  assert.ok(api, 'DXT runtime importer unavailable');
  resources = makeResources();
  mkdirSync(path.join(extensionDir, 'server'), { recursive: true });
  writeFileSync(path.join(extensionDir, 'server', 'main.py'), 'print("fixture")\n');
  const fields = api.describeDxtUserConfig(manifest);
  assert.deepEqual(fields.map((field) => field.key), ['API_TOKEN', 'READ_ONLY', 'TIMEOUT']);
  assert.equal(fields.find((field) => field.key === 'API_TOKEN').sensitive, true);
  assert.equal(JSON.stringify(fields).includes(secret), false, 'sensitive default escaped into public config fields');
  const publicManifest = api.sanitizeDxtManifestForPublic(manifest);
  assert.equal(JSON.stringify(publicManifest).includes(secret), false, 'sensitive manifest default escaped into renderer payload');
  assert.equal(publicManifest.server.mcp_config.env.API_TOKEN, '[configured at install]');
  await assert.rejects(
    api.prepareDxtConnectorImport({
      manifest,
      extensionDir,
      resourcesPath: resources.resourcesPath,
      platform: 'win32',
      arch: 'x64',
      existingConnectorNames: [],
    }),
    /API_TOKEN|required|configuration/i,
  );
  const prepared = await api.prepareDxtConnectorImport({
    manifest,
    extensionDir,
    resourcesPath: resources.resourcesPath,
    platform: 'win32',
    arch: 'x64',
    existingConnectorNames: [],
    userConfig: { API_TOKEN: secret, TIMEOUT: 15, READ_ONLY: true },
  });
  assert.equal(typeof prepared.output, 'string');
  assert.equal(JSON.stringify(prepared).includes(secret), false, 'public result echoed DXT env secret');
  const publicResult = JSON.parse(prepared.output);
  assert.equal(publicResult.ok, true);
  assert.equal(publicResult.name, 'fixture-uv');
  assert.equal(publicResult.transport, 'stdio');
  assert.deepEqual(publicResult.envKeys, ['API_TOKEN', 'MODE', 'WINDOWS_ONLY']);
  assert.equal(JSON.stringify(publicResult).includes(secret), false);
  assert.equal(typeof prepared.takeRegistration, 'function');
  const registration = prepared.takeRegistration();
  assert.ok(registration, 'private connector registration missing');
  assert.equal(registration.name, 'fixture-uv');
  assert.equal(registration.transport, 'stdio');
  assert.equal(registration.command, path.join(resources.targetDir, 'uvx.exe'));
  assert.deepEqual(registration.args, [
    'run', '--directory', extensionDir, path.join(extensionDir, 'server', 'main.py'),
    '--timeout', '15', '--read-only', 'true',
  ]);
  assert.deepEqual(registration.env, {}, 'DXT environment values must never be persisted in mcp.json');
  assert.deepEqual(registration.secure.env, { API_TOKEN: secret, MODE: 'fixture', WINDOWS_ONLY: 'true' });
  assert.deepEqual(registration.secure.args, {});
  assert.deepEqual(registration.secure.redactions, [secret]);
  assert.equal(JSON.stringify({ ...registration, secure: undefined }).includes(secret), false);
  assert.equal(registration.autostart, false, 'DXT connector must install stopped');
  assert.equal(registration.replace, false, 'DXT import must not replace an existing connector');
  assert.equal(prepared.takeRegistration(), null, 'private registration must be one-shot');

  const sensitiveArgManifest = structuredClone(manifest);
  sensitiveArgManifest.server.mcp_config.platform_overrides.win32.args.push('--api-key=${user_config.API_TOKEN}');
  const sensitiveArg = await api.prepareDxtConnectorImport({
    manifest: sensitiveArgManifest,
    extensionDir,
    resourcesPath: resources.resourcesPath,
    platform: 'win32',
    arch: 'x64',
    existingConnectorNames: [],
    userConfig: { API_TOKEN: secret, TIMEOUT: 15, READ_ONLY: false },
  });
  const privateArgRegistration = sensitiveArg.takeRegistration();
  assert.equal(JSON.stringify(privateArgRegistration.args).includes(secret), false, 'sensitive argument persisted in public connector args');
  assert.equal(Object.values(privateArgRegistration.secure.args).some((value) => value.includes(secret)), true);
});

await check('D3 package-owned uv and uvx resolve by target and reject PATH fallback', async () => {
  assert.ok(api && resources, 'DXT runtime fixture unavailable');
  for (const command of ['uv', 'uvx']) {
    const resolved = await api.resolvePackagedUvExecutable({
      command,
      resourcesPath: resources.resourcesPath,
      platform: 'win32',
      arch: 'x64',
      pathValue: `${scratch}${path.delimiter}${process.env.PATH || ''}`,
    });
    assert.equal(resolved, path.join(resources.targetDir, `${command}.exe`));
  }
  await assert.rejects(
    api.resolvePackagedUvExecutable({
      command: 'uv', resourcesPath: resources.resourcesPath, platform: 'linux', arch: 'x64', pathValue: scratch,
    }),
    /target|runtime|unavailable|missing/i,
  );
  await assert.rejects(
    api.resolvePackagedUvExecutable({
      command: 'python', resourcesPath: resources.resourcesPath, platform: 'win32', arch: 'x64', pathValue: scratch,
    }),
    /command|unsupported|uv/i,
  );
});

await check('D4 digest tamper, collision, and extension escape mutations fail closed', async () => {
  assert.ok(api && resources, 'DXT runtime fixture unavailable');
  writeFileSync(path.join(resources.targetDir, 'uv.exe'), 'tampered-uv');
  await assert.rejects(
    api.resolvePackagedUvExecutable({ command: 'uv', resourcesPath: resources.resourcesPath, platform: 'win32', arch: 'x64' }),
    /digest|integrity|tamper|hash/i,
  );
  resources = makeResources();
  const collision = await api.prepareDxtConnectorImport({
    manifest,
    extensionDir,
    resourcesPath: resources.resourcesPath,
    platform: 'win32',
    arch: 'x64',
    existingConnectorNames: ['FIXTURE-UV'],
    userConfig: { API_TOKEN: secret, TIMEOUT: 15, READ_ONLY: true },
  });
  assert.equal(JSON.parse(collision.output).alreadyExists, true);
  assert.equal(collision.takeRegistration(), null, 'collision must not return a replacement registration');
  const escaping = structuredClone(manifest);
  escaping.server.mcp_config.platform_overrides.win32.args = ['run', '${__dirname}/../outside.py'];
  await assert.rejects(
    api.prepareDxtConnectorImport({
      manifest: escaping,
      extensionDir,
      resourcesPath: resources.resourcesPath,
      platform: 'win32',
      arch: 'x64',
      existingConnectorNames: [],
      userConfig: { API_TOKEN: secret, TIMEOUT: 15, READ_ONLY: true },
    }),
    /escape|outside|path|argument/i,
  );
  const expandedOverflow = structuredClone(manifest);
  expandedOverflow.user_config.PATHS = { type: 'directory', multiple: true };
  expandedOverflow.server.mcp_config.platform_overrides.win32.args = [
    '${user_config.PATHS}', '${user_config.PATHS}', '${user_config.PATHS}',
  ];
  await assert.rejects(
    api.prepareDxtConnectorImport({
      manifest: expandedOverflow,
      extensionDir,
      resourcesPath: resources.resourcesPath,
      platform: 'win32',
      arch: 'x64',
      existingConnectorNames: [],
      userConfig: {
        API_TOKEN: secret,
        PATHS: Array.from({ length: 64 }, (_value, index) => path.join(scratch, `path-${index}`)),
      },
    }),
    /args|argument|cap|many/i,
  );
});

await check('D5 acquisition is content-addressed, warm-cache exact, and rejects supply tamper', async () => {
  const uv = Buffer.from('acquisition-fixture-uv');
  const uvx = Buffer.from('acquisition-fixture-uvx');
  const archive = Buffer.from('acquisition-fixture-archive');
  const target = 'win32-x64';
  const lock = {
    schemaVersion: 'apex_uv_runtime_lock_v1',
    version: '9.9.9',
    targets: {
      [target]: {
        url: 'https://github.com/astral-sh/uv/releases/download/9.9.9/fixture.zip',
        sha256: sha256(archive),
        maxArchiveBytes: 1_024,
        files: {
          'uv.exe': { sha256: sha256(uv), bytes: uv.length },
          'uvx.exe': { sha256: sha256(uvx), bytes: uvx.length },
        },
      },
    },
  };
  const cacheDir = path.join(scratch, 'uv-cache');
  let fetches = 0;
  let extracts = 0;
  const cold = await acquireVerifiedUvRuntime({
    lock,
    target,
    cacheDir,
    fetchBytes: async (url, cap) => {
      fetches += 1;
      assert.match(url, /^https:\/\/github\.com\/astral-sh\/uv\/releases\/download\//);
      assert.equal(cap, 1_024);
      return archive;
    },
    extractArchive: async (_bytes, stage) => {
      extracts += 1;
      writeFileSync(path.join(stage, 'uv.exe'), uv);
      writeFileSync(path.join(stage, 'uvx.exe'), uvx);
    },
  });
  assert.equal(cold.cacheHit, false);
  assert.equal(fetches, 1);
  assert.equal(extracts, 1);
  verifyUvRuntimeDirectory(cold.runtimeDir, target, lock);
                                                                                
                                                                         
                                                                                 
                                                                               
                                                                               
                                                                               
                                                                            
  for (const [name, entry] of Object.entries(cold.files || {})) {
    assert.ok(entry?.file, `cold acquisition returned no path for ${name}`);
    assert.ok(
      entry.file.startsWith(cold.runtimeDir),
      `cold acquisition returned ${name} rooted outside the final runtime directory (${entry.file})`,
    );
    assert.ok(
      existsSync(entry.file),
      `cold acquisition returned a dangling path for ${name}; packaging copies from these`,
    );
  }
  assert.deepEqual(
    Object.keys(cold.files || {}).sort(),
    ['uv.exe', 'uvx.exe'],
    'cold acquisition must return every locked runtime file',
  );
  const warm = await acquireVerifiedUvRuntime({
    lock,
    target,
    cacheDir,
    fetchBytes: async () => { throw new Error('warm acquisition reached network'); },
    extractArchive: async () => { throw new Error('warm acquisition extracted again'); },
  });
  assert.equal(warm.cacheHit, true);
  assert.equal(warm.runtimeDir, cold.runtimeDir);
  assert.throws(() => verifyUvArchiveBytes(Buffer.from('tampered archive'), target, lock), /digest/i);
  writeFileSync(path.join(cold.runtimeDir, 'uv.exe'), 'tampered executable');
  assert.throws(() => verifyUvRuntimeDirectory(cold.runtimeDir, target, lock), /shape|digest/i);
  const recovered = await acquireVerifiedUvRuntime({
    lock,
    target,
    cacheDir,
    fetchBytes: async () => archive,
    extractArchive: async (_bytes, stage) => {
      writeFileSync(path.join(stage, 'uv.exe'), uv);
      writeFileSync(path.join(stage, 'uvx.exe'), uvx);
    },
  });
  assert.equal(recovered.cacheHit, false, 'corrupt cache must be replaced from verified source bytes');
  verifyUvRuntimeDirectory(recovered.runtimeDir, target, lock);
});

await check('D6 package source pins, verifies, caches, and bundles the current Windows uv target', () => {
  assert.equal(existsSync(lockPath), true, 'scripts/uv-runtime-lock.json is missing');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  assert.equal(lock.schemaVersion, 'apex_uv_runtime_lock_v1');
  assert.match(String(lock.version || ''), /^\d+\.\d+\.\d+$/);
  const windows = lock.targets?.['win32-x64'];
  assert.ok(windows, 'uv lock lacks win32-x64');
  assert.match(String(windows.url || ''), /^https:\/\/(?:github\.com\/astral-sh\/uv\/releases\/download|releases\.astral\.sh\/github\/uv\/releases\/download)\//);
  assert.match(String(windows.sha256 || ''), /^[a-f0-9]{64}$/);
  const packageSource = readFileSync(packagePath, 'utf8').replace(/\r\n/g, '\n');
  assert.match(packageSource, /uv-runtime-lock\.json/);
  assert.match(packageSource, /content.address|sha256|digest/i);
  assert.match(packageSource, /UV[_A-Z]*RESOURCE/i);
  assert.match(packageSource, /extraResource[\s\S]{0,500}UV[_A-Z]*RESOURCE/i);
  assert.match(packageSource, /verify[\w]*Uv|uv[\w]*verify/i);
});

await check('D7 plugin commit persists encrypted DXT config and hydrates it only for child spawn', () => {
  const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(main, /from\s*['"]\.\/dxtRuntimeImport\.js['"]/);
  assert.match(main, /from\s*['"]\.\/dxtSecureStore\.js['"]/);
  const commit = main.slice(main.indexOf("ipcMain.handle('plugins:commitPreview'"), main.indexOf('function readPluginJsonObject'));
  assert.match(commit, /prepareDxtConnectorImport\s*\(/);
  assert.match(commit, /resourcesPath:\s*process\.resourcesPath/);
  assert.match(commit, /takeRegistration\s*\(\s*\)/);
  assert.match(commit, /userConfig:\s*opts\.userConfig/);
  assert.match(commit, /registerDxtConnector\s*\(\s*registration\s*\)/);
  assert.match(commit, /autostart|preparedDxt\.output|connector/);
  assert.match(commit, /if\s*\(isDxtImport\s*\|\|\s*!fs\.existsSync\(pluginJsonPath\)\)/, 'an existing DXT plugin.json could expose raw env values');
  assert.match(commit, /original:\s*isDxtImport[\s\S]{0,500}connector:\s*preparedDxtPublic/, 'DXT plugin metadata is not using the redacted public result');
  assert.ok(commit.indexOf('prepareDxtConnectorImport') < commit.indexOf('takeRegistration'), 'registration was consumed before validation');
  const preview = main.slice(main.indexOf("ipcMain.handle('plugins:previewFile'"), main.indexOf("ipcMain.handle('plugins:commitPreview'"));
  assert.match(preview, /sanitizeDxtManifestForPublic/);
  assert.match(preview, /describeDxtUserConfig/);
  const updatePreview = main.slice(main.indexOf("ipcMain.handle('plugins:previewUpdate'"), main.indexOf("ipcMain.handle(\n  'plugins:commitUpdatePreview'"));
  assert.match(updatePreview, /sanitizeDxtManifestForPublic/);
  const start = main.slice(main.indexOf('async function startMcpServerCore('), main.indexOf('const mcpStartFlights'));
  assert.match(start, /hydrateDxtConnectorRuntime/);
  assert.match(start, /mcpHandleLine\(srv\.name, redactDxtConfigText\(line, dxtRuntimeRedactions\)\)/);
  assert.match(start, /getStderr = \(\) => redactDxtConfigText\(stderrBuf, dxtRuntimeRedactions\)/);
  assert.match(start, /redactDxtConfigText\(stderrBuf\.trim\(\), dxtRuntimeRedactions\)/);
  assert.match(main, /new DxtSecretStore/);
  assert.match(main, /new DxtSecretStore\([\s\S]{0,500}writeAtomic:[\s\S]{0,120}atomicWriteSync/);
  const sync = readFileSync(path.join(root, 'electron', 'sync.ts'), 'utf8');
  assert.match(sync, /ENCRYPTED_SYNC_EXCLUDE[\s\S]*?dxt-connector-secrets\.bin/);
  const configSave = main.slice(main.indexOf("ipcMain.handle('mcp:saveConfig'"), main.indexOf('// =============================================================================\n// MCP server runtime'));
  assert.match(configSave, /DXT runtime configuration[\s\S]*?main-process owned/);
  assert.match(configSave, /const dxtCredentialPurge = credentialPurge\.filter[\s\S]*?\.dxtSecure/);
  assert.match(configSave, /dxtSecretStore\.remove\(dxtCredentialPurge\)/);
  assert.doesNotMatch(configSave, /dxtSecretStore\.remove\(credentialPurge\)/);
  assert.match(configSave, /DXT config rollback/);
  assert.doesNotMatch(commit, /registerMcpConnector\s*\(\s*registration\s*\)/);
  const preload = readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8');
  const preloadMcp = preload.slice(preload.indexOf('mcp: {'), preload.indexOf('skills: {'));
  assert.match(preloadMcp, /saveConfig:[\s\S]{0,300}if\s*\(!saved\)\s*throw new Error/);
  const strictBootRead = main.slice(
    main.indexOf('function readMcpConfigForBootReconciliation'),
    main.indexOf('function mcpCallRequiresNetwork'),
  );
  assert.match(strictBootRead, /JSON\.parse\(fs\.readFileSync\(mcpConfigFile,\s*'utf-8'\)\.replace\(\S*\^\\uFEFF/);
  assert.match(strictBootRead, /if \(!fs\.existsSync\(mcpConfigFile\)\) return \{ ok: true, servers: \[\] \}/);
  assert.match(strictBootRead, /recordMcpConfigFailure\('DXT boot secret reconciliation skipped: unreadable mcp\.json'/);
  assert.match(strictBootRead, /return \{ ok: false, servers: \[\] \}/);
  const bootStart = main.indexOf('// Auto-start configured MCP servers');
  const bootConfig = main.slice(bootStart, main.indexOf('const settings = readJson<{ globalShortcut', bootStart));
  assert.match(bootConfig, /const mcpCfg = readMcpConfigForBootReconciliation\(\)/);
  assert.match(bootConfig, /if \(mcpCfg\.ok\) \{[\s\S]{0,240}dxtSecretStore\.prune/);
  assert.match(bootConfig, /for \(const srv of mcpCfg\.servers\)/);
  assert.doesNotMatch(bootConfig, /readJson<\{ servers: MCPServer\[\] \}>\(mcpConfigFile, \{ servers: \[\] \}\)/);
});

await check('D8 DXT secret store encrypts atomically, fails closed, prunes, and restores exact ciphertext', () => {
  assert.ok(secureApi, 'DXT secure store unavailable');
  const file = path.join(scratch, 'userData', 'dxt-connector-secrets.bin');
  let available = true;
  const crypto = {
    isEncryptionAvailable: () => available,
    encryptString: (value) => Buffer.from(`ENC:${Buffer.from(value).toString('base64')}`),
    decryptString: (value) => Buffer.from(value).toString().startsWith('ENC:')
      ? Buffer.from(Buffer.from(value).toString().slice(4), 'base64').toString()
      : (() => { throw new Error('ciphertext required'); })(),
  };
  const store = new secureApi.DxtSecretStore({
    file,
    crypto,
    writeAtomic: (target, payload) => {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, payload);
    },
    removeFile: (target) => rmSync(target, { force: true }),
  });
  const payload = { env: { API_TOKEN: secret }, args: { 7: `--token=${secret}` }, redactions: [secret] };
  store.set('fixture-uv', payload);
  const ciphertext = readFileSync(file);
  assert.equal(ciphertext.includes(Buffer.from(secret)), false, 'secret persisted in plaintext');
  assert.deepEqual(store.get('FIXTURE-UV'), payload);
  const runtimeRef = secureApi.makeDxtSecureRuntimeRef(payload);
  const hydrated = secureApi.hydrateDxtConnectorRuntime(
    ['run', 'plain', 'two', 'three', 'four', 'five', 'six', '__APEX_DXT_SECRET_ARG_7__'],
    runtimeRef,
    payload,
  );
  assert.equal(hydrated.args[7], `--token=${secret}`);
  assert.equal(hydrated.env.API_TOKEN, secret);
  assert.deepEqual(hydrated.redactions, [secret]);
  assert.equal(
    secureApi.redactDxtConfigText(`connector echoed ${secret}`, hydrated.redactions),
    'connector echoed [REDACTED_DXT_CONFIG]',
  );
  assert.throws(
    () => secureApi.hydrateDxtConnectorRuntime(['__APEX_DXT_SECRET_ARG_1__'], runtimeRef, payload),
    /marker|argument|reference/i,
  );
  const snapshot = store.snapshotCiphertext();
  store.set('second', { env: { TOKEN: 'other' }, args: {}, redactions: ['other'] });
  store.restoreCiphertext(snapshot);
  assert.equal(store.get('second'), null, 'ciphertext rollback did not restore exact prior store');
  assert.deepEqual(store.get('fixture-uv'), payload);
  store.prune(['second']);
  assert.equal(existsSync(file), false, 'pruning all unreferenced records should remove the encrypted file');
  available = false;
  assert.throws(() => store.set('blocked', payload), /encryption|safeStorage|unavailable/i);
  writeFileSync(file, ciphertext);
  assert.throws(() => store.get('fixture-uv'), /encryption|safeStorage|unavailable/i);
});

for (const dispose of disposers.reverse()) await dispose();
rmSync(scratch, { recursive: true, force: true });

if (failures.length) {
  console.error(`check-dxt-runtime-import: FAIL (${failures.length} of ${results.length})`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-dxt-runtime-import: PASS (${results.length} behavioral cases; v0.4 config, platform override, encrypted secrets, redaction, stopped registration, packaged uv)`);
