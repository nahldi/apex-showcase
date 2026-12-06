#!/usr/bin/env node
                                                                               
                                                                        
                                                
                                                                              
                                                                             
                                                                                
                                                       
                                                       
                                                                            
                                                                              

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-toolbudget-'));
const budgetSource = readFileSync(join(root, 'electron', 'toolResultBudget.ts'), 'utf8');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

function spillSafetyViolations(source) {
  const out = [];
  if (!source.includes("flag: 'wx'")) out.push('exclusive spill create');
  if (!source.includes('process.pid}-${spillSequence}.txt')) out.push('collision-safe spill suffix');
  if (!source.includes('attempt < SPILL_CREATE_ATTEMPTS')) out.push('bounded spill allocation retry');
  return out;
}

async function load() {
  const outfile = join(tmp, 'mod.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'toolResultBudget.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const { budgetToolResult } = await load();

                                      
  const short = budgetToolResult('hello world', { maxChars: 12000 });
  (short.text === 'hello world' && short.truncated === false && !short.spillPath)
    ? ok('TB-01 short text passes through untouched') : fail('TB-01 short text should pass through');

                                                                       
  const N = 50000;
  const body = Array.from({ length: N / 10 }, (_, i) => `line${String(i).padStart(5, '0')}`).join('\n');
  const HEAD_MARK = 'HEAD_SENTINEL_START';
  const TAIL_MARK = 'TAIL_SENTINEL_END';
  const full = `${HEAD_MARK}\n${body}\n${TAIL_MARK}`;
  const r = budgetToolResult(full, { maxChars: 8000, toolName: 'bash', spillDir: join(tmp, 'spill') });

  r.truncated === true ? ok('TB-02a long text is truncated') : fail('TB-02a long text should truncate');
  r.text.length < full.length ? ok('TB-02b budgeted text is smaller than original') : fail('TB-02b budgeted text not smaller');
  r.text.includes(HEAD_MARK) ? ok('TB-02c HEAD preserved') : fail('TB-02c HEAD sentinel lost');
  r.text.includes(TAIL_MARK) ? ok('TB-02d TAIL preserved') : fail('TB-02d TAIL sentinel lost');
  /truncated \d+ chars/.test(r.text) ? ok('TB-02e marker present') : fail('TB-02e truncation marker missing');

                                                  
  if (r.spillPath && existsSync(r.spillPath)) {
    const back = readFileSync(r.spillPath, 'utf8');
    back === full ? ok('TB-03 spill file reads back byte-identical to the full original')
      : fail('TB-03 spill file does not match the original');
  } else {
    fail('TB-03 spill file was not written');
  }

                                                                   
                                                                               
  const m = r.text.match(/truncated (\d+) chars/);
  const markerMatch = r.text.match(/\n\n\.\.\. \[truncated[\s\S]*?\] \.\.\.\n\n/);
  if (m && markerMatch) {
    const claimed = Number(m[1]);
    const keptChars = r.text.length - markerMatch[0].length;
    (keptChars === r.originalChars - claimed)
      ? ok('TB-04 omitted-char count is accurate')
      : fail(`TB-04 omitted count off: kept=${keptChars} original=${r.originalChars} claimed=${claimed}`);
  } else { fail('TB-04 could not parse omitted count / marker'); }

                                 
  const flat = 'x'.repeat(30000);
  const r5 = budgetToolResult(flat, { maxChars: 6000, toolName: 'blob', spillDir: join(tmp, 'spill') });
  (r5.truncated && r5.text.length < flat.length && r5.text.startsWith('x') && r5.text.endsWith('x'))
    ? ok('TB-05 no-newline long text truncates safely') : fail('TB-05 no-newline case failed');

                                                                             
  const RealDate = globalThis.Date;
  const FIXED_MS = 1_784_500_000_000;
  class FixedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [FIXED_MS])); }
    static now() { return FIXED_MS; }
  }
  globalThis.Date = FixedDate;
  let sameA;
  let sameB;
  try {
    sameA = budgetToolResult('A'.repeat(5000), { maxChars: 1000, toolName: 'same-ms', spillDir: join(tmp, 'spill') });
    sameB = budgetToolResult('B'.repeat(5000), { maxChars: 1000, toolName: 'same-ms', spillDir: join(tmp, 'spill') });
  } finally {
    globalThis.Date = RealDate;
  }
  (sameA.spillPath && sameB.spillPath && sameA.spillPath !== sameB.spillPath)
    ? ok('TB-06a same-millisecond spills use distinct paths') : fail('TB-06a spill paths collided');
  (sameA.spillPath && sameB.spillPath
    && readFileSync(sameA.spillPath, 'utf8') === 'A'.repeat(5000)
    && readFileSync(sameB.spillPath, 'utf8') === 'B'.repeat(5000))
    ? ok('TB-06b both same-millisecond originals survive') : fail('TB-06b a spill was overwritten');

                                                                                  
  const baselineSafety = spillSafetyViolations(budgetSource);
  baselineSafety.length === 0 ? ok('TB-07a spill allocator safety source invariants hold')
    : fail('TB-07a source violations: ' + baselineSafety.join(', '));
  const mutations = [
    ["flag: 'wx'", "flag: 'w'", 'exclusive spill create'],
    ['process.pid}-${spillSequence}.txt', 'stamp}.txt', 'collision-safe spill suffix'],
    ['attempt < SPILL_CREATE_ATTEMPTS', 'attempt < 1', 'bounded spill allocation retry'],
  ];
  for (const [from, to, expected] of mutations) {
    if (!budgetSource.includes(from)) { fail('TB-07 mutation anchor missing: ' + expected); continue; }
    spillSafetyViolations(budgetSource.replace(from, to)).includes(expected)
      ? ok('TB-07 mutation rejected: ' + expected) : fail('TB-07 mutation survived: ' + expected);
  }

  if (failures === 0) console.log(`check-tool-result-budget: all checks passed`);
} catch (e) {
  fail('threw: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
process.exit(failures === 0 ? 0 : 1);
