                                                                                   
  
                                                                                
                                                                                
                                                                                
                                                                                  
                                                                                  
                                                                                
                                                      
  
                                                                 
                                                                             
                                                                           
                                                                             
                                                                              


  
                                                                               
                                                                                
                                                                                
                                                                                  
  
                                                                        
                                                                         
                                                                             
                                                                                 
                                                                                  
                                              

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ALLOWED_REGEX_FLAGS,
  CONTRACT_CHECK_KINDS,
  MAX_JSON_FIELD_PATH_SEGMENTS,
  MAX_REGEX_PATTERN_CHARS,
  canonicalJson,
  computeContractHash,
  type BoundedContract,
  type ContractCheck,
  type ContractCheckKind,
  type ContractOrigin,
} from './boundedContracts';

// ---------------------------------------------------------------------------
//             
// ---------------------------------------------------------------------------

                                                                                  
export type TrustedSourceKind =
  | 'operator_approval'
  | 'system_policy'
  | 'registered_guard'
  | 'tool_schema'
  | 'preexisting_test';

                                                                                    
export type AdvisorySourceKind = 'model' | 'retrieved' | 'tool_output' | 'untrusted';

export const TRUSTED_SOURCE_KINDS: readonly TrustedSourceKind[] = [
  'operator_approval',
  'system_policy',
  'registered_guard',
  'tool_schema',
  'preexisting_test',
];

export const ADVISORY_SOURCE_KINDS: readonly AdvisorySourceKind[] = [
  'model',
  'retrieved',
  'tool_output',
  'untrusted',
];

   
                                                                          
                                                                         
                                                                            
                                                                            
          
   
const ORIGIN_BY_SOURCE: Record<TrustedSourceKind, ContractOrigin> = {
  operator_approval: 'operator',
  system_policy: 'system',
  registered_guard: 'preexisting_test',
  preexisting_test: 'preexisting_test',
  tool_schema: 'trusted_tool_receipt',
};

const ORIGIN_PRECEDENCE: readonly ContractOrigin[] = [
  'operator',
  'system',
  'preexisting_test',
  'trusted_tool_receipt',
];

// ---------------------------------------------------------------------------
//                                                           
// ---------------------------------------------------------------------------

export type SourceProvenance =
  | { kind: 'operator_approval'; approvalReceiptId: string }
  | { kind: 'system_policy'; policyId: string }
  | { kind: 'registered_guard'; guardName: string }
  | { kind: 'tool_schema'; toolSchemaId: string }
  | { kind: 'preexisting_test'; testId: string };

   
                                                                                 
  
                                                                                 
                                                                               
                                                                         
                                                                              
                                                                                  
   
export interface ForgeObligation {
  obligationId: string;
  required: boolean;
  check: ContractCheck;
}

export interface ForgeSource {
  sourceId: string;
  provenance: SourceProvenance;
  obligations: readonly ForgeObligation[];
}

export interface ForgeRequest {
  contractId: string;
  sources: readonly ForgeSource[];
                                                                           
  ttlMs: number;
  maxInputBytes?: number;
}

                                                                               
export interface AdvisoryRequest {
  contractId: string;
  suggestedBy: AdvisorySourceKind;
  obligations: readonly ForgeObligation[];
}

// ---------------------------------------------------------------------------
//          
// ---------------------------------------------------------------------------

   
                                                                               
                                                                              
                                                                              
                           
   
export interface ContractAuthorityRegistry {
  systemPolicyIds: readonly string[];
  guardNames: readonly string[];
  toolSchemaIds: readonly string[];
  testIds: readonly string[];
                                                                                  
  isApprovalReceiptValid: (approvalReceiptId: string) => boolean;
}

export interface ContractAuthorityLimits {
  maxChecks: number;
  maxInputBytes: number;
  maxTtlMs: number;
  maxSources: number;
}

export const DEFAULT_AUTHORITY_LIMITS: ContractAuthorityLimits = {
  maxChecks: 64,
  maxInputBytes: 262_144,
  maxTtlMs: 86_400_000,
  maxSources: 16,
};

   
                                                                                
                                                                              
                                                                             
                                                          
   
