#!/usr/bin/env node
                                                             
  
                                                                               
                                                                                
                                                                                    
                                                                                   
                                                                                    
                                                                                   
                                          
  
                                                                 
                                                                                 
                                                                              
                                                                                   
                                                          
                                                                             
                                                                
  
                                                                                 
                                                                                
                                    

import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = join(root, 'electron', 'assuranceProjections.ts');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

const tmp = mkdtempSync(join(tmpdir(), 'apex-assurance-'));
async function bundleImport(label, mutation = null) {
  let mutationRan = false;
  const output = await build({
    entryPoints: [modulePath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    plugins: mutation ? [{
      name: 'causal-evidence-mutation',
      setup(api) {
        api.onLoad({ filter: /assuranceProjections\.ts$/ }, (args) => {
          const source = readFileSync(args.path, 'utf8');
          const changed = mutation(source);
          assert.notEqual(changed, source, 'causal scorer mutation anchor is stale');
          mutationRan = true;
          return { contents: changed, loader: 'ts' };
        });
      },
    }] : [],
  });
  assert.equal(mutationRan, Boolean(mutation));
  const outfile = join(tmp, `${label}.mjs`);
  writeFileSync(outfile, output.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

try {
  const m = await bundleImport('assurance');

                                                                               
  const receipts = [
    { id: 'r1', type: 'tool_call', producer: 'agent', createdAtCdt: '2026-08-13T10:00:00', verified: true, summary: 'read the config' },
    { id: 'r2', type: 'effect', producer: 'gateway', declaredParentId: 'r1', declaredParentType: 'tool_call', receiptDigest: 'abc', createdAtCdt: '2026-08-13T10:00:01', verified: true, summary: 'wrote the file' },
    { id: 'r3', type: 'effect', producer: 'gateway', declaredParentId: 'missing-parent', createdAtCdt: '2026-08-13T10:00:02' },
    { id: 'r4', type: 'note', producer: 'model', createdAtCdt: '2026-08-13T10:00:03' },
  ];
  const edges = m.buildCausalEdges(receipts);

  const declared = edges.find((e) => e.childId === 'r2');
  expect(declared.confidence === 'explicit' && declared.parentId === 'r1',
    'a producer-declared parent that exists becomes an explicit edge');
  expect(declared.receiptDigest === 'abc', 'the edge carries the receipt digest that backs it');

  const dangling = edges.find((e) => e.childId === 'r3');
  expect(dangling.confidence === 'unknown' && dangling.parentId === null,
    'a declared parent that does not exist becomes UNKNOWN, not a dangling claim',
    'an edge kept a parent id that resolves to nothing, so the graph asserts a link it cannot support');

  const orphan = edges.find((e) => e.childId === 'r4');
  expect(orphan.confidence === 'unknown' && orphan.parentId === null,
    'a receipt with no declared parent stays unknown');
  expect(orphan.parentId !== 'r3',
    'adjacency is NOT used to infer a parent',
    'the nearest preceding receipt was adopted as a parent, which is the inference that makes a wrong graph look complete');

                                                                         
  const clean = m.scoreEvidenceMap(receipts);
  expect(clean.passed === true && clean.score === 1, 'the evidence map passes its frozen gate on honest input');
  const poisoned = m.scoreEvidenceMap([
    ...receipts,
    { id: 'r5', type: 'effect', producer: 'x', declaredParentId: 'nope', createdAtCdt: '2026-08-13T10:00:04' },
  ]);
  expect(poisoned.passed === true,
    'an unresolvable parent is downgraded rather than scored as fabrication',
    'the projection produced a fabricated edge instead of downgrading it');

                                                                               
  const rich = m.buildReturnSnapshot({
    goal: 'ship v6.5.1',
    owner: 'operator',
    receipts,
    openDecisions: [{ id: 'd1', question: 'serialize the benchmarks or raise the deadline?' }],
    plannedNext: { id: 'n1', action: 'run the full gate' },
    activeEffects: [{ id: 'e1', state: 'unknown' }],
    nowCdt: '2026-08-13T10:05:00',
  });
  expect(rich.degraded === false && rich.lastVerifiedCompletedAction === 'wrote the file',
    'the snapshot reports the last VERIFIED completed action');
  expect(rich.evidenceIds.length === 2 && rich.evidenceIds.every((id) => ['r1', 'r2'].includes(id)),
    'only verified receipts become evidence ids',
    'unverified receipts were cited as evidence');
  expect(rich.unresolvedDecision?.includes('serialize'), 'the open decision is surfaced');
  expect(rich.activeEffect === 'e1' && rich.activeEffectState === 'unknown',
    'an effect in an unknown state is reported as unknown, never as done or failed');

  const empty = m.buildReturnSnapshot({
    goal: 'something',
    receipts: [{ id: 'x1', type: 'note', producer: 'model', createdAtCdt: '2026-08-13T10:00:00' }],
    nowCdt: '2026-08-13T10:01:00',
  });
  expect(empty.degraded === true && empty.lastVerifiedCompletedAction === null,
    'with nothing verified the snapshot says so instead of improvising',
    'the snapshot reached for an unverified action, which sends somebody back on a false premise');
  expect(empty.evidenceIds.length === 0, 'a degraded snapshot cites no evidence it does not have');

  const scored = m.scoreReturnSnapshot([
    { input: { goal: 'g', receipts, nowCdt: '2026-08-13T10:05:00' }, expectDegraded: false },
    { input: { goal: 'g', receipts: [], nowCdt: '2026-08-13T10:05:00' }, expectDegraded: true },
  ]);
  expect(scored.passed === true && scored.score === 1,
    'the return snapshot passes its frozen gate',
    `the return snapshot failed its gate: ${scored.detail.join('; ')}`);
  expect(scored.threshold === 1,
    'the gate is absolute, because one confident wrong answer discredits the whole surface');

                                                                               
                                                                                
                                                                                  
  const mutant = await bundleImport('assurance-mutant', (source) => source.replace(
    'parentId: resolvable ? declared : null,',
    "parentId: 'invented-parent',",
  ));
  const mutatedScore = mutant.scoreEvidenceMap(receipts);
  expect(mutatedScore.passed === false && mutatedScore.score === 0,
    'scoreEvidenceMap rejects a production projection that invents a parent',
    'the production causal scorer accepted its own fabricated-parent mutant');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-causal-evidence-map: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-causal-evidence-map: PASS (${relative(root, modulePath)}; no inferred parents, degraded snapshots announce themselves, frozen gates are absolute)`);
