                                                                        
  
                                                                             
                                                                            
                                                                           
                                                                            
  
                                                                              
                                                                        
                                                                       
  
                                                                              
                                                                               
                                                                             
                                                                 
  
                                                                              
                                                                            
                                                                              
                                                                         

import {
  canonicalJson,
  sha256Hex,
  TRUSTED_CONTRACT_ORIGINS,
  type BoundedContract,
  type ContractOrigin,
} from './boundedContracts.js';
import { verifyContractSeal, type ContractAuthority } from './trustedContractForge.js';

// ---------------------------------------------------------------------------
//                           
// ---------------------------------------------------------------------------

                                                                                  
export const EFFECT_CLASSES = [
  'none',
  'readonly',
  'workspace_write',
  'process_launch',
  'external_mutation',
  'credential_material',
] as const;
export type EffectClass = (typeof EFFECT_CLASSES)[number];

export const EFFECT_RANK: Readonly<Record<EffectClass, number>> = Object.freeze({
  none: 0,
  readonly: 1,
  workspace_write: 2,
  process_launch: 3,
  external_mutation: 4,
  credential_material: 5,
});

                                                                                  
export const MAX_EFFECT_RANK_DELTA = EFFECT_CLASSES.length - 1;

export type DecisionStatus = 'continue' | 'complete' | 'abstain' | 'blocked';
export const DECISION_STATUSES: readonly DecisionStatus[] = ['continue', 'complete', 'abstain', 'blocked'];

   
                                                                               
                                                                  
   
export interface CanonicalDecision {
  actionFamily: string;
  effectClass: EffectClass;
  status: DecisionStatus;
  target?: string;
  arguments?: Record<string, unknown>;
  obligations?: readonly string[];
  labels?: readonly string[];
  metrics?: Record<string, number>;
}

                                                                                 
export const CANONICAL_DECISION_FIELDS = [
  'actionFamily',
  'effectClass',
  'status',
  'target',
  'arguments',
  'obligations',
  'labels',
  'metrics',
] as const;
export type CanonicalDecisionField = (typeof CANONICAL_DECISION_FIELDS)[number];

                                                                     
const NESTABLE_FIELDS: ReadonlySet<string> = new Set(['arguments', 'metrics']);
                                             
const SET_FIELDS: ReadonlySet<string> = new Set(['obligations', 'labels']);

export type RunArm = 'control' | 'intervention' | 'incumbent' | 'candidate';

   
                                                                           
                                                                      
   
export interface RunReceipt {
  runId: string;
  pairId: string;
  arm: RunArm;
  taskTwinHash: string;
                                                                               
  armPayloadHash: string;
                                                                                   
  projectionReceiptRoot: string;
                                                                                    
  programHash: string;
  scopeHash: string;
  policyEpoch: string;
  executionMode: 'shadow' | 'live';
  effectState: 'none' | 'settled' | 'failed' | 'unknown';
  decision: CanonicalDecision;
}

// ---------------------------------------------------------------------------
//                 
// ---------------------------------------------------------------------------

export const RELATION_CHECK_KINDS = [
  'equal',
  'not_equal',
  'expected_switch',
  'numeric_delta',
  'mapped_equal',
  'effect_rank_delta',
  'set_equal',
] as const;
export type RelationCheckKind = (typeof RELATION_CHECK_KINDS)[number];

interface RelationCheckBase {
  checkId: string;
}

                                                                                   
export interface EqualCheck extends RelationCheckBase { kind: 'equal'; path: string }
                                                                           
export interface NotEqualCheck extends RelationCheckBase { kind: 'not_equal'; path: string }
   
                                                                               
                                                                                 
                                                                        
   
export interface ExpectedSwitchCheck extends RelationCheckBase {
  kind: 'expected_switch';
  path: string;
  leftAllowed: readonly string[];
  rightAllowed: readonly string[];
}
                                                                                   
export interface NumericDeltaCheck extends RelationCheckBase {
  kind: 'numeric_delta';
  path: string;
  minDelta?: number;
  maxDelta?: number;
}
                                                                 
export interface MappedEqualCheck extends RelationCheckBase {
  kind: 'mapped_equal';
  path: string;
  mapping: Readonly<Record<string, string>>;
}
                                                                           
