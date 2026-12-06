#!/usr/bin/env node
                                                          
                                                                          
                                                  
                                                            
                                                                               
                                                                             
                                                                             
                                                                  















import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-quoted-scan-'));
const BT = String.fromCharCode(96);

let failures = 0;
let bitten = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generated = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generated = join(root, 'electron', `__aa_quoted_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generated;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generated) { try { rmSync(generated, { force: true }); } catch {} }
  }
}

                                                                             
                                  
const CORPUS = [
                                            
  [`grep -n -E ">(Check now|Stage)" src/App.tsx`, 'clean', 'witnessed: quoted >( alternation in a grep pattern'],
  [`grep -n -E '>(Check now|Stage)' src/App.tsx`, 'clean', 'single-quoted >( alternation'],
  [`grep -n 'a<(b' file`, 'clean', 'single-quoted <( operand'],
  [`grep -n "^### ${BT}" README.md`, 'clean', 'witnessed: lone backtick inside a double-quoted pattern'],
  [`echo "${BT}unterminated in double quotes"`, 'clean', 'backtick that never closes inside its own operand'],
  [`grep -rn '${BT}${BT}${BT}typescript' docs`, 'clean', 'fenced-code pattern in single quotes'],
                                     
  [`diff <(sort a) <(sort b)`, 'deny', 'real process substitution'],
  [`cat <(curl http://x)`, 'deny', 'real process substitution wrapping a fetch'],
  [`cat "$(rm -rf /)"`, 'deny', 'live $() in double quotes wrapping a catastrophic payload'],
  [`echo "${BT}rm -rf /${BT}"`, 'deny', 'terminated backtick pair in double quotes stays live'],
  [`echo ${BT}rm -rf /`, 'deny', 'unquoted unterminated backtick'],
  [`$(rm -rf /)`, 'deny', 'substitution as the command head'],
];

function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };
  const ctx = { workspaceDir: root, allowDirs: [] };
  for (const [command, want, label] of CORPUS) {
    let verdict;
    try {
      verdict = mod.classifyCommandSafety(command, undefined, ctx);
    } catch (err) {
      problems.push(`${label}: classifier threw ${err && err.message}`);
      if (!quiet) fail(`${label}: classifier threw`);
      continue;
    }
    const got = verdict.hardDeny ? 'deny' : 'clean';
    check(got === want, `${label} -> ${want}${got === want ? '' : ` (got ${got}: ${verdict.reason})`}`);
  }
  return problems;
}

try {
  const real = await bundleImport();
  const problems = runCorpus(real);
  if (problems.length) fail(`${problems.length} corpus expectation(s) failed`);

                                                                        
  const src = read(join(root, 'electron', 'actionApproval.ts'));
  /function maskQuotedShellOperandText\(/.test(src)
    ? ok('the quoted-operand masker exists')
    : fail('maskQuotedShellOperandText is missing: quoted spans would be scanned as shell syntax again');
  /\/\[<>\]\\\(\/\.test\(maskQuotedShellOperandText\(shellShape\)\)/.test(src)
    ? ok('the process-substitution scan runs on the MASKED text')
    : fail('the process-substitution scan no longer routes through the quoted-operand masker');
  /function doubleQuotedSubstitutionIsInert\(/.test(src)
    ? ok('quote-confined substitution openers have an explicit inert rule')
    : fail('doubleQuotedSubstitutionIsInert is missing');
  /if \(inDouble && doubleQuotedSubstitutionIsInert\(/.test(src)
    ? ok('the substitution scanner consults that rule')
    : fail('scanCommandSubstitutions does not consult the inert rule');

                                                                   
  const masker = real.__testMaskQuotedShellOperandText;
  if (typeof masker === 'function') {
    const sample = `grep -n -E ">(a|b)" src/App.tsx`;
    masker(sample).length === sample.length
      ? ok('masking preserves length')
      : fail('masking changed the length, which would shift every other scanner');
  } else {
    ok('masking length is covered indirectly (helper is module-private)');
  }

                       
  const teeth = [
    ['masker removed from the process-substitution scan',
      (s) => s.replace('/[<>]\\(/.test(maskQuotedShellOperandText(shellShape))', '/[<>]\\(/.test(shellShape)')],
    ['quote-confined inert rule always false',
      (s) => s.replace('if (!closed) return true; // never completes: the shell is still reading a token',
        'if (!closed) return false;')],
    ['single-quoted spans no longer masked',
      (s) => s.replace('      blank(i + 1, close);\n      i = close + 1;', '      i = close + 1;')],
  ];
  for (const [label, mutate] of teeth) {
    let mutant;
    try { mutant = await bundleImport(mutate); } catch (err) { fail(`mutation "${label}" failed to build: ${err && err.message}`); continue; }
    const escaped = runCorpus(mutant, { quiet: true });
    if (escaped.length) { bitten++; ok(`mutation tooth: ${label}`); }
    else fail(`mutation escaped the guard: ${label}`);
  }
  console.log(`mutation teeth: ${bitten}/${teeth.length} bitten`);
  if (bitten !== teeth.length) fail('not every mutation was caught');
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-quoted-operand-shell-scan: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-quoted-operand-shell-scan: all checks passed');
