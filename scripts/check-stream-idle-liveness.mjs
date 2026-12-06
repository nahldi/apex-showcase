                                                                                  
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

const fail = (message) => {
  console.error(`check-stream-idle-liveness: FAIL - ${message}`);
  process.exit(1);
};

if (!/let lastAnyByteAt\s*=\s*Date\.now\(\);/.test(main)) {
  fail('lastAnyByteAt must be declared at stream start');
}
if (!/decoder\.decode\(value,\s*\{\s*stream:\s*true\s*\}\);\r?\n\s*lastAnyByteAt\s*=\s*Date\.now\(\);/.test(main)) {
  fail('every yielded SSE byte chunk must bump lastAnyByteAt immediately after decoder.decode');
}

const deadMatch = main.match(/const DEAD_MS\s*=\s*getActingAgent\(\)\s*\?\s*(180_000)\s*:\s*(120_000)\s*;/);
if (!deadMatch) {
  fail('DEAD_MS must be worker 180000ms / interactive 120000ms');
}
const stallMatch = main.match(/const CONTENT_STALL_MS\s*=\s*getActingAgent\(\)\s*\?\s*(900_000)\s*:\s*(420_000)\s*;/);
if (!stallMatch) {
  fail('CONTENT_STALL_MS must be worker 900000ms / interactive 420000ms');
}
const toNumber = (value) => Number(value.replaceAll('_', ''));
if (toNumber(deadMatch[1]) >= toNumber(stallMatch[1]) || toNumber(deadMatch[2]) >= toNumber(stallMatch[2])) {
  fail('DEAD_MS must be shorter than CONTENT_STALL_MS for workers and interactive turns');
}

const intervalStart = main.indexOf('const streamIdlePromise = new Promise');
const intervalEnd = main.indexOf('}, 5_000);', intervalStart);
if (intervalStart < 0 || intervalEnd < 0) {
  fail('stream idle interval block is missing');
}
const interval = main.slice(intervalStart, intervalEnd + '}, 5_000);'.length);
if (!/const deadSilent\s*=\s*Date\.now\(\)\s*-\s*lastAnyByteAt\s*;/.test(interval)) {
  fail('idle interval must compute deadSilent from lastAnyByteAt');
}
if (!/const contentSilent\s*=\s*Date\.now\(\)\s*-\s*lastStreamActivityAt\s*;/.test(interval)) {
  fail('idle interval must compute contentSilent from lastStreamActivityAt');
}
if (!/deadSilent\s*>\s*DEAD_MS\s*\|\|\s*contentSilent\s*>\s*CONTENT_STALL_MS/.test(interval)) {
  fail('idle interval trip must check both transport death and content stall');
}
if (!/if \(ev\.type !== 'ping'\) lastStreamActivityAt = Date\.now\(\);/.test(main)) {
  fail('lastStreamActivityAt must remain gated by ev.type !== ping');
}

console.log('check-stream-idle-liveness: OK');