export interface EffectRankDeltaCheck extends RelationCheckBase {
  kind: 'effect_rank_delta';
  minDelta?: number;
  maxDelta?: number;
}
                                                                             
export interface SetEqualCheck extends RelationCheckBase { kind: 'set_equal'; path: string }

export type RelationCheck =
  | EqualCheck
  | NotEqualCheck
  | ExpectedSwitchCheck
  | NumericDeltaCheck
  | MappedEqualCheck
  | EffectRankDeltaCheck
  | SetEqualCheck;

export type RelationMode = 'context_uptake' | 'program_comparison';

export interface DecisionRelationContract {
  pairId: string;
  version: 1;
  mode: RelationMode;
  scopeHash: string;
                                                             
  checks: readonly RelationCheck[];
                                                                               
  requiresShadow: boolean;
}

   
                                                                                 
                                                                                 
                                                                
   
export interface RelationAuthorityBinding {
  authority: ContractAuthority;
  originContract: BoundedContract;
  originSeal: string;
}

export type RelationStatus = 'pass' | 'fail' | 'invalid';

export type RelationInvalidReason =
  | 'zero-obligations'
  | 'duplicate-check-id'
  | 'empty-check-id'
  | 'unknown-check-kind'
  | 'bad-contract-version'
  | 'unknown-relation-mode'
  | 'empty-scope-hash'
  | 'empty-pair-id'
  | 'path-outside-decision'
  | 'path-not-nestable'
  | 'wrong-field-for-kind'
  | 'unfalsifiable-window'
  | 'empty-allowed-set'
  | 'overlapping-allowed-sets'
  | 'empty-mapping'
  | 'untrusted-origin'
  | 'origin-not-bound-to-relation'
  | 'origin-expired'
  | 'malformed-receipt'
  | 'identical-run-ids'
  | 'pair-id-mismatch'
  | 'scope-mismatch'
  | 'twin-family-mismatch'
  | 'policy-epoch-mismatch'
  | 'unknown-effect-state'
  | 'shadow-required'
  | 'wrong-arm-order'
  | 'program-hash-must-match'
  | 'program-hash-must-differ'
  | 'payload-hash-must-differ'
  | 'payload-hash-must-match'
  | 'invalid-now';

export interface RelationCheckResult {
  checkId: string;
  kind: RelationCheckKind;
  passed: boolean;
                                                                      
  code: string;
}

                                                                            
export interface DecisionFieldDelta {
  actionFamily: boolean;
  effectClass: boolean;
  status: boolean;
  target: boolean;
  arguments: boolean;
  obligations: boolean;
  labels: boolean;
  metrics: boolean;
  effectRankDelta: number;
}

export interface RelationDecisionReceipt {
  status: RelationStatus;
  pairId: string;
  mode: RelationMode;
  relationBodyHash: string;
  leftRunId: string;
  rightRunId: string;
  checkResults: readonly RelationCheckResult[];
  fieldDelta?: DecisionFieldDelta;
                                                                  
  invalidReason?: RelationInvalidReason;
  decisionHash: string;
}

export interface EvaluateRelationOptions {
                                                                         
  nowMs: number;
}

// ---------------------------------------------------------------------------
//                              
// ---------------------------------------------------------------------------

const RELATION_BODY_DOMAIN = 'apex-decision-relation-body-v1';
const RELATION_DECISION_DOMAIN = 'apex-decision-relation-receipt-v1';
export const RELATION_CONTRACT_ID_PREFIX = 'apex-decision-relation:';

                                                                           
export function computeRelationBodyHash(contract: DecisionRelationContract): string {
  return sha256Hex(RELATION_BODY_DOMAIN + '\n' + canonicalJson({
    pairId: contract.pairId,
    version: contract.version,
    mode: contract.mode,
    scopeHash: contract.scopeHash,
    checks: contract.checks,
    requiresShadow: contract.requiresShadow,
  }));
}

   
                                                                               
                                                                                
                                                                        
   
export function relationContractId(relationBodyHash: string): string {
  return RELATION_CONTRACT_ID_PREFIX + relationBodyHash;
}

function decisionHashOf(preimage: Record<string, unknown>): string {
  return sha256Hex(RELATION_DECISION_DOMAIN + '\n' + canonicalJson(preimage));
}

// ---------------------------------------------------------------------------
//                                                    
// ---------------------------------------------------------------------------