export interface ContractAuthority {
  readonly authorityId: string;
  readonly limits: ContractAuthorityLimits;
}

const AUTHORITY_SECRETS = new WeakMap<ContractAuthority, Buffer>();
const SEAL_DOMAIN = 'apex-trusted-contract-seal-v1';

function clampLimits(limits: Partial<ContractAuthorityLimits> | undefined): ContractAuthorityLimits {
  const base = DEFAULT_AUTHORITY_LIMITS;
  const pick = (value: unknown, fallback: number, ceiling: number): number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return fallback;
    return Math.min(value, ceiling);
  };
  return {
    maxChecks: pick(limits?.maxChecks, base.maxChecks, base.maxChecks),
    maxInputBytes: pick(limits?.maxInputBytes, base.maxInputBytes, base.maxInputBytes),
    maxTtlMs: pick(limits?.maxTtlMs, base.maxTtlMs, base.maxTtlMs),
    maxSources: pick(limits?.maxSources, base.maxSources, base.maxSources),
  };
}

function frozenRegistry(registry: ContractAuthorityRegistry): ContractAuthorityRegistry {
                                                                                
                                  
  return Object.freeze({
    systemPolicyIds: Object.freeze([...registry.systemPolicyIds]),
    guardNames: Object.freeze([...registry.guardNames]),
    toolSchemaIds: Object.freeze([...registry.toolSchemaIds]),
    testIds: Object.freeze([...registry.testIds]),
    isApprovalReceiptValid: registry.isApprovalReceiptValid,
  });
}

const AUTHORITY_REGISTRIES = new WeakMap<ContractAuthority, ContractAuthorityRegistry>();

export function createContractAuthority(
  registry: ContractAuthorityRegistry,
  limits?: Partial<ContractAuthorityLimits>,
): ContractAuthority {
  if (!registry || typeof registry.isApprovalReceiptValid !== 'function') {
    throw new TypeError('contract authority requires an approval receipt verifier');
  }
  const authority: ContractAuthority = Object.freeze({
    authorityId: randomBytes(16).toString('hex'),
    limits: Object.freeze(clampLimits(limits)),
  });
  AUTHORITY_SECRETS.set(authority, randomBytes(32));
  AUTHORITY_REGISTRIES.set(authority, frozenRegistry(registry));
  return authority;
}

function sealFor(authority: ContractAuthority, contractHash: string, origin: ContractOrigin): string {
  const secret = AUTHORITY_SECRETS.get(authority);
  if (!secret) throw new TypeError('unknown or revoked contract authority');
  return createHmac('sha256', secret)
    .update(`${SEAL_DOMAIN}\n${authority.authorityId}\n${origin}\n${contractHash}`)
    .digest('hex');
}

   
                                                                                           
                                                                                  
   

