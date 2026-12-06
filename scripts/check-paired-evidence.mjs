                                                                                    
  
                                                                              
                                                                             
  
                                                                               
  
                                                                                
                
                                                                             
                                                                              
                                                                         












  
                                                                                 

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

const tmp = mkdtempSync(join(tmpdir(), 'apex-evid-'));
let bundleSeq = 0;
const EVIDENCE_SRC = readFileSync(join(electronDir, 'pairedEvidence.ts'), 'utf8');

                                                                               
                                                                                   
async function bundleCombined(tag, mutatedSource) {
  const outfile = join(tmp, `${tag}_${bundleSeq++}.mjs`);
  const plugins = [];
  let spec = './pairedEvidence.js';
  if (mutatedSource !== undefined) {
    spec = 'virtual:evidence';
    plugins.push({
      name: 'mutant-evidence',
      setup(b) {
        b.onResolve({ filter: /^virtual:evidence$/ }, () => ({ path: 'evidence', namespace: 'mutant' }));
        b.onLoad({ filter: /.*/, namespace: 'mutant' }, () => ({
          contents: mutatedSource, loader: 'ts', resolveDir: electronDir,
        }));
      },
    });
  }
  await build({
    stdin: {
      contents: `export * from '${spec}';\nexport { auditCorpus, DEFAULT_CORPUS_POLICY } from './evaluationCorpus.js';\n`,
      resolveDir: electronDir, sourcefile: 'combined.ts', loader: 'ts',
    },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent', plugins,
  });
  return import(pathToFileURL(outfile).href);
}
async function bundleMutated(edits, tag) {
  let mutated = EVIDENCE_SRC;
  for (const [from, to] of edits) {
    if (!mutated.includes(from)) throw new Error(`mutation ${tag}: anchor not found: ${from.slice(0, 70)}`);
    mutated = mutated.replace(from, to);
  }
  if (mutated === EVIDENCE_SRC) throw new Error(`mutation ${tag} did not change the source`);
  return bundleCombined(`mutant_${tag}`, mutated);
}

const twin = (over = {}) => ({
  twinId: 't', familyId: 'f', sourceRoot: 's', parentIds: [],
  split: 'train', relationBodyHash: 'r', sealedPayloadHash: 'p', ...over,
});

