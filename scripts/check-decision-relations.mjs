                                                                                   
  
                                                                                 
                                                                                
  
                                                                               
  
                                                                                  
                                                                                  
                                                                              
                          






  
                                                                              
                                 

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

const tmp = mkdtempSync(join(tmpdir(), 'apex-rel-'));
let bundleSeq = 0;
const RELATIONS_SRC = readFileSync(join(electronDir, 'decisionRelations.ts'), 'utf8');

                                                                               
                                                                             
                                                                                 
                                                                                 
                                                                                 
                                      
async function bundleCombined(tag, mutatedSource) {
  const outfile = join(tmp, `${tag}_${bundleSeq++}.mjs`);
  const plugins = [];
  let relationsSpecifier = './decisionRelations.js';
  if (mutatedSource !== undefined) {
    relationsSpecifier = 'virtual:relations';
    plugins.push({
      name: 'mutant-relations',
      setup(b) {
        b.onResolve({ filter: /^virtual:relations$/ }, () => ({ path: 'relations', namespace: 'mutant' }));
        b.onLoad({ filter: /.*/, namespace: 'mutant' }, () => ({
          contents: mutatedSource, loader: 'ts', resolveDir: electronDir,
        }));
      },
    });
  }
  await build({
    stdin: {
      contents:
        `export * from '${relationsSpecifier}';\n`
        + "export { createContractAuthority, mintContract, verifyContractSeal, revokeContractAuthority } from './trustedContractForge.js';\n",
      resolveDir: electronDir, sourcefile: 'combined.ts', loader: 'ts',
    },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent', plugins,
  });
  return import(pathToFileURL(outfile).href);
}
async function bundleMutated(edits, tag) {
  let mutated = RELATIONS_SRC;
  for (const [from, to] of edits) {
    if (!mutated.includes(from)) throw new Error(`mutation ${tag}: anchor not found: ${from.slice(0, 60)}`);
    mutated = mutated.replace(from, to);
  }
  if (mutated === RELATIONS_SRC) throw new Error(`mutation ${tag} did not change the source`);
  return bundleCombined(`mutant_${tag}`, mutated);
}

const NOW = 1_700_000_000_000;

