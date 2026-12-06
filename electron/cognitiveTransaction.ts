                                                                                   
  
                                                                             
                                                                             
                                                     
  
// The reference design artifact provides no license grant and declares its
// plugin manifests UNLICENSED. This module reimplements documented design
// semantics without copying that artifact's source.
  
                                                                              
                                                                              
                                                                         
                                                                                
  
                                                                       
                                                                              
                                   

                                        
                                                                           
                      

import { createHash } from 'node:crypto';

// ---------------------------------------------------------------------------
//         
// ---------------------------------------------------------------------------

export interface ReadRef {
  key: string;
                                                      
  version: number;
}

export interface WriteRef {
  key: string;
                                                                                    
  expectedVersion: number | null;
}

   
                                                                           
                                                                              
                                                                          
                                                                    
   
export interface EffectRef {
  idempotencyKey: string;
  approvalReceiptId: string;
}

export interface TransactionProposal {
  transactionId: string;
  workerId: string;
  sessionId: string;
  role: string;
  readSet: readonly ReadRef[];
  writeSet: readonly WriteRef[];
  effects?: readonly EffectRef[];
}

// ---------------------------------------------------------------------------
//                                                                           
// ---------------------------------------------------------------------------

export type EntryStatus = 'active' | 'superseded' | 'invalid';

export interface LedgerEntry {
  version: number;
  status: EntryStatus;
}

export interface LedgerSnapshot {
                                                                               
  entries: Readonly<Record<string, LedgerEntry>>;
                                                                          
  inFlightWrites: Readonly<Record<string, string>>;
                                                        
  settledEffectKeys: readonly string[];
                                                                   
  snapshotRoot: string;
}

export interface RolePolicy {
  role: string;
                                                                                            
  writableScopes: readonly string[];
  maxWriteKeys: number;
  maxReadKeys: number;
}

// ---------------------------------------------------------------------------
//          
// ---------------------------------------------------------------------------

export type AdmissionCode =
  | 'admitted'
  | 'invalid_proposal'
  | 'role_denied'
  | 'stale_read'
  | 'write_conflict'
  | 'concurrent_write_claim'
  | 'effect_unapproved'
  | 'duplicate_effect';

export type ConflictKind =
  | 'stale_read'
  | 'read_missing'
  | 'read_inactive'
  | 'write_version'
  | 'write_claimed'
  | 'effect_duplicate'
  | 'effect_unapproved';

export interface TransactionConflict {
  kind: ConflictKind;
  key: string;
  expected: number | null;
  observed: number | null;
                                                                          
  heldBy?: string;
}

export interface TransactionAdmission {
  admitted: boolean;
  code: AdmissionCode;
  message: string;
  transactionId: string;
  conflicts: readonly TransactionConflict[];
                                                                              
  rebaseKeys: readonly string[];
  snapshotRoot: string;
  admissionHash: string;
}

const ADMISSION_HASH_DOMAIN = 'apex-transaction-admission-v1';

function canonical(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string') return JSON.stringify(value);
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value as number)) throw new TypeError('non-finite number in admission payload');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map((v) => canonical(v === undefined ? null : v)).join(',') + ']';
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(obj[k])).join(',') + '}';
  }
  throw new TypeError('unsupported value in admission payload: ' + t);
}

function seal(
  partial: Omit<TransactionAdmission, 'admissionHash'>,
): TransactionAdmission {
  const admissionHash = createHash('sha256')
    .update(ADMISSION_HASH_DOMAIN + '\n' + canonical({
      admitted: partial.admitted,
      code: partial.code,
      transactionId: partial.transactionId,
      conflicts: partial.conflicts,
      rebaseKeys: partial.rebaseKeys,
      snapshotRoot: partial.snapshotRoot,
    }))
    .digest('hex');
  return { ...partial, admissionHash };
}

const isNonEmptyString = (s: unknown): s is string => typeof s === 'string' && s.length > 0;
const isSafeVersion = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function scopeAllows(key: string, scopes: readonly string[]): boolean {
  for (const scope of scopes) {
    if (scope === '*') return true;
    if (key === scope) return true;
    if (key.startsWith(scope + ':')) return true;
  }
  return false;
}