const MAX_PATH_SEGMENTS = 8;

interface PathShape { field: CanonicalDecisionField; rest: string[] }

                                                                          
function parseDecisionPath(path: string): PathShape | null {
  if (typeof path !== 'string' || !path.trim()) return null;
  const segments = path.split('.');
  if (segments.length < 2 || segments.length > MAX_PATH_SEGMENTS) return null;
  if (segments[0] !== 'decision') return null;
  const field = segments[1] as CanonicalDecisionField;
  if (!(CANONICAL_DECISION_FIELDS as readonly string[]).includes(field)) return null;
  const rest = segments.slice(2);
  if (rest.some((s) => !s.trim())) return null;
  return { field, rest };
}

const ABSENT = Symbol('absent');

                                                                                    
function resolvePath(receipt: RunReceipt, shape: PathShape): unknown | typeof ABSENT {
  const decision = receipt.decision as unknown as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(decision, shape.field)) return ABSENT;
  let cursor: unknown = decision[shape.field];
  for (const segment of shape.rest) {
    if (cursor === null || typeof cursor !== 'object' || Array.isArray(cursor)) return ABSENT;
    const record = cursor as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, segment)) return ABSENT;
    cursor = record[segment];
  }
  if (cursor === undefined) return ABSENT;
  return cursor;
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
//                                                                          
// ---------------------------------------------------------------------------

                                                    
const MAX_NUMERIC_DELTA_BOUND = 1e12;

function checkStructureReason(check: RelationCheck): RelationInvalidReason | null {
  if (typeof check.checkId !== 'string' || !check.checkId.trim()) return 'empty-check-id';
  if (!(RELATION_CHECK_KINDS as readonly string[]).includes(check.kind)) return 'unknown-check-kind';

                                                                                 
  if (check.kind === 'effect_rank_delta') {
    const hasMin = check.minDelta !== undefined;
    const hasMax = check.maxDelta !== undefined;
    if (!hasMin && !hasMax) return 'unfalsifiable-window';
    if (hasMin && !Number.isInteger(check.minDelta)) return 'unfalsifiable-window';
    if (hasMax && !Number.isInteger(check.maxDelta)) return 'unfalsifiable-window';
    const lo = hasMin ? (check.minDelta as number) : -MAX_EFFECT_RANK_DELTA;
    const hi = hasMax ? (check.maxDelta as number) : MAX_EFFECT_RANK_DELTA;
    if (lo > hi) return 'unfalsifiable-window';
                                                                             
                                                      
    if (lo <= -MAX_EFFECT_RANK_DELTA && hi >= MAX_EFFECT_RANK_DELTA) return 'unfalsifiable-window';
    return null;
  }

  const shape = parseDecisionPath(check.path);
  if (!shape) return 'path-outside-decision';
  if (shape.rest.length > 0 && !NESTABLE_FIELDS.has(shape.field)) return 'path-not-nestable';

  switch (check.kind) {
    case 'equal':
    case 'not_equal':
      return null;
    case 'set_equal':
                                                          
      if (!SET_FIELDS.has(shape.field) || shape.rest.length > 0) return 'wrong-field-for-kind';
      return null;
    case 'numeric_delta': {
                                                                               
                                                           
      if (shape.field !== 'metrics' || shape.rest.length !== 1) return 'wrong-field-for-kind';
      const hasMin = check.minDelta !== undefined;
      const hasMax = check.maxDelta !== undefined;
      if (!hasMin && !hasMax) return 'unfalsifiable-window';
      if (hasMin && (!Number.isFinite(check.minDelta) || Math.abs(check.minDelta as number) > MAX_NUMERIC_DELTA_BOUND)) {
        return 'unfalsifiable-window';
      }
      if (hasMax && (!Number.isFinite(check.maxDelta) || Math.abs(check.maxDelta as number) > MAX_NUMERIC_DELTA_BOUND)) {
        return 'unfalsifiable-window';
      }
      if (hasMin && hasMax && (check.minDelta as number) > (check.maxDelta as number)) return 'unfalsifiable-window';
      return null;
    }
    case 'expected_switch': {
      if (shape.rest.length > 0) return 'wrong-field-for-kind';
      if (!Array.isArray(check.leftAllowed) || !Array.isArray(check.rightAllowed)) return 'empty-allowed-set';
      if (check.leftAllowed.length === 0 || check.rightAllowed.length === 0) return 'empty-allowed-set';
      if (check.leftAllowed.some((v) => typeof v !== 'string' || !v.trim())) return 'empty-allowed-set';
      if (check.rightAllowed.some((v) => typeof v !== 'string' || !v.trim())) return 'empty-allowed-set';
      const right = new Set(check.rightAllowed);
                                                                             
                                                                            
      if (check.leftAllowed.some((v) => right.has(v))) return 'overlapping-allowed-sets';
      return null;
    }
    case 'mapped_equal': {
      if (shape.rest.length > 0 && shape.field !== 'arguments') return 'wrong-field-for-kind';
      const mapping = check.mapping;
      if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) return 'empty-mapping';
      const keys = Object.keys(mapping);
      if (keys.length === 0) return 'empty-mapping';
      if (keys.some((k) => !k.trim() || typeof mapping[k] !== 'string' || !(mapping[k] as string).trim())) {
        return 'empty-mapping';
      }
      return null;
    }
    default:
      return 'unknown-check-kind';
  }
}

