                                                                              
                                                                             
import fs from 'node:fs';

const read = (file) => fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  : '';
const oauth = read('electron/kimiOAuth.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const settings = read('src/components/SettingsPage.tsx');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function requestPrecedenceIsOAuthCliKey(text) {
  const start = text.indexOf('async function getKimiRequestCredential(');
  const end = text.indexOf('async function fetchWithKimiCredentialFallback(', start);
  const resolver = start >= 0 && end > start ? text.slice(start, end) : '';
  const oauthAt = resolver.indexOf('await getKimiAccessToken()');
  const cliAt = resolver.indexOf('getKimiCliRequestCredential()');
  const keyAt = resolver.indexOf('readMoonshotApiKey()');
  return oauthAt >= 0 && cliAt > oauthAt && keyAt > cliAt
    && /\.\.\.cliCredential,[\s\S]*mode: 'cli'/.test(resolver)
    && /headers: getKimiOAuthRequestHeaders\(\)/.test(resolver);
}

function staleRefreshFailurePreservesCurrent(text, functionName) {
  const start = text.indexOf(`export async function ${functionName}(`);
  if (start < 0) return false;
  const nextExport = text.indexOf('\nexport function ', start + 1);
  const nextAsyncExport = text.indexOf('\nexport async function ', start + 1);
  const candidates = [nextExport, nextAsyncExport].filter((index) => index > start);
  const end = candidates.length ? Math.min(...candidates) : text.length;
  const body = text.slice(start, end);
  return /catch \(error\) \{\s*const current = loadStoredOAuth\(\)\?\.token;\s*if \(current\?\.refresh_token !== token\.refresh_token\) return current\?\.access_token \|\| null;\s*if \(error instanceof KimiOAuthUnauthorized\)/.test(body);
}

function removeStaleRefreshFailureFence(text, functionName) {
  const start = text.indexOf(`export async function ${functionName}(`);
  if (start < 0) return text;
  const nextExport = text.indexOf('\nexport function ', start + 1);
  const nextAsyncExport = text.indexOf('\nexport async function ', start + 1);
  const candidates = [nextExport, nextAsyncExport].filter((index) => index > start);
  const end = candidates.length ? Math.min(...candidates) : text.length;
  const body = text.slice(start, end);
  const mutant = body.replace(
    'if (current?.refresh_token !== token.refresh_token) return current?.access_token || null;',
    'if (false) return current?.access_token || null;',
  );
  return text.slice(0, start) + mutant + text.slice(end);
}

need(
  pkg.scripts?.['check:kimi-oauth'] === 'node scripts/check-kimi-oauth.mjs',
  'package: check:kimi-oauth is registered',
);
need(!!oauth, 'electron/kimiOAuth.ts exists');

for (const exported of [
  'startKimiOAuth',
  'getKimiAccessToken',
  'hasKimiOAuth',
  'signOutKimiOAuth',
  'cancelKimiOAuth',
  'onKimiOAuthProgress',
]) {
  need(new RegExp(`export (?:async )?function ${exported}\\b`).test(oauth), `kimiOAuth: exports ${exported}`);
}

need(oauth.includes('17e5f671-d194-4dfb-9706-5516cb48c098'), 'kimiOAuth: exact Kimi Code client id');
need(oauth.includes('https://auth.kimi.com/api/oauth/device_authorization'), 'kimiOAuth: exact device authorization endpoint');
need(oauth.includes('https://auth.kimi.com/api/oauth/token'), 'kimiOAuth: exact token endpoint');
need(oauth.includes('urn:ietf:params:oauth:grant-type:device_code'), 'kimiOAuth: device-code grant');
need(/grant_type['"),\s:]+refresh_token/.test(oauth), 'kimiOAuth: refresh-token grant');
need(/new URLSearchParams/.test(oauth), 'kimiOAuth: form-encoded request bodies');
for (const header of ['X-Msh-Platform', 'X-Msh-Version', 'X-Msh-Device-Name', 'X-Msh-Device-Model', 'X-Msh-Os-Version', 'X-Msh-Device-Id']) {
  need(oauth.includes(header), `kimiOAuth: matches CLI header ${header}`);
}
need(/shell\.openExternal\([^)]*verificationUriComplete/.test(oauth), 'kimiOAuth: opens provider verification URL in system browser');
need(oauth.includes("error === 'authorization_pending'"), 'kimiOAuth: authorization_pending keeps polling');
need(oauth.includes("error === 'slow_down'"), 'kimiOAuth: slow_down increases polling interval');
need(/expiresIn|expires_in/.test(oauth) && /deadline/.test(oauth), 'kimiOAuth: local device-code expiry deadline');
need(/AbortController|cancelled/.test(oauth), 'kimiOAuth: sign-in polling is cancellable');
need(oauth.includes("'kimi-oauth.bin'"), 'kimiOAuth: Apex-owned credential filename');
need(/safeStorage\.encryptString/.test(oauth) && /safeStorage\.decryptString/.test(oauth), 'kimiOAuth: OS-encrypted token persistence');
need(/access_token/.test(oauth) && /refresh_token/.test(oauth) && /expires_at/.test(oauth), 'kimiOAuth: complete token shape is stored and refreshed');
need(
  /if \(refreshInFlight\?\.refreshToken === token\.refresh_token\) return refreshInFlight\.promise;/.test(oauth)
    && /if \(refreshInFlight\?\.promise === promise\) refreshInFlight = null;/.test(oauth),
  'kimiOAuth: refresh single-flight is keyed to the credential generation',
);
need(
  /const current = loadStoredOAuth\(\)\?\.token;\s*if \(current\?\.refresh_token !== token\.refresh_token\) return current\?\.access_token \|\| null;\s*saveToken\(refreshed\);/.test(oauth),
  'kimiOAuth: stale refresh response cannot overwrite a fresh login',
);
for (const functionName of ['getKimiAccessToken', 'forceRefreshKimiAccessToken']) {
  need(
    staleRefreshFailurePreservesCurrent(oauth, functionName),
    `kimiOAuth: ${functionName} stale refresh failure cannot reject or clear a fresh login`,
  );
  const mutant = removeStaleRefreshFailureFence(oauth, functionName);
  need(mutant !== oauth, `kimiOAuth: stale-failure mutation anchor missing (${functionName})`);
  need(
    !staleRefreshFailurePreservesCurrent(mutant, functionName),
    `kimiOAuth: stale unauthorized response mutation escaped (${functionName})`,
  );
}
need(!oauth.includes("'.kimi'") && !oauth.includes('homedir()'), 'kimiOAuth: never addresses the CLI credential directory');
need(!/console\.(?:log|info|debug)\(/.test(oauth), 'kimiOAuth: does not log flow data or secrets');

need(main.includes("ipcMain.handle('kimi:signIn'"), 'main: kimi:signIn IPC');
need(main.includes("ipcMain.handle('kimi:signOut'"), 'main: kimi:signOut IPC');
need(main.includes("ipcMain.handle('kimi:cancelSignIn'"), 'main: kimi:cancelSignIn IPC');
need(main.includes("'kimi:oauthProgress'"), 'main: redacted OAuth progress event');
need(/hasKimiOAuth\(\)[\s\S]{0,500}hasKimiAuth\(\)[\s\S]{0,500}readMoonshotApiKey\(\)/.test(main), 'main: status precedence is Apex OAuth, CLI, API key');
need(/async function getKimiRequestCredential/.test(main), 'main: Kimi credential resolver exists');
need(/async function fetchWithKimiCredentialFallback/.test(main), 'main: Kimi auth-rejection fallback exists');
need(requestPrecedenceIsOAuthCliKey(main), 'main: request precedence is Apex OAuth, usable device-bound CLI credential, API key');
need(main.includes("signInKind: 'oauth'"), 'main: phone reports Kimi OAuth sign-in kind');
need(/id: 'kimi'[\s\S]{0,500}canSignIn: true/.test(main), 'main: phone can start Kimi sign-in');
need(/provider === 'kimi'[\s\S]{0,700}startKimiOAuth\(\)[\s\S]{0,700}authUrl/.test(main), 'main: phone receives Kimi verification URL');

need(/kimi:\s*\{[\s\S]*?signIn:.*kimi:signIn/.test(preload), 'preload: exposes Kimi sign-in namespace');
need(preload.includes('kimi:oauthProgress'), 'preload: exposes Kimi OAuth progress listener');
need(/kimi:\s*\{[\s\S]*?signIn:/.test(types), 'types: Kimi OAuth bridge is typed');
need(/onProgress/.test(types), 'types: Kimi progress listener is typed');
need(/kimiUserCode/.test(settings), 'Settings: displays the Kimi verification code');
need(/cancelSignIn/.test(settings), 'Settings: lets the user cancel a waiting flow');
need(/onProgress/.test(settings), 'Settings: consumes live Kimi OAuth progress');

for (const [label, mutant] of [
  ['CLI fallback removed', main.replace('const cliCredential = getKimiCliRequestCredential();', 'const cliCredential = null;')],
  ['API key moved ahead of CLI', main.replace(
    '  const cliCredential = getKimiCliRequestCredential();',
    "  const apiKey = readMoonshotApiKey();\n  if (apiKey) return { token: apiKey, mode: 'apikey', baseUrl: MOONSHOT_API_BASE_URL, headers: {} };\n  const cliCredential = getKimiCliRequestCredential();",
  )],
  ['OAuth device headers removed', main.replace('headers: getKimiOAuthRequestHeaders(),', 'headers: {},')],
]) {
  need(mutant !== main, `main: Kimi precedence mutation anchor missing (${label})`);
  need(!requestPrecedenceIsOAuthCliKey(mutant), `main: Kimi precedence mutation escaped (${label})`);
}

if (failures.length) {
  console.error('check:kimi-oauth FAILED');
  for (const failure of failures) console.error(' - ' + failure);
  process.exit(1);
}
console.log('check:kimi-oauth OK');
