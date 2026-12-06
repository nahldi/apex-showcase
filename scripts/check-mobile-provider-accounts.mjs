                                                                                
                                                                                  
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(
  pkg.scripts?.['check:mobile-provider-accounts'] === 'node scripts/check-mobile-provider-accounts.mjs',
  'package: check:mobile-provider-accounts is registered',
);

need(/export interface PortalHooks\s*\{/.test(portal), 'mobilePortal: PortalHooks interface exists');
for (const hook of ['listProviders', 'providerSignIn', 'providerApiKey', 'providerSwitch', 'providerSignOut']) {
  need(new RegExp(`\\b${hook}\\?\\s*:`).test(portal), `mobilePortal: ${hook} optional hook exists`);
}

for (const frame of ['providers.list', 'provider.signin', 'provider.apikey', 'provider.switch', 'provider.signout']) {
  need(portal.includes(`case '${frame}':`), `mobilePortal: inbound ${frame} frame is handled`);
}
need(portal.includes("t: 'providers.state'"), 'mobilePortal: outbound providers.state frame exists');
need(portal.includes("'provider.signin.result'"), 'mobilePortal: outbound provider.signin.result frame exists');
need(/pushProvidersState\(\)/.test(portal), 'mobilePortal: provider snapshot broadcaster exists');

for (const legacy of ["case 'accounts.list':", "case 'account.switch':", "'accounts.state'", "'account.switch.result'"]) {
  need(portal.includes(legacy), `mobilePortal: legacy Claude frame remains (${legacy})`);
}

for (const hook of ['listProviders', 'providerSignIn', 'providerApiKey', 'providerSwitch', 'providerSignOut']) {
  need(new RegExp(`\\b${hook}\\s*:`).test(main), `main: buildMobilePortalDeps supplies ${hook}`);
}
need(/xaiApiKeyFile/.test(main) && /safeStorage\.encryptString\(normalized\)/.test(main),
  'main: xAI API key has an OS-encrypted store');
need(/readXaiApiKey\(\)/.test(main), 'main: the real xAI path can consume the encrypted key');
need(/pushProvidersState\(\)/.test(main), 'main: desktop auth changes can broadcast provider state');
need(/notifyProviderCredentialChanged[\s\S]*?broadcastCab\('cab:auth-changed'/.test(main),
  'main: phone API-key changes invalidate the open desktop account surface');
need(/fetchWithXaiCredentialFallback[\s\S]*?readXaiApiKey\(\)/.test(main),
  'main: xAI requests fall back to the encrypted API key, not status-only auth');
need(/provider\.signin\.result[\s\S]*?sanitizeAppErrorMessage/.test(portal),
  'mobilePortal: provider result errors are redacted before crossing the relay');

if (failures.length) {
  console.error('check:mobile-provider-accounts FAILED');
  for (const failure of failures) console.error(' - ' + failure);
  process.exit(1);
}
console.log('check:mobile-provider-accounts OK');