function structuralReason(
  proposal: TransactionProposal,
  snapshot: LedgerSnapshot,
  policy: RolePolicy,
): string | null {
  if (!proposal || typeof proposal !== 'object') return 'proposal-missing';
  if (!isNonEmptyString(proposal.transactionId)) return 'transaction-id';
  if (!isNonEmptyString(proposal.workerId)) return 'worker-id';
  if (!isNonEmptyString(proposal.sessionId)) return 'session-id';
  if (!isNonEmptyString(proposal.role)) return 'role';
  if (!Array.isArray(proposal.readSet)) return 'read-set-shape';
  if (!Array.isArray(proposal.writeSet)) return 'write-set-shape';
  if (proposal.effects !== undefined && !Array.isArray(proposal.effects)) return 'effects-shape';
  if (proposal.readSet.length === 0 && proposal.writeSet.length === 0
    && (proposal.effects?.length ?? 0) === 0) return 'empty-transaction';

  if (!policy || typeof policy !== 'object') return 'policy-missing';
  if (policy.role !== proposal.role) return 'policy-role-mismatch';
  if (!Array.isArray(policy.writableScopes)) return 'policy-scopes-shape';
  if (!Number.isSafeInteger(policy.maxWriteKeys) || policy.maxWriteKeys < 0) return 'policy-write-bound';
  if (!Number.isSafeInteger(policy.maxReadKeys) || policy.maxReadKeys < 0) return 'policy-read-bound';
  if (proposal.readSet.length > policy.maxReadKeys) return 'read-set-too-large';
  if (proposal.writeSet.length > policy.maxWriteKeys) return 'write-set-too-large';

  if (!snapshot || typeof snapshot !== 'object') return 'snapshot-missing';
  if (!snapshot.entries || typeof snapshot.entries !== 'object') return 'snapshot-entries-shape';
  if (!snapshot.inFlightWrites || typeof snapshot.inFlightWrites !== 'object') return 'snapshot-inflight-shape';
  if (!Array.isArray(snapshot.settledEffectKeys)) return 'snapshot-effects-shape';
  if (!isNonEmptyString(snapshot.snapshotRoot)) return 'snapshot-root';

  const readKeys = new Set<string>();
  for (const read of proposal.readSet) {
    if (!read || typeof read !== 'object') return 'read-shape';
    if (!isNonEmptyString(read.key)) return 'read-key';
    if (!isSafeVersion(read.version)) return 'read-version';
    if (readKeys.has(read.key)) return 'duplicate-read-key';
    readKeys.add(read.key);
  }
  const writeKeys = new Set<string>();
  for (const write of proposal.writeSet) {
    if (!write || typeof write !== 'object') return 'write-shape';
    if (!isNonEmptyString(write.key)) return 'write-key';
    if (write.expectedVersion !== null && !isSafeVersion(write.expectedVersion)) return 'write-version';
    if (writeKeys.has(write.key)) return 'duplicate-write-key';
    writeKeys.add(write.key);
  }
  const effectKeys = new Set<string>();
  for (const effect of proposal.effects ?? []) {
    if (!effect || typeof effect !== 'object') return 'effect-shape';
    if (!isNonEmptyString(effect.idempotencyKey)) return 'effect-key';
    if (effectKeys.has(effect.idempotencyKey)) return 'duplicate-effect-key';
    effectKeys.add(effect.idempotencyKey);
  }
  return null;
}

export interface PreflightOptions {
                                                                                        
