                                                                                  
  
                                                                            
                                                                                
                                                                                
                                                           
  
                                
                                                                              
                                                                              
                                                                    
                                                                              
                                                                              
                                                                  
                                                                               
                                                                            
                                                                                
                                                                            
                        
                                                                             
                                                                                
                                                                                
                                                                           

import { createHash } from 'node:crypto';

// ---------------------------------------------------------------------------
//      
// ---------------------------------------------------------------------------

export type ContractOrigin = 'operator' | 'system' | 'preexisting_test' | 'trusted_tool_receipt';
export type ContractStatus = 'pass' | 'fail' | 'abstain' | 'invalid';

export const TRUSTED_CONTRACT_ORIGINS: readonly ContractOrigin[] = [
  'operator',
  'system',
  'preexisting_test',
  'trusted_tool_receipt',
];

export const CONTRACT_STATUSES: readonly ContractStatus[] = ['pass', 'fail', 'abstain', 'invalid'];

                                                                             
                                                             
export const CONTRACT_CHECK_KINDS = [
  'exact_value',
  'regex',
  'json_field_equals',
  'substring_required',
  'substring_forbidden',
  'format_json',
  'byte_length_max',
  'trusted_oracle_receipt',
] as const;
export type ContractCheckKind = (typeof CONTRACT_CHECK_KINDS)[number];

                                                                               
                                                                   
export const MAX_REGEX_PATTERN_CHARS = 512;
export const MAX_REGEX_INPUT_BYTES = 262_144;
export const ALLOWED_REGEX_FLAGS = 'imsu';
export const MAX_JSON_FIELD_PATH_SEGMENTS = 32;

interface CheckBase {
  checkId: string;
}

export interface ExactValueCheck extends CheckBase {
  kind: 'exact_value';
                                                                           
  expected: string;
}

export interface RegexCheck extends CheckBase {
  kind: 'regex';
                                                                             
  pattern: string;
                                            
  flags?: string;
}

export interface JsonFieldEqualsCheck extends CheckBase {
  kind: 'json_field_equals';
                                                           
  fieldPath: string;
                                                                           
  expected: string;
}

export interface SubstringRequiredCheck extends CheckBase {
  kind: 'substring_required';
                                                                                 
  value: string;
}

export interface SubstringForbiddenCheck extends CheckBase {
  kind: 'substring_forbidden';
  value: string;
}

export interface FormatJsonCheck extends CheckBase {
  kind: 'format_json';
}

export interface ByteLengthMaxCheck extends CheckBase {
  kind: 'byte_length_max';
  maxBytes: number;
}

                                                                                
                                                                         
export interface TrustedOracleReceiptCheck extends CheckBase {
  kind: 'trusted_oracle_receipt';
  receiptId: string;
}

export type ContractCheck =
  | ExactValueCheck
  | RegexCheck
  | JsonFieldEqualsCheck
  | SubstringRequiredCheck
  | SubstringForbiddenCheck
  | FormatJsonCheck
  | ByteLengthMaxCheck
  | TrustedOracleReceiptCheck;

export interface BoundedContract {
  id: string;
  version: 1;
  origin: ContractOrigin;
                                                                  
  checks: readonly ContractCheck[];
  maxInputBytes: number;
  maxChecks: number;
                                                                            
  deadlineMs: number;
  contractHash: string;
}

export interface CandidateEnvelope {
  candidateId: string;
  providerAttemptId: string;
  workerId?: string;
  provider: string;
  model: string;
  accountHash?: string;
                                                                        
  responseHash: string;
                                                                          
  terminalReceiptIds: readonly string[];
  usage: { inputTokens: number; outputTokens: number; transportAttempts: number };
}

export interface ContractCheckResult {
  checkId: string;
  status: ContractStatus;
  evidenceRefs: readonly string[];
}

export interface ContractDecisionReceipt {
  status: ContractStatus;
  contractHash: string;
  candidateId: string;
  checkResults: readonly ContractCheckResult[];
  selectedCandidateId?: string;
  baselinePreserved: boolean;
                                                                  
  callsAvoided?: number;
                                                                  
  invalidReason?: string;
  decisionHash: string;
}

export interface EvaluateContractOptions {
                                                                         
  nowMs: number;
                                                                              
  onCheckEvaluated?: (checkId: string) => void;
}

// ---------------------------------------------------------------------------
//                                  
// ---------------------------------------------------------------------------

