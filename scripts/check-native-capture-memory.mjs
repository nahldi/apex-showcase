#!/usr/bin/env node
import fs from 'node:fs';

const file = new URL('../electron/main.ts', import.meta.url);
const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function watchSlice(text) {
  const start = text.indexOf("if (name === 'watch_screen')");
  const end = text.indexOf("if (name === 'ocr_read')", start);
  return start >= 0 && end > start ? text.slice(start, end) : '';
}

function violations(text) {
  const body = watchSlice(text);
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(!!body, 'watch_screen implementation is missing');
  need(/const raw: Buffer\[\] = \[\]/.test(body), 'candidate frames must be compressed Buffers');
  need(!/const raw: Electron\.NativeImage\[\]/.test(body), 'full-resolution NativeImages must not be retained');
  const cap = Number(/const MAX_BUFFER = Math\.min\((\d+)/.exec(body)?.[1] || 0);
  need(cap > 0 && cap <= 240, 'candidate frame buffer must stay at or below 240');
  need(/minCandidateIntervalMs = Math\.max\(33,/.test(body), 'paint callbacks must be throttled to at most about 30fps');
  need(/capturedAt - lastCandidateAt < minCandidateIntervalMs/.test(body), 'callback must enforce the throttle');
  need(/const jpeg = bounded\.toJPEG\([\s\S]{0,220}?raw\.push\(jpeg\)/.test(body), 'each candidate must be compressed before retention');
  need(/tiny\.push\(bounded\.resize/.test(body), 'motion scoring must retain only a tiny bitmap');
  need(/clearTimeout\(timer\)[\s\S]{0,400}?endFrameSubscription/.test(body), 'every exit must release timer and frame subscription');
  need(/const jpeg = raw\[idx\][\s\S]{0,160}?jpeg\.toString\('base64'\)/.test(body), 'selected frames must reuse compressed bytes');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['native images retained', 'const raw: Buffer[] = [];', 'const raw: Electron.NativeImage[] = [];'],
  ['buffer cap regressed', 'Math.min(240,', 'Math.min(1200,'],
  ['capture throttle removed', 'if (capturedAt - lastCandidateAt < minCandidateIntervalMs) return;', 'if (false) return;'],
  ['compression bypassed', 'raw.push(jpeg);', 'raw.push(image as any);'],
  ['subscription cleanup removed', "browserWc.endFrameSubscription();", "void browserWc;"],
];
for (const [label, from, to] of mutants) {
  if (!source.includes(from)) failures.push('mutation setup failed: ' + label);
  else if (violations(source.replace(from, to)).length === 0) failures.push('mutation survived: ' + label);
}

if (failures.length) {
  console.error('native capture memory guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`native capture memory guard passed (compressed/throttled <=240 candidates; ${mutants.length}/${mutants.length} mutations killed)`);