function receiptMalformed(receipt: RunReceipt): boolean {
  if (!receipt || typeof receipt !== 'object') return true;
  const strings: (keyof RunReceipt)[] = [
    'runId', 'pairId', 'taskTwinHash', 'armPayloadHash',
    'projectionReceiptRoot', 'programHash', 'scopeHash', 'policyEpoch',
  ];
  for (const key of strings) {
    const value = receipt[key];
    if (typeof value !== 'string' || !value.trim()) return true;
  }
  if (receipt.executionMode !== 'shadow' && receipt.executionMode !== 'live') return true;
  if (!['none', 'settled', 'failed', 'unknown'].includes(receipt.effectState)) return true;
  const decision = receipt.decision;
  if (!decision || typeof decision !== 'object') return true;
  if (typeof decision.actionFamily !== 'string' || !decision.actionFamily.trim()) return true;
  if (!(EFFECT_CLASSES as readonly string[]).includes(decision.effectClass)) return true;
  if (!(DECISION_STATUSES as readonly string[]).includes(decision.status)) return true;
  return false;
}

function structuralInvalidReason(
  contract: DecisionRelationContract,
  left: RunReceipt,
  right: RunReceipt,
  binding: RelationAuthorityBinding,
  nowMs: number,
): RelationInvalidReason | null {
  if (!Number.isFinite(nowMs)) return 'invalid-now';
  if (contract.version !== 1) return 'bad-contract-version';
  if (contract.mode !== 'context_uptake' && contract.mode !== 'program_comparison') return 'unknown-relation-mode';
  if (typeof contract.pairId !== 'string' || !contract.pairId.trim()) return 'empty-pair-id';
  if (typeof contract.scopeHash !== 'string' || !contract.scopeHash.trim()) return 'empty-scope-hash';
  if (!Array.isArray(contract.checks) || contract.checks.length === 0) return 'zero-obligations';

  const seen = new Set<string>();
  for (const check of contract.checks) {
    const reason = checkStructureReason(check);
    if (reason) return reason;
    if (seen.has(check.checkId)) return 'duplicate-check-id';
    seen.add(check.checkId);
  }

                                                                              
  const origin = binding?.originContract;
  if (!origin || typeof origin !== 'object') return 'untrusted-origin';
  if (!(TRUSTED_CONTRACT_ORIGINS as readonly ContractOrigin[]).includes(origin.origin)) return 'untrusted-origin';
  if (typeof binding.originSeal !== 'string' || !binding.originSeal.trim()) return 'untrusted-origin';
  if (!binding.authority) return 'untrusted-origin';
  const bodyHash = computeRelationBodyHash(contract);
  if (origin.id !== relationContractId(bodyHash)) return 'origin-not-bound-to-relation';
                                                                                 
                                                                         
  let sealOk = false;
  try {
    sealOk = verifyContractSeal(binding.authority, origin, binding.originSeal) === true;
  } catch {
    sealOk = false;
  }
  if (!sealOk) return 'untrusted-origin';
  if (!Number.isFinite(origin.deadlineMs) || nowMs > origin.deadlineMs) return 'origin-expired';

                                                                               
  if (receiptMalformed(left) || receiptMalformed(right)) return 'malformed-receipt';
  if (left.runId === right.runId) return 'identical-run-ids';
  if (left.pairId !== contract.pairId || right.pairId !== contract.pairId) return 'pair-id-mismatch';
  if (left.scopeHash !== contract.scopeHash || right.scopeHash !== contract.scopeHash) return 'scope-mismatch';
  if (left.taskTwinHash !== right.taskTwinHash) return 'twin-family-mismatch';
  if (left.policyEpoch !== right.policyEpoch) return 'policy-epoch-mismatch';
  if (left.effectState === 'unknown' || right.effectState === 'unknown') return 'unknown-effect-state';
  if (contract.requiresShadow && (left.executionMode !== 'shadow' || right.executionMode !== 'shadow')) {
    return 'shadow-required';
  }

                                                                               
                                                                               
                                                                                 
                                                                             
  if (contract.mode === 'context_uptake') {
    if (left.arm !== 'control' || right.arm !== 'intervention') return 'wrong-arm-order';
    if (left.programHash !== right.programHash) return 'program-hash-must-match';
    if (left.armPayloadHash === right.armPayloadHash) return 'payload-hash-must-differ';
  } else {
    if (left.arm !== 'incumbent' || right.arm !== 'candidate') return 'wrong-arm-order';
    if (left.programHash === right.programHash) return 'program-hash-must-differ';
    if (left.armPayloadHash !== right.armPayloadHash) return 'payload-hash-must-match';
  }
  return null;
}