export function sha256Hex(input: Uint8Array | string): string {
  return createHash('sha256').update(input).digest('hex');
}

                                                                                      
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') return JSON.stringify(value);
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value as number)) throw new TypeError('non-finite number in canonical payload');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v === undefined ? null : v)).join(',') + ']';
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
  }
  throw new TypeError('unsupported value in canonical payload: ' + t);
}

const CONTRACT_HASH_DOMAIN = 'apex-bounded-contract-v1';
const DECISION_HASH_DOMAIN = 'apex-contract-decision-v1';

                                                                         
export function computeContractHash(contract: Omit<BoundedContract, 'contractHash'>): string {
  return sha256Hex(CONTRACT_HASH_DOMAIN + '\n' + canonicalJson({
    id: contract.id,
    version: contract.version,
    origin: contract.origin,
    checks: contract.checks,
    maxInputBytes: contract.maxInputBytes,
    maxChecks: contract.maxChecks,
    deadlineMs: contract.deadlineMs,
  }));
}

                                                                               
export function computeResponseHash(candidateBytes: Uint8Array): string {
  return sha256Hex(candidateBytes);
}

function decisionHashOf(preimage: Record<string, unknown>): string {
  return sha256Hex(DECISION_HASH_DOMAIN + '\n' + canonicalJson(preimage));
}

// ---------------------------------------------------------------------------
//                                                                          
// ---------------------------------------------------------------------------

function isPositiveSafeInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
}

function isNonEmptyString(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0;
}

function knownCheckKind(kind: unknown): kind is ContractCheckKind {
  return typeof kind === 'string' && (CONTRACT_CHECK_KINDS as readonly string[]).includes(kind);
}

                                                                               
function structuralInvalidReason(
  contract: BoundedContract,
  candidate: CandidateEnvelope,
  candidateBytes: Uint8Array,
  nowMs: number,
): string | null {
  if (!contract || typeof contract !== 'object') return 'contract-missing';
  if (!isNonEmptyString(contract.id)) return 'contract-id';
  if (contract.version !== 1) return 'contract-version';
  if (!TRUSTED_CONTRACT_ORIGINS.includes(contract.origin)) return 'untrusted-origin';
  if (!Array.isArray(contract.checks)) return 'checks-shape';
  if (contract.checks.length === 0) return 'zero-obligations';
  if (!isPositiveSafeInt(contract.maxChecks)) return 'max-checks-bound';
  if (contract.checks.length > contract.maxChecks) return 'too-many-checks';
  if (!isPositiveSafeInt(contract.maxInputBytes)) return 'max-input-bound';
  if (typeof contract.deadlineMs !== 'number' || !Number.isFinite(contract.deadlineMs)) return 'deadline-shape';
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return 'now-shape';
  if (nowMs > contract.deadlineMs) return 'deadline-expired';

  const seenIds = new Set<string>();
  for (const check of contract.checks) {
    if (!check || typeof check !== 'object') return 'check-shape';
    if (!isNonEmptyString(check.checkId)) return 'check-id';
    if (seenIds.has(check.checkId)) return 'duplicate-check-id';
    seenIds.add(check.checkId);
    if (!knownCheckKind((check as { kind?: unknown }).kind)) return 'unknown-check-kind';
    switch (check.kind) {
      case 'exact_value':
        if (typeof check.expected !== 'string') return 'check-data';
        break;
      case 'regex': {
        if (typeof check.pattern !== 'string' || check.pattern.length === 0) return 'check-data';
        if (check.pattern.length > MAX_REGEX_PATTERN_CHARS) return 'regex-pattern-too-long';
        const flags = check.flags ?? '';
        if (typeof flags !== 'string' || [...flags].some((f) => !ALLOWED_REGEX_FLAGS.includes(f))) return 'regex-flags';
        try { new RegExp(check.pattern, flags); } catch { return 'regex-compile'; }
        break;
      }
      case 'json_field_equals':
        if (typeof check.fieldPath !== 'string' || check.fieldPath.length === 0) return 'check-data';
        if (check.fieldPath.split('.').length > MAX_JSON_FIELD_PATH_SEGMENTS) return 'field-path-too-deep';
        if (typeof check.expected !== 'string') return 'check-data';
        break;
      case 'substring_required':
      case 'substring_forbidden':
        if (typeof check.value !== 'string' || check.value.length === 0) return 'check-data';
        break;
      case 'format_json':
        break;
      case 'byte_length_max':
        if (!isPositiveSafeInt(check.maxBytes)) return 'check-data';
        break;
      case 'trusted_oracle_receipt':
        if (!isNonEmptyString(check.receiptId)) return 'check-data';
        break;
    }
  }

  const expectedContractHash = computeContractHash(contract);
  if (contract.contractHash !== expectedContractHash) return 'contract-hash-mismatch';

  if (!candidate || typeof candidate !== 'object') return 'candidate-missing';
  if (!isNonEmptyString(candidate.candidateId)) return 'candidate-id';
  if (!isNonEmptyString(candidate.providerAttemptId)) return 'candidate-attempt-id';
  if (!Array.isArray(candidate.terminalReceiptIds)
    || candidate.terminalReceiptIds.some((r) => !isNonEmptyString(r))) return 'candidate-receipts-shape';
  if (!(candidateBytes instanceof Uint8Array)) return 'candidate-bytes-shape';
  if (candidateBytes.length > contract.maxInputBytes) return 'candidate-oversized';
  if (candidate.responseHash !== computeResponseHash(candidateBytes)) return 'response-hash-mismatch';
  return null;
}

