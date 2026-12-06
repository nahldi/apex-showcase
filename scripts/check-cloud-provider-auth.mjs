import fs from 'node:fs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const router = read('src/components/ProviderRouterModal.tsx');
const models = read('src/lib/models.ts');
const pkg = read('package.json');

assert(/providerAuthFile/.test(main), 'main must define provider auth storage file');
assert(/safeStorage/.test(main) && /providerAuth:save/.test(main), 'provider auth credentials must be stored via safeStorage-backed main IPC');
assert(/function saveProviderAuthStore\(store: ProviderAuthStore\): boolean[\s\S]{0,240}?return writeEncryptedCredentialSync\(providerAuthFile, json, 'the provider auth store'\);/.test(main),
  'provider auth persistence must return the encrypted-write receipt');
assert(/providerAuth:status/.test(main), 'main must expose providerAuth:status');
assert(/providerAuth:clear/.test(main), 'main must expose providerAuth:clear');
assert(/bedrock/.test(main) && /vertex/.test(main), 'main provider auth must cover Bedrock and Vertex');

const saveHandler = main.slice(
  main.indexOf("ipcMain.handle('providerAuth:save'"),
  main.indexOf("ipcMain.handle('providerAuth:clear'"),
);
const clearHandler = main.slice(
  main.indexOf("ipcMain.handle('providerAuth:clear'"),
  main.indexOf("ipcMain.handle('account:rateLimits'"),
);
assert(/if \(!saveProviderAuthStore\(store\)\) \{[\s\S]{0,180}?return \{ ok: false, error:/.test(saveHandler),
  'providerAuth:save must fail when encrypted persistence refuses the write');
assert(/if \(!saveProviderAuthStore\(store\)\) \{[\s\S]{0,180}?return \{ ok: false, error:/.test(clearHandler),
  'providerAuth:clear must fail when encrypted persistence refuses the write');

const persistenceRefusalMutant = main.replace(
  /\s*if \(!saveProviderAuthStore\(store\)\) \{[\s\S]{0,180}?\}\s*(?=return \{ ok: true, status: providerAuthSummary\(provider, clean\) \};)/,
  '\n',
);
assert(persistenceRefusalMutant !== main, 'provider auth negative mutation anchor must exist');
const mutantSaveHandler = persistenceRefusalMutant.slice(
  persistenceRefusalMutant.indexOf("ipcMain.handle('providerAuth:save'"),
  persistenceRefusalMutant.indexOf("ipcMain.handle('providerAuth:clear'"),
);
assert(!/if \(!saveProviderAuthStore\(store\)\)/.test(mutantSaveHandler),
  'provider auth negative mutation must remove the persistence-refusal branch');

assert(/providerAuth:\s*\{[\s\S]*status:[\s\S]*save:[\s\S]*clear:/.test(preload), 'preload must expose providerAuth API');
assert(/providerAuth:/.test(types) && /ProviderAuthStatus/.test(types) && /ProviderAuthConfig/.test(types), 'renderer types must expose provider auth API');

assert(/Bedrock/.test(router) && /Vertex AI/.test(router), 'Provider router modal must show Bedrock and Vertex auth rows');
assert(/window\.api\.providerAuth\.status/.test(router), 'Provider router modal must load provider auth status');
assert(/window\.api\.providerAuth\.save/.test(router), 'Provider router modal must save provider auth config');
assert(/window\.api\.providerAuth\.clear/.test(router), 'Provider router modal must clear provider auth config');

assert(/'bedrock'/.test(models) && /'vertex'/.test(models), 'model/provider helpers must recognize Bedrock and Vertex providers');
assert(/"check:cloud-provider-auth": "node scripts\/check-cloud-provider-auth\.mjs"/.test(pkg), 'package.json must register check:cloud-provider-auth');

console.log('cloud provider auth contract OK');
