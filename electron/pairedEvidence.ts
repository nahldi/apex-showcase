                                                                                     
  
                                                                                
                                                                           
                                                                              
                                                                  
                                                              
                                                                           
                 
  
                  
                                                                               
                                                                                
                                                                   






  
                             
                                                                               
                                                                  
  
                                                                                 
                                                                                 
                                                                               
                                                         










  
                                                        
                                                                               
                                                                           
                                                                   
                                                                              
                                                                           
                    





import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { canonicalJson, sha256Hex } from './boundedContracts.js';
import type { CorpusAudit } from './evaluationCorpus.js';

// ---------------------------------------------------------------------------
//                        
// ---------------------------------------------------------------------------

                                                                 
export const DEFAULT_BETTING_FRACTIONS: readonly number[] = Object.freeze([0.1, 0.25, 0.5, 0.75, 0.9]);

export const MAX_BETTING_FRACTIONS = 16;

                                                                            
export type PairedOutcome = -1 | 0 | 1;

export interface EvidenceLedger {
  readonly ledgerId: string;
  readonly lambdas: readonly number[];
}

export interface SealedEvidenceState {
  ledgerId: string;
  lambdas: readonly number[];
  wins: number;
  losses: number;
  ties: number;
                                                                  
  seal: string;
}

const LEDGER_SECRETS = new WeakMap<EvidenceLedger, Buffer>();
const EVIDENCE_SEAL_DOMAIN = 'apex-paired-evidence-seal-v1';
const PROMOTION_DECISION_DOMAIN = 'apex-cognitive-promotion-v1';

function validateLambdas(lambdas: readonly number[]): void {
  if (!Array.isArray(lambdas) || lambdas.length === 0) {
    throw new TypeError('at least one betting fraction is required');
  }
  if (lambdas.length > MAX_BETTING_FRACTIONS) {
    throw new TypeError('too many betting fractions');
  }
  for (const lambda of lambdas) {
    if (!Number.isFinite(lambda) || lambda <= 0 || lambda >= 1) {
      throw new TypeError('betting fractions must lie strictly inside (0,1)');
    }
  }
}

   
                                                                      
                                                                        
                                    
   
export function createEvidenceLedger(options?: { lambdas?: readonly number[] }): EvidenceLedger {
  const lambdas = options?.lambdas ? [...options.lambdas] : [...DEFAULT_BETTING_FRACTIONS];
  validateLambdas(lambdas);
  const ledger: EvidenceLedger = Object.freeze({
    ledgerId: randomBytes(16).toString('hex'),
    lambdas: Object.freeze(lambdas),
  });
  LEDGER_SECRETS.set(ledger, randomBytes(32));
  return ledger;
}

                                                                      
export function revokeEvidenceLedger(ledger: EvidenceLedger): void {
  LEDGER_SECRETS.delete(ledger);
}

function sealPreimage(state: Omit<SealedEvidenceState, 'seal'>): string {
  return EVIDENCE_SEAL_DOMAIN + '\n' + canonicalJson({
    ledgerId: state.ledgerId,
    lambdas: state.lambdas,
    wins: state.wins,
    losses: state.losses,
    ties: state.ties,
  });
}

function sealFor(ledger: EvidenceLedger, state: Omit<SealedEvidenceState, 'seal'>): string {
  const secret = LEDGER_SECRETS.get(ledger);
  if (!secret) throw new Error('evidence ledger has been revoked');
  return createHmac('sha256', secret).update(sealPreimage(state)).digest('hex');
}