// ---------------------------------------------------------------------------
//                                                                    
// ---------------------------------------------------------------------------

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const utf8Encoder = new TextEncoder();

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function jsonFieldAt(root: unknown, fieldPath: string): { found: boolean; value: unknown } {
  let cursor: unknown = root;
  for (const segment of fieldPath.split('.')) {
    if (Array.isArray(cursor)) {
      if (!/^\d+$/.test(segment)) return { found: false, value: undefined };
      cursor = cursor[Number(segment)];
    } else if (cursor && typeof cursor === 'object') {
      if (!Object.prototype.hasOwnProperty.call(cursor, segment)) return { found: false, value: undefined };
      cursor = (cursor as Record<string, unknown>)[segment];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: cursor };
}

function runCheck(
  check: ContractCheck,
  candidate: CandidateEnvelope,
  candidateBytes: Uint8Array,
  candidateText: string,
): ContractCheckResult {
  const result = (status: ContractStatus, evidenceRefs: readonly string[]): ContractCheckResult => (
    { checkId: check.checkId, status, evidenceRefs }
  );
  switch (check.kind) {
    case 'exact_value':
      return bytesEqual(candidateBytes, utf8Encoder.encode(check.expected))
        ? result('pass', ['exact-bytes'])
        : result('fail', ['exact-bytes']);
    case 'regex': {
                                                                                
      if (candidateBytes.length > MAX_REGEX_INPUT_BYTES) return result('fail', ['regex-input-over-cap']);
      const re = new RegExp(check.pattern, check.flags ?? '');
      return re.test(candidateText) ? result('pass', ['regex-match']) : result('fail', ['regex-match']);
    }
    case 'json_field_equals': {
      let parsed: unknown;
      try { parsed = JSON.parse(candidateText); } catch { return result('fail', ['json-parse']); }
      const at = jsonFieldAt(parsed, check.fieldPath);
      if (!at.found) return result('fail', ['json-field-missing']);
      let canonical: string;
      try { canonical = canonicalJson(at.value); } catch { return result('fail', ['json-field-shape']); }
      return canonical === check.expected ? result('pass', ['json-field']) : result('fail', ['json-field']);
    }
    case 'substring_required':
                                                                        
      return candidateText.includes(check.value)
        ? result('pass', ['presence-only'])
        : result('fail', ['presence-only']);
    case 'substring_forbidden':
      return candidateText.includes(check.value)
        ? result('fail', ['presence-only'])
        : result('pass', ['presence-only']);
    case 'format_json':
      try { JSON.parse(candidateText); return result('pass', ['json-parse']); }
      catch { return result('fail', ['json-parse']); }
    case 'byte_length_max':
      return candidateBytes.length <= check.maxBytes
        ? result('pass', ['byte-length'])
        : result('fail', ['byte-length']);
    case 'trusted_oracle_receipt':
                                                                              
      return candidate.terminalReceiptIds.includes(check.receiptId)
        ? result('pass', [check.receiptId])
        : result('fail', ['receipt-absent']);
  }
}

// ---------------------------------------------------------------------------
//                 
// ---------------------------------------------------------------------------

function sealedReceipt(receipt: Omit<ContractDecisionReceipt, 'decisionHash'>, responseHash: string | null): ContractDecisionReceipt {
  const decisionHash = decisionHashOf({
    status: receipt.status,
    contractHash: receipt.contractHash,
    candidateId: receipt.candidateId,
    responseHash,
    checkResults: receipt.checkResults,
    selectedCandidateId: receipt.selectedCandidateId ?? null,
    baselinePreserved: receipt.baselinePreserved,
    callsAvoided: receipt.callsAvoided ?? null,
    invalidReason: receipt.invalidReason ?? null,
  });
  return { ...receipt, decisionHash };
}

export function evaluateContract(
  contract: BoundedContract,
  candidate: CandidateEnvelope,
  candidateBytes: Uint8Array,
  options: EvaluateContractOptions,
): ContractDecisionReceipt {
  const invalidReason = structuralInvalidReason(contract, candidate, candidateBytes, options.nowMs);
  if (invalidReason !== null) {
                                               
    return sealedReceipt({
      status: 'invalid',
      contractHash: typeof contract?.contractHash === 'string' ? contract.contractHash : '',
      candidateId: typeof candidate?.candidateId === 'string' ? candidate.candidateId : '',
      checkResults: [],
      baselinePreserved: true,
      invalidReason,
    }, null);
  }

  const candidateText = utf8Decoder.decode(candidateBytes);
  const checkResults: ContractCheckResult[] = [];
  for (const check of contract.checks) {
    options.onCheckEvaluated?.(check.checkId);
    checkResults.push(runCheck(check, candidate, candidateBytes, candidateText));
  }
  const allPass = checkResults.every((r) => r.status === 'pass');
  return sealedReceipt({
    status: allPass ? 'pass' : 'fail',
    contractHash: contract.contractHash,
    candidateId: candidate.candidateId,
    checkResults,
    baselinePreserved: true,
  }, candidate.responseHash);
}

// ---------------------------------------------------------------------------
//                              
// ---------------------------------------------------------------------------

export interface SelectionCandidate {
  candidateId: string;
  decision: ContractDecisionReceipt;
                                                                                
  score: number;
}

export interface SelectionInput {
  baseline: SelectionCandidate;
  candidates: readonly SelectionCandidate[];
  contractHash: string;
}

function selectionInvalidReason(input: SelectionInput): string | null {
  if (!input || typeof input !== 'object') return 'selection-missing';
  const all = [input.baseline, ...(Array.isArray(input.candidates) ? input.candidates : [])];
  if (!Array.isArray(input.candidates)) return 'candidates-shape';
  const ids = new Set<string>();
  for (const entry of all) {
    if (!entry || typeof entry !== 'object') return 'candidate-shape';
    if (!isNonEmptyString(entry.candidateId)) return 'candidate-id';
    if (ids.has(entry.candidateId)) return 'duplicate-candidate-id';
    ids.add(entry.candidateId);
    if (typeof entry.score !== 'number' || !Number.isFinite(entry.score)) return 'score-shape';
    if (!entry.decision || entry.decision.contractHash !== input.contractHash) return 'contract-hash-mismatch';
    if (!CONTRACT_STATUSES.includes(entry.decision.status)) return 'decision-status-shape';
  }
  if (input.baseline.decision.status === 'invalid') return 'baseline-decision-invalid';
  return null;
}

   
                                                                              
                                                                               
                                                                            
                                      
   
export function selectWithBaseline(input: SelectionInput): ContractDecisionReceipt {
  const invalidReason = selectionInvalidReason(input);
  if (invalidReason !== null) {
    return sealedReceipt({
      status: 'invalid',
      contractHash: typeof input?.contractHash === 'string' ? input.contractHash : '',
      candidateId: '',
      checkResults: [],
      baselinePreserved: true,
      invalidReason,
    }, null);
  }

  const baselinePasses = input.baseline.decision.status === 'pass';
  let winner: SelectionCandidate | null = null;
  for (const candidate of input.candidates) {
    if (candidate.decision.status !== 'pass') continue;
    if (candidate.score <= input.baseline.score) continue;
    if (winner === null || candidate.score > winner.score) winner = candidate;
  }

  if (winner !== null) {
    return sealedReceipt({
      status: 'pass',
      contractHash: input.contractHash,
      candidateId: winner.candidateId,
      checkResults: [],
      selectedCandidateId: winner.candidateId,
      baselinePreserved: false,
    }, null);
  }
  if (baselinePasses) {
    return sealedReceipt({
      status: 'pass',
      contractHash: input.contractHash,
      candidateId: input.baseline.candidateId,
      checkResults: [],
      selectedCandidateId: input.baseline.candidateId,
      baselinePreserved: true,
    }, null);
  }
  return sealedReceipt({
    status: 'abstain',
    contractHash: input.contractHash,
    candidateId: input.baseline.candidateId,
    checkResults: [],
    baselinePreserved: true,
  }, null);
}

// ---------------------------------------------------------------------------
//                 
// ---------------------------------------------------------------------------

export type CascadeProviderErrorClass =
  | 'auth'
  | 'usage_cap'
  | 'rate_limit'
  | 'transport'
  | 'policy'
  | 'aborted'
  | 'invalid_result';

export interface CascadeRoute {
  routeId: string;
  provider: string;
  model: string;
}

                                                                              
                                                                     
export type CascadeAttemptOutcome =
  | { routeId: string; kind: 'decision'; status: ContractStatus }
  | { routeId: string; kind: 'provider_error'; errorClass: CascadeProviderErrorClass };

export interface CascadeBudget {
  maxCalls: number;
  maxTokens: number;
  maxWallMs: number;
}

                                                                                
export interface CascadeUsage {
  calls: number;
  tokens: number;
  wallMs: number;
}

export type CascadeStopReason =
  | 'pass'
  | 'aborted'
  | 'budget_exhausted'
  | 'plan_exhausted'
  | 'invalid_input'
  | 'next';

export interface CascadePlanStep {
                                                                  
  proceed: boolean;
  nextRouteId?: string;
  reason: CascadeStopReason;
                                                                            
  callsAvoided: number;
  attemptsSoFar: number;
}

export interface CascadePlanInput {
  plan: readonly CascadeRoute[];
                                                                
  outcomes: readonly CascadeAttemptOutcome[];
  budget: CascadeBudget;
  usage: CascadeUsage;
  aborted: boolean;
}

function cascadeInvalidInput(input: CascadePlanInput): boolean {
  if (!input || typeof input !== 'object') return true;
  if (!Array.isArray(input.plan) || !Array.isArray(input.outcomes)) return true;
  const routeIds = new Set<string>();
  for (const route of input.plan) {
    if (!route || !isNonEmptyString(route.routeId)) return true;
    if (routeIds.has(route.routeId)) return true;
    routeIds.add(route.routeId);
  }
  for (const outcome of input.outcomes) {
    if (!outcome || !isNonEmptyString(outcome.routeId) || !routeIds.has(outcome.routeId)) return true;
    if (outcome.kind !== 'decision' && outcome.kind !== 'provider_error') return true;
  }
  const nums = [
    input.budget?.maxCalls, input.budget?.maxTokens, input.budget?.maxWallMs,
    input.usage?.calls, input.usage?.tokens, input.usage?.wallMs,
  ];
  if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0)) return true;
  return typeof input.aborted !== 'boolean';
}

   
                                                                           
                                                                             
                                                                         
   
export function planCascade(input: CascadePlanInput): CascadePlanStep {
  if (cascadeInvalidInput(input)) {
                                                                     
    return { proceed: false, reason: 'invalid_input', callsAvoided: 0, attemptsSoFar: 0 };
  }
  const attempted = new Set(input.outcomes.map((o) => o.routeId));
  const remaining = input.plan.filter((r) => !attempted.has(r.routeId));
  const attemptsSoFar = attempted.size;
  const stop = (reason: CascadeStopReason): CascadePlanStep => (
    { proceed: false, reason, callsAvoided: remaining.length, attemptsSoFar }
  );

  if (input.outcomes.some((o) => o.kind === 'decision' && o.status === 'pass')) return stop('pass');
  if (input.aborted) return stop('aborted');
  if (input.usage.calls >= input.budget.maxCalls
    || input.usage.tokens >= input.budget.maxTokens
    || input.usage.wallMs >= input.budget.maxWallMs) return stop('budget_exhausted');
  if (remaining.length === 0) return { proceed: false, reason: 'plan_exhausted', callsAvoided: 0, attemptsSoFar };
  return { proceed: true, nextRouteId: remaining[0].routeId, reason: 'next', callsAvoided: 0, attemptsSoFar };
}
