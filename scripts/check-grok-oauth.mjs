                                                                              
                                                                       
import fs from 'node:fs';

const read = (file) => fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  : '';
const oauth = read('electron/grokOAuth.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const settings = read('src/components/SettingsPage.tsx');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(
  pkg.scripts?.['check:grok-oauth'] === 'node scripts/check-grok-oauth.mjs',
  'package: check:grok-oauth is registered',
);
need(!!oauth, 'electron/grokOAuth.ts exists');

for (const exported of [
  'startGrokOAuth',
  'pollGrokOAuth',
  'cancelGrokOAuth',
  'refreshGrokOAuthToken',
  'signOutGrokOAuth',
  'hasGrokOAuth',
  'getGrokOAuthStatus',
  'getGrokOAuthAccessToken',
  'onGrokOAuthProgress',
]) {
  need(new RegExp(`export (?:async )?function ${exported}\\b`).test(oauth), `grokOAuth: exports ${exported}`);
}

need(oauth.includes('b1a00492-073a-47ea-816f-4c329264a828'), 'grokOAuth: exact Grok CLI OIDC client id');
need(oauth.includes('https://auth.x.ai/oauth2/device/code'), 'grokOAuth: published device authorization endpoint');
need(oauth.includes('https://auth.x.ai/oauth2/token'), 'grokOAuth: published token endpoint');
need(oauth.includes('openid profile email offline_access grok-cli:access api:access conversations:read conversations:write'), 'grokOAuth: exact CLI token scopes');
need(oauth.includes('urn:ietf:params:oauth:grant-type:device_code'), 'grokOAuth: device-code grant');
need(/grant_type['"),\s:]+refresh_token/.test(oauth), 'grokOAuth: refresh-token grant');
need(/new URLSearchParams/.test(oauth), 'grokOAuth: form-encoded request bodies');
need(/shell\.openExternal\([^)]*verification/.test(oauth), 'grokOAuth: opens provider verification URL in system browser');
need(oauth.includes("error === 'authorization_pending'"), 'grokOAuth: authorization_pending keeps polling');
need(oauth.includes("error === 'slow_down'"), 'grokOAuth: slow_down increases polling interval');
need(/expiresIn|expires_in/.test(oauth) && /deadline/.test(oauth), 'grokOAuth: local device-code expiry deadline');
need(/AbortController|cancelled/.test(oauth), 'grokOAuth: sign-in polling is cancellable');
need(oauth.includes("'grok-oauth.bin'"), 'grokOAuth: Apex-owned credential filename');
need(/safeStorage\.encryptString/.test(oauth) && /safeStorage\.decryptString/.test(oauth), 'grokOAuth: OS-encrypted token persistence');
need(/access_token/.test(oauth) && /refresh_token/.test(oauth) && /expires_at/.test(oauth), 'grokOAuth: complete token shape is stored and refreshed');
need(!oauth.includes("'.grok'") && !oauth.includes('homedir()'), 'grokOAuth: never addresses the CLI credential directory');
need(!/console\.(?:log|info|debug)\(/.test(oauth), 'grokOAuth: does not log flow data or secrets');

need(main.includes("ipcMain.handle('grok:signIn'"), 'main: grok:signIn IPC');
need(main.includes("ipcMain.handle('grok:signOut'"), 'main: grok:signOut IPC');
need(main.includes("ipcMain.handle('grok:cancelSignIn'"), 'main: grok:cancelSignIn IPC');
need(main.includes("ipcMain.handle('grok:status'"), 'main: grok:status IPC');
need(main.includes("'grok:oauthProgress'"), 'main: redacted OAuth progress event');
need(/hasGrokOAuth\(\)[\s\S]{0,700}hasXaiAuth\(\)[\s\S]{0,700}readXaiApiKey\(\)/.test(main), 'main: status precedence is Apex OAuth, CLI, API key');
need(/async function getXaiRequestCredential/.test(main), 'main: Grok credential resolver exists');
need(/async function fetchWithXaiCredentialFallback/.test(main), 'main: Grok auth-rejection fallback exists');
need(/getGrokOAuthAccessToken\(\)[\s\S]{0,700}getXaiAccessToken\(\)[\s\S]{0,700}readXaiApiKey\(\)/.test(main), 'main: request precedence is Apex OAuth, CLI, API key');
need(/refreshGrokOAuthToken\(\)/.test(main) && /forceRefreshXaiToken\(\)/.test(main), 'main: both OAuth and CLI credentials self-heal before fallback');
need(main.includes("signInKind: 'oauth'"), 'main: phone reports Grok OAuth sign-in kind');
need(/id: 'xai'[\s\S]{0,500}canSignIn: true/.test(main), 'main: phone can start Grok sign-in');
need(/provider === 'xai'[\s\S]{0,700}startGrokOAuth\(\)[\s\S]{0,700}authUrl/.test(main), 'main: phone receives Grok verification URL');

need(/grok:\s*\{/.test(preload) && preload.includes("ipcRenderer.invoke('grok:signIn'"), 'preload: exposes Grok sign-in namespace');
need(preload.includes('grok:oauthProgress'), 'preload: exposes Grok OAuth progress listener');
need(/grok:\s*\{/.test(types) && /signIn:\s*\(\)\s*=>\s*Promise<GrokOAuthStartResult>/.test(types), 'types: Grok OAuth bridge is typed');
need(/onOAuthProgress/.test(types), 'types: Grok progress listener is typed');
need(/grokUserCode/.test(settings), 'Settings: displays the Grok verification code');
need(/window\.api\.grok\.cancelSignIn\(\)/.test(settings), 'Settings: lets the user cancel a waiting Grok flow');
need(/window\.api\.grok\.onOAuthProgress/.test(settings), 'Settings: consumes live Grok OAuth progress');
need(/window\.api\.settings\.set\(\{\s*xaiApiKey/.test(settings), 'Settings: preserves the xAI API-key fallback');

if (failures.length) {
  console.error('check:grok-oauth FAILED');
  for (const failure of failures) console.error(' - ' + failure);
  process.exit(1);
}
console.log('check:grok-oauth OK');