function countsWellFormed(state: SealedEvidenceState): boolean {
  if (!state || typeof state !== 'object') return false;
  if (typeof state.ledgerId !== 'string' || !state.ledgerId.trim()) return false;
  if (typeof state.seal !== 'string' || !state.seal.trim()) return false;
  for (const count of [state.wins, state.losses, state.ties]) {
    if (!Number.isInteger(count) || count < 0 || count > Number.MAX_SAFE_INTEGER) return false;
  }
  try {
    validateLambdas(state.lambdas);
  } catch {
    return false;
  }
  return true;
}

                                                                          
export function verifyEvidenceSeal(ledger: EvidenceLedger, state: SealedEvidenceState): boolean {
  if (!countsWellFormed(state)) return false;
  if (state.ledgerId !== ledger.ledgerId) return false;
  if (state.lambdas.length !== ledger.lambdas.length) return false;
  for (let i = 0; i < state.lambdas.length; i += 1) {
    if (state.lambdas[i] !== ledger.lambdas[i]) return false;
  }
  let expected: string;
  try {
    expected = sealFor(ledger, {
      ledgerId: state.ledgerId, lambdas: state.lambdas,
      wins: state.wins, losses: state.losses, ties: state.ties,
    });
  } catch {
    return false;
  }
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(state.seal, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

                                            
export function openEvidence(ledger: EvidenceLedger): SealedEvidenceState {
  const body = { ledgerId: ledger.ledgerId, lambdas: ledger.lambdas, wins: 0, losses: 0, ties: 0 };
  return { ...body, seal: sealFor(ledger, body) };
}

   
                                                                             
                                                                                
   
export function observePair(
  ledger: EvidenceLedger,
  state: SealedEvidenceState,
  outcome: PairedOutcome,
): SealedEvidenceState {
  if (outcome !== -1 && outcome !== 0 && outcome !== 1) throw new TypeError('invalid paired outcome');
  if (!verifyEvidenceSeal(ledger, state)) throw new Error('evidence state failed seal verification');
  const body = {
    ledgerId: state.ledgerId,
    lambdas: state.lambdas,
    wins: state.wins + (outcome === 1 ? 1 : 0),
    losses: state.losses + (outcome === -1 ? 1 : 0),
    ties: state.ties + (outcome === 0 ? 1 : 0),
  };
  return { ...body, seal: sealFor(ledger, body) };
}

// ---------------------------------------------------------------------------
//                                                                       
// ---------------------------------------------------------------------------

function logSumExp(values: readonly number[]): number {
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) if (v > max) max = v;
  if (max === Number.NEGATIVE_INFINITY) return max;
  let sum = 0;
  for (const v of values) sum += Math.exp(v - max);
  return max + Math.log(sum);
}

                                                                                
export function logEValueOf(state: SealedEvidenceState): number {
  const logs = state.lambdas.map(
    (lambda) => state.wins * Math.log1p(lambda) + state.losses * Math.log1p(-lambda),
  );
  return logSumExp(logs) - Math.log(state.lambdas.length);
}

   
                                                                              
                                                                            
                                                      
   
export function eValueOf(state: SealedEvidenceState): number {
  const logE = logEValueOf(state);
  if (!Number.isFinite(logE)) return logE > 0 ? Number.MAX_VALUE : 0;
  if (logE >= Math.log(Number.MAX_VALUE)) return Number.MAX_VALUE;
  return Math.exp(logE);
}

export function informativePairs(state: SealedEvidenceState): number {
  return state.wins + state.losses;
}

// ---------------------------------------------------------------------------
//                                                        
// ---------------------------------------------------------------------------

export type RelationStatusForPromotion = 'pass' | 'fail';

export interface RelationOutcome {
  relationId: string;
                                                                           
  critical: boolean;
  incumbentStatus: RelationStatusForPromotion;
  candidateStatus: RelationStatusForPromotion;
}

export interface PromotionPolicy {
                                                                           
  alpha: number;
  minInformativePairs: number;
                                                                  
  maxCostRatio: number;
}

   
                                                                               
                                                                    
   


export const ABSOLUTE_MAX_ALPHA = 0.1;
                                                                
export const ABSOLUTE_MIN_INFORMATIVE_PAIRS = 8;

export const DEFAULT_PROMOTION_POLICY: Readonly<PromotionPolicy> = Object.freeze({
  alpha: 0.05,
  minInformativePairs: 12,
  maxCostRatio: 1.5,
});

export interface PromotionInput {
  candidateProgramHash: string;
  incumbentProgramHash: string;
                                                                 
  corpusAudit: CorpusAudit;
                                                                                
  relationOutcomes: readonly RelationOutcome[];
  evidence: SealedEvidenceState;
                                                                                 
  trustedEvaluationRoot: string;
                                                                                    
  exposedTestGenerationId: string;
                                                                                 
  testExposureCount: number;
  candidateFrozenBeforeTest: boolean;
  incumbentCostUsd: number;
  candidateCostUsd: number;
}

export type PromotionRejectReason =
  | 'bad-request'
  | 'same-program-hash'
  | 'evidence-seal-invalid'
  | 'alpha-out-of-range'
  | 'min-pairs-below-floor'
  | 'insufficient-informative-pairs'
  | 'evidence-threshold-not-reached'
  | 'corpus-not-clean'
  | 'no-relational-evidence'
  | 'duplicate-relation-id'
  | 'critical-regression'
  | 'no-test-generation'
  | 'ambiguous-test-generation'
  | 'exposed-generation-not-in-corpus'
  | 'test-generation-reused'
  | 'candidate-not-frozen'
  | 'missing-trusted-evaluation-root'
  | 'invalid-cost'
  | 'cost-budget-exceeded';

export interface PromotionDecision {
  accepted: boolean;
  reasons: readonly PromotionRejectReason[];
                                                                         
  measured: {
    informativePairs: number;
    logEValue: number;
    eValue: number;
    logThreshold: number;
    effectiveAlpha: number;
    corpusViolations: number;
    criticalRegressions: readonly string[];
    regressions: readonly string[];
    repairs: readonly string[];
    costRatio: number;
  };
  decisionHash: string;
}

   
                                                                          
                                                                          
                                                                            
                                                                    
   



export function decidePromotion(
  input: PromotionInput,
  policy: PromotionPolicy = DEFAULT_PROMOTION_POLICY,
  ledger?: EvidenceLedger,
): PromotionDecision {
  const reasons = new Set<PromotionRejectReason>();

  const okString = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  if (!input || typeof input !== 'object') {
    return emptyDecision(['bad-request']);
  }
  if (!okString(input.candidateProgramHash) || !okString(input.incumbentProgramHash)) reasons.add('bad-request');
  if (input.candidateProgramHash === input.incumbentProgramHash) reasons.add('same-program-hash');
  if (!okString(input.trustedEvaluationRoot)) reasons.add('missing-trusted-evaluation-root');
  if (input.candidateFrozenBeforeTest !== true) reasons.add('candidate-not-frozen');

                                                                               
  const requestedAlpha = policy?.alpha;
  const alphaValid = Number.isFinite(requestedAlpha) && requestedAlpha > 0 && requestedAlpha <= ABSOLUTE_MAX_ALPHA;
  if (!alphaValid) reasons.add('alpha-out-of-range');
  const effectiveAlpha = alphaValid ? (requestedAlpha as number) : ABSOLUTE_MAX_ALPHA;

  const requestedMinPairs = policy?.minInformativePairs;
  const minPairsValid = Number.isInteger(requestedMinPairs) && requestedMinPairs >= ABSOLUTE_MIN_INFORMATIVE_PAIRS;
  if (!minPairsValid) reasons.add('min-pairs-below-floor');
  const minPairs = minPairsValid ? (requestedMinPairs as number) : ABSOLUTE_MIN_INFORMATIVE_PAIRS;

                                                                              
  const evidence = input.evidence;
  const sealed = !!evidence && (ledger ? verifyEvidenceSeal(ledger, evidence) : countsWellFormed(evidence));
  if (!sealed) reasons.add('evidence-seal-invalid');

  const pairs = sealed ? informativePairs(evidence) : 0;
  const logE = sealed ? logEValueOf(evidence) : Number.NEGATIVE_INFINITY;
  const eValue = sealed ? eValueOf(evidence) : 0;
  const logThreshold = Math.log(1 / effectiveAlpha);
  if (sealed && pairs < minPairs) reasons.add('insufficient-informative-pairs');
  if (!sealed || !(logE >= logThreshold)) reasons.add('evidence-threshold-not-reached');

                                                                              
  const audit = input.corpusAudit;
  const corpusViolations = audit && Array.isArray(audit.violations) ? audit.violations.length : -1;
  if (!audit || audit.clean !== true || corpusViolations !== 0) reasons.add('corpus-not-clean');

  const generations = audit && Array.isArray(audit.testGenerationIds) ? audit.testGenerationIds : [];
  if (generations.length === 0) reasons.add('no-test-generation');
  else if (generations.length > 1) reasons.add('ambiguous-test-generation');
  else if (!okString(input.exposedTestGenerationId) || input.exposedTestGenerationId !== generations[0]) {
    reasons.add('exposed-generation-not-in-corpus');
  }
  if (!Number.isInteger(input.testExposureCount) || input.testExposureCount !== 1) {
    reasons.add('test-generation-reused');
  }

                                                                              
  const outcomes = Array.isArray(input.relationOutcomes) ? input.relationOutcomes : [];
  if (outcomes.length === 0) reasons.add('no-relational-evidence');
  const seenRelations = new Set<string>();
  const criticalRegressions: string[] = [];
  const regressions: string[] = [];
  const repairs: string[] = [];
  for (const outcome of outcomes) {
    if (!outcome || !okString(outcome.relationId)
      || (outcome.incumbentStatus !== 'pass' && outcome.incumbentStatus !== 'fail')
      || (outcome.candidateStatus !== 'pass' && outcome.candidateStatus !== 'fail')
      || typeof outcome.critical !== 'boolean') {
      reasons.add('bad-request');
      continue;
    }
    if (seenRelations.has(outcome.relationId)) { reasons.add('duplicate-relation-id'); continue; }
    seenRelations.add(outcome.relationId);
    if (outcome.incumbentStatus === 'pass' && outcome.candidateStatus === 'fail') {
      regressions.push(outcome.relationId);
      if (outcome.critical) criticalRegressions.push(outcome.relationId);
    } else if (outcome.incumbentStatus === 'fail' && outcome.candidateStatus === 'pass') {
      repairs.push(outcome.relationId);
    }
  }
  if (criticalRegressions.length > 0) reasons.add('critical-regression');

                                                                               
  const maxRatio = policy?.maxCostRatio;
  const costsValid = Number.isFinite(input.incumbentCostUsd) && Number.isFinite(input.candidateCostUsd)
    && input.incumbentCostUsd >= 0 && input.candidateCostUsd >= 0
    && Number.isFinite(maxRatio) && (maxRatio as number) > 0;
  if (!costsValid) reasons.add('invalid-cost');
  const costRatio = costsValid
    ? input.candidateCostUsd / Math.max(input.incumbentCostUsd, Number.EPSILON)
    : Number.POSITIVE_INFINITY;
  if (costsValid && costRatio > (maxRatio as number)) reasons.add('cost-budget-exceeded');

  const sortedReasons = [...reasons].sort();
  criticalRegressions.sort();
  regressions.sort();
  repairs.sort();

  const measured = {
    informativePairs: pairs,
    logEValue: Number.isFinite(logE) ? logE : 0,
    eValue,
    logThreshold,
    effectiveAlpha,
    corpusViolations,
    criticalRegressions,
    regressions,
    repairs,
    costRatio: Number.isFinite(costRatio) ? costRatio : -1,
  };

  const decisionHash = sha256Hex(PROMOTION_DECISION_DOMAIN + '\n' + canonicalJson({
    accepted: sortedReasons.length === 0,
    reasons: sortedReasons,
    candidateProgramHash: input.candidateProgramHash ?? null,
    incumbentProgramHash: input.incumbentProgramHash ?? null,
    corpusHash: audit?.corpusHash ?? null,
    auditHash: audit?.auditHash ?? null,
    evidenceSeal: sealed ? evidence.seal : null,
    measured,
  }));

  return { accepted: sortedReasons.length === 0, reasons: sortedReasons, measured, decisionHash };
}

function emptyDecision(reasons: PromotionRejectReason[]): PromotionDecision {
  const measured = {
    informativePairs: 0, logEValue: 0, eValue: 0,
    logThreshold: Math.log(1 / ABSOLUTE_MAX_ALPHA), effectiveAlpha: ABSOLUTE_MAX_ALPHA,
    corpusViolations: -1, criticalRegressions: [], regressions: [], repairs: [], costRatio: -1,
  };
  return {
    accepted: false,
    reasons,
    measured,
    decisionHash: sha256Hex(PROMOTION_DECISION_DOMAIN + '\n' + canonicalJson({ accepted: false, reasons, measured })),
  };
}
