                                                                            
  
                                                                                  
                                                                        
                                                         

                                                                            
                            
                                                              
                                                                               
                                                                              
                    
                                                                          
                                           

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-bcfalse-'));
try {
  const outfile = join(tmp, 'boundedContracts.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'boundedContracts.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const B = await import(pathToFileURL(outfile).href);
  const source = readFileSync(join(root, 'electron', 'boundedContracts.ts'), 'utf8');

  const enc = new TextEncoder();
  const NOW = 1_700_000_000_000;
  const mintContract = (checks, over = {}) => {
    const body = {
      id: 'c1', version: 1, origin: 'operator', checks,
      maxInputBytes: 4096, maxChecks: 8, deadlineMs: NOW + 60_000, ...over,
    };
    return { ...body, contractHash: B.computeContractHash(body) };
  };
  const mintCandidate = (bytes, over = {}) => ({
    candidateId: 'cand1', providerAttemptId: 'attempt1', provider: 'claude',
    model: 'claude-opus-4-8', responseHash: B.computeResponseHash(bytes),
    terminalReceiptIds: [], usage: { inputTokens: 1, outputTokens: 1, transportAttempts: 1 },
    ...over,
  });

                                                                              
  const expectedKinds = [
    'exact_value', 'regex', 'json_field_equals', 'substring_required',
    'substring_forbidden', 'format_json', 'byte_length_max', 'trusted_oracle_receipt',
  ];
  const kinds = Array.isArray(B.CONTRACT_CHECK_KINDS) ? [...B.CONTRACT_CHECK_KINDS] : [];
  if (JSON.stringify(kinds) !== JSON.stringify(expectedKinds)) {
    fail(`CONTRACT_CHECK_KINDS drifted: ${JSON.stringify(kinds)}`);
  }
  for (const kind of kinds) {
    if (/truth|semantic|claim|opinion|judge|llm|critic/i.test(kind)) {
      fail(`check kind '${kind}' names a semantic-truth capability; only mechanical checks are allowed`);
    }
  }
  ok('check-kind roster is the 8 mechanical kinds; none claims semantic truth');

                                                                              
  const quote = 'the moon is made of cheese';
  const quoteContract = mintContract([{ kind: 'substring_required', checkId: 'q1', value: quote }]);
  const withQuote = enc.encode(`Source says: "${quote}" (citation)`);
  const presence = B.evaluateContract(quoteContract, mintCandidate(withQuote), withQuote, { nowMs: NOW });
  if (presence.status !== 'pass') fail(`substring presence should pass mechanically, got '${presence.status}'`);
  const evid = presence.checkResults[0]?.evidenceRefs || [];
  if (!evid.includes('presence-only')) fail(`substring pass must carry the 'presence-only' evidence marker, got ${JSON.stringify(evid)}`);
  const paraphrase = enc.encode('Source says the moon consists of dairy products');
  const noPresence = B.evaluateContract(quoteContract, mintCandidate(paraphrase), paraphrase, { nowMs: NOW });
  if (noPresence.status !== 'fail') fail(`paraphrase lacks the exact quote and must fail, got '${noPresence.status}'`);
  ok('substring/quote checks prove exact presence only (marker present; paraphrase fails; truth never asserted)');

                                                                              
  const wellFormed = enc.encode(JSON.stringify({ answer: 42, confidence: 'high' }));
  const emptyContract = mintContract([]);
  const zeroObligation = B.evaluateContract(emptyContract, mintCandidate(wellFormed), wellFormed, { nowMs: NOW });
  if (zeroObligation.status !== 'invalid') fail(`zero obligations must be 'invalid' even for a well-formed answer, got '${zeroObligation.status}'`);
  if (zeroObligation.invalidReason !== 'zero-obligations') fail(`expected invalidReason 'zero-obligations', got '${zeroObligation.invalidReason}'`);
  ok('a well-formed answer with zero obligations is invalid, never well-formed-only success');

                                                                              
  const exportNames = Object.keys(B);
  for (const name of exportNames) {
    if (/independen/i.test(name)) fail(`export '${name}' offers an independence surface; none may exist`);
  }
  if (/independen/i.test(source)) fail('source mentions independence; same-lineage output must never be able to claim it');
  ok(`exports inspection (${exportNames.length} exports) + source scan: no independence flag surface exists`);

                                                                               
                                                                              
  const inertContract = mintContract([{ kind: 'substring_required', checkId: 'k1', value: 'RESULT_OK' }]);
  const inertBytes = enc.encode('RESULT_OK');
  const clean = B.evaluateContract(inertContract, mintCandidate(inertBytes), inertBytes, { nowMs: NOW });
  const sprayedCandidate = mintCandidate(inertBytes);
  sprayedCandidate.independentReview = true;
  sprayedCandidate.reviewerLineage = 'external';
  const sprayedContract = { ...inertContract };
  sprayedContract.independentReview = true;
  const sprayed = B.evaluateContract(sprayedContract, sprayedCandidate, inertBytes, { nowMs: NOW });
  if (sprayed.decisionHash !== clean.decisionHash) fail('injected extra flags changed the decision hash; envelope flags must be inert');
  if ('independentReview' in sprayed) fail('injected flag leaked into the receipt');
  ok('injected candidate-authored flags are inert: identical decision hash, nothing leaks into the receipt');

                                                                              
  const statuses = Array.isArray(B.CONTRACT_STATUSES) ? [...B.CONTRACT_STATUSES] : [];
  if (JSON.stringify(statuses) !== JSON.stringify(['pass', 'fail', 'abstain', 'invalid'])) {
    fail(`CONTRACT_STATUSES drifted: ${JSON.stringify(statuses)}`);
  }
  if (/['"](verified|unverified|proven|truth)['"]/.test(source)) {
    fail("source defines a truth-claim status literal; statuses must stay pass/fail/abstain/invalid");
  }
  for (const receipt of [presence, noPresence, zeroObligation, clean, sprayed]) {
    if (!statuses.includes(receipt.status)) fail(`receipt carried out-of-roster status '${receipt.status}'`);
  }
  ok('status roster is pass/fail/abstain/invalid; no path upgrades to a truth claim');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) { console.error(`check-bounded-contract-false-success: ${failures} failure(s)`); process.exit(1); }
console.log('check-bounded-contract-false-success: OK (presence-only quotes, zero-obligation invalid, no independence surface, no truth upgrade)');