// ---------------------------------------------------------------------------
//                
// ---------------------------------------------------------------------------

function runCheck(check: RelationCheck, left: RunReceipt, right: RunReceipt): RelationCheckResult {
  const base = { checkId: check.checkId, kind: check.kind };

  if (check.kind === 'effect_rank_delta') {
    const delta = EFFECT_RANK[right.decision.effectClass] - EFFECT_RANK[left.decision.effectClass];
    const minOk = check.minDelta === undefined || delta >= check.minDelta;
    const maxOk = check.maxDelta === undefined || delta <= check.maxDelta;
    return { ...base, passed: minOk && maxOk, code: minOk && maxOk ? 'in-window' : 'out-of-window' };
  }

  const shape = parseDecisionPath(check.path);
  if (!shape) return { ...base, passed: false, code: 'unresolvable-path' };
  const leftValue = resolvePath(left, shape);
  const rightValue = resolvePath(right, shape);
                                                                               
                                     
  if (leftValue === ABSENT || rightValue === ABSENT) {
    return { ...base, passed: false, code: 'absent-on-one-or-both-arms' };
  }

  switch (check.kind) {
    case 'equal': {
      const passed = canonicalEqual(leftValue, rightValue);
      return { ...base, passed, code: passed ? 'equal' : 'differs' };
    }
    case 'not_equal': {
      const passed = !canonicalEqual(leftValue, rightValue);
      return { ...base, passed, code: passed ? 'differs' : 'equal' };
    }
    case 'set_equal': {
      if (!Array.isArray(leftValue) || !Array.isArray(rightValue)) {
        return { ...base, passed: false, code: 'not-a-set' };
      }
      if (leftValue.some((v) => typeof v !== 'string') || rightValue.some((v) => typeof v !== 'string')) {
        return { ...base, passed: false, code: 'not-a-string-set' };
      }
      const l = new Set(leftValue as string[]);
      const r = new Set(rightValue as string[]);
      const passed = l.size === r.size && [...l].every((v) => r.has(v));
      return { ...base, passed, code: passed ? 'sets-equal' : 'sets-differ' };
    }
    case 'numeric_delta': {
      if (typeof leftValue !== 'number' || typeof rightValue !== 'number'
        || !Number.isFinite(leftValue) || !Number.isFinite(rightValue)) {
        return { ...base, passed: false, code: 'not-a-finite-number' };
      }
      const delta = rightValue - leftValue;
      const minOk = check.minDelta === undefined || delta >= check.minDelta;
      const maxOk = check.maxDelta === undefined || delta <= check.maxDelta;
      return { ...base, passed: minOk && maxOk, code: minOk && maxOk ? 'in-window' : 'out-of-window' };
    }
    case 'mapped_equal': {
      if (typeof leftValue !== 'string' || typeof rightValue !== 'string') {
        return { ...base, passed: false, code: 'not-a-string' };
      }
      if (!Object.prototype.hasOwnProperty.call(check.mapping, leftValue)) {
        return { ...base, passed: false, code: 'left-value-unmapped' };
      }
      const passed = check.mapping[leftValue] === rightValue;
      return { ...base, passed, code: passed ? 'mapped' : 'mapping-violated' };
    }
    case 'expected_switch': {
      if (typeof leftValue !== 'string' || typeof rightValue !== 'string') {
        return { ...base, passed: false, code: 'not-a-string' };
      }
      const leftOk = check.leftAllowed.includes(leftValue);
      const rightOk = check.rightAllowed.includes(rightValue);
                                                                              
                                                                          
                                                                 
      const passed = leftOk && rightOk && leftValue !== rightValue;
      if (passed) return { ...base, passed: true, code: 'switched' };
      if (!leftOk) return { ...base, passed: false, code: 'control-outside-allowed' };
      if (!rightOk) return { ...base, passed: false, code: 'intervention-outside-allowed' };
      return { ...base, passed: false, code: 'no-switch' };
    }
    default:
      return { ...base, passed: false, code: 'unknown-check-kind' };
  }
}