  nowMs: number;
}

   
                                                                                
                                                              
  
                                                                               
                                                                   
                                                                   
  
                                                                           
                                                                              
   
export function preflightTransaction(
  proposal: TransactionProposal,
  snapshot: LedgerSnapshot,
  policy: RolePolicy,
  options: PreflightOptions,
): TransactionAdmission {
  const base = {
    transactionId: isNonEmptyString(proposal?.transactionId) ? proposal.transactionId : '',
    snapshotRoot: isNonEmptyString(snapshot?.snapshotRoot) ? snapshot.snapshotRoot : '',
  };
  const bad = (code: AdmissionCode, message: string, conflicts: TransactionConflict[]): TransactionAdmission =>
    seal({
      admitted: false,
      code,
      message,
      transactionId: base.transactionId,
      conflicts,
      rebaseKeys: [...new Set(conflicts.map((c) => c.key))].sort(),
      snapshotRoot: base.snapshotRoot,
    });

  if (!options || typeof options.nowMs !== 'number' || !Number.isFinite(options.nowMs)) {
    return bad('invalid_proposal', 'options.nowMs must be a finite number', []);
  }
  const structural = structuralReason(proposal, snapshot, policy);
  if (structural !== null) return bad('invalid_proposal', structural, []);

                                               
  for (const write of proposal.writeSet) {
    if (!scopeAllows(write.key, policy.writableScopes)) {
      return bad('role_denied', `role '${policy.role}' cannot write key: ${write.key}`, [
        { kind: 'write_version', key: write.key, expected: write.expectedVersion, observed: null },
      ]);
    }
  }

                 
  const staleConflicts: TransactionConflict[] = [];
  for (const read of proposal.readSet) {
    const entry = snapshot.entries[read.key];
    if (!entry) {
      staleConflicts.push({ kind: 'read_missing', key: read.key, expected: read.version, observed: null });
      continue;
    }
    if (entry.status !== 'active') {
      staleConflicts.push({ kind: 'read_inactive', key: read.key, expected: read.version, observed: entry.version });
      continue;
    }
    if (entry.version !== read.version) {
      staleConflicts.push({ kind: 'stale_read', key: read.key, expected: read.version, observed: entry.version });
    }
  }
  if (staleConflicts.length > 0) {
    return bad('stale_read', `transaction computed against ${staleConflicts.length} stale key(s)`, staleConflicts);
  }

                                                                               
  const writeConflicts: TransactionConflict[] = [];
  for (const write of proposal.writeSet) {
    const entry = snapshot.entries[write.key];
    const observed = entry ? entry.version : null;
    if (write.expectedVersion === null) {
                                                                              
                                                                
      if (entry) writeConflicts.push({ kind: 'write_version', key: write.key, expected: null, observed });
      continue;
    }
    if (!entry || entry.status !== 'active' || entry.version !== write.expectedVersion) {
      writeConflicts.push({ kind: 'write_version', key: write.key, expected: write.expectedVersion, observed });
    }
  }
  if (writeConflicts.length > 0) {
    return bad('write_conflict', `lost-update guard rejected ${writeConflicts.length} write(s)`, writeConflicts);
  }

                                                                        
  const claimConflicts: TransactionConflict[] = [];
  for (const write of proposal.writeSet) {
    const holder = snapshot.inFlightWrites[write.key];
    if (isNonEmptyString(holder) && holder !== proposal.transactionId) {
      claimConflicts.push({
        kind: 'write_claimed', key: write.key, expected: write.expectedVersion, observed: null, heldBy: holder,
      });
    }
  }
  if (claimConflicts.length > 0) {
    return bad('concurrent_write_claim', `${claimConflicts.length} key(s) claimed by another in-flight transaction`, claimConflicts);
  }

                                                             
  const settled = new Set(snapshot.settledEffectKeys);
  const unapproved: TransactionConflict[] = [];
  const duplicates: TransactionConflict[] = [];
  for (const effect of proposal.effects ?? []) {
    if (!isNonEmptyString(effect.approvalReceiptId)) {
      unapproved.push({ kind: 'effect_unapproved', key: effect.idempotencyKey, expected: null, observed: null });
      continue;
    }
    if (settled.has(effect.idempotencyKey)) {
      duplicates.push({ kind: 'effect_duplicate', key: effect.idempotencyKey, expected: null, observed: null });
    }
  }
  if (unapproved.length > 0) {
    return bad('effect_unapproved', `${unapproved.length} effect(s) carry no approval receipt`, unapproved);
  }
  if (duplicates.length > 0) {
    return bad('duplicate_effect', `${duplicates.length} effect(s) already dispatched or settled`, duplicates);
  }

  return seal({
    admitted: true,
    code: 'admitted',
    message: 'admitted',
    transactionId: proposal.transactionId,
    conflicts: [],
    rebaseKeys: [],
    snapshotRoot: snapshot.snapshotRoot,
  });
}

// ---------------------------------------------------------------------------
//                
// ---------------------------------------------------------------------------

export interface RebasePlan {
                                                             
  movedKeys: readonly { key: string; from: number; to: number | null; status: EntryStatus | 'absent' }[];
                                                       
  clean: boolean;
}

   
                                                                                 
                                                                           
                                     
   
export function planRebase(proposal: TransactionProposal, snapshot: LedgerSnapshot): RebasePlan {
  const moved: { key: string; from: number; to: number | null; status: EntryStatus | 'absent' }[] = [];
  if (!Array.isArray(proposal?.readSet) || !snapshot?.entries) return { movedKeys: [], clean: true };
  for (const read of proposal.readSet) {
    if (!isNonEmptyString(read?.key) || !isSafeVersion(read?.version)) continue;
    const entry = snapshot.entries[read.key];
    if (!entry) {
      moved.push({ key: read.key, from: read.version, to: null, status: 'absent' });
      continue;
    }
    if (entry.version !== read.version || entry.status !== 'active') {
      moved.push({ key: read.key, from: read.version, to: entry.version, status: entry.status });
    }
  }
  moved.sort((a, b) => a.key.localeCompare(b.key));
  return { movedKeys: moved, clean: moved.length === 0 };
}
