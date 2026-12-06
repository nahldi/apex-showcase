#!/usr/bin/env node
                                                                             
                                                                            
                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const stealth = read('electron/browserStealthPreload.cjs');
const pane = read('src/components/BrowserPane.tsx');
const frame = read('src/components/browser/PhoneFrame.tsx');

let checks = 0;
let fails = 0;
const expect = (condition, message) => {
  checks += 1;
  if (!condition) {
    fails += 1;
    console.error(`FAIL: ${message}`);
  }
};

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return start >= 0 && end > start ? source.slice(start, end + endMarker.length) : '';
}

function exactGuestSurfaceContract(frameSource) {
  const ast = ts.createSourceFile('PhoneFrame.tsx', frameSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let guest = null;
  const hasAttribute = (opening, name) => opening.attributes.properties.some((attr) => (
    ts.isJsxAttribute(attr) && attr.name.getText(ast) === name
  ));
  const visit = (node) => {
    if (ts.isJsxElement(node) && hasAttribute(node.openingElement, 'data-phone-guest-surface')) guest = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  if (!guest || !ts.isJsxElement(guest.parent)) return false;
  const chrome = guest.parent;
  if (!hasAttribute(chrome.openingElement, 'data-phone-frame-chrome')) return false;
  const chromeOpening = chrome.openingElement.getText(ast);
  const guestOpening = guest.openingElement.getText(ast);
  return /\bborder\b/.test(chromeOpening)
    && !/\bborder(?:\b|-)|\bp[trblxy]?-[^\s'"}]+/.test(guestOpening)
    && guestOpening.includes('width: PHONE_PREVIEW_WIDTH')
    && guestOpening.includes('height: PHONE_PREVIEW_HEIGHT')
    && guestOpening.includes('data-preview-content-width={PHONE_PREVIEW_WIDTH}')
    && guestOpening.includes('data-preview-content-height={PHONE_PREVIEW_HEIGHT}');
}

function phonePathProblems(mainSource, paneSource, frameSource, preloadSource, stealthSource) {
  const problems = [];
  const region = between(mainSource, '// PHONE_LAYOUT_PREVIEW_START', '// PHONE_LAYOUT_PREVIEW_END');
  if (!region) problems.push('phone production slice markers missing');
  const forbidden = /\.debugger\b|\bCDP\b|Emulation\.|enableDeviceEmulation|disableDeviceEmulation/i;
  if (forbidden.test(region)) problems.push('phone production slice reaches debugger, CDP, or native emulation');
  if (!region.includes('BrowserWindow.fromWebContents(wc)')) problems.push('hidden owner lookup missing');
  if (!region.includes('owner.getContentSize()')) problems.push('exact hidden content-size snapshot missing');
  if (!region.includes('owner.setContentSize(PHONE_VIEW_WIDTH, PHONE_VIEW_HEIGHT)')) problems.push('402x874 hidden content-size apply missing');
  if (!region.includes('owner.setContentSize(restoreWidth, restoreHeight)')) problems.push('exact hidden content-size restore pair missing');
  if (!region.includes('phoneViewLayoutStates')) problems.push('synchronous per-webContents layout state missing');
  if (!region.includes("mode: 'mobile-layout-preview'")) problems.push('typed mobile-layout-preview receipt missing');
  if (!region.includes("input: 'mouse'")) problems.push('truthful mouse-input receipt missing');
  if (!region.includes('touchEmulation: false') || !region.includes('deviceScaleFactorEmulation: false')) {
    problems.push('truthful touch and device-DPR losses missing');
  }
  if (!mainSource.includes('mobileLayoutPreview?: boolean;')) problems.push('headless slot inheritance flag missing');
  if (!mainSource.includes('updateHiddenPhoneViewRestoreTarget')) problems.push('headless resize restore-target update missing');
  if (!mainSource.includes('applyPhoneViewToWebContents(wc, true, \'hidden-window\')')) {
    problems.push('new hidden tabs do not inherit preview');
  }
  if ((paneSource.match(/<PhoneFrame\b/g) || []).length !== 1) problems.push('renderer does not own one stable PhoneFrame subtree');
  if (!paneSource.includes('<PhoneFrame active={phoneView}>')) problems.push('stable PhoneFrame active prop missing');
  if (/if\s*\(phoneView[^)]*\)[\s\S]{0,500}<PhoneFrame/.test(paneSource)) problems.push('visible preview conditionally reparents PhoneFrame');
  if (/\{\s*phoneView\s*&&\s*<PhoneFrame/.test(paneSource)) problems.push('visible preview conditionally reparents PhoneFrame');
  if (paneSource.includes('prevPhoneViewRef') || /phone.?view toggle[\s\S]{0,300}mountedSrcByUidRef\.current\.clear/i.test(paneSource)) {
    problems.push('mountedSrc remount workaround remains');
  }
  if (!frameSource.includes('active: boolean;') || !frameSource.includes('data-mobile-layout-preview')) {
    problems.push('PhoneFrame stable active/inactive surface contract missing');
  }
  if (!exactGuestSurfaceContract(frameSource)) {
    problems.push('guest content surface is not a borderless exact 402x874 box inside separate frame chrome');
  }
  const ownedCopy = `${mainSource.slice(mainSource.indexOf("name: 'browser_set_phone_view'"), mainSource.indexOf("name: 'browser_set_phone_view'") + 1600)}\n${preloadSource.slice(preloadSource.indexOf('setPhoneView:'), preloadSource.indexOf('setPhoneView:') + 500)}\n${paneSource.slice(paneSource.indexOf('const [phoneView'), paneSource.indexOf('const [phoneView') + 1200)}\n${frameSource}`;
  if (/iPhone|iOS|Safari|pixel-accurate|@3x|real phone|real-phone/i.test(ownedCopy)) {
    problems.push('owned phone copy makes device-emulation fidelity claims');
  }
  if (!/mobile layout preview/i.test(ownedCopy) || !ownedCopy.includes('402x874')) problems.push('owned phone copy omits mobile layout preview and 402x874');
  if (!/mouse input/i.test(ownedCopy) || !/host DPR/i.test(ownedCopy) || !/no touch/i.test(ownedCopy)) {
    problems.push('owned phone copy omits mouse, host-DPR, or no-touch disclosure');
  }
  if (!stealthSource.includes('mobileIdentityFromEffectiveUA(navigator.userAgent)')) {
    problems.push('UAData is not derived from effective JavaScript UA');
  }
  if (/defineGetter\([^\n]*maxTouchPoints/.test(stealthSource)) problems.push('stealth preload fakes maxTouchPoints');
  if (!mainSource.includes("const effUA = uaMode === 'mobile' ? mobileChromeUA()")) problems.push('mobile request UA precedence missing');
  if (!mainSource.includes("setHeader(h, 'Sec-CH-UA-Mobile', mobileUA ? '?1' : '?0')")
    || !mainSource.includes("setHeader(h, 'Sec-CH-UA-Platform', mobileUA ? '\"Android\"' : '\"Windows\"')")) {
    problems.push('mobile request client hints disagree with UA');
  }
  return problems;
}

const problems = phonePathProblems(main, pane, frame, preload, stealth);
expect(problems.length === 0, `ADR 0040 phone-path contract is complete${problems.length ? `: ${problems.join('; ')}` : ''}`);
expect(/\.debugger\b/.test(main), 'ordinary non-phone debugger consumers remain available');

                                                                          
                                           
const baseRegion = between(main, '// PHONE_LAYOUT_PREVIEW_START', '// PHONE_LAYOUT_PREVIEW_END');
const phoneDebuggerMutant = main.replace(baseRegion, baseRegion.replace(
  '// PHONE_LAYOUT_PREVIEW_END',
  'void wc.debugger;\n// PHONE_LAYOUT_PREVIEW_END',
));
expect(phonePathProblems(phoneDebuggerMutant, pane, frame, preload, stealth).some((p) => p.includes('debugger')),
  'mutation tooth rejects phone debugger access');
const remountMutant = pane.replace('<PhoneFrame active={phoneView}>', '{phoneView && <PhoneFrame active={phoneView}>');
expect(phonePathProblems(main, remountMutant, frame, preload, stealth).some((p) => p.includes('PhoneFrame')),
  'mutation tooth rejects visible conditional remount');
const borderedGuestMutant = frame.replace('data-phone-guest-surface', 'className="border border-border" data-phone-guest-surface');
expect(borderedGuestMutant !== frame
  && phonePathProblems(main, pane, borderedGuestMutant, preload, stealth).some((p) => p.includes('guest content surface')),
  'mutation tooth rejects border or padding on exact guest surface');
const desktopHeaderMutant = main.replace("const effUA = uaMode === 'mobile' ? mobileChromeUA()", "const effUA = ua");
expect(phonePathProblems(desktopHeaderMutant, pane, frame, preload, stealth).some((p) => p.includes('request UA precedence')),
  'mutation tooth rejects desktop header UA precedence');
const wrongRestoreMutant = main.replace('owner.setContentSize(restoreWidth, restoreHeight)', 'owner.setContentSize(restoreWidth, restoreWidth)');
expect(phonePathProblems(wrongRestoreMutant, pane, frame, preload, stealth).some((p) => p.includes('restore pair')),
  'mutation tooth rejects wrong hidden restore pair');
const falseFidelityMutant = `${frame}\n// real-phone touch emulation with device DPR`;
expect(phonePathProblems(main, pane, falseFidelityMutant, preload, stealth).some((p) => p.includes('fidelity claims')),
  'mutation tooth rejects false touch and DPR claims');

if (fails) {
  console.error(`check:phone-view-emulation-guard FAILED (${fails} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:phone-view-emulation-guard passed (${checks} checks; phone path CDP-free)`);