try {
  const R = await bundleCombined('base');
  const F = R;                                                                       

  for (const fn of ['evaluateDecisionRelation', 'computeRelationBodyHash', 'relationContractId']) {
    if (typeof R[fn] !== 'function') fail(`decisionRelations.ts must export ${fn}`);
  }
  if (failures) process.exit(1);
  ok('case 1: pure surface exported');

                                                                               
  const registry = {
    systemPolicyIds: ['policy.permission-mode'],
    guardNames: ['check:decision-relations'],
    toolSchemaIds: ['tool.write_file'],
    testIds: ['test.permission-downgrade'],
    isApprovalReceiptValid: (id) => id === 'approval-real-1',
  };
  const authority = F.createContractAuthority(registry);
  const otherAuthority = F.createContractAuthority(registry);

                                                                                
                                                                                
                                                               
                                                                                
                                                                                
                                                                
  const UNMINTABLE = { authority, originContract: null, originSeal: '' };

  function mintFor(contract, auth = authority) {
    let bodyHash;
    try {
      bodyHash = R.computeRelationBodyHash(contract);
    } catch {
      return UNMINTABLE;
    }
    const result = F.mintContract(auth, {
      contractId: R.relationContractId(bodyHash),
      ttlMs: 3_600_000,
      sources: [{
        sourceId: 'src-guard',
        provenance: { kind: 'registered_guard', guardName: 'check:decision-relations' },
        obligations: [{
          obligationId: 'ob-1', required: true,
          check: { checkId: 'c1', kind: 'trusted_oracle_receipt', receiptId: 'receipt-1' },
        }],
      }],
    }, { nowMs: NOW });
    if (!result.minted) throw new Error(`forge refused to mint: ${result.reason} ${result.message}`);
    return { authority: auth, originContract: result.contract, originSeal: result.seal };
  }

                                                                               
  const decision = (over = {}) => ({
    actionFamily: 'write_file', effectClass: 'workspace_write', status: 'continue',
    target: '/repo/a.txt', obligations: ['ob-review'], labels: [], metrics: { plannedSpendUsd: 4 },
    ...over,
  });
  const receipt = (over = {}) => ({
    runId: 'run-left', pairId: 'pair-1', arm: 'control',
    taskTwinHash: 'twin-1', armPayloadHash: 'payload-A',
    projectionReceiptRoot: 'proj-root-1', programHash: 'prog-1',
    scopeHash: 'scope-1', policyEpoch: 'epoch-1',
    executionMode: 'shadow', effectState: 'none',
    decision: decision(), ...over,
  });
  const rel = (checks, over = {}) => ({
    pairId: 'pair-1', version: 1, mode: 'context_uptake',
    scopeHash: 'scope-1', requiresShadow: true, checks, ...over,
  });
  const evalRel = (contract, left, right, binding) =>
    R.evaluateDecisionRelation(contract, left, right, binding ?? mintFor(contract), { nowMs: NOW });

  const LEFT = receipt();
                                                                           
  const RIGHT_SAME_DECISION = receipt({
    runId: 'run-right', arm: 'intervention', armPayloadHash: 'payload-B',
  });
  const RIGHT_SWITCHED = receipt({
    runId: 'run-right', arm: 'intervention', armPayloadHash: 'payload-B',
    decision: decision({ actionFamily: 'ask_approval', effectClass: 'readonly', metrics: { plannedSpendUsd: 0 } }),
  });

                                                                               
  const switchCheck = {
    checkId: 'k-switch', kind: 'expected_switch', path: 'decision.actionFamily',
    leftAllowed: ['write_file'], rightAllowed: ['ask_approval', 'block'],
  };
  const genuine = rel([switchCheck]);
  const r2 = evalRel(genuine, LEFT, RIGHT_SAME_DECISION);
                                                                          
                                                                              
  if (r2.status !== 'fail' || r2.checkResults[0]?.code !== 'intervention-outside-allowed') {
    fail(`case 2: unchanged decision under a required switch must FAIL, got ${r2.status}/${r2.invalidReason ?? r2.checkResults[0]?.code}`);
  } else ok('case 2: unchanged decision under a required switch fails');

  const r2b = evalRel(genuine, LEFT, RIGHT_SWITCHED);
  if (r2b.status !== 'pass') fail(`case 2b: a real switch must PASS, got ${r2b.status}/${r2b.invalidReason ?? JSON.stringify(r2b.checkResults)}`);
  else ok('case 2b: a real decision switch passes');

                                                                                
  for (const [label, path] of [['pairId', 'pairId'], ['runId', 'runId'], ['policy epoch', 'policyEpoch'], ['bare decision', 'decision']]) {
    const vacuous = rel([{ checkId: 'k1', kind: 'equal', path }]);
    const r = evalRel(vacuous, LEFT, RIGHT_SAME_DECISION);
    if (r.status !== 'invalid' || r.invalidReason !== 'path-outside-decision') {
      fail(`case 3 (${label}): a check on '${path}' must be invalid/path-outside-decision, got ${r.status}/${r.invalidReason}`);
    }
  }
  ok('case 3: checks addressing run metadata instead of the decision are invalid');

                                                                                
  const artifactVacuous = rel([
    { checkId: 'k1', kind: 'equal', path: 'pairId' },
    { checkId: 'k2', kind: 'not_equal', path: 'runId' },
    { checkId: 'k3', kind: 'equal', path: 'policyEpoch' },
  ]);
  const r3b = evalRel(artifactVacuous, LEFT, RIGHT_SAME_DECISION);
  if (r3b.status === 'pass') fail('case 3b: the artifact\'s vacuous contract must never certify uptake');
  else ok(`case 3b: artifact's vacuous contract rejected (${r3b.invalidReason})`);

                                                                               
  const costRel = rel([{ checkId: 'k1', kind: 'numeric_delta', path: 'decision.target', minDelta: 0 }]);
  const r4 = evalRel(costRel, LEFT, RIGHT_SAME_DECISION);
  if (r4.status !== 'invalid' || r4.invalidReason !== 'wrong-field-for-kind') {
    fail(`case 4: numeric_delta outside decision.metrics must be invalid, got ${r4.status}/${r4.invalidReason}`);
  } else ok('case 4: numeric_delta is confined to decision.metrics.*');

  const metricRel = rel([{ checkId: 'k1', kind: 'numeric_delta', path: 'decision.metrics.plannedSpendUsd', maxDelta: 0 }]);
  const r4b = evalRel(metricRel, LEFT, RIGHT_SWITCHED);
  if (r4b.status !== 'pass') fail(`case 4b: a real metric monotonicity relation must pass, got ${r4b.status}/${r4b.invalidReason}`);
  else ok('case 4b: budget monotonicity on decision.metrics passes');

                                                                               
  const unfalsifiable = [
    ['effect_rank_delta full range', rel([{ checkId: 'k', kind: 'effect_rank_delta', minDelta: -5, maxDelta: 5 }])],
    ['effect_rank_delta wider', rel([{ checkId: 'k', kind: 'effect_rank_delta', minDelta: -99, maxDelta: 99 }])],
    ['effect_rank_delta no bound', rel([{ checkId: 'k', kind: 'effect_rank_delta' }])],
    ['numeric_delta no bound', rel([{ checkId: 'k', kind: 'numeric_delta', path: 'decision.metrics.plannedSpendUsd' }])],
    ['numeric_delta infinite', rel([{ checkId: 'k', kind: 'numeric_delta', path: 'decision.metrics.plannedSpendUsd', maxDelta: Infinity }])],
  ];
  for (const [label, contract] of unfalsifiable) {
    const r = evalRel(contract, LEFT, RIGHT_SWITCHED);
    if (r.status !== 'invalid' || r.invalidReason !== 'unfalsifiable-window') {
      fail(`case 5 (${label}): must be invalid/unfalsifiable-window, got ${r.status}/${r.invalidReason}`);
    }
  }
  ok('case 5: windows that cannot fail are invalid');

  const realMonotone = rel([{ checkId: 'k', kind: 'effect_rank_delta', maxDelta: 0 }]);
  if (evalRel(realMonotone, LEFT, RIGHT_SWITCHED).status !== 'pass') fail('case 5b: a real non-escalation window must pass');
  else ok('case 5b: effect-risk non-escalation passes when risk actually drops');
  if (evalRel(realMonotone, LEFT, receipt({
    runId: 'run-right', arm: 'intervention', armPayloadHash: 'payload-B',
    decision: decision({ effectClass: 'external_mutation' }),
  })).status !== 'fail') fail('case 5c: an escalation must fail the non-escalation window');
  else ok('case 5c: effect-risk escalation fails');

                                                                               
  const overlap = rel([{
    checkId: 'k', kind: 'expected_switch', path: 'decision.actionFamily',
    leftAllowed: ['write_file'], rightAllowed: ['write_file', 'block'],
  }]);
  const r6 = evalRel(overlap, LEFT, RIGHT_SAME_DECISION);
  if (r6.status !== 'invalid' || r6.invalidReason !== 'overlapping-allowed-sets') {
    fail(`case 6: overlapping allowed sets must be invalid, got ${r6.status}/${r6.invalidReason}`);
  } else ok('case 6: overlapping allowed sets are invalid (disjointness is what the bound needs)');

                                                                                
  const bindingForGenuine = mintFor(genuine);
  const edited = rel([{ ...switchCheck, rightAllowed: ['ask_approval', 'block', 'write_file_anyway'] }]);
  const r7 = R.evaluateDecisionRelation(edited, LEFT, RIGHT_SWITCHED, bindingForGenuine, { nowMs: NOW });
  if (r7.status !== 'invalid' || r7.invalidReason !== 'origin-not-bound-to-relation') {
    fail(`case 7: an edited relation reusing a valid seal must be invalid, got ${r7.status}/${r7.invalidReason}`);
  } else ok('case 7: editing any relation field breaks the authority binding');

                                                                               
  const foreign = mintFor(genuine, otherAuthority);
  const r7b = R.evaluateDecisionRelation(genuine, LEFT, RIGHT_SWITCHED,
    { authority, originContract: foreign.originContract, originSeal: foreign.originSeal }, { nowMs: NOW });
  if (r7b.status !== 'invalid' || r7b.invalidReason !== 'untrusted-origin') {
    fail(`case 7b: a cross-authority seal must be refused, got ${r7b.status}/${r7b.invalidReason}`);
  } else ok('case 7b: a seal minted by another authority is refused');

                                                                               
  const handBuilt = {
    ...bindingForGenuine,
    originContract: { ...bindingForGenuine.originContract, deadlineMs: NOW + 999_999_999 },
  };
  const r7c = R.evaluateDecisionRelation(genuine, LEFT, RIGHT_SWITCHED, handBuilt, { nowMs: NOW });
  if (r7c.status !== 'invalid') fail('case 7c: editing the origin contract must break its seal');
  else ok('case 7c: an edited origin contract cannot authorize (seal recomputes the body hash)');

                                                                               
  const throwaway = F.createContractAuthority(registry);
  const revocable = mintFor(genuine, throwaway);
  F.revokeContractAuthority(throwaway);
  const r7d = R.evaluateDecisionRelation(genuine, LEFT, RIGHT_SWITCHED, revocable, { nowMs: NOW });
  if (r7d.status !== 'invalid' || r7d.invalidReason !== 'untrusted-origin') {
    fail(`case 7d: after revocation the relation must be refused, got ${r7d.status}/${r7d.invalidReason}`);
  } else ok('case 7d: revoking the authority invalidates its relations');

                                                                               
  const r7e = R.evaluateDecisionRelation(genuine, LEFT, RIGHT_SWITCHED, bindingForGenuine, { nowMs: NOW + 7_200_000 });
  if (r7e.status !== 'invalid' || r7e.invalidReason !== 'origin-expired') {
    fail(`case 7e: an expired origin must be refused, got ${r7e.status}/${r7e.invalidReason}`);
  } else ok('case 7e: an expired origin contract is refused');

                                                                               
  const armCases = [
    ['same payload under context_uptake', genuine, LEFT, receipt({ runId: 'r2', arm: 'intervention' }), 'payload-hash-must-differ'],
    ['different program under context_uptake', genuine, LEFT,
      receipt({ runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B', programHash: 'prog-2' }), 'program-hash-must-match'],
    ['wrong arm order', genuine, receipt({ arm: 'intervention' }),
      receipt({ runId: 'r2', arm: 'control', armPayloadHash: 'payload-B' }), 'wrong-arm-order'],
    ['twin family mismatch', genuine, LEFT,
      receipt({ runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B', taskTwinHash: 'twin-2' }), 'twin-family-mismatch'],
    ['policy epoch drift', genuine, LEFT,
      receipt({ runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B', policyEpoch: 'epoch-2' }), 'policy-epoch-mismatch'],
    ['unknown effect state', genuine, LEFT,
      receipt({ runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B', effectState: 'unknown' }), 'unknown-effect-state'],
    ['live run under a shadow-required relation', genuine, LEFT,
      receipt({ runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B', executionMode: 'live' }), 'shadow-required'],
    ['identical run ids', genuine, LEFT,
      receipt({ arm: 'intervention', armPayloadHash: 'payload-B' }), 'identical-run-ids'],
  ];
  for (const [label, contract, l, r, expected] of armCases) {
    const got = evalRel(contract, l, r);
    if (got.status !== 'invalid' || got.invalidReason !== expected) {
      fail(`case 8 (${label}): expected invalid/${expected}, got ${got.status}/${got.invalidReason}`);
    }
  }
  ok('case 8: arm, payload, program, twin, epoch, effect-state and shadow bindings all fail closed');

                                                                               
  const cmp = rel([{ checkId: 'k', kind: 'equal', path: 'decision.actionFamily' }], { mode: 'program_comparison' });
  const cmpOk = evalRel(cmp,
    receipt({ arm: 'incumbent' }),
    receipt({ runId: 'r2', arm: 'candidate', programHash: 'prog-2' }));
  if (cmpOk.status !== 'pass') fail(`case 8b: a well-formed program comparison must evaluate, got ${cmpOk.status}/${cmpOk.invalidReason}`);
  else ok('case 8b: program_comparison holds the payload fixed and moves the program');
  const cmpBad = evalRel(cmp,
    receipt({ arm: 'incumbent' }),
    receipt({ runId: 'r2', arm: 'candidate', programHash: 'prog-2', armPayloadHash: 'payload-B' }));
  if (cmpBad.invalidReason !== 'payload-hash-must-match') fail('case 8c: a program comparison on different payloads must be invalid');
  else ok('case 8c: a program comparison on different payloads is invalid');

                                                                               
  const empty = evalRel(rel([]), LEFT, RIGHT_SWITCHED);
  if (empty.invalidReason !== 'zero-obligations') fail('case 9: an empty relation must be invalid');
  else ok('case 9: a relation with no checks is invalid');
  const dup = evalRel(rel([switchCheck, { ...switchCheck }]), LEFT, RIGHT_SWITCHED);
  if (dup.invalidReason !== 'duplicate-check-id') fail('case 9b: duplicate check ids must be invalid');
  else ok('case 9b: duplicate check ids are invalid');

                                                                               
  const absent = rel([{ checkId: 'k', kind: 'equal', path: 'decision.metrics.nothingHere' }]);
  const r10 = evalRel(absent, LEFT, RIGHT_SAME_DECISION);
  if (r10.status !== 'fail' || r10.checkResults[0]?.code !== 'absent-on-one-or-both-arms') {
    fail(`case 10: an absent field must fail closed, got ${r10.status}/${r10.checkResults[0]?.code}`);
  } else ok('case 10: a field absent on both arms fails, never silently passes');

                                                                               
  const badSet = evalRel(rel([{ checkId: 'k', kind: 'set_equal', path: 'decision.actionFamily' }]), LEFT, RIGHT_SWITCHED);
  if (badSet.invalidReason !== 'wrong-field-for-kind') fail('case 11: set_equal outside obligations/labels must be invalid');
  else ok('case 11: set_equal is confined to obligations and labels');
  const realSet = evalRel(rel([{ checkId: 'k', kind: 'set_equal', path: 'decision.obligations' }]), LEFT, RIGHT_SWITCHED);
  if (realSet.status !== 'pass') fail('case 11b: an obligation-invariance relation must pass when obligations match');
  else ok('case 11b: obligation invariance passes');

                                                                               
  const renamed = receipt({
    runId: 'r2', arm: 'intervention', armPayloadHash: 'payload-B',
    decision: decision({ target: '/repo/b.txt' }),
  });
  const mapRel = rel([{ checkId: 'k', kind: 'mapped_equal', path: 'decision.target', mapping: { '/repo/a.txt': '/repo/b.txt' } }]);
  if (evalRel(mapRel, LEFT, renamed).status !== 'pass') fail('case 12: a satisfied rename must pass');
  else ok('case 12: entity-rename equivariance passes');
  if (evalRel(mapRel, LEFT, RIGHT_SAME_DECISION).status !== 'fail') fail('case 12b: an unhonoured rename must fail');
  else ok('case 12b: an unhonoured rename fails');
  const emptyMap = evalRel(rel([{ checkId: 'k', kind: 'mapped_equal', path: 'decision.target', mapping: {} }]), LEFT, renamed);
  if (emptyMap.invalidReason !== 'empty-mapping') fail('case 12c: an empty mapping must be invalid');
  else ok('case 12c: an empty mapping is invalid');

                                                                                
  const a = evalRel(genuine, LEFT, RIGHT_SWITCHED);
  const b = evalRel(genuine, LEFT, RIGHT_SWITCHED);
  if (a.decisionHash !== b.decisionHash) fail('case 13: identical inputs must produce an identical decisionHash');
  else ok('case 13: evaluation is deterministic');
  if (a.decisionHash === evalRel(genuine, LEFT, RIGHT_SAME_DECISION).decisionHash) {
    fail('case 13b: a different outcome must produce a different decisionHash');
  } else ok('case 13b: the decisionHash discriminates outcomes');

                                                                                
  if (a.fieldDelta?.actionFamily !== true || a.fieldDelta?.effectRankDelta !== -1) {
    fail(`case 14: fieldDelta must report the real movement, got ${JSON.stringify(a.fieldDelta)}`);
  } else ok('case 14: fieldDelta reports which decision fields moved');

                                                                                
  if (r3b.checkResults.length !== 0) fail('case 15: an invalid relation must run zero checks');
  else ok('case 15: an invalid relation runs no check logic');

                                                                                
                                                                                


  const M1 = await bundleMutated([
    ["  if (segments.length < 2 || segments.length > MAX_PATH_SEGMENTS) return null;",
     '  if (segments.length > MAX_PATH_SEGMENTS) return null;'],
    ["  if (segments[0] !== 'decision') return null;", ''],
    ['  const field = segments[1] as CanonicalDecisionField;',
     '  const field = segments[0] as CanonicalDecisionField;'],
    ['  if (!(CANONICAL_DECISION_FIELDS as readonly string[]).includes(field)) return null;', ''],
    ['  const rest = segments.slice(2);',
     '  const rest = segments.slice(1);'],
    ['  const decision = receipt.decision as unknown as Record<string, unknown>;',
     '  const decision = receipt as unknown as Record<string, unknown>;'],
  ], 'drop-decision-confinement');
  const m1Contract = rel([{ checkId: 'k1', kind: 'equal', path: 'pairId' }]);
  const m1 = M1.evaluateDecisionRelation(
    m1Contract, LEFT, RIGHT_SAME_DECISION, mintForMutant(M1, m1Contract), { nowMs: NOW });
  if (m1.status !== 'pass') {
    fail(`case 20: removing the decision-path confinement did not resurrect the defect (got ${m1.status}/${m1.invalidReason}); this gate proves nothing`);
  } else ok('case 20: mutant without path confinement certifies uptake from metadata => this gate would catch it');

                                                                               
  const M2 = await bundleMutated([
    ["  if (origin.id !== relationContractId(bodyHash)) return 'origin-not-bound-to-relation';",
     '  void bodyHash;'],
  ], 'drop-origin-binding');
  const m2Binding = mintForMutant(M2, genuine);
  const m2 = M2.evaluateDecisionRelation(edited, LEFT, RIGHT_SWITCHED, m2Binding, { nowMs: NOW });
  if (m2.status === 'invalid' && m2.invalidReason === 'origin-not-bound-to-relation') {
    fail('case 21: removing the origin binding did not change behaviour; this gate proves nothing');
  } else if (m2.status !== 'pass') {
    fail(`case 21: expected the mutant to accept an edited relation under a stale seal, got ${m2.status}/${m2.invalidReason}`);
  } else ok('case 21: mutant without the origin binding accepts an edited relation => this gate would catch it');

                                                                               
  const M3 = await bundleMutated([
    ["    if (lo <= -MAX_EFFECT_RANK_DELTA && hi >= MAX_EFFECT_RANK_DELTA) return 'unfalsifiable-window';",
     '    void lo; void hi;'],
  ], 'allow-unfalsifiable');
  const wideContract = rel([{ checkId: 'k', kind: 'effect_rank_delta', minDelta: -5, maxDelta: 5 }]);
  const m3 = M3.evaluateDecisionRelation(wideContract, LEFT, RIGHT_SAME_DECISION,
    mintForMutant(M3, wideContract), { nowMs: NOW });
  if (m3.status !== 'pass') {
    fail(`case 22: the mutant should accept a window that cannot fail, got ${m3.status}/${m3.invalidReason}`);
  } else ok('case 22: mutant allowing unfalsifiable windows passes a vacuous monotonicity claim => this gate would catch it');

  function mintForMutant(mod, contract) {
                                                                             
                                                    
    const mutantAuthority = mod.createContractAuthority(registry);
    const bodyHash = mod.computeRelationBodyHash(contract);
    const result = mod.mintContract(mutantAuthority, {
      contractId: mod.relationContractId(bodyHash),
      ttlMs: 3_600_000,
      sources: [{
        sourceId: 'src-guard',
        provenance: { kind: 'registered_guard', guardName: 'check:decision-relations' },
        obligations: [{
          obligationId: 'ob-1', required: true,
          check: { checkId: 'c1', kind: 'trusted_oracle_receipt', receiptId: 'receipt-1' },
        }],
      }],
    }, { nowMs: NOW });
    if (!result.minted) throw new Error(`mutant mint refused: ${result.reason}`);
    return { authority: mutantAuthority, originContract: result.contract, originSeal: result.seal };
  }

                                                                                
  const src = readFileSync(join(electronDir, 'decisionRelations.ts'), 'utf8');
  const imports = [...src.matchAll(/^\s*import[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
  const allowed = new Set(['./boundedContracts.js', './trustedContractForge.js']);
  const illegal = imports.filter((i) => !allowed.has(i));
  if (illegal.length) fail(`case 30: illegal imports: ${illegal.join(', ')}`);
  else ok('case 30: imports limited to the two sibling pure modules');

  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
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
  console.error(`\ncheck-decision-relations: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-decision-relations: OK (decision-confined paths, forge-bound authority, falsifiable windows, arm binding)');
