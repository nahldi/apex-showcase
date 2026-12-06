                                                                                
                                                                              
                                                 
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => { console.error(`check-phone-view-headless: FAIL - ${message}`); process.exit(1); };

const phoneStart = main.indexOf('// PHONE_LAYOUT_PREVIEW_START');
const phoneEnd = main.indexOf('// PHONE_LAYOUT_PREVIEW_END', phoneStart);
if (phoneStart < 0 || phoneEnd <= phoneStart) fail('mobile layout preview production slice is missing');
const phone = main.slice(phoneStart, phoneEnd);
if (/\.debugger\b|\bCDP\b|Emulation\.|enableDeviceEmulation|disableDeviceEmulation/i.test(phone)) {
  fail('phone path must not access debugger, CDP, or native emulation');
}
if (!/function applyPhoneViewToWebContents\([\s\S]{0,180}target: PhoneViewTarget/.test(phone)) {
  fail('shared preview helper must accept an explicit visible or hidden target');
}
if (!/BrowserWindow\.fromWebContents\(wc\)/.test(phone)
  || !/owner\.getContentSize\(\)/.test(phone)
  || !/owner\.setContentSize\(PHONE_VIEW_WIDTH, PHONE_VIEW_HEIGHT\)/.test(phone)
  || !/owner\.setContentSize\(restoreWidth, restoreHeight\)/.test(phone)) {
  fail('hidden preview must use exact content-size owner lookup, apply, and restore');
}
if (!/applyPhoneViewToWebContents\(wc, !!payload\?\.on, 'visible-renderer'\)/.test(main)) {
  fail('renderer IPC must use the visible preview target');
}

const toolStart = main.indexOf("if (name === 'browser_set_phone_view')");
const toolEnd = main.indexOf("if (name === 'browser_click_at')", toolStart);
const tool = toolStart >= 0 && toolEnd > toolStart ? main.slice(toolStart, toolEnd) : '';
if (!tool) fail('browser_set_phone_view tool path is missing');
if (!/const wc = await getOrCreateSessionWebContents\(sessionId\);[\s\S]{0,300}const target = describeBrowserTarget\(wc, sessionId\);/.test(tool)) {
  fail('tool must classify the resolved session webContents');
}
if (!/applyPhoneViewToWebContents\(wc, on, 'visible-renderer'\)/.test(tool)
  || !/applyHeadlessPhoneViewToSlot\(slot, on\)/.test(tool)) {
  fail('tool must split visible renderer and hidden content-size targets');
}
if (!/trustedRawCoordinateInput: 'unproven'/.test(tool)) {
  fail('tool receipt must keep hidden trusted raw-coordinate input unproven');
}
if (!/mobileLayoutPreview\?: boolean;/.test(main)
  || !/makeHeadlessTabWindow\([\s\S]{0,180}mobileLayoutPreview = false/.test(main)
  || !/applyPhoneViewToWebContents\(wc, true, 'hidden-window'\)/.test(main)) {
  fail('new hidden tabs must inherit active preview state');
}
if (!/function applyHeadlessPhoneViewResizeToSlot\([\s\S]{0,900}?updateHiddenPhoneViewRestoreTarget\(wc, width, height\)/.test(main)
  || !/existing\.mobileLayoutResizeReceipt = applyHeadlessPhoneViewResizeToSlot\(existing, safeWidth, safeHeight\)/.test(main)
  || !/retryFailedPreviewResize = existing\.mobileLayoutPreview[\s\S]{0,120}?mobileLayoutResizeReceipt\?\.applied === false/.test(main)) {
  fail('resize while ON must update restore targets without replacing 402x874');
}

if (!/scheduleAgentTabCleanup\(parentSessionId \|\| `agent:\$\{ctx\.agentId\}`, ctx\.agentId, 120_000\)/.test(main)) {
  fail('finished-agent tabs must be reaped on a short 120s grace');
}

console.log('check-phone-view-headless: PASS');
await import('./check-background-browser-visibility.mjs');
