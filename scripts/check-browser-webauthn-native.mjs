                              
  
                                                                                
                                                                               
                                                                         
                                                                          
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');

const current = {
  preload: read('electron/browserStealthPreload.cjs'),
  main: read('electron/main.ts'),
  diag: read('scripts/diag-webauthn.mjs'),
  packageJson: read('package.json'),
};

const forbiddenPreloadTokens = [
  'WebAuthn / passkey OS-popup suppression',
  'isUserVerifyingPlatformAuthenticatorAvailable',
  'isConditionalMediationAvailable',
  'getClientCapabilities',
  'CredentialsContainer',
  'NotAllowedError',
  'options.publicKey',
];

function failuresOf(source) {
  const failures = [];
  const fail = (message) => failures.push(message);

  for (const token of forbiddenPreloadTokens) {
    if (source.preload.includes(token)) fail(`browser preload must not contain WebAuthn suppression token: ${token}`);
  }

  if (!source.preload.includes("const { contextBridge, webFrame } = require('electron');")) {
    fail('the real browser preload entrypoint must remain intact');
  }
  if (!source.preload.includes('contextBridge.executeInMainWorld')) {
    fail('the real browser preload must still inject its existing main-world stealth source');
  }
  if (!source.preload.includes("const SHADOW = '__cab_discord_token'")) {
    fail('Discord session preservation must remain in the registered browser preload');
  }
  if (!source.preload.includes('navigator.permissions.query = markNative')) {
    fail('existing permissions normalization must remain in the browser preload');
  }

  if (!/const sess = session\.fromPartition\(BROWSER_PARTITION\);/.test(source.main)) {
    fail('hardenBrowserSession must retain the persistent browser partition');
  }
  if (!/path\.join\(__dirname, 'browserStealthPreload\.cjs'\)/.test(source.main)) {
    fail('hardenBrowserSession must resolve browserStealthPreload.cjs');
  }
  if (!/registerPreloadScript\(\{ type: 'frame', id: 'cab-browser-stealth', filePath: stealthPreloadPath \}\)/.test(source.main)) {
    fail('the frame-scoped cab-browser-stealth registration must remain intact');
  }
  if (!/current\.includes\(stealthPreloadPath\)\) sess\.setPreloads\(\[\.\.\.current, stealthPreloadPath\]\)/.test(source.main)) {
    fail('the legacy setPreloads fallback must retain the real browser preload');
  }
  if (!/try \{ hardenBrowserSession\(\); \} catch/.test(source.main)) {
    fail('app startup must still call hardenBrowserSession');
  }

  if (/navigator\.credentials\.(?:get|create)\s*\(/.test(source.diag)) {
    fail('diag-webauthn must never invoke a live credential ceremony');
  }
  if (!source.diag.includes('ceremonyInvoked: false')) {
    fail('diag-webauthn must report its no-ceremony contract');
  }
  if (!source.diag.includes('changedMethods') || !source.diag.includes('fingerprints')) {
    fail('diag-webauthn must compare control and preloaded WebAuthn method fingerprints');
  }

  let pkg;
  try {
    pkg = JSON.parse(source.packageJson);
  } catch (error) {
    fail(`package.json must parse: ${error.message}`);
  }
  if (pkg?.scripts?.['check:browser-webauthn-native'] !== 'node scripts/check-browser-webauthn-native.mjs') {
    fail('package.json must register check:browser-webauthn-native');
  }

  return failures;
}

function mutate(name, base, patch) {
  const changed = patch(base);
  if (changed === base) {
    console.error(`FAIL: mutant setup did not change source: ${name}`);
    process.exitCode = 1;
  }
  return changed;
}

function expectKilled(name, source) {
  const failures = failuresOf(source);
  if (failures.length === 0) {
    console.error(`FAIL: mutant survived: ${name}`);
    process.exitCode = 1;
  }
}

const liveFailures = failuresOf(current);
for (const failure of liveFailures) {
  console.error(`FAIL: ${failure}`);
  process.exitCode = 1;
}

const suppressionMutants = [
  ['UVPAA false override', "PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);"],
  ['conditional false override', "PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);"],
  ['capabilities false override', "PublicKeyCredential.getClientCapabilities = () => Promise.resolve({ conditionalGet: false });"],
  ['publicKey get interception', "CredentialsContainer.prototype.get = function (options) { if (options.publicKey) throw new DOMException('', 'NotAllowedError'); };"],
  ['publicKey create interception', "CredentialsContainer.prototype.create = function (options) { if (options.publicKey) throw new DOMException('', 'NotAllowedError'); };"],
];
for (const [name, injected] of suppressionMutants) {
  expectKilled(name, { ...current, preload: current.preload + '\n' + injected + '\n' });
}

expectKilled('registered preload id removed', {
  ...current,
  main: mutate(
    'registered preload id removed',
    current.main,
    (source) => source.replace("id: 'cab-browser-stealth'", "id: 'cab-browser-stealth-disabled'"),
  ),
});
expectKilled('registered preload path changed', {
  ...current,
  main: mutate(
    'registered preload path changed',
    current.main,
    (source) => source.replace("'browserStealthPreload.cjs'", "'browserStealthPreload.disabled.cjs'"),
  ),
});
expectKilled('setPreloads fallback removed', {
  ...current,
  main: mutate(
    'setPreloads fallback removed',
    current.main,
    (source) => source.replace('sess.setPreloads([...current, stealthPreloadPath])', 'sess.setPreloads(current)'),
  ),
});
expectKilled('boot registration removed', {
  ...current,
  main: mutate(
    'boot registration removed',
    current.main,
    (source) => source.replace('try { hardenBrowserSession(); } catch', 'try { /* hardening disabled */ } catch'),
  ),
});
expectKilled('diagnostic ceremony added', {
  ...current,
  diag: current.diag + '\nvoid navigator.credentials.get({ publicKey: {} });\n',
});
expectKilled('package script removed', {
  ...current,
  packageJson: mutate(
    'package script removed',
    current.packageJson,
    (source) => source.replace('    "check:browser-webauthn-native": "node scripts/check-browser-webauthn-native.mjs",\n', ''),
  ),
});

if (process.exitCode) process.exit(process.exitCode);
console.log(`browser WebAuthn native contract OK (${suppressionMutants.length + 6} mutants killed)`);
