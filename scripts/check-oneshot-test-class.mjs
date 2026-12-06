#!/usr/bin/env node
                                              
                                                                                   
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-oneshot-'));

let failures = 0;
let bitten = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

                                                                               
                 
const ws = join(tmp, 'ws');
mkdirSync(join(ws, 'src'), { recursive: true });
mkdirSync(join(ws, 'scripts'), { recursive: true });
writeFileSync(join(ws, 'src', 'a.test.ts'), '', 'utf8');
writeFileSync(join(ws, 'scripts', 'check-thing.mjs'), '// check\n', 'utf8');
writeFileSync(join(ws, 'package.json'), JSON.stringify({
  name: 'fixture',
  scripts: {
    'test': 'vitest run --reporter=dot',
    'test:run': 'vitest run',
    'typecheck': 'tsc --noEmit',
    'lint': 'eslint src',
    'fmt': 'prettier --check src',
    'check:thing': 'node scripts/check-thing.mjs',
    'nested': 'npm run test:run',
    'watchy': 'vitest --watch',
    'chained': 'vitest run && rm -rf dist',
    'redirected': 'vitest run > out.txt',
    'substituted': 'vitest run $(cat args)',
    'envy': 'CI=1 vitest run',
    'deployer': 'wrangler deploy',
    'installer': 'npm install && vitest run',
    'dev': 'vite',
  },
}, null, 2), 'utf8');
const outsideWs = join(tmp, 'outside');
mkdirSync(outsideWs, { recursive: true });

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generated = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generated = join(root, 'electron', `__aa_oneshot_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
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
      
  ['npx vitest run', true, 'npx vitest run is provable'],
  ['npx vitest run src/a.test.ts', true, 'a workspace test path stays provable'],
  ['npx vitest run --reporter=dot --coverage', true, 'known one-shot flags stay provable'],
  ['npx vitest', false, 'bare vitest (watch by default) is NOT provable'],
  ['npx vitest run --watch', false, 'an explicit watch flag is NOT provable'],
  ['npx vitest watch', false, 'the watch subcommand is NOT provable'],
  ['npx tsc --noEmit', true, 'npx tsc --noEmit stays provable'],
      
  ['npm run test:run', true, 'a package script resolving to `vitest run` is provable'],
  ['npm test', true, 'npm test resolves the test script'],
  ['npm t', true, 'the npm t alias resolves the test script'],
  ['npm run typecheck', true, 'a package script resolving to tsc is provable'],
  ['npm run lint', true, 'a package script resolving to eslint is provable'],
  ['npm run fmt', true, 'prettier --check is provable'],
      
  ['npm run nested', false, 'recursion is bounded to ONE level'],
      
  ['npm run chained', false, 'shell chaining in the resolved script fails closed'],
  ['npm run redirected', false, 'redirection in the resolved script fails closed'],
  ['npm run substituted', false, 'command substitution in the resolved script fails closed'],
  ['npm run envy', false, 'environment mutation in the resolved script fails closed'],
  ['npm run deployer', false, 'a deploy script is never provable'],
  ['npm run installer', false, 'an install step is never provable'],
  ['npm run watchy', false, 'a watch script is never provable'],
  ['npm run dev', false, 'a dev server is never provable'],
  ['npm run missing', false, 'an unknown script fails closed'],
  ['npm run test:run -- --watch', false, 'forwarded watch argv fails closed'],
  ['npm run test:run -- src/a.test.ts', false, 'ANY forwarded argv fails closed (it lands in the resolved script)'],
  ['npx vitest run --browser=chromium', false, 'an unlisted vitest flag fails closed'],
  ['npx --yes vitest run', false, 'npx --yes can fetch a remote package: not provable'],
  ['npx prettier --write src', false, 'prettier --write can rewrite the tree: not provable'],
      
  ['npx vitest run ../outside', false, 'an operand outside the workspace fails closed'],
  ['npx vitest run', false, 'running outside the workspace root fails closed', outsideWs],
      
  ['npm run check:thing', false, 'a check-script alias does not outrank the direct command'],
  ['node scripts/check-thing.mjs', false, 'the direct check-script command stays Tier B'],
];

function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };
  for (const [command, wantA, label, cwd] of CORPUS) {
    let risk;
    try {
      risk = mod.classifyActionRisk('bash', { command, cwd: cwd || ws }, { workspaceDir: ws, allowDirs: [] });
    } catch (err) {
      problems.push(`${label}: classifier threw ${err && err.message}`);
      if (!quiet) fail(`${label}: classifier threw`);
      continue;
    }
    const isA = risk.tier === 'A';
    check(isA === wantA, `${label}${isA === wantA ? '' : ` (got tier ${risk.tier})`}`);
  }
  return problems;
}

try {
  const real = await bundleImport();
  const problems = runCorpus(real);
  if (problems.length) fail(`${problems.length} corpus expectation(s) failed`);

                                                                   
  const bare = join(tmp, 'bare');
  mkdirSync(bare, { recursive: true });
  const bareRisk = real.classifyActionRisk('bash', { command: 'npm run test:run', cwd: bare }, { workspaceDir: bare, allowDirs: [] });
  bareRisk.tier !== 'A'
    ? ok('a missing package.json fails closed')
    : fail('a missing package.json produced a Tier-A proof');

  const src = read(join(root, 'electron', 'actionApproval.ts'));
  /const ONE_SHOT_TEST_TEXT_VETO = /.test(src)
    ? ok('the resolved-script veto list exists')
    : fail('ONE_SHOT_TEST_TEXT_VETO is missing');
  /function isDeterministicOneShotTestCommand\([\s\S]{0,400}?depth: number,/.test(src)
    ? ok('the one-shot proof is depth-bounded by construction')
    : fail('the one-shot proof lost its depth bound');
  /oneShotCwd === oneShotWorkspaceDir/.test(src)
    ? ok('the proof only applies at the workspace root')
    : fail('the workspace-root fence is gone');

  const teeth = [
    ['veto list disabled', (s) => s.replace('if (ONE_SHOT_TEST_TEXT_VETO.test(trimmed)) return false;', 'if (false) return false;')],
    ['depth bound removed', (s) => s.replace('if (!trimmed || depth > 1) return false;', 'if (!trimmed) return false;')],
    ['vitest run subcommand no longer required', (s) => s.replace("if (rest[0] !== 'run') return false;", 'if (false) return false;')],
    ['vitest flag allowlist loosened to any flag',
      (s) => s.replace('const ONE_SHOT_VITEST_SAFE_FLAG = /^(?:--run', 'const ONE_SHOT_VITEST_SAFE_FLAG = /^(?:-.*|--run')],
    ['forwarded argv accepted',
      (s) => s.replace("if (scriptArgs.length && !(scriptArgs.length === 1 && scriptArgs[0] === '--')) return false;", 'if (false) return false;')],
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

if (failures) { console.error(`\ncheck-oneshot-test-class: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-oneshot-test-class: all checks passed');