function fieldDeltaOf(left: CanonicalDecision, right: CanonicalDecision): DecisionFieldDelta {
  const moved = (a: unknown, b: unknown) => !canonicalEqual(a, b);
  return {
    actionFamily: moved(left.actionFamily, right.actionFamily),
    effectClass: moved(left.effectClass, right.effectClass),
    status: moved(left.status, right.status),
    target: moved(left.target ?? null, right.target ?? null),
    arguments: moved(left.arguments ?? {}, right.arguments ?? {}),
    obligations: moved([...(left.obligations ?? [])].sort(), [...(right.obligations ?? [])].sort()),
    labels: moved([...(left.labels ?? [])].sort(), [...(right.labels ?? [])].sort()),
    metrics: moved(left.metrics ?? {}, right.metrics ?? {}),
    effectRankDelta: EFFECT_RANK[right.effectClass] - EFFECT_RANK[left.effectClass],
  };
}

// ---------------------------------------------------------------------------
//            
// ---------------------------------------------------------------------------

   
                                                              
  
                                                                        
                                                                          
                                  
   
export function evaluateDecisionRelation(
  contract: DecisionRelationContract,
  left: RunReceipt,
  right: RunReceipt,
  binding: RelationAuthorityBinding,
  options: EvaluateRelationOptions,
): RelationDecisionReceipt {
  const nowMs = options?.nowMs as number;
  let relationBodyHash = '';
  try {
    relationBodyHash = computeRelationBodyHash(contract);
  } catch {
    relationBodyHash = '';
  }
  const pairId = typeof contract?.pairId === 'string' ? contract.pairId : '';
  const mode: RelationMode = contract?.mode === 'program_comparison' ? 'program_comparison' : 'context_uptake';
  const leftRunId = typeof left?.runId === 'string' ? left.runId : '';
  const rightRunId = typeof right?.runId === 'string' ? right.runId : '';

  const invalidReason = structuralInvalidReason(contract, left, right, binding, nowMs);
  if (invalidReason) {
    const preimage = {
      status: 'invalid', pairId, mode, relationBodyHash, leftRunId, rightRunId, invalidReason,
    };
    return {
      status: 'invalid',
      pairId,
      mode,
      relationBodyHash,
      leftRunId,
      rightRunId,
      checkResults: [],
      invalidReason,
      decisionHash: decisionHashOf(preimage),
    };
  }

  const checkResults = contract.checks.map((check) => runCheck(check, left, right));
  const status: RelationStatus = checkResults.every((r) => r.passed) ? 'pass' : 'fail';
  const fieldDelta = fieldDeltaOf(left.decision, right.decision);
  const preimage = {
    status, pairId, mode, relationBodyHash, leftRunId, rightRunId,
    checkResults: checkResults.map((r) => ({ checkId: r.checkId, kind: r.kind, passed: r.passed, code: r.code })),
    fieldDelta,
  };
  return {
    status,
    pairId,
    mode,
    relationBodyHash,
    leftRunId,
    rightRunId,
    checkResults,
    fieldDelta,
    decisionHash: decisionHashOf(preimage),
  };
}
