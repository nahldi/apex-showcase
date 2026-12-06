                                                                              
                                                                              
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => {
  const p = path.join(root, rel);
  if (!existsSync(p)) fail(`missing file ${rel}`);
  return readFileSync(p, 'utf8');
};
const fail = (m) => { console.error(`check-extension-install: FAIL - ${m}`); process.exit(1); };
const has = (src, re, m) => { if (!re.test(src)) fail(m); };

                                                                          
const main = read('electron/main.ts');
const streamStart = main.indexOf('async function streamExtensionPackage(');
const streamEnd = main.indexOf("ipcMain.handle('browser:installUnpackedExtension'", streamStart);
if (streamStart < 0 || streamEnd <= streamStart) fail('could not isolate streamExtensionPackage');
const streamPackage = main.slice(streamStart, streamEnd);
const popupStart = main.indexOf("ipcMain.handle('browser:openExtensionPopup'");
const popupEnd = main.indexOf("ipcMain.handle('browser:removeExtension'", popupStart);
if (popupStart < 0 || popupEnd <= popupStart) fail('could not isolate browser:openExtensionPopup');
const popupHandler = main.slice(popupStart, popupEnd);
has(main, /ipcMain\.handle\('browser:installFromWebStore'/, 'main must handle browser:installFromWebStore');
has(main, /clients2\.google\.com\/service\/update2\/crx/, 'installFromWebStore must hit the Chrome update CRX endpoint');
has(main, /\^\[a-p\]\{32\}\$/, 'installFromWebStore must validate the 32-char [a-p] extension id');
has(main, /async function streamExtensionPackage\(/, 'Store packages must use the bounded streaming downloader');
has(main, /MAX_EXTENSION_DOWNLOAD_BYTES/, 'Store package download must have a hard byte cap');
has(main, /EXTENSION_DOWNLOAD_TIMEOUT_MS/, 'Store package download must have a timeout');
has(main, /const MAX_EXTENSION_DOWNLOAD_BYTES = 64 \* 1024 \* 1024/, 'Store package byte cap must remain 64 MiB');
has(streamPackage, /response\.body\.getReader\(\)/, 'Store package download must stream instead of buffering the response');
has(streamPackage, /redirect:\s*'manual'/, 'Store redirects must be inspected before following');
has(streamPackage, /credentials:\s*'omit'/, 'Store control traffic must not attach browser credentials');
has(streamPackage, /fs\.openSync\(dest, 'wx', 0o600\)/, 'Store download must create its temp destination exclusively');
has(streamPackage, /session\.fromPartition\(BROWSER_PARTITION\)/, 'Store package fetch must share the routed browser Session');
has(main, /async function installSignedCrxExtension\(/, 'signed CRX installer must exist');
has(main, /verifyCrx\(buffer, opts\.expectedId\)/, 'signed package identity must be verified before extraction');
has(main, /canonicalExtensionInstallKey\s*\(/, 'signed package install directory must use canonical identity');
has(main, /await\s+loadExtensionWithReadiness\s*\(/, 'activation must await measured extension readiness');
has(main, /update refused:/, 'unsupported updates must preserve the prior working version');
has(main, /loadedExtensions\.set\(prior\.id, prior\)/, 'failed activation must restore the prior extension record');
has(main, /function extensionTreeDigest[\s\S]{0,2200}entriesSeen\s*>\s*5000[\s\S]{0,2200}bytesSeen\s*>\s*256 \* 1024 \* 1024/, 'developer extension hashing must stay entry and byte bounded');
has(main, /title:\s*'Install signed Chrome extension package'[\s\S]{0,300}extensions:\s*\['crx'\]/, 'normal package picker must accept signed CRX only');
if (/patchExtensionForElectron\(dest\)/.test(main)) fail('signed payload must never be patched after verification');
if (/await\s+response\.arrayBuffer\s*\(/.test(main)) fail('Store package must not use an unbounded response buffer');

                                                                                  
const preload = read('electron/preload.ts');
has(preload, /installFromWebStore:\s*\(id: string\)\s*=>\s*ipcRenderer\.invoke\('browser:installFromWebStore', id\)/, 'preload must expose browser.installFromWebStore');
has(preload, /installUnpackedExtension/, 'preload must expose a separate developer-folder flow');
has(preload, /installExtensionPackage/, 'preload must expose a separate signed-package flow');
const types = read('src/types.ts');
has(types, /installFromWebStore:\s*\(id: string\)\s*=>\s*Promise</, 'types must declare browser.installFromWebStore');
has(types, /ExtensionRuntimeState/, 'types must expose measured extension runtime state');
has(types, /unsupportedApis/, 'types must expose unsupported APIs');

                                                                                 
const modal = read('src/components/BrowserExtensionsModal.tsx');
has(modal, /async function installFromStore\(/, 'modal must have an installFromStore action');
has(modal, /\[a-p\]\{32\}/, 'modal must extract the 32-char id from the pasted link');
has(modal, /window\.api\.browser\.installFromWebStore\(/, 'modal must call installFromWebStore');
has(modal, /Install from the Chrome Web Store/, 'modal must surface the Chrome Web Store install section');
has(modal, /Load unpacked/, 'modal must keep developer folders explicit');
has(modal, /Install CRX/, 'modal must keep signed packages explicit');
for (const label of ['Ready', 'Partial', 'Unsupported', 'Starting', 'Failed']) {
  has(modal, new RegExp(`\\b${label}\\b`), `modal must show measured runtime state ${label}`);
}
if (/Load any Chrome extension/.test(modal)) fail('modal must not promise arbitrary Chrome compatibility');
if (/\.zip packages/.test(modal)) fail('modal must not claim unsigned ZIP support');
if (/>Loaded</.test(modal)) fail('modal must not equate a load call with runtime readiness');

                                                                                 
const pane = read('src/components/BrowserPane.tsx');
has(pane, /const cwsExtId = useMemo/, 'BrowserPane must detect a Chrome Web Store detail page (cwsExtId)');
has(pane, /chromewebstore/, 'BrowserPane cwsExtId matcher must key on the chromewebstore domain');
has(pane, /const addCwsExtension = useCallback/, 'BrowserPane must have an addCwsExtension handler');
has(pane, /window\.api\.browser\.installFromWebStore\(cwsExtId\)/, 'the Add-to-Apex pill must install by the detected id');
has(pane, /Add to Apex/, 'BrowserPane must render the Add to Apex pill');

                                                                                     
has(main, /function extensionActionInfo\(/, 'main must read each extension action (popup + icon) from its manifest');
has(main, /iconDataUrl/, 'extensionActionInfo must inline the icon as a data URL (renderer cant load chrome-extension:// images)');
has(main, /ipcMain\.handle\('browser:openExtensionPopup'/, 'main must handle browser:openExtensionPopup');
has(main, /chrome-extension:\/\/\$\{id\}\//, 'openExtensionPopup must load the chrome-extension popup url on the browser session');
has(main, /browser:extensions-changed/, 'install/remove must broadcast browser:extensions-changed so the toolbar refreshes');
has(popupHandler, /rec\.state !== 'ready' && rec\.state !== 'partial'/, 'extension popup must reject unactivated runtime states');
                                                                             
                                                                     
has(main, /extensionPopupPreload\.cjs/, 'the popup must load the extensionPopupPreload.cjs shim preload');
const popupShim = read('electron/extensionPopupPreload.cjs');
has(popupShim, /webFrame\.executeJavaScript\(/, 'the shim must reach the page main world via webFrame.executeJavaScript, not by disabling isolation');
has(popupShim, /PURELY ADDITIVE/, 'the shim must be additive (never stub out chrome.runtime, which Electron owns)');
has(preload, /openExtensionPopup:\s*\(id: string/, 'preload must expose browser.openExtensionPopup');
has(preload, /onExtensionsChanged:/, 'preload must expose browser.onExtensionsChanged');
has(types, /openExtensionPopup:\s*\(id: string/, 'types must declare openExtensionPopup');
has(pane, /const \[extActions, setExtActions\]/, 'BrowserPane must track extension action icons');
has(pane, /\.openExtensionPopup\(extId/, 'clicking an action icon must open the extension popup');
has(pane, /onExtensionsChanged\?\.\(load\)/, 'BrowserPane must refresh action icons on extensions-changed');

                                                   
has(pane, /const tbBtn = `h-7 w-7 flex items-center justify-center/, 'toolbar must use one uniform 28px action-button box (tbBtn) so icons align');
has(pane, /bg-border-subtle mx-0\.5 shrink-0/, 'toolbar must group controls with dividers');

                                                                                  
const mutations = [
  {
    label: 'download cap removed',
    source: main,
    mutate: (value) => value.replace('const MAX_EXTENSION_DOWNLOAD_BYTES = 64 * 1024 * 1024', 'const MAX_EXTENSION_DOWNLOAD_BYTES = Number.MAX_SAFE_INTEGER'),
    rejected: (value) => !/const MAX_EXTENSION_DOWNLOAD_BYTES = 64 \* 1024 \* 1024/.test(value),
  },
  {
    label: 'redirect auto-follow enabled',
    source: streamPackage,
    mutate: (value) => value.replace("redirect: 'manual'", "redirect: 'follow'"),
    rejected: (value) => !/redirect:\s*'manual'/.test(value),
  },
  {
    label: 'exclusive temp creation removed',
    source: streamPackage,
    mutate: (value) => value.replace("fs.openSync(dest, 'wx', 0o600)", "fs.openSync(dest, 'w', 0o600)"),
    rejected: (value) => !/fs\.openSync\(dest, 'wx', 0o600\)/.test(value),
  },
  {
    label: 'unsupported popup state admitted',
    source: popupHandler,
    mutate: (value) => value.replace("rec.state !== 'ready' && rec.state !== 'partial'", "rec.state !== 'ready' && false"),
    rejected: (value) => !/rec\.state !== 'ready' && rec\.state !== 'partial'/.test(value),
  },
  {
    label: 'truthful UI state removed',
    source: modal,
    mutate: (value) => value.replaceAll('Unsupported', 'Not ready'),
    rejected: (value) => !/\bUnsupported\b/.test(value),
  },
];

for (const mutation of mutations) {
  const changed = mutation.mutate(mutation.source);
  if (changed === mutation.source) fail(`mutation setup failed: ${mutation.label}`);
  if (!mutation.rejected(changed)) fail(`mutation survived: ${mutation.label}`);
}

console.log(`check-extension-install: OK (${mutations.length}/${mutations.length} mutations killed)`);
