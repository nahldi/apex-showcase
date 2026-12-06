import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const types = read('src/types.ts');
const models = read('src/lib/models.ts');
const main = read('electron/main.ts');
const kimiAuth = read('electron/kimiAuth.ts');
const kimiOAuth = read('electron/kimiOAuth.ts');
const preload = read('electron/preload.ts');
const settings = read('src/components/SettingsPage.tsx');
const workflow = read('src/components/WorkflowPanel.tsx');
const slash = read('src/lib/slashCommands.ts');
const pkg = JSON.parse(read('package.json'));
const runner = read('scripts/_run-all-guards.mjs');

let passed = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  } else {
    passed++;
  }
}

assert(/export type AIProvider\s*=\s*[^;]*'moonshot'/.test(types), 'renderer AIProvider includes moonshot');
assert(/type AIProvider\s*=\s*[^;]*'moonshot'/.test(main), 'main AIProvider includes moonshot');
assert(/PROVIDER_ORDER[^\n]*'moonshot'/.test(models), 'PROVIDER_ORDER includes moonshot');
assert(/export const MOONSHOT_MODELS\s*:\s*Model\[\]/.test(models), 'MOONSHOT_MODELS is exported');
for (const id of ['kimi-k3', 'kimi-k2.7-code', 'kimi-k2.7-code-highspeed', 'kimi-k2.6']) {
  assert(models.includes(`id: '${id}'`), `renderer catalog contains ${id}`);
  assert(main.includes(`id: '${id}'`), `main catalog contains ${id}`);
}
assert(/kimi-k3[\s\S]{0,260}contextWindow:\s*1_000_000[\s\S]{0,180}supportsVision:\s*true/.test(models), 'kimi-k3 has 1M context and vision');
assert(/kimi-k2\.6[\s\S]{0,260}supportsVision:\s*true/.test(models), 'kimi-k2.6 has vision');
assert(/\^\(kimi\|moonshot\)/.test(main) || /\^kimi-/.test(main), 'main provider inference routes kimi models');
assert(/\^kimi/.test(models), 'renderer provider inference routes kimi models');
assert(main.includes("const MOONSHOT_API_BASE_URL = 'https://api.moonshot.ai/v1'"), 'Moonshot API-key endpoint is present');
function kimiCredentialContractIssues(authSource, mainSource) {
  const issues = [];
  const resolverStart = mainSource.indexOf('async function getKimiRequestCredential(');
  const resolverEnd = mainSource.indexOf('async function fetchWithKimiCredentialFallback(', resolverStart);
  const resolver = resolverStart >= 0 && resolverEnd > resolverStart ? mainSource.slice(resolverStart, resolverEnd) : '';
  if (!/export function hasKimiAuth\(\): boolean/.test(authSource)) issues.push('Kimi CLI auth must expose redacted status');
  if (!/export function getKimiCliRequestCredential\(/.test(authSource)) issues.push('Kimi CLI auth must expose a request credential with device headers');
  if (!/kimiCredentialsDir\(\),\s*'kimi-code\.json'/.test(authSource)) issues.push('Kimi CLI auth must read only the official kimi-code.json credential');
  if (!/\.kimi', 'device_id'/.test(authSource)) issues.push('Kimi CLI auth must bind the token to the persisted device id');
  if (!/expiresAt <= nowSeconds \+ MIN_USABLE_TOKEN_SECONDS/.test(authSource)) issues.push('Kimi CLI auth must reject expired or near-expiry tokens');
  if (!/'X-Msh-Device-Id': asciiHeaderValue\(deviceId\)/.test(authSource)) issues.push('Kimi CLI auth must send the device id header');
  const oauthAt = resolver.indexOf('await getKimiAccessToken()');
  const cliAt = resolver.indexOf('getKimiCliRequestCredential()');
  const apiKeyAt = resolver.indexOf('readMoonshotApiKey()');
  if (!(oauthAt >= 0 && cliAt > oauthAt && apiKeyAt > cliAt)) issues.push('request precedence must be Apex OAuth, usable CLI credential, then API key');
  if (!/mode: 'oauth'[\s\S]*headers: getKimiOAuthRequestHeaders\(\)/.test(resolver)) issues.push('Apex OAuth requests must carry Kimi device headers');
  if (!/\.\.\.cliCredential,[\s\S]*mode: 'cli'/.test(resolver)) issues.push('CLI requests must carry the exact CLI token and headers together');
  return issues;
}
const kimiIssues = kimiCredentialContractIssues(kimiAuth, main);
assert(kimiIssues.length === 0, kimiIssues.join('; '));
for (const [label, authMutant, mainMutant] of [
  ['wrong CLI credential file', kimiAuth.replace("'kimi-code.json'", "'other.json'"), main],
  ['device header removed', kimiAuth.replace("    'X-Msh-Device-Id': asciiHeaderValue(deviceId),\n", ''), main],
  ['CLI precedence removed', kimiAuth, main.replace('const cliCredential = getKimiCliRequestCredential();', 'const cliCredential = null;')],
]) {
  assert(authMutant !== kimiAuth || mainMutant !== main, `Kimi mutation anchor missing: ${label}`);
  assert(kimiCredentialContractIssues(authMutant, mainMutant).length > 0, `Kimi mutation escaped: ${label}`);
}
assert(main.includes("const KIMI_SUBSCRIPTION_BASE_URL = 'https://api.kimi.com/coding/v1'"), 'Kimi subscription coding base is present');
assert(/fetchWithKimiCredentialFallback/.test(main) && /credential\.baseUrl/.test(main),
  'Kimi auth rejection can advance across subscription and API-key bases');
assert(main.includes("ipcMain.handle('kimi:status'") && /oauth\s*\?\s*'oauth'\s*:\s*cli\s*\?\s*'cli'/.test(main),
  'main exposes OAuth-first subscription-aware kimi:status');
assert(preload.includes("kimiStatus: () => ipcRenderer.invoke('kimi:status')"), 'preload exposes kimi:status without exposing the token');
assert(/export interface KimiAuthStatus/.test(types) && /mode:\s*'oauth' \| 'cli' \| 'apikey' \| 'none'/.test(types),
  'renderer types include every redacted Kimi auth mode');
assert(kimiOAuth.includes('safeStorage.encryptString') && kimiOAuth.includes("'kimi-oauth.bin'"),
  'Apex-owned Kimi OAuth tokens use a separate OS-encrypted store');
assert(main.includes('moonshotApiKeyFile') && main.includes("'moonshot-api-key.bin'"), 'Moonshot key has a dedicated store');
assert(main.includes('safeStorage.encryptString') && main.includes('writeMoonshotApiKey'), 'Moonshot key uses OS encryption');
assert(main.includes('moonshotApiKeySet') && main.includes("delete (data as any).moonshotApiKey"), 'settings store only a Moonshot key presence flag');
assert(main.includes('reasoning_content') && /emit\('thinking',\s*delta\.reasoning_content\)/.test(main), 'reasoning_content maps to thinking');
                                                                               
                                                                                
                                                       
assert(/if \(!endpointOverride\) reqBody\.thinking = \{ type: thinkingEnabled \? 'enabled' : 'disabled' \};/.test(main), 'Apex effort maps to Moonshot thinking toggle');
assert(main.includes("routedProvider === 'moonshot'") && main.includes('moonshotChat({'), 'universal stream route calls moonshotChat');
assert((main.match(/liveProvider === 'claude' \|\| liveProvider === 'xai' \|\| liveProvider === 'moonshot'/g) || []).length === 2, 'Moonshot shares live steer and worker-note loop registration');
assert(settings.includes('Signed in via Kimi subscription') && settings.includes('Using API key') && settings.includes('Not signed in'), 'Settings shows the real Kimi auth mode');
assert(settings.includes('email, phone, Google') && settings.includes('window.api.kimi.signIn()'),
  'Settings explains and starts the real provider-hosted Kimi sign-in flow');
assert(settings.includes('moonshotApiKeySet'), 'Settings keeps the Moonshot API-key fallback');
assert(workflow.includes("case 'moonshot'") && workflow.includes('--provider-moonshot-rgb'), 'Workflow labels Moonshot workers with the provider palette');
assert(slash.includes("if (p === 'moonshot') return urls.moonshot"), 'provider-linked slash commands route Moonshot sessions correctly');
assert(main.includes('...MOONSHOT_MODELS_MAIN') && main.includes('moonshot: 2'), 'worker catalog and provider cap include Moonshot');
assert(pkg.scripts?.['check:moonshot-provider'] === 'node scripts/check-moonshot-provider.mjs', 'package.json registers the focused guard');
assert(
  pkg.scripts?.check === 'node scripts/run-low-impact.mjs -- npm run internal:check-all'
    && pkg.scripts?.['internal:check-all'] === 'node scripts/_run-all-guards.mjs'
    && runner.includes("startsWith('check:')"),
  'low-impact aggregate check dynamically includes the Moonshot guard',
);

                                                                               
                                                                              
                                                                        
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-kimi-auth-'));
const priorTestHome = process.env.APEX_KIMI_TEST_HOME;
try {
  const bundledAuth = path.join(fixtureRoot, 'kimiAuth.mjs');
  await build({
    entryPoints: ['electron/kimiAuth.ts'],
    outfile: bundledAuth,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    plugins: [{
      name: 'kimi-test-home',
      setup(ctx) {
        ctx.onResolve({ filter: /^node:os$/ }, () => ({ path: 'node:os', namespace: 'kimi-test' }));
        ctx.onLoad({ filter: /.*/, namespace: 'kimi-test' }, () => ({
          contents: `const os = {
            homedir: () => process.env.APEX_KIMI_TEST_HOME || '',
            hostname: () => 'fixture-host',
            arch: () => 'x64',
            release: () => '10.0.22631',
            type: () => 'Windows_NT',
            version: () => 'Windows fixture'
          }; export default os;`,
          loader: 'js',
        }));
      },
    }],
  });

  process.env.APEX_KIMI_TEST_HOME = fixtureRoot;
  const auth = await import(`${pathToFileURL(bundledAuth).href}?v=${Date.now()}`);
  assert(auth.getKimiCliRequestCredential() === null && auth.hasKimiAuth() === false,
    'missing exact Kimi credential files are a harmless signed-out state');

  const credentialsDir = path.join(fixtureRoot, '.kimi', 'credentials');
  fs.mkdirSync(credentialsDir, { recursive: true });
  const credentialFile = path.join(credentialsDir, 'kimi-code.json');
  const deviceFile = path.join(fixtureRoot, '.kimi', 'device_id');
  fs.writeFileSync(deviceFile, 'fixture-device\n', 'utf8');
  fs.writeFileSync(credentialFile, JSON.stringify({
    access_token: 'fixture-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }), 'utf8');

  const selected = auth.getKimiCliRequestCredential();
  assert(selected?.token === 'fixture-token', 'the exact fresh kimi-code credential is selected');
  assert(selected?.headers?.['X-Msh-Device-Id'] === 'fixture-device',
    'the selected CLI request is bound to the persisted device id');
  assert(auth.forceRefreshKimiToken() === 'fixture-token',
    'the compatibility refresh seam re-reads the CLI-owned credential');

  fs.writeFileSync(credentialFile, JSON.stringify({
    access_token: 'expired-token',
    expires_at: Math.floor(Date.now() / 1000) + 10,
  }), 'utf8');
  assert(auth.getKimiCliRequestCredential() === null, 'expired/near-expiry CLI tokens are rejected');

  fs.writeFileSync(credentialFile, JSON.stringify({
    access_token: 'fresh-again',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }), 'utf8');
  fs.rmSync(deviceFile);
  assert(auth.getKimiCliRequestCredential() === null, 'a token without its device id is rejected');
} catch (error) {
  assert(false, `Kimi credential runtime probe failed: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (priorTestHome === undefined) delete process.env.APEX_KIMI_TEST_HOME;
  else process.env.APEX_KIMI_TEST_HOME = priorTestHome;
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

if (!process.exitCode) console.log(`moonshot provider guard: ${passed} assertions passed`);
