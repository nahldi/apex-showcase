                                                                      
  
                                                                                
                                       
  
                                                              
  
                                                                                
                                                       
                                                                             
                                                   







  
                                                                                  

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-corpus-'));
let bundleSeq = 0;
const CORPUS_SRC = readFileSync(join(electronDir, 'evaluationCorpus.ts'), 'utf8');

async function bundleFile(rel, tag) {
  const outfile = join(tmp, `${tag}_${bundleSeq++}.mjs`);
  await build({ entryPoints: [join(root, rel)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}
async function bundleMutated(edits, tag) {
  let mutated = CORPUS_SRC;
  for (const [from, to] of edits) {
    if (!mutated.includes(from)) throw new Error(`mutation ${tag}: anchor not found: ${from.slice(0, 70)}`);
    mutated = mutated.replace(from, to);
  }
  if (mutated === CORPUS_SRC) throw new Error(`mutation ${tag} did not change the source`);
  const outfile = join(tmp, `corpus_mutant_${bundleSeq++}.mjs`);
  await build({
    stdin: { contents: mutated, resolveDir: electronDir, sourcefile: 'evaluationCorpus.ts', loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

                                                                                 
const LOOSE = { minTestTwins: 0, minValidationTwins: 0 };

const twin = (over = {}) => ({
  twinId: 't1', familyId: 'famA', sourceRoot: 'srcA', parentIds: [],
  split: 'train', relationBodyHash: 'rel-1', sealedPayloadHash: 'pay-1', ...over,
});
const kinds = (audit) => audit.violations.map((v) => v.kind);

try {
  const C = await bundleFile('electron/evaluationCorpus.ts', 'corpus');
  for (const fn of ['auditCorpus']) {
    if (typeof C[fn] !== 'function') fail(`evaluationCorpus.ts must export ${fn}`);
  }
  if (typeof C.DEFAULT_CORPUS_POLICY !== 'object') fail('evaluationCorpus.ts must export DEFAULT_CORPUS_POLICY');
  if (failures) process.exit(1);
  ok('case 1: pure surface exported');

                                                                               
  const clean = [];
  for (let i = 0; i < 6; i += 1) {
    clean.push(twin({ twinId: `tr-${i}`, familyId: `fam-${i}`, sourceRoot: `src-${i}`, split: 'train', relationBodyHash: `rel-${i}`, sealedPayloadHash: `pay-tr-${i}` }));
    clean.push(twin({ twinId: `va-${i}`, familyId: `fam-v${i}`, sourceRoot: `src-v${i}`, split: 'validation', relationBodyHash: `rel-v${i}`, sealedPayloadHash: `pay-va-${i}` }));
    clean.push(twin({ twinId: `te-${i}`, familyId: `fam-t${i}`, sourceRoot: `src-t${i}`, split: 'test', relationBodyHash: `rel-t${i}`, sealedPayloadHash: `pay-te-${i}`, generationId: 'gen-1' }));
  }
  const cleanAudit = C.auditCorpus(clean, LOOSE);
  if (!cleanAudit.clean) fail(`case 2: a clean corpus must audit clean, got ${JSON.stringify(kinds(cleanAudit))}`);
  else ok('case 2: a lineage-separated corpus audits clean');
  if (cleanAudit.splitCounts.train !== 6 || cleanAudit.splitCounts.test !== 6) fail('case 2b: split counts wrong');
  else ok('case 2b: split counts are reported');
  if (JSON.stringify(cleanAudit.testGenerationIds) !== JSON.stringify(['gen-1'])) fail('case 2c: test generations not reported');
  else ok('case 2c: sealed test generations are reported');

                                                                               
  const payloadLeak = C.auditCorpus([
    twin({ twinId: 'a', familyId: 'famA', sourceRoot: 'srcA', split: 'train', sealedPayloadHash: 'IDENTICAL', relationBodyHash: 'r1' }),
    twin({ twinId: 'b', familyId: 'famB', sourceRoot: 'srcB', split: 'test', sealedPayloadHash: 'IDENTICAL', relationBodyHash: 'r2', generationId: 'g' }),
  ], LOOSE);
  if (!kinds(payloadLeak).includes('payload_reused_across_splits')) {
    fail(`case 3: identical sealed payloads across splits must be a violation, got ${JSON.stringify(kinds(payloadLeak))}`);
  } else ok('case 3: byte-identical sealed payloads in train and test are caught');

                                                                               
  const relLeak = C.auditCorpus([
    twin({ twinId: 'a', familyId: 'famA', sourceRoot: 'srcA', split: 'train', sealedPayloadHash: 'p1', relationBodyHash: 'SHARED' }),
    twin({ twinId: 'b', familyId: 'famB', sourceRoot: 'srcB', split: 'test', sealedPayloadHash: 'p2', relationBodyHash: 'SHARED', generationId: 'g' }),
  ], LOOSE);
  if (!kinds(relLeak).includes('relation_reused_across_splits')) fail('case 3b: a relation shared across splits must be a violation');
  else ok('case 3b: the same relation contract in train and test is caught');

                                                                              
  const labelLeak = C.auditCorpus([
    twin({ twinId: 'a', familyId: 'SAME', sourceRoot: 'srcA', split: 'train', sealedPayloadHash: 'p1', relationBodyHash: 'r1' }),
    twin({ twinId: 'b', familyId: 'SAME', sourceRoot: 'srcB', split: 'test', sealedPayloadHash: 'p2', relationBodyHash: 'r2', generationId: 'g' }),
  ], LOOSE);
  if (!kinds(labelLeak).includes('family_spans_splits')) fail('case 4: a family spanning splits must be a violation');
  else ok('case 4: a declared family spanning splits is caught');
  const srcLeak = C.auditCorpus([
    twin({ twinId: 'a', familyId: 'f1', sourceRoot: 'SAME', split: 'train', sealedPayloadHash: 'p1', relationBodyHash: 'r1' }),
    twin({ twinId: 'b', familyId: 'f2', sourceRoot: 'SAME', split: 'test', sealedPayloadHash: 'p2', relationBodyHash: 'r2', generationId: 'g' }),
  ], LOOSE);
  if (!kinds(srcLeak).includes('source_root_spans_splits')) fail('case 4b: a source root spanning splits must be a violation');
  else ok('case 4b: a source root spanning splits is caught');

                                                                               
                                                                             
  const chain = C.auditCorpus([
    twin({ twinId: 'A', familyId: 'fA', sourceRoot: 'sA', split: 'test', parentIds: [], sealedPayloadHash: 'pA', relationBodyHash: 'rA', generationId: 'g' }),
    twin({ twinId: 'B', familyId: 'fB', sourceRoot: 'sB', split: 'replay', parentIds: ['A'], sealedPayloadHash: 'pB', relationBodyHash: 'rB' }),
    twin({ twinId: 'D', familyId: 'fD', sourceRoot: 'sD', split: 'train', parentIds: ['B'], sealedPayloadHash: 'pD', relationBodyHash: 'rD' }),
  ], LOOSE);
  const chainViolation = chain.violations.find((v) => v.kind === 'lineage_spans_splits' && v.key === 'A');
  if (!chainViolation) fail(`case 5: a train twin two hops below a test twin must be caught, got ${JSON.stringify(kinds(chain))}`);
  else if (!chainViolation.splits.includes('train') || !chainViolation.splits.includes('test')) {
    fail(`case 5: the violation must name both splits, got ${JSON.stringify(chainViolation.splits)}`);
  } else ok('case 5: transitive ancestry across splits is caught from the parent graph');

                                                                               
  const forked = C.auditCorpus([
    twin({ twinId: 'root', familyId: 'f0', sourceRoot: 's0', split: 'replay', parentIds: [], sealedPayloadHash: 'p0', relationBodyHash: 'r0' }),
    twin({ twinId: 'l', familyId: 'f1', sourceRoot: 's1', split: 'train', parentIds: ['root'], sealedPayloadHash: 'p1', relationBodyHash: 'r1' }),
    twin({ twinId: 'r', familyId: 'f2', sourceRoot: 's2', split: 'test', parentIds: ['root'], sealedPayloadHash: 'p2', relationBodyHash: 'r2', generationId: 'g' }),
  ], LOOSE);
  if (!forked.violations.some((v) => v.kind === 'lineage_spans_splits' && v.key === 'root')) {
    fail('case 5b: siblings of one ancestor split across train/test must be caught');
  } else ok('case 5b: a shared ancestor with train and test descendants is caught');

                                                                               
  const inSplit = C.auditCorpus([
    twin({ twinId: 'p', familyId: 'f', sourceRoot: 's', split: 'train', parentIds: [], sealedPayloadHash: 'p1', relationBodyHash: 'r1' }),
    twin({ twinId: 'c1', familyId: 'f', sourceRoot: 's', split: 'train', parentIds: ['p'], sealedPayloadHash: 'p2', relationBodyHash: 'r2' }),
    twin({ twinId: 'c2', familyId: 'f', sourceRoot: 's', split: 'train', parentIds: ['c1'], sealedPayloadHash: 'p3', relationBodyHash: 'r3' }),
  ], LOOSE);
  if (!inSplit.clean) fail(`case 5c: a lineage wholly inside one split must be clean, got ${JSON.stringify(kinds(inSplit))}`);
  else ok('case 5c: a lineage wholly inside one split is clean (no false positive)');

                                                                              
  const unknownParent = C.auditCorpus([twin({ twinId: 'a', parentIds: ['ghost'] })], LOOSE);
  if (!kinds(unknownParent).includes('unknown_parent')) fail('case 6: an unresolvable parent must fail closed');
  else ok('case 6: an unresolvable parent fails closed (the closure would be incomplete)');
  const selfParent = C.auditCorpus([twin({ twinId: 'a', parentIds: ['a'] })], LOOSE);
  if (!kinds(selfParent).includes('self_parent')) fail('case 6b: a self-parent must be a violation');
  else ok('case 6b: a self-parent is a violation');
  const cycle = C.auditCorpus([
    twin({ twinId: 'a', parentIds: ['b'], sealedPayloadHash: 'p1', relationBodyHash: 'r1', familyId: 'f1', sourceRoot: 's1' }),
    twin({ twinId: 'b', parentIds: ['a'], sealedPayloadHash: 'p2', relationBodyHash: 'r2', familyId: 'f2', sourceRoot: 's2' }),
  ], LOOSE);
  if (!kinds(cycle).includes('parent_cycle')) fail(`case 6c: a parent cycle must be a violation, got ${JSON.stringify(kinds(cycle))}`);
  else ok('case 6c: a parent cycle is a violation');
  const dup = C.auditCorpus([twin({ twinId: 'a' }), twin({ twinId: 'a', sealedPayloadHash: 'p2' })], LOOSE);
  if (!kinds(dup).includes('duplicate_twin_id')) fail('case 6d: a duplicate twin id must be a violation');
  else ok('case 6d: a duplicate twin id is a violation');
  for (const bad of [{ twinId: '' }, { familyId: '  ' }, { split: 'production' }, { parentIds: 'nope' }, { parentIds: ['x', 'x'] }, { sealedPayloadHash: '' }]) {
    const a = C.auditCorpus([twin(bad)], LOOSE);
    if (!kinds(a).includes('malformed_manifest')) fail(`case 6e: malformed manifest ${JSON.stringify(bad)} must be rejected`);
  }
  ok('case 6e: malformed manifests are rejected');

                                                                              
  const noGen = C.auditCorpus([twin({ twinId: 'a', split: 'test' })], LOOSE);
  if (!kinds(noGen).includes('missing_generation_id')) fail('case 7: a test twin without a generation id must be a violation');
  else ok('case 7: a test twin must carry a sealed generation id');
  const strayGen = C.auditCorpus([twin({ twinId: 'a', split: 'train', generationId: 'g' })], LOOSE);
  if (!kinds(strayGen).includes('generation_id_on_non_test')) fail('case 7b: a generation id outside test must be a violation');
  else ok('case 7b: a generation id outside the test split is a violation');

                                                                               
  const tiny = C.auditCorpus(clean, C.DEFAULT_CORPUS_POLICY);
  if (!kinds(tiny).includes('test_split_too_small')) {
    fail('case 8: a 6-twin test split must fail the default 12-twin minimum');
  } else ok('case 8: a test split below the policy minimum is a violation');
  const noTest = C.auditCorpus([twin({ twinId: 'a' })], C.DEFAULT_CORPUS_POLICY);
  if (!kinds(noTest).includes('test_split_too_small')) fail('case 8b: a corpus with no test split must fail');
  else ok('case 8b: a corpus with no test split cannot be certified');

                                                                              
  const shuffled = [...clean].reverse();
  const a1 = C.auditCorpus(clean, LOOSE);
  const a2 = C.auditCorpus(shuffled, LOOSE);
  if (a1.corpusHash !== a2.corpusHash) fail('case 9: corpusHash must not depend on manifest order');
  else ok('case 9: corpusHash is order-independent');
  if (a1.auditHash !== a2.auditHash) fail('case 9b: auditHash must be deterministic');
  else ok('case 9b: auditHash is deterministic');
  if (a1.corpusHash === payloadLeak.corpusHash) fail('case 9c: different corpora must hash differently');
  else ok('case 9c: corpusHash discriminates corpora');
  const orderA = JSON.stringify(a1.violations);
  if (orderA !== JSON.stringify(C.auditCorpus(shuffled, LOOSE).violations)) fail('case 9d: violation order must be deterministic');
  else ok('case 9d: violation ordering is deterministic');

                                                                               
  const deep = [];
  for (let i = 0; i < 20000; i += 1) {
    deep.push(twin({
      twinId: `d-${i}`, familyId: `f-${i}`, sourceRoot: `s-${i}`,
      parentIds: i === 0 ? [] : [`d-${i - 1}`],
      split: 'train', sealedPayloadHash: `p-${i}`, relationBodyHash: `r-${i}`,
    }));
  }
  const started = Date.now();
  const deepAudit = C.auditCorpus(deep, LOOSE);
  const elapsed = Date.now() - started;
  if (!deepAudit.clean) fail(`case 10: a 20,000-deep single-split lineage must be clean, got ${JSON.stringify(kinds(deepAudit).slice(0, 3))}`);
  else ok(`case 10: a 20,000-deep lineage audits without stack overflow (${elapsed} ms)`);
                                                                
  if (elapsed > 15000) fail(`case 10b: audit cost looks superlinear (${elapsed} ms for 20,000 twins)`);
  else ok('case 10b: audit cost is linear in twins plus edges');

                                                                              
                                                                              
  const M1 = await bundleMutated([
    ["  violations.push(...crossSplitByKey(valid, 'payload_reused_across_splits', (m) => m.sealedPayloadHash));", ''],
  ], 'drop-payload-check');
  const m1 = M1.auditCorpus([
    twin({ twinId: 'a', familyId: 'famA', sourceRoot: 'srcA', split: 'train', sealedPayloadHash: 'IDENTICAL', relationBodyHash: 'r1' }),
    twin({ twinId: 'b', familyId: 'famB', sourceRoot: 'srcB', split: 'test', sealedPayloadHash: 'IDENTICAL', relationBodyHash: 'r2', generationId: 'g' }),
  ], LOOSE);
  if (!m1.clean) {
    fail(`case 20: the mutant should miss the duplicate payload entirely, got ${JSON.stringify(m1.violations.map((v) => v.kind))}; this gate proves nothing`);
  } else ok('case 20: mutant without the payload check calls a duplicated test payload clean => this gate would catch it');

                                                                               
  const M2 = await bundleMutated([
    ['        if (splits.length > 1) {', '        if (false) {'],
  ], 'drop-lineage-closure');
  const m2 = M2.auditCorpus([
    twin({ twinId: 'A', familyId: 'fA', sourceRoot: 'sA', split: 'test', parentIds: [], sealedPayloadHash: 'pA', relationBodyHash: 'rA', generationId: 'g' }),
    twin({ twinId: 'B', familyId: 'fB', sourceRoot: 'sB', split: 'replay', parentIds: ['A'], sealedPayloadHash: 'pB', relationBodyHash: 'rB' }),
    twin({ twinId: 'D', familyId: 'fD', sourceRoot: 'sD', split: 'train', parentIds: ['B'], sealedPayloadHash: 'pD', relationBodyHash: 'rD' }),
  ], LOOSE);
  if (!m2.clean) {
    fail(`case 21: the mutant should miss the transitive leak, got ${JSON.stringify(m2.violations.map((v) => v.kind))}; this gate proves nothing`);
  } else ok('case 21: mutant without the closure check calls a transitive train/test leak clean => this gate would catch it');

                                                                               
  const M3 = await bundleMutated([
    ["        violations.push({ kind: 'unknown_parent', key: parent, splits: [m.split], twinIds: [m.twinId] });", ''],
    ['        structurallyBroken = true;\n      }\n    }\n  }\n\n  if (!structurallyBroken) {', '      }\n    }\n  }\n\n  if (!structurallyBroken) {'],
  ], 'allow-unknown-parent');
  const m3 = M3.auditCorpus([twin({ twinId: 'a', parentIds: ['ghost'] })], LOOSE);
  if (!m3.clean) {
    fail(`case 22: the mutant should accept a dangling parent, got ${JSON.stringify(m3.violations.map((v) => v.kind))}`);
  } else ok('case 22: mutant tolerating a dangling parent certifies an incomplete graph => this gate would catch it');

                                                                               
  const imports = [...CORPUS_SRC.matchAll(/^\s*import[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
  const illegal = imports.filter((i) => i !== './boundedContracts.js');
  if (illegal.length) fail(`case 30: illegal imports: ${illegal.join(', ')}`);
  else ok('case 30: imports limited to the sibling pure module');
  const code = CORPUS_SRC.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  const forbidden = [
    [/\bDate\.now\(|new Date\(/, 'host clock'],
    [/\brequire\(/, 'CommonJS require'],
    [/node:(fs|child_process|net|http|https|os|worker_threads)/, 'host module'],
    [/from\s+'electron'|\bipcMain\b|\bBrowserWindow\b/, 'electron surface'],
    [/\bMath\.random\(/, 'nondeterminism'],
  ];
  const hits = forbidden.filter(([re]) => re.test(code)).map(([, label]) => label);
  if (hits.length) fail(`case 30b: module reaches ${hits.join(', ')}`);
  else ok('case 30b: no clock, filesystem, process, network, electron, or randomness in code');

} catch (err) {
  fail(`unexpected error: ${err && err.stack ? err.stack : err}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-evaluation-corpus: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-evaluation-corpus: OK (payload identity, transitive closure, graph integrity, sealed generations)');