export function verifyContractSeal(
  authority: ContractAuthority,
  contract: BoundedContract,
  seal: string,
): boolean {
  if (!authority || !contract || typeof seal !== 'string') return false;
  if (typeof contract.contractHash !== 'string' || contract.contractHash.length === 0) return false;
  if (!AUTHORITY_SECRETS.has(authority)) return false;
                                                                               
                                                                      
  let expectedHash: string;
  try {
    expectedHash = computeContractHash({
      id: contract.id,
      version: contract.version,
      origin: contract.origin,
      checks: contract.checks,
      maxInputBytes: contract.maxInputBytes,
      maxChecks: contract.maxChecks,
      deadlineMs: contract.deadlineMs,
    });
  } catch {
    return false;
  }
  if (expectedHash !== contract.contractHash) return false;
  let expectedSeal: string;
  try {
    expectedSeal = sealFor(authority, contract.contractHash, contract.origin);
  } catch {
    return false;
  }
  const a = Buffer.from(expectedSeal, 'hex');
  const b = Buffer.from(seal, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

                                                                                  
export function revokeContractAuthority(authority: ContractAuthority): void {
  AUTHORITY_SECRETS.delete(authority);
  AUTHORITY_REGISTRIES.delete(authority);
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

export type ForgeRejectReason =
  | 'bad-request'
  | 'unknown-authority'
  | 'no-sources'
  | 'too-many-sources'
  | 'duplicate-source-id'
  | 'advisory-source'
  | 'unverified-provenance'
  | 'zero-obligations'
  | 'no-required-obligation'
  | 'duplicate-obligation-id'
  | 'conflicting-obligation'
  | 'bad-check-shape'
  | 'unknown-check-kind'
  | 'too-many-checks'
  | 'ttl-out-of-range';

export interface ForgeMinted {
  minted: true;
  contract: BoundedContract;
  seal: string;
  origin: ContractOrigin;
  sourceIds: readonly string[];
  requiredObligationIds: readonly string[];
                                                                   
  advisoryObligationIds: readonly string[];
}

export interface ForgeRejected {
  minted: false;
  reason: ForgeRejectReason;
  message: string;
                                                                                    
  advisory: boolean;
}

export type ForgeResult = ForgeMinted | ForgeRejected;

const reject = (reason: ForgeRejectReason, message: string, advisory = false): ForgeRejected =>
  ({ minted: false, reason, message, advisory });

// ---------------------------------------------------------------------------
//                                                                
// ---------------------------------------------------------------------------

const isNonEmptyString = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
const isPositiveSafeInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;

function knownCheckKind(kind: unknown): kind is ContractCheckKind {
  return typeof kind === 'string' && (CONTRACT_CHECK_KINDS as readonly string[]).includes(kind);
}

   
                                                                                
                                                                             
                                                                                
   
function badCheckReason(check: ContractCheck): ForgeRejectReason | null {
  if (!check || typeof check !== 'object') return 'bad-check-shape';
  if (!isNonEmptyString(check.checkId)) return 'bad-check-shape';
  if (!knownCheckKind((check as { kind?: unknown }).kind)) return 'unknown-check-kind';
  switch (check.kind) {
    case 'exact_value':
      return typeof check.expected === 'string' ? null : 'bad-check-shape';
    case 'regex': {
      if (!isNonEmptyString(check.pattern)) return 'bad-check-shape';
      if (check.pattern.length > MAX_REGEX_PATTERN_CHARS) return 'bad-check-shape';
      const flags = check.flags ?? '';
      if (typeof flags !== 'string') return 'bad-check-shape';
      if ([...flags].some((f) => !ALLOWED_REGEX_FLAGS.includes(f))) return 'bad-check-shape';
      try { new RegExp(check.pattern, flags); } catch { return 'bad-check-shape'; }
      return null;
    }
    case 'json_field_equals':
      if (!isNonEmptyString(check.fieldPath)) return 'bad-check-shape';
      if (check.fieldPath.split('.').length > MAX_JSON_FIELD_PATH_SEGMENTS) return 'bad-check-shape';
      return typeof check.expected === 'string' ? null : 'bad-check-shape';
    case 'substring_required':
    case 'substring_forbidden':
      return isNonEmptyString(check.value) ? null : 'bad-check-shape';
    case 'format_json':
      return null;
    case 'byte_length_max':
      return isPositiveSafeInt(check.maxBytes) ? null : 'bad-check-shape';
    case 'trusted_oracle_receipt':
      return isNonEmptyString(check.receiptId) ? null : 'bad-check-shape';
  }
}

// ---------------------------------------------------------------------------
//                        
// ---------------------------------------------------------------------------

   
                                                                              
                                                                                
                                                                    
   
function provenanceVerified(registry: ContractAuthorityRegistry, provenance: SourceProvenance): boolean {
  switch (provenance.kind) {
    case 'operator_approval':
      if (!isNonEmptyString(provenance.approvalReceiptId)) return false;
      try { return registry.isApprovalReceiptValid(provenance.approvalReceiptId) === true; }
      catch { return false; }
    case 'system_policy':
      return isNonEmptyString(provenance.policyId) && registry.systemPolicyIds.includes(provenance.policyId);
    case 'registered_guard':
      return isNonEmptyString(provenance.guardName) && registry.guardNames.includes(provenance.guardName);
    case 'tool_schema':
      return isNonEmptyString(provenance.toolSchemaId) && registry.toolSchemaIds.includes(provenance.toolSchemaId);
    case 'preexisting_test':
      return isNonEmptyString(provenance.testId) && registry.testIds.includes(provenance.testId);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
//             
// ---------------------------------------------------------------------------

export interface MintOptions {
                                                                       
  nowMs: number;
}

export function mintContract(
  authority: ContractAuthority,
  request: ForgeRequest,
  options: MintOptions,
): ForgeResult {
  if (!authority || typeof authority !== 'object') return reject('unknown-authority', 'no authority supplied');
  const registry = AUTHORITY_REGISTRIES.get(authority);
  if (!registry || !AUTHORITY_SECRETS.has(authority)) {
    return reject('unknown-authority', 'authority is unknown or has been revoked');
  }
  if (!request || typeof request !== 'object') return reject('bad-request', 'request must be an object');
  if (!isNonEmptyString(request.contractId)) return reject('bad-request', 'contractId required');
  if (!options || typeof options.nowMs !== 'number' || !Number.isFinite(options.nowMs)) {
    return reject('bad-request', 'options.nowMs must be a finite number');
  }
  if (!Array.isArray(request.sources)) return reject('bad-request', 'sources must be an array');
  if (request.sources.length === 0) return reject('no-sources', 'a contract requires at least one source');
  if (request.sources.length > authority.limits.maxSources) {
    return reject('too-many-sources', `sources ${request.sources.length} exceed ${authority.limits.maxSources}`);
  }
  if (typeof request.ttlMs !== 'number' || !Number.isSafeInteger(request.ttlMs) || request.ttlMs <= 0) {
    return reject('ttl-out-of-range', 'ttlMs must be a positive safe integer');
  }
  if (request.ttlMs > authority.limits.maxTtlMs) {
    return reject('ttl-out-of-range', `ttlMs ${request.ttlMs} exceeds ${authority.limits.maxTtlMs}`);
  }

  const seenSourceIds = new Set<string>();
  const originsPresent: ContractOrigin[] = [];
  const byObligationId = new Map<string, { canonical: string; obligation: ForgeObligation }>();
  const requiredIds: string[] = [];
  const advisoryIds: string[] = [];

  for (const source of request.sources) {
    if (!source || typeof source !== 'object') return reject('bad-request', 'source must be an object');
    if (!isNonEmptyString(source.sourceId)) return reject('bad-request', 'sourceId required');
    if (seenSourceIds.has(source.sourceId)) {
      return reject('duplicate-source-id', `duplicate source id: ${source.sourceId}`);
    }
    seenSourceIds.add(source.sourceId);

    const provenance = source.provenance;
    if (!provenance || typeof provenance !== 'object' || typeof provenance.kind !== 'string') {
      return reject('bad-request', `source ${source.sourceId} has no provenance`);
    }
    if ((ADVISORY_SOURCE_KINDS as readonly string[]).includes(provenance.kind)) {
                                                                                 
                                                      
      return reject('advisory-source', `source kind '${provenance.kind}' can never carry authority`, true);
    }
    if (!(TRUSTED_SOURCE_KINDS as readonly string[]).includes(provenance.kind)) {
      return reject('advisory-source', `unknown source kind '${provenance.kind}'`, true);
    }
    if (!provenanceVerified(registry, provenance)) {
                                                                        
      return reject(
        'unverified-provenance',
        `source ${source.sourceId} declared '${provenance.kind}' but its provenance did not verify`,
      );
    }
    originsPresent.push(ORIGIN_BY_SOURCE[provenance.kind as TrustedSourceKind]);

    if (!Array.isArray(source.obligations) || source.obligations.length === 0) {
      return reject('zero-obligations', `source ${source.sourceId} contributed no obligations`);
    }
    for (const obligation of source.obligations) {
      if (!obligation || typeof obligation !== 'object') return reject('bad-request', 'obligation must be an object');
      if (!isNonEmptyString(obligation.obligationId)) return reject('bad-request', 'obligationId required');
      if (typeof obligation.required !== 'boolean') return reject('bad-request', 'obligation.required must be boolean');
      const badCheck = badCheckReason(obligation.check);
      if (badCheck) return reject(badCheck, `obligation ${obligation.obligationId} has an unusable check`);

      let canonical: string;
      try {
        canonical = canonicalJson({ required: obligation.required, check: obligation.check });
      } catch {
        return reject('bad-check-shape', `obligation ${obligation.obligationId} is not canonicalizable`);
      }
      const existing = byObligationId.get(obligation.obligationId);
      if (existing) {
                                                                                 
        if (existing.canonical !== canonical) {
          return reject('conflicting-obligation', `conflicting definitions for obligation ${obligation.obligationId}`);
        }
        continue;
      }
      byObligationId.set(obligation.obligationId, { canonical, obligation });
      if (obligation.required) requiredIds.push(obligation.obligationId);
      else advisoryIds.push(obligation.obligationId);
    }
  }

  if (byObligationId.size === 0) return reject('zero-obligations', 'no obligations survived normalization');
  if (requiredIds.length === 0) {
                                                                                
    return reject('no-required-obligation', 'a trusted contract must contain at least one required obligation');
  }

  requiredIds.sort();
  advisoryIds.sort();

  const checks: ContractCheck[] = [];
  const seenCheckIds = new Set<string>();
  for (const obligationId of requiredIds) {
    const entry = byObligationId.get(obligationId);
    if (!entry) return reject('bad-request', `lost obligation ${obligationId}`);
    const check = entry.obligation.check;
    if (seenCheckIds.has(check.checkId)) {
      return reject('duplicate-obligation-id', `duplicate checkId across obligations: ${check.checkId}`);
    }
    seenCheckIds.add(check.checkId);
    checks.push(check);
  }
  if (checks.length > authority.limits.maxChecks) {
    return reject('too-many-checks', `required checks ${checks.length} exceed ${authority.limits.maxChecks}`);
  }

                                                                               
  let origin: ContractOrigin = ORIGIN_PRECEDENCE[0];
  let bestRank = -1;
  for (const candidate of originsPresent) {
    const rank = ORIGIN_PRECEDENCE.indexOf(candidate);
    if (rank > bestRank) { bestRank = rank; origin = candidate; }
  }

  const maxInputBytes = isPositiveSafeInt(request.maxInputBytes)
    ? Math.min(request.maxInputBytes, authority.limits.maxInputBytes)
    : authority.limits.maxInputBytes;

  const body = {
    id: request.contractId,
    version: 1 as const,
    origin,
    checks: checks as readonly ContractCheck[],
    maxInputBytes,
    maxChecks: authority.limits.maxChecks,
    deadlineMs: options.nowMs + request.ttlMs,
  };
  const contractHash = computeContractHash(body);
  const contract: BoundedContract = { ...body, contractHash };

  return {
    minted: true,
    contract,
    seal: sealFor(authority, contractHash, origin),
    origin,
    sourceIds: [...seenSourceIds].sort(),
    requiredObligationIds: requiredIds,
    advisoryObligationIds: advisoryIds,
  };
}

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

export interface AdvisoryNote {
  minted: false;
  advisory: true;
  contractId: string;
  suggestedBy: AdvisorySourceKind;
  obligationIds: readonly string[];
  message: string;
}

   
                                                                               
                                                                               
                                                                               
                                                                     
   
export function noteAdvisoryContract(request: AdvisoryRequest): AdvisoryNote {
  const obligationIds = Array.isArray(request?.obligations)
    ? request.obligations
        .map((o) => (o && isNonEmptyString(o.obligationId) ? o.obligationId : null))
        .filter((id): id is string => id !== null)
        .sort()
    : [];
  return {
    minted: false,
    advisory: true,
    contractId: isNonEmptyString(request?.contractId) ? request.contractId : '',
    suggestedBy: request?.suggestedBy ?? 'model',
    obligationIds,
    message: 'advisory only: a model suggestion carries no authority until a trusted source presents verifiable provenance for it',
  };
}
