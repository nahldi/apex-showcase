#!/usr/bin/env node
                                                                               
                                                                               
                                           
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  main: read('electron/main.ts'),
  pkg: read('package.json'),
};

function sliceBetween(text, start, end) {
  const from = text.indexOf(start);
  const to = from >= 0 ? text.indexOf(end, from) : -1;
  return from >= 0 && to > from ? text.slice(from, to) : '';
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const confirm = sliceBetween(s.main, 'function openExternalWithConfirm(', '// Like safeOpenExternal');
  const popup = sliceBetween(s.main, 'function installBrowserPopupChain(', "app.on('web-contents-created'");
  const context = sliceBetween(s.main, "contents.on('context-menu'", '// Capture page console output');

  need(/const DANGEROUS_EXTERNAL_SCHEMES = new Set\(\['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:', 'chrome:', 'devtools:'\]\)/.test(s.main),
    'dangerous local/executable schemes must remain explicitly blocked');
  need(/SAFE_EXTERNAL_SCHEMES\.has\(scheme\)[\s\S]{0,120}shell\.openExternal\(url\)/.test(confirm),
    'vetted http/https/mailto/tel schemes must still open directly');
  need(/DANGEROUS_EXTERNAL_SCHEMES\.has\(scheme\)[\s\S]{0,420}dialog\.showMessageBox\(/.test(confirm),
    'custom schemes must pass the dangerous-scheme deny before the native confirmation');
  need(/buttons: \['Open', 'Cancel'\][\s\S]{0,260}r\.response === 0[\s\S]{0,100}shell\.openExternal\(url\)/.test(confirm),
    'custom app handoff must occur only after explicit Open confirmation');
  need(/openExternalWithConfirm\(d\.url\)/.test(popup)
    && !/safeOpenExternal\(d\.url\)/.test(popup),
    'popup window-open fallback must route custom schemes through confirmation');
  need(popup.includes("if (/^https?:\\/\\//i.test(navUrl) || navUrl.startsWith('about:')) return;")
    && popup.includes("e.preventDefault();\n      openExternalWithConfirm(navUrl);"),
    'popup navigation guard must prevent blocked child navigation and route it through confirmation while allowing about');
  need(/wc\.on\('will-navigate', guard\);/.test(popup)
    && /wc\.on\('will-redirect', guard\);/.test(popup),
    'popup navigation and redirect must share the confirmation guard');
  need(/label: 'Open link in browser', click: \(\) => openExternalWithConfirm\(params\.linkURL\)/.test(context),
    'webview Open link in browser must route custom schemes through confirmation');
  need(/label: 'Open in external browser',[\s\S]{0,100}click: \(\) => openExternalWithConfirm\(params\.linkURL \|\| contents\.getURL\(\)\)/.test(context),
    'webview Open in external browser must route custom schemes through confirmation');
  need(/ipcMain\.handle\('browser:openExternal',[\s\S]{0,100}safeOpenExternal/.test(s.main)
    && !/ipcMain\.handle\('browser:openExternal',[\s\S]{0,100}openExternalWithConfirm/.test(s.main),
    'renderer browser:openExternal IPC must remain safe-http-only');
  need(/well-formed custom app schemes reach the OS[\s\S]{0,80}only after confirmation/.test(s.main)
    && /file\/data\/javascript\/blob\/about\/chrome\/devtools[\s\S]{0,40}remain blocked/.test(s.main),
    'popup/webview comments must describe the confirmation gate and retained denylist honestly');
  need(/"check:browser-external-app-routing": "node scripts\/check-browser-external-app-routing\.mjs"/.test(s.pkg),
    'package.json must register check:browser-external-app-routing');
  return failures;
}

                                                                              
                                                                          
const safe = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const dangerous = new Set(['javascript:', 'data:', 'vbscript:', 'blob:', 'file:', 'about:', 'chrome:', 'devtools:']);
const route = (scheme, confirmed) => {
  if (safe.has(scheme)) return 'open';
  if (dangerous.has(scheme) || !/^[a-z][a-z0-9+.\-]*:$/.test(scheme)) return 'block';
  return confirmed ? 'open' : 'confirm';
};
if (route('obsidian:', false) !== 'confirm' || route('obsidian:', true) !== 'open') {
  throw new Error('reference: custom app scheme bypassed or could not pass confirmation');
}
for (const scheme of dangerous) {
  if (route(scheme, true) !== 'block') throw new Error(`reference: dangerous scheme escaped: ${scheme}`);
}
if (route('https:', false) !== 'open' || route('mailto:', false) !== 'open') {
  throw new Error('reference: vetted external scheme stopped opening directly');
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-browser-external-app-routing: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const mutants = [
  ['main', 'openExternalWithConfirm(d.url)', 'safeOpenExternal(d.url)'],
  ['main', 'openExternalWithConfirm(navUrl)', 'safeOpenExternal(navUrl)'],
  ['main', "wc.on('will-redirect', guard);", "wc.on('will-redirect-removed', guard);"],
  ['main', "if (/^https?:\\/\\//i.test(navUrl) || navUrl.startsWith('about:')) return;", "if (/^https?:\\/\\//i.test(navUrl)) return;"],
  ['main', "label: 'Open link in browser', click: () => openExternalWithConfirm(params.linkURL)", "label: 'Open link in browser', click: () => safeOpenExternal(params.linkURL)"],
  ['main', 'click: () => openExternalWithConfirm(params.linkURL || contents.getURL())', 'click: () => safeOpenExternal(params.linkURL || contents.getURL())'],
  ['main', "ipcMain.handle('browser:openExternal', (_e, url: string) => safeOpenExternal", "ipcMain.handle('browser:openExternal', (_e, url: string) => openExternalWithConfirm"],
  ['main', "'devtools:'", "'devtools-safe:'"],
  ['main', "buttons: ['Open', 'Cancel']", "buttons: ['Open']"],
  ['main', 'r.response === 0', 'true'],
  ['pkg', '"check:browser-external-app-routing"', '"check:browser-external-app-routing-removed"'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutant target missing: ${file}:${from}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error(`removal mutant survived: ${file}:${from}`);
}

console.log('browser external-app routing contract OK');