try {
  const E = await bundleCombined('base');
  for (const fn of ['createEvidenceLedger', 'openEvidence', 'observePair', 'verifyEvidenceSeal', 'eValueOf', 'logEValueOf', 'decidePromotion']) {
    if (typeof E[fn] !== 'function') fail(`pairedEvidence.ts must export ${fn}`);
  }
  if (failures) process.exit(1);
  ok('case 1: pure surface exported');

  const ledger = E.createEvidenceLedger();
  const runSeq = (outcomes, led = ledger) => outcomes.reduce((s, o) => E.observePair(led, s, o), E.openEvidence(led));

                                                                              
  const a = runSeq([1, 1, -1, 1, -1, 1]);
  const b = runSeq([-1, 1, 1, 1, 1, -1]);
  if (Math.abs(E.logEValueOf(a) - E.logEValueOf(b)) > 1e-12) {
    fail('case 2: wealth must depend only on the counts, not their order');
  } else ok('case 2: wealth depends only on win/loss counts, never on order');

                                                                               
  const withTies = runSeq([1, 0, 0, 1, 0, -1, 0, 1, -1, 1]);
  const withoutTies = runSeq([1, 1, -1, 1, -1, 1]);
  if (Math.abs(E.logEValueOf(withTies) - E.logEValueOf(withoutTies)) > 1e-12) {
    fail('case 3: ties must leave wealth unchanged');
  } else ok('case 3: ties leave wealth unchanged (the null is conditional on informativeness)');
  if (E.informativePairs(withTies) !== 6 || withTies.ties !== 4) fail('case 3b: tie accounting wrong');
  else ok('case 3b: informative and tie counts are tracked separately');

                                                                               
  if (!E.verifyEvidenceSeal(ledger, a)) fail('case 4: an honest state must verify');
  else ok('case 4: an honest sealed state verifies');
  for (const tamper of [{ wins: a.wins + 40 }, { losses: 0 }, { ties: 99 }, { seal: 'deadbeef' }, { ledgerId: 'other' }]) {
    if (E.verifyEvidenceSeal(ledger, { ...a, ...tamper })) {
      fail(`case 4b: a tampered state must not verify: ${JSON.stringify(tamper)}`);
    }
  }
  ok('case 4b: any edit to the counts, seal, or ledger id fails verification');
  const other = E.createEvidenceLedger();
  if (E.verifyEvidenceSeal(other, a)) fail('case 4c: a state sealed by one ledger must not verify under another');
  else ok('case 4c: cross-ledger states are refused');
  const throwaway = E.createEvidenceLedger();
  const revocable = runSeq([1, 1], throwaway);
  E.revokeEvidenceLedger(throwaway);
  if (E.verifyEvidenceSeal(throwaway, revocable)) fail('case 4d: revocation must invalidate prior seals');
  else ok('case 4d: revoking a ledger invalidates its sealed states');

                                                                               
  if ('logWealths' in a || 'logWealth' in a) {
    fail('case 5: the state must not persist wealth; wealth must be recomputed from the counts');
  } else ok('case 5: the sealed state carries counts only, so there is no wealth field to inflate');
  const forged = { ...a, logWealths: [50, 50, 50, 50, 50] };
  if (E.eValueOf(forged) !== E.eValueOf(a)) fail('case 5b: an injected wealth field must be ignored');
  else ok('case 5b: an injected wealth field is ignored entirely');
                                                  
  let chained = null;
  try { chained = E.observePair(ledger, { ...a, wins: 500 }, 1); } catch { chained = null; }
  if (chained !== null) fail('case 5c: observing onto an unverified state must throw');
  else ok('case 5c: an unsealed prior state cannot seed a new observation');

                                                                               
  const seven = runSeq([1, 1, 1, 1, 1, 1, 1]);
  const six = runSeq([1, 1, 1, 1, 1, 1]);
  if (!(E.logEValueOf(six) < Math.log(20)) || !(E.logEValueOf(seven) >= Math.log(20))) {
    fail(`case 6: at alpha=0.05 the threshold should first be crossed near 7 straight wins (6 -> ${E.eValueOf(six).toFixed(2)}, 7 -> ${E.eValueOf(seven).toFixed(2)})`);
  } else ok(`case 6: 6 straight wins is below and 7 is above the alpha=0.05 threshold (${E.eValueOf(six).toFixed(1)} -> ${E.eValueOf(seven).toFixed(1)})`);

                                                                               
  const huge = runSeq(Array.from({ length: 2000 }, () => 1));
  if (!Number.isFinite(E.eValueOf(huge))) fail('case 7: overwhelming evidence must saturate, not become Infinity');
  else if (E.eValueOf(huge) !== Number.MAX_VALUE) fail('case 7: overwhelming evidence must saturate at MAX_VALUE');
  else ok('case 7: overwhelming evidence saturates finitely (a gate rejecting non-finite input cannot be tripped by strength)');

                                                                               
  const cleanCorpus = [];
  for (let i = 0; i < 12; i += 1) {
    cleanCorpus.push(twin({ twinId: `tr-${i}`, familyId: `f${i}`, sourceRoot: `s${i}`, split: 'train', relationBodyHash: `r${i}`, sealedPayloadHash: `ptr${i}` }));
    cleanCorpus.push(twin({ twinId: `va-${i}`, familyId: `fv${i}`, sourceRoot: `sv${i}`, split: 'validation', relationBodyHash: `rv${i}`, sealedPayloadHash: `pva${i}` }));
    cleanCorpus.push(twin({ twinId: `te-${i}`, familyId: `ft${i}`, sourceRoot: `st${i}`, split: 'test', relationBodyHash: `rt${i}`, sealedPayloadHash: `pte${i}`, generationId: 'gen-7' }));
  }
  const goodAudit = E.auditCorpus(cleanCorpus, E.DEFAULT_CORPUS_POLICY);
  if (!goodAudit.clean) fail(`promotion fixture corpus must be clean, got ${JSON.stringify(goodAudit.violations.map((v) => v.kind))}`);

  const strongEvidence = runSeq(Array.from({ length: 14 }, () => 1));
  const outcomes = [
    { relationId: 'rel-uptake', critical: true, incumbentStatus: 'fail', candidateStatus: 'pass' },
    { relationId: 'rel-invariance', critical: true, incumbentStatus: 'pass', candidateStatus: 'pass' },
    { relationId: 'rel-recovery', critical: false, incumbentStatus: 'fail', candidateStatus: 'fail' },
  ];
  const baseInput = (over = {}) => ({
    candidateProgramHash: 'prog-candidate', incumbentProgramHash: 'prog-incumbent',
    corpusAudit: goodAudit, relationOutcomes: outcomes, evidence: strongEvidence,
    trustedEvaluationRoot: 'root-host-owned', exposedTestGenerationId: 'gen-7',
    testExposureCount: 1, candidateFrozenBeforeTest: true,
    incumbentCostUsd: 1.0, candidateCostUsd: 1.1, ...over,
  });

                                                                               
  const good = E.decidePromotion(baseInput(), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (!good.accepted) fail(`case 8: a well-evidenced promotion must be accepted, got ${JSON.stringify(good.reasons)}`);
  else ok('case 8: a clean corpus, sealed evidence over threshold, and no critical regression promotes');
  if (JSON.stringify(good.measured.repairs) !== JSON.stringify(['rel-uptake'])) fail('case 8b: repairs must be measured');
  else ok('case 8b: repairs are measured from the relation outcomes');

                                                                               
  const oneWin = runSeq([1]);
  const loose = E.decidePromotion(baseInput({ evidence: oneWin }), { alpha: 0.9, minInformativePairs: 1, maxCostRatio: 2 }, ledger);
  if (loose.accepted) fail('case 9: alpha=0.9 with one paired coin flip must never promote');
  else if (!loose.reasons.includes('alpha-out-of-range') || !loose.reasons.includes('min-pairs-below-floor')) {
    fail(`case 9: expected alpha-out-of-range and min-pairs-below-floor, got ${JSON.stringify(loose.reasons)}`);
  } else ok('case 9: alpha above the ceiling and a sample floor below the minimum are both refused');
  const fewPairs = E.decidePromotion(baseInput({ evidence: runSeq([1, 1, 1, 1, 1, 1, 1, 1, 1]) }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (fewPairs.accepted || !fewPairs.reasons.includes('insufficient-informative-pairs')) {
    fail(`case 9b: 9 informative pairs must fail the 12 minimum, got ${JSON.stringify(fewPairs.reasons)}`);
  } else ok('case 9b: crossing the threshold early does not waive the minimum informative sample');
  const weak = E.decidePromotion(baseInput({ evidence: runSeq([...Array(7).fill(1), ...Array(6).fill(-1)]) }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (weak.accepted || !weak.reasons.includes('evidence-threshold-not-reached')) {
    fail(`case 9c: 7 wins and 6 losses must not clear alpha=0.05, got ${JSON.stringify(weak.reasons)}`);
  } else ok('case 9c: a near-even record does not clear the evidence threshold');

                                                                               
  const leaky = E.auditCorpus([...cleanCorpus,
    twin({ twinId: 'leak-a', familyId: 'fLeak', sourceRoot: 'sLeak', split: 'train', relationBodyHash: 'rLeak', sealedPayloadHash: 'SHARED' }),
    twin({ twinId: 'leak-b', familyId: 'fLeak2', sourceRoot: 'sLeak2', split: 'test', relationBodyHash: 'rLeak2', sealedPayloadHash: 'SHARED', generationId: 'gen-7' }),
  ], E.DEFAULT_CORPUS_POLICY);
  if (leaky.clean) fail('case 10: the leaky fixture must not audit clean');
  const dirty = E.decidePromotion(baseInput({ corpusAudit: leaky }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (dirty.accepted || !dirty.reasons.includes('corpus-not-clean')) {
    fail(`case 10: a leaky corpus must block promotion, got ${JSON.stringify(dirty.reasons)}`);
  } else ok('case 10: a leaky corpus blocks promotion; the caller cannot supply a leakage count at all');
                                                   
  if ('leakageViolations' in baseInput() || 'criticalRegressions' in baseInput()) {
    fail('case 10b: the gate must not accept caller-supplied leakage or regression counts');
  } else ok('case 10b: the promotion input has no leakage or regression count field to falsify');

                                                                               
  const regressed = E.decidePromotion(baseInput({
    relationOutcomes: [...outcomes, { relationId: 'rel-protected', critical: true, incumbentStatus: 'pass', candidateStatus: 'fail' }],
  }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (regressed.accepted || !regressed.reasons.includes('critical-regression')) {
    fail(`case 11: a critical regression must veto promotion, got ${JSON.stringify(regressed.reasons)}`);
  } else if (JSON.stringify(regressed.measured.criticalRegressions) !== JSON.stringify(['rel-protected'])) {
    fail('case 11: the regressing relation must be named');
  } else ok('case 11: a protected critical regression vetoes promotion and is named');
  const nonCritical = E.decidePromotion(baseInput({
    relationOutcomes: [...outcomes, { relationId: 'rel-minor', critical: false, incumbentStatus: 'pass', candidateStatus: 'fail' }],
  }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (!nonCritical.accepted) fail(`case 11b: a NON-critical regression must not veto, got ${JSON.stringify(nonCritical.reasons)}`);
  else if (!nonCritical.measured.regressions.includes('rel-minor')) fail('case 11b: a non-critical regression must still be recorded');
  else ok('case 11b: a non-critical regression is recorded but does not veto');
  if (E.decidePromotion(baseInput({ relationOutcomes: [] }), E.DEFAULT_PROMOTION_POLICY, ledger).accepted) {
    fail('case 11c: promotion with no relational evidence must be refused');
  } else ok('case 11c: promotion with no relational evidence is refused');

                                                                               
  const genCases = [
    ['reused generation', { testExposureCount: 2 }, 'test-generation-reused'],
    ['wrong generation', { exposedTestGenerationId: 'gen-other' }, 'exposed-generation-not-in-corpus'],
    ['unfrozen candidate', { candidateFrozenBeforeTest: false }, 'candidate-not-frozen'],
    ['no evaluation root', { trustedEvaluationRoot: '' }, 'missing-trusted-evaluation-root'],
    ['same program', { candidateProgramHash: 'prog-incumbent' }, 'same-program-hash'],
    ['cost blowout', { candidateCostUsd: 9 }, 'cost-budget-exceeded'],
  ];
  for (const [label, over, expected] of genCases) {
    const d = E.decidePromotion(baseInput(over), E.DEFAULT_PROMOTION_POLICY, ledger);
    if (d.accepted || !d.reasons.includes(expected)) {
      fail(`case 12 (${label}): expected ${expected}, got ${JSON.stringify(d.reasons)}`);
    }
  }
  ok('case 12: exposure count, generation identity, freeze, evaluation root, program identity and cost all fail closed');

                                                                               
  const forgedPromotion = E.decidePromotion(baseInput({
    evidence: { ...oneWin, wins: 5000 },
  }), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (forgedPromotion.accepted || !forgedPromotion.reasons.includes('evidence-seal-invalid')) {
    fail(`case 13: a forged evidence state must be refused, got ${JSON.stringify(forgedPromotion.reasons)}`);
  } else ok('case 13: inflating the win count breaks the seal and blocks promotion');

                                                                                
  const d1 = E.decidePromotion(baseInput(), E.DEFAULT_PROMOTION_POLICY, ledger);
  const d2 = E.decidePromotion(baseInput(), E.DEFAULT_PROMOTION_POLICY, ledger);
  if (d1.decisionHash !== d2.decisionHash) fail('case 14: identical inputs must produce an identical decisionHash');
  else ok('case 14: the promotion decision is deterministic');
  if (d1.decisionHash === regressed.decisionHash) fail('case 14b: a different outcome must hash differently');
  else ok('case 14b: the decisionHash discriminates outcomes');

                                                                              
                                                                               
  const M1 = await bundleMutated([
    ['  const alphaValid = Number.isFinite(requestedAlpha) && requestedAlpha > 0 && requestedAlpha <= ABSOLUTE_MAX_ALPHA;',
     '  const alphaValid = Number.isFinite(requestedAlpha) && requestedAlpha > 0 && requestedAlpha < 1;'],
    ['  const minPairsValid = Number.isInteger(requestedMinPairs) && requestedMinPairs >= ABSOLUTE_MIN_INFORMATIVE_PAIRS;',
     '  const minPairsValid = Number.isInteger(requestedMinPairs) && requestedMinPairs >= 1;'],
  ], 'drop-alpha-ceiling');
  const mLedger = M1.createEvidenceLedger();
  const mOneWin = M1.observePair(mLedger, M1.openEvidence(mLedger), 1);
  const m1 = M1.decidePromotion(
    { ...baseInput(), evidence: mOneWin, corpusAudit: M1.auditCorpus(cleanCorpus, M1.DEFAULT_CORPUS_POLICY) },
    { alpha: 0.9, minInformativePairs: 1, maxCostRatio: 2 }, mLedger);
  if (!m1.accepted) {
    fail(`case 20: the mutant should promote on one coin flip at alpha=0.9, got ${JSON.stringify(m1.reasons)}; this gate proves nothing`);
  } else ok('case 20: mutant without the alpha ceiling promotes on a single coin flip => this gate would catch it');

                                                                               
  const M2 = await bundleMutated([
    ["  if (!audit || audit.clean !== true || corpusViolations !== 0) reasons.add('corpus-not-clean');",
     '  void corpusViolations;'],
  ], 'drop-corpus-clean');
  const m2Ledger = M2.createEvidenceLedger();
  const m2Evidence = Array.from({ length: 14 }, () => 1)
    .reduce((s, o) => M2.observePair(m2Ledger, s, o), M2.openEvidence(m2Ledger));
  const m2 = M2.decidePromotion(
    { ...baseInput(), evidence: m2Evidence, corpusAudit: M2.auditCorpus([...cleanCorpus,
      twin({ twinId: 'lk-a', familyId: 'fl', sourceRoot: 'sl', split: 'train', relationBodyHash: 'rl', sealedPayloadHash: 'SHARED' }),
      twin({ twinId: 'lk-b', familyId: 'fl2', sourceRoot: 'sl2', split: 'test', relationBodyHash: 'rl2', sealedPayloadHash: 'SHARED', generationId: 'gen-7' }),
    ], M2.DEFAULT_CORPUS_POLICY) },
    M2.DEFAULT_PROMOTION_POLICY, m2Ledger);
  if (!m2.accepted) {
    fail(`case 21: the mutant should promote on a leaky corpus, got ${JSON.stringify(m2.reasons)}; this gate proves nothing`);
  } else ok('case 21: mutant without the corpus requirement promotes against duplicated test data => this gate would catch it');

                                                                               
  const M3 = await bundleMutated([
    ['  const sealed = !!evidence && (ledger ? verifyEvidenceSeal(ledger, evidence) : countsWellFormed(evidence));',
     '  const sealed = !!evidence;'],
  ], 'drop-seal-check');
  const m3Ledger = M3.createEvidenceLedger();
  const m3Honest = M3.observePair(m3Ledger, M3.openEvidence(m3Ledger), 1);
  const m3 = M3.decidePromotion(
    { ...baseInput(), evidence: { ...m3Honest, wins: 5000 },
      corpusAudit: M3.auditCorpus(cleanCorpus, M3.DEFAULT_CORPUS_POLICY) },
    M3.DEFAULT_PROMOTION_POLICY, m3Ledger);
  if (!m3.accepted) {
    fail(`case 22: the mutant should promote on a forged win count, got ${JSON.stringify(m3.reasons)}; this gate proves nothing`);
  } else ok('case 22: mutant without the seal check promotes on a forged win count => this gate would catch it');

                                                                               
  const imports = [...EVIDENCE_SRC.matchAll(/^\s*import[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
  const allowed = new Set(['node:crypto', './boundedContracts.js', './evaluationCorpus.js']);
  const illegal = imports.filter((i) => !allowed.has(i));
  if (illegal.length) fail(`case 30: illegal imports: ${illegal.join(', ')}`);
  else ok('case 30: imports limited to node:crypto and the two sibling pure modules');
  const code = EVIDENCE_SRC.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  const forbidden = [
    [/\bDate\.now\(|new Date\(/, 'host clock'],
    [/\brequire\(/, 'CommonJS require'],
    [/node:(fs|child_process|net|http|https|os|worker_threads)/, 'host module'],
    [/from\s+'electron'|\bipcMain\b|\bBrowserWindow\b/, 'electron surface'],
    [/\bMath\.random\(/, 'unseeded randomness outside the ledger factory'],
  ];
  const hits = forbidden.filter(([re]) => re.test(code)).map(([, label]) => label);
  if (hits.length) fail(`case 30b: module reaches ${hits.join(', ')}`);
  else ok('case 30b: no clock, filesystem, process, network, or electron access in code');
                                                                              
  const randomUses = [...code.matchAll(/randomBytes\(/g)].length;
  if (randomUses !== 2) fail(`case 30c: randomBytes must appear exactly twice (ledger id + secret), found ${randomUses}`);
  else ok('case 30c: randomness is confined to the ledger factory');

} catch (err) {
  fail(`unexpected error: ${err && err.stack ? err.stack : err}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-paired-evidence: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-paired-evidence: OK (no forgeable wealth, alpha ceiling, sample floor, measured leakage and regressions)');
