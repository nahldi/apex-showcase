                                                                       
  
                                                                               
                                              

                                                                              
                                                                                
                                                                                 
                                                                          
                                                                         
                                           
                                                                
                                                                             
                                                 
                                                                            
                                                                             

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-bcontract-'));
try {
  const bundle = async (rel, tag) => {
    const outfile = join(tmp, tag + '.mjs');
    await build({
      entryPoints: [join(root, rel)],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return import(pathToFileURL(outfile).href);
  };
  const bundleSource = async (source, tag) => {
    const src = join(tmp, `${tag}.ts`);
    const out = join(tmp, `${tag}.mjs`);
    writeFileSync(src, source);
    await build({ entryPoints: [src], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return import(pathToFileURL(out).href);
  };

  const B = await bundle('electron/boundedContracts.ts', 'boundedContracts_a');

  for (const fn of ['evaluateContract', 'selectWithBaseline', 'planCascade', 'computeContractHash', 'computeResponseHash', 'canonicalJson', 'sha256Hex']) {
    if (typeof B[fn] !== 'function') fail(`boundedContracts.ts must export ${fn}`);
  }
  if (failures) process.exit(1);
  ok('pure surface exported');

  const enc = new TextEncoder();
  const NOW = 1_700_000_000_000;
  const mintContract = (over = {}) => {
    const body = {
      id: 'c1',
      version: 1,
      origin: 'operator',
      checks: [{ kind: 'substring_required', checkId: 'k1', value: 'RESULT_OK' }],
      maxInputBytes: 4096,
      maxChecks: 8,
      deadlineMs: NOW + 60_000,
      ...over,
    };
    return { ...body, contractHash: B.computeContractHash(body) };
  };
  const mintCandidate = (bytes, over = {}) => ({
    candidateId: 'cand1',
    providerAttemptId: 'attempt1',
    provider: 'claude',
    model: 'claude-opus-4-8',
    responseHash: B.computeResponseHash(bytes),
    terminalReceiptIds: ['receipt-a'],
    usage: { inputTokens: 10, outputTokens: 5, transportAttempts: 1 },
    ...over,
  });
  const bytesOk = enc.encode('prefix RESULT_OK suffix');

                                                                              
  let invoked = 0;
  const counting = { nowMs: NOW, onCheckEvaluated: () => { invoked += 1; } };
  const invalidCases = [
    ['zero-obligations', mintContract({ checks: [] }), mintCandidate(bytesOk), bytesOk],
    ['unknown-check-kind', mintContract({ checks: [
      { kind: 'substring_required', checkId: 'k1', value: 'RESULT_OK' },
      { kind: 'shell_command', checkId: 'k2', command: 'echo hi' },
    ] }), mintCandidate(bytesOk), bytesOk],
    ['contract-hash-mismatch', { ...mintContract(), contractHash: 'deadbeef' }, mintCandidate(bytesOk), bytesOk],
    ['candidate-oversized', mintContract({ maxInputBytes: 4 }), mintCandidate(bytesOk), bytesOk],
    ['deadline-expired', mintContract({ deadlineMs: NOW - 1 }), mintCandidate(bytesOk), bytesOk],
    ['too-many-checks', mintContract({ maxChecks: 1, checks: [
      { kind: 'substring_required', checkId: 'k1', value: 'a' },
      { kind: 'substring_required', checkId: 'k2', value: 'b' },
    ] }), mintCandidate(bytesOk), bytesOk],
    ['untrusted-origin', mintContract({ origin: 'candidate' }), mintCandidate(bytesOk), bytesOk],
    ['untrusted-origin', mintContract({ origin: 'provider_output' }), mintCandidate(bytesOk), bytesOk],
  ];
  for (const [reason, contract, candidate, bytes] of invalidCases) {
    invoked = 0;
    const r = B.evaluateContract(contract, candidate, bytes, counting);
    if (r.status !== 'invalid') fail(`case 1 [${reason}]: expected 'invalid', got '${r.status}'`);
    if (r.invalidReason !== reason) fail(`case 1 [${reason}]: expected invalidReason '${reason}', got '${r.invalidReason}'`);
    if (invoked !== 0) fail(`case 1 [${reason}]: ${invoked} check invocation(s) ran on an invalid contract; must be 0`);
    if (r.checkResults.length !== 0) fail(`case 1 [${reason}]: invalid receipt must carry zero checkResults`);
  }
  ok('case 1: empty/unknown/hash/oversize/deadline/too-many/origin => invalid, zero check invocations');

                                                                              
  const realSource = readFileSync(join(root, 'electron', 'boundedContracts.ts'), 'utf8');
  const mutationTarget = 'if (contract.checks.length === 0) return ';
  if (!realSource.includes(mutationTarget)) {
    fail('case 2: mutation anchor (zero-obligation rejection) not found in source');
  } else {
    const mutated = realSource.replace(mutationTarget, 'if (contract.checks.length < 0) return ');
    const M = await bundleSource(mutated, 'boundedContracts_mutant');
    const emptyContractBody = {
      id: 'c1', version: 1, origin: 'operator', checks: [],
      maxInputBytes: 4096, maxChecks: 8, deadlineMs: NOW + 60_000,
    };
    const emptyContract = { ...emptyContractBody, contractHash: M.computeContractHash(emptyContractBody) };
    const mutantResult = M.evaluateContract(emptyContract, mintCandidate(bytesOk), bytesOk, { nowMs: NOW });
    if (mutantResult.status === 'invalid') {
      fail('case 2: mutant still returned invalid for zero obligations; the mutation harness proves nothing');
    } else {
      ok(`case 2: mutant returned '${mutantResult.status}' for zero obligations => this gate would catch the regression`);
    }
  }

                                                                             
  const detContract = mintContract({ checks: [
    { kind: 'substring_required', checkId: 'k1', value: 'RESULT_OK' },
    { kind: 'regex', checkId: 'k2', pattern: 'RESULT_[A-Z]+', flags: '' },
    { kind: 'byte_length_max', checkId: 'k3', maxBytes: 1024 },
    { kind: 'trusted_oracle_receipt', checkId: 'k4', receiptId: 'receipt-a' },
  ] });
  const detCandidate = mintCandidate(bytesOk);
  const first = B.evaluateContract(detContract, detCandidate, bytesOk, { nowMs: NOW });
  if (first.status !== 'pass') fail(`case 3: deterministic contract expected pass, got '${first.status}' (${first.invalidReason || ''})`);
  let stable = true;
  for (let i = 0; i < 100; i += 1) {
    const again = B.evaluateContract(detContract, detCandidate, bytesOk, { nowMs: NOW });
    if (again.decisionHash !== first.decisionHash) { stable = false; break; }
    if (JSON.stringify(again.checkResults) !== JSON.stringify(first.checkResults)) { stable = false; break; }
  }
  if (!stable) fail('case 3: 100 evaluations were not byte-identical');
  else ok('case 3: 100 evaluations => byte-identical decision hash + ordered check results');

                                                                              
                                                  
  const B2 = await bundle('electron/boundedContracts.ts', 'boundedContracts_b');
  const fresh = B2.evaluateContract(detContract, detCandidate, bytesOk, { nowMs: NOW });
  if (fresh.decisionHash !== first.decisionHash) fail('case 3: fresh bundle produced a different decision hash');
  else ok('case 3: fresh re-import reproduces the same decision hash');

  const flipped = Uint8Array.from(bytesOk);
  flipped[0] = flipped[0] ^ 0xff;
  const flippedCandidate = mintCandidate(flipped);
  if (flippedCandidate.responseHash === detCandidate.responseHash) fail('case 3: flipped byte did not change responseHash');
  const flippedResult = B.evaluateContract(detContract, flippedCandidate, flipped, { nowMs: NOW });
  if (flippedResult.decisionHash === first.decisionHash) fail('case 3: flipped candidate byte did not change the decision hash');
  else ok('case 3: one flipped candidate byte changes response + decision hashes');

                                                                                
  const staleResult = B.evaluateContract(detContract, { ...detCandidate }, flipped, { nowMs: NOW });
  if (staleResult.status !== 'invalid' || staleResult.invalidReason !== 'response-hash-mismatch') {
    fail(`case 3: stale responseHash over new bytes must be invalid, got '${staleResult.status}'/${staleResult.invalidReason}`);
  } else ok('case 3: stale responseHash cannot reuse a pass (response-hash-mismatch => invalid)');

                                                                             
                                                                                  
  const theoremContract = mintContract();
  const passBytes = enc.encode('RESULT_OK');
  const failBytes = enc.encode('nope');
  const mintDecision = (id, passes) => {
    const bytes = passes ? passBytes : failBytes;
    return B.evaluateContract(theoremContract, mintCandidate(bytes, { candidateId: id, providerAttemptId: `at-${id}` }), bytes, { nowMs: NOW });
  };
  const decisionCache = { pass: {}, fail: {} };
  const decisionFor = (id, passes) => {
    const key = passes ? 'pass' : 'fail';
    if (!decisionCache[key][id]) decisionCache[key][id] = mintDecision(id, passes);
    return decisionCache[key][id];
  };
  const scores = [0, 1, 2];
  let theoremCases = 0;
  for (const basePass of [true, false]) {
    for (const c1Pass of [true, false]) {
      for (const c2Pass of [true, false]) {
        for (const baseScore of scores) for (const c1Score of scores) for (const c2Score of scores) {
          theoremCases += 1;
          const input = {
            baseline: { candidateId: 'base', decision: decisionFor('base', basePass), score: baseScore },
            candidates: [
              { candidateId: 'c1', decision: decisionFor('c1', c1Pass), score: c1Score },
              { candidateId: 'c2', decision: decisionFor('c2', c2Pass), score: c2Score },
            ],
            contractHash: theoremContract.contractHash,
          };
          const sel = B.selectWithBaseline(input);
          const passMap = { base: basePass, c1: c1Pass, c2: c2Pass };
          const scoreMap = { base: baseScore, c1: c1Score, c2: c2Score };
          if (sel.status === 'pass') {
            const chosen = sel.selectedCandidateId;
            if (!chosen) { fail('case 4: pass without selectedCandidateId'); continue; }
            if (chosen !== 'base') {
              if (!passMap[chosen]) fail(`case 4: selected non-baseline '${chosen}' did not pass all obligations`);
              if (!(scoreMap[chosen] > baseScore)) fail(`case 4: selected non-baseline '${chosen}' does not strictly beat baseline (${scoreMap[chosen]} vs ${baseScore})`);
              if (sel.baselinePreserved !== false) fail('case 4: non-baseline selection must set baselinePreserved false');
            } else {
              if (!basePass) fail('case 4: baseline selected but baseline did not pass');
              if (sel.baselinePreserved !== true) fail('case 4: baseline selection must set baselinePreserved true');
                                                                                        
              for (const cid of ['c1', 'c2']) {
                if (passMap[cid] && scoreMap[cid] > baseScore) fail(`case 4: baseline kept although '${cid}' passed and strictly beat it`);
              }
            }
          } else if (sel.status === 'abstain') {
            if (basePass) fail('case 4: abstained although baseline passed');
            for (const cid of ['c1', 'c2']) {
              if (passMap[cid] && scoreMap[cid] > baseScore) fail(`case 4: abstained although '${cid}' passed and strictly beat baseline`);
            }
            if (sel.baselinePreserved !== true) fail('case 4: abstain must preserve baseline');
          } else {
            fail(`case 4: unexpected selection status '${sel.status}'`);
          }
                                                                                  
          if (sel.status === 'pass' && sel.selectedCandidateId !== 'base') {
            if (scoreMap[sel.selectedCandidateId] === baseScore) fail('case 4: tie replaced baseline');
          }
        }
      }
    }
  }
  if (theoremCases !== 216) fail(`case 4: expected 216 exhaustive cases, ran ${theoremCases}`);
  ok(`case 4: baseline theorem holds over ${theoremCases} exhaustive cases (strict-beat, ties keep baseline, no-pass abstains)`);

                                                                             
  const plan = [
    { routeId: 'A', provider: 'openai', model: 'gpt-5.6-luna' },
    { routeId: 'B', provider: 'claude', model: 'claude-opus-4-8' },
    { routeId: 'C', provider: 'claude', model: 'claude-fable-5' },
  ];
  const budget = { maxCalls: 10, maxTokens: 100_000, maxWallMs: 600_000 };
                                                                                    
  const step0 = B.planCascade({ plan, outcomes: [], budget, usage: { calls: 0, tokens: 0, wallMs: 0 }, aborted: false });
  if (!step0.proceed || step0.nextRouteId !== 'A') fail(`case 5: first step must start A, got ${step0.nextRouteId}`);
  const afterA = [{ routeId: 'A', kind: 'decision', status: 'fail' }];
  const step1 = B.planCascade({ plan, outcomes: afterA, budget, usage: { calls: 1, tokens: 100, wallMs: 1000 }, aborted: false });
  if (!step1.proceed || step1.nextRouteId !== 'B') fail(`case 5: after A fails the next attempt must be B, got ${step1.nextRouteId}`);
  const afterB = [...afterA, { routeId: 'B', kind: 'decision', status: 'pass' }];
  const step2 = B.planCascade({ plan, outcomes: afterB, budget, usage: { calls: 2, tokens: 200, wallMs: 2000 }, aborted: false });
  if (step2.proceed) fail('case 5: cascade must stop on pass');
  if (step2.reason !== 'pass') fail(`case 5: stop reason must be 'pass', got '${step2.reason}'`);
  if (step2.attemptsSoFar !== 2) fail(`case 5: exactly two attempts (A,B), got ${step2.attemptsSoFar}`);
  if (step2.nextRouteId !== undefined) fail('case 5: C must never be consulted after B passes');
  if (step2.callsAvoided !== 1) fail(`case 5: callsAvoided must be 1 (C skipped), got ${step2.callsAvoided}`);
  ok('case 5: A fail -> B pass stops the cascade; C never starts; callsAvoided === 1');

  const stepAbort = B.planCascade({ plan, outcomes: afterA, budget, usage: { calls: 1, tokens: 100, wallMs: 1000 }, aborted: true });
  if (stepAbort.proceed || stepAbort.reason !== 'aborted' || stepAbort.nextRouteId !== undefined) {
    fail(`case 5: abort between A and B must stop with no next route (got proceed=${stepAbort.proceed}, reason=${stepAbort.reason})`);
  } else ok('case 5: abort between A and B => B and C never start');

                                                                              
                                          
  const afterAerr = [{ routeId: 'A', kind: 'provider_error', errorClass: 'rate_limit' }];
  const stepErr = B.planCascade({ plan, outcomes: afterAerr, budget, usage: { calls: 1, tokens: 100, wallMs: 1000 }, aborted: false });
  if (!stepErr.proceed || stepErr.nextRouteId !== 'B') fail('case 5: typed provider error on A must advance to B without a pass');
  const abstainOutcome = [{ routeId: 'A', kind: 'decision', status: 'abstain' }];
  const stepAbstain = B.planCascade({ plan, outcomes: abstainOutcome, budget, usage: { calls: 1, tokens: 100, wallMs: 1000 }, aborted: false });
  if (!stepAbstain.proceed || stepAbstain.nextRouteId !== 'B') fail('case 5: abstain is not a pass; cascade advances');
  ok('case 5: fail/abstain/typed provider errors stay distinct and none stops the plan as a pass');

                                                                             
                                                                            
                                                
  const tightBudget = { maxCalls: 4, maxTokens: 100_000, maxWallMs: 600_000 };
  const usageAfterA = { calls: 3, tokens: 300, wallMs: 3000 };
  const stepBudgetB = B.planCascade({ plan, outcomes: afterA, budget: tightBudget, usage: usageAfterA, aborted: false });
  if (!stepBudgetB.proceed || stepBudgetB.nextRouteId !== 'B') fail('case 6: 3 of 4 calls used must still allow B');
  const usageAfterB = { calls: 4, tokens: 400, wallMs: 4000 };
  const stepBudgetDone = B.planCascade({ plan, outcomes: afterB, budget: tightBudget, usage: usageAfterB, aborted: false });
  if (stepBudgetDone.proceed) fail('case 6: cascade must stop after B (pass) with the envelope fully counted');
  ok('case 6: three A transports + one B transport count against one shared envelope');

  const exhaustedCalls = B.planCascade({ plan, outcomes: afterA, budget: { maxCalls: 3, maxTokens: 100_000, maxWallMs: 600_000 }, usage: usageAfterA, aborted: false });
  if (exhaustedCalls.proceed || exhaustedCalls.reason !== 'budget_exhausted') {
    fail(`case 6: calls dimension at cap must stop before B starts (got ${exhaustedCalls.reason})`);
  }
  const exhaustedTokens = B.planCascade({ plan, outcomes: afterA, budget: { maxCalls: 10, maxTokens: 300, maxWallMs: 600_000 }, usage: usageAfterA, aborted: false });
  if (exhaustedTokens.proceed || exhaustedTokens.reason !== 'budget_exhausted') {
    fail(`case 6: tokens dimension at cap must stop before B starts (got ${exhaustedTokens.reason})`);
  }
  const exhaustedWall = B.planCascade({ plan, outcomes: afterA, budget: { maxCalls: 10, maxTokens: 100_000, maxWallMs: 3000 }, usage: usageAfterA, aborted: false });
  if (exhaustedWall.proceed || exhaustedWall.reason !== 'budget_exhausted') {
    fail(`case 6: wall-clock dimension at cap must stop before B starts (got ${exhaustedWall.reason})`);
  }
  ok('case 6: exceeding ANY budget dimension (calls/tokens/wallMs) stops before another attempt starts');

  const malformed = B.planCascade({ plan, outcomes: [{ routeId: 'Z', kind: 'decision', status: 'fail' }], budget, usage: { calls: 0, tokens: 0, wallMs: 0 }, aborted: false });
  if (malformed.proceed || malformed.reason !== 'invalid_input') fail('case 6: unknown route in outcomes must fail closed (invalid_input, no attempt)');
  else ok('case 6: malformed planning input fails closed and starts nothing');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) { console.error(`check-bounded-contracts: ${failures} failure(s)`); process.exit(1); }
console.log('check-bounded-contracts: OK (invalid preconditions, mutation catch, determinism, baseline theorem, cascade stop, budget accounting)');
