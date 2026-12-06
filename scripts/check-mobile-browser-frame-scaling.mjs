import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-mobile-browser-frame-scaling: FAIL - ${msg}`); process.exit(1); };

const main = read('electron/main.ts');
const portal = read('electron/mobilePortal.ts');
const app = read('mobile-portal/web/app.js');

if (!/export interface BrowserFrame[\s\S]*sourceWidth: number;[\s\S]*sourceHeight: number;/.test(portal)) {
  fail('mobilePortal BrowserFrame must carry source viewport dimensions');
}
if (!/subscribeBrowser: \(sessionId: string, onFrame: \(frame: BrowserFrame\)/.test(portal)) {
  fail('PortalDeps.subscribeBrowser must pass a BrowserFrame object, not only dataUrl');
}
if (!/this\.send\(\{ v: 1, t: 'browser\.frame', sessionId, \.\.\.frame \}\)/.test(portal)) {
  fail('browser.frame relay must forward frame metadata to the phone');
}
if (!/sourceWidth: source\.width/.test(main) || !/sourceHeight: source\.height/.test(main)) {
  fail('desktop live-frame encoder must include original source dimensions');
}
if (!/source\.width > 720/.test(main) || /sz\.width > 720/.test(main)) {
  fail('live-frame downscale must use source width before reading encoded size');
}
if (!/browserFrameMeta: null/.test(app) || !/sourceWidth: Number\(f\.sourceWidth/.test(app)) {
  fail('mobile app must store source frame dimensions from browser.frame');
}
if (!/const sourceW = frame\.sourceWidth \|\| encodedW/.test(app) || !/imgX \* \(sourceW \/ encodedW\)/.test(app)) {
  fail('mobile click sender must scale encoded image coordinates back to source viewport coordinates');
}

console.log('check-mobile-browser-frame-scaling: OK');
