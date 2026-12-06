import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-mobile-history-attachments: FAIL - ${msg}`); process.exit(1); };

const app = read('src/App.tsx');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');

if (!/function attachmentToPortalHistory\(a: Attachment\)/.test(app)) {
  fail('App must serialize desktop attachments into phone history attachment shapes');
}
if (!/data:\$\{mime\};base64,\$\{a\.data\}/.test(app)) {
  fail('image attachments must serialize base64 data into data URLs for the phone');
}
if (!/a\.videoFrames\?\.\[0\]/.test(app) || !/data:\$\{frame\.media_type/.test(app)) {
  fail('video attachments with extracted frames must expose a preview data URL in phone history');
}
if (/filter\(\(a: any\) => a && a\.dataUrl\)/.test(app)) {
  fail('phone history must not filter out normal desktop Attachment objects by requiring dataUrl');
}
if (!/attachments\?: Array<\{ name: string; mime\?: string; type\?: string; dataUrl\?: string \}>/.test(portal)) {
  fail('mobilePortal HistoryMsg type must include serialized attachments');
}
if (!/const mediaKind = \(blk: any\)/.test(main) || !/blk\.type === 'document'/.test(main)) {
  fail('outbound media pruning must recognize document blocks as well as images');
}
if (!/older document pruned to save context/.test(main)) {
  fail('document pruning must use an honest PDF/document placeholder');
}

console.log('check-mobile-history-attachments: OK');
