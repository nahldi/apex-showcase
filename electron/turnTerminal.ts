   
                                     
  
                                                                                 
                                                                                  
                                                                                   
                                                                              
                                                                                 
                                                                                  
                                                
  
                        
  
                                                                                 
                                                                         
                                                                           
                                                                                  
                                                          
  
                                                                               
                                                                                
                                                                              
                                                                            
                                                                                
                   
  
                                                                                 
                                                                                   
                                                                                
                        
  
                                                                               
                                             
   

import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
//     
// ---------------------------------------------------------------------------

export const TRUTHFUL_TERMINAL_FLAG = 'lifecycle.truthfulTerminalV1';
export const TRUTHFUL_TERMINAL_ENV = 'APEX_LIFECYCLE_TRUTHFUL_TERMINAL_V1';
export const TRUTHFUL_TERMINAL_DEFAULT = false;

let flagOverride: boolean | null = null;

export function setTruthfulTerminalEnabled(value: boolean | null): void {
  flagOverride = value;
}

export function isTruthfulTerminalEnabled(): boolean {
  if (flagOverride !== null) return flagOverride;
  if (process.env[TRUTHFUL_TERMINAL_ENV] === '1') return true;
  return TRUTHFUL_TERMINAL_DEFAULT;
}

// ---------------------------------------------------------------------------
//       
// ---------------------------------------------------------------------------

export const TURN_TERMINAL_LIMITS = {
  maxTrackedRequests: 512,
  maxConflicts: 128,
  maxTextDigestSourceBytes: 262_144,
  maxSupportReceipts: 64,
                                                         
  maxSupersessions: 16,
} as const;

// ---------------------------------------------------------------------------
//       
// ---------------------------------------------------------------------------

export type TerminalDisposition =
  | 'completed'
  | 'refused'
  | 'truncated'
  | 'filtered'
  | 'cancelled'
  | 'interrupted'
  | 'failed_before_effect'
  | 'unknown';

export const TERMINAL_DISPOSITIONS: readonly TerminalDisposition[] = [
  'completed',
  'refused',
  'truncated',
  'filtered',
  'cancelled',
  'interrupted',
  'failed_before_effect',
  'unknown',
] as const;

export interface TerminalSignal {
                                                                       
  stopReason?: string | null;
                                      
  text?: string | null;
                                                                 
  aborted?: boolean;
                                                              
  abortedAfterText?: boolean;
                                         
  refusal?: boolean | null;
                                                                     
  error?: { code?: string; message?: string; beforeEffect?: boolean } | null;
}

export interface TerminalClassification {
  disposition: TerminalDisposition;
  basis: string;
}

export interface TurnTerminalV1 {
  schemaVersion: 'turn_terminal_v1';
  requestId: string;
  terminalEventId: string;
  provider: string;
  model: string;
  disposition: TerminalDisposition;
  basis: string;
  finalTextDigest: string;
  textLength: number;
  supportReceiptIds: string[];
  owners: string[];
                                                                       
  supersedes: string[];
  recordedAtCdt: string;
}

export interface TerminalConflictV1 {
  schemaVersion: 'turn_terminal_conflict_v1';
  conflictId: string;
  requestId: string;
  existingTerminalEventId: string;
  existingDisposition: TerminalDisposition;
  attemptedDisposition: TerminalDisposition;
  attemptedOwner: string;
  at: string;
}

export interface FinalizeTurnInput {
  requestId: string;
  provider?: string;
  model?: string;
                                                                                  
  owner?: string;
  signal: TerminalSignal;
  supportReceiptIds?: readonly string[];
  now?: number;
}

export type FinalizeTurnResult =
  | { ok: true; duplicate: boolean; superseded: boolean; receipt: TurnTerminalV1 }
  | {
      ok: false;
      code: 'terminal-conflict';
      conflictId: string;
      existing: TurnTerminalV1;
      attempted: { disposition: TerminalDisposition; basis: string; finalTextDigest: string };
    };

// ---------------------------------------------------------------------------
//                                                
// ---------------------------------------------------------------------------

const COMPLETION_STOPS = new Set(['end_turn', 'stop', 'stop_sequence', 'complete', 'completed', 'done', 'eos']);
const TRUNCATION_STOPS = new Set(['max_tokens', 'length', 'truncated', 'max_output_tokens']);
const FILTER_STOPS = new Set(['content_filter', 'filtered', 'safety', 'blocked']);
const REFUSAL_STOPS = new Set(['refusal', 'refused', 'declined']);

function normalizeStop(stopReason: string | null | undefined): string {
  return String(stopReason ?? '').trim().toLowerCase();
}

                                                                              
                                                                                    
export function classifyDisposition(signal: TerminalSignal): TerminalClassification {
  const stop = normalizeStop(signal?.stopReason);
  const text = typeof signal?.text === 'string' ? signal.text : '';
  const hadText = text.trim().length > 0 || signal?.abortedAfterText === true;

  if (signal?.error) {
    const code = signal.error.code || 'unknown';
                                                                              
                                                  
    return signal.error.beforeEffect === true
      ? { disposition: 'failed_before_effect', basis: `error-before-effect:${code}` }
      : { disposition: 'unknown', basis: `error-after-dispatch:${code}` };
  }
  if (FILTER_STOPS.has(stop)) return { disposition: 'filtered', basis: `filter-stop:${stop}` };
  if (signal.refusal === true || REFUSAL_STOPS.has(stop)) {
    return { disposition: 'refused', basis: stop ? `refusal-stop:${stop}` : 'refusal-flag' };
  }
  if (signal?.aborted === true) {
    return { disposition: hadText ? 'interrupted' : 'cancelled', basis: hadText ? 'abort-after-text' : 'abort-before-text' };
  }
  if (TRUNCATION_STOPS.has(stop)) return { disposition: 'truncated', basis: `truncation-stop:${stop}` };
  if (COMPLETION_STOPS.has(stop)) return { disposition: 'completed', basis: `completion-stop:${stop}` };
  return { disposition: 'unknown', basis: `unmapped-stop:${stop || 'none'}` };
}

export interface CheckpointStatusProjection {
  disposition: TerminalDisposition;
                                                                             
  resolvesRequest: boolean;
                                                                         
  keepsOpenLoop: boolean;
}

                                                                             
                                                                                 
                                                    
export function checkpointStatusFor(disposition: TerminalDisposition): CheckpointStatusProjection {
  const resolvesRequest = disposition === 'completed' || disposition === 'refused' || disposition === 'filtered';
  return { disposition, resolvesRequest, keepsOpenLoop: !resolvesRequest };
}

// ---------------------------------------------------------------------------
//                                       
// ---------------------------------------------------------------------------

const terminals = new Map<string, TurnTerminalV1>();
const conflicts: TerminalConflictV1[] = [];

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function digestFinalText(text: string): string {
  const bounded = text.length > TURN_TERMINAL_LIMITS.maxTextDigestSourceBytes
    ? text.slice(0, TURN_TERMINAL_LIMITS.maxTextDigestSourceBytes)
    : text;
  return sha256(bounded);
}

export function resetTurnTerminalRuntimeState(): void {
  flagOverride = null;
  terminals.clear();
  conflicts.length = 0;
}

function cloneTerminal(row: TurnTerminalV1): TurnTerminalV1 {
  return {
    ...row,
    supportReceiptIds: [...row.supportReceiptIds],
    owners: [...row.owners],
    supersedes: [...row.supersedes],
  };
}

export function terminalFor(requestId: string): TurnTerminalV1 | null {
  const found = terminals.get(requestId);
  return found ? cloneTerminal(found) : null;
}

export function listTerminals(requestId?: string): TurnTerminalV1[] {
  const rows = [...terminals.values()];
  return (requestId ? rows.filter((row) => row.requestId === requestId) : rows).map(cloneTerminal);
}

export function listTerminalConflicts(): TerminalConflictV1[] {
  return conflicts.slice();
}

export function trackedTerminalCount(): number {
  return terminals.size;
}

                                                                                 
                                   
export function finalizeTurn(input: FinalizeTurnInput): FinalizeTurnResult {
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const requestId = String(input.requestId || '');
  const owner = String(input.owner || 'unknown-owner');
  const classification = classifyDisposition(input.signal || {});
  const text = typeof input.signal?.text === 'string' ? input.signal.text : '';
  const finalTextDigest = digestFinalText(text);

  const existing = terminals.get(requestId);
  if (existing) {
    const equivalent = existing.disposition === classification.disposition
      && existing.finalTextDigest === finalTextDigest;
    if (equivalent) {
                                                                               
                                                                              
      if (!existing.owners.includes(owner)) existing.owners.push(owner);
      return { ok: true, duplicate: true, superseded: false, receipt: terminalFor(requestId)! };
    }
                                                                         
                                                                                 
                                                                         
                                                                               
                                                                                   
                                                                                
                                        
    if (!checkpointStatusFor(existing.disposition).resolvesRequest
      && checkpointStatusFor(classification.disposition).resolvesRequest) {
      const replacement: TurnTerminalV1 = {
        ...existing,
        terminalEventId: `terminal-${crypto.randomBytes(10).toString('hex')}`,
        provider: String(input.provider || existing.provider),
        model: String(input.model || existing.model),
        disposition: classification.disposition,
        basis: classification.basis,
        finalTextDigest,
        textLength: text.length,
        supportReceiptIds: [...(input.supportReceiptIds ?? existing.supportReceiptIds)]
          .slice(0, TURN_TERMINAL_LIMITS.maxSupportReceipts),
        owners: existing.owners.includes(owner) ? [...existing.owners] : [...existing.owners, owner],
        supersedes: [...existing.supersedes, existing.terminalEventId]
          .slice(-TURN_TERMINAL_LIMITS.maxSupersessions),
        recordedAtCdt: new Date(now).toISOString(),
      };
      terminals.set(requestId, replacement);
      return { ok: true, duplicate: false, superseded: true, receipt: cloneTerminal(replacement) };
    }
    const conflict: TerminalConflictV1 = {
      schemaVersion: 'turn_terminal_conflict_v1',
      conflictId: `conflict-${crypto.randomBytes(8).toString('hex')}`,
      requestId,
      existingTerminalEventId: existing.terminalEventId,
      existingDisposition: existing.disposition,
      attemptedDisposition: classification.disposition,
      attemptedOwner: owner,
      at: new Date(now).toISOString(),
    };
    conflicts.push(conflict);
    while (conflicts.length > TURN_TERMINAL_LIMITS.maxConflicts) conflicts.shift();
    return {
      ok: false,
      code: 'terminal-conflict',
      conflictId: conflict.conflictId,
      existing: terminalFor(requestId)!,
      attempted: { disposition: classification.disposition, basis: classification.basis, finalTextDigest },
    };
  }

  const receipt: TurnTerminalV1 = {
    schemaVersion: 'turn_terminal_v1',
    requestId,
    terminalEventId: `terminal-${crypto.randomBytes(10).toString('hex')}`,
    provider: String(input.provider || 'unknown'),
    model: String(input.model || 'unknown'),
    disposition: classification.disposition,
    basis: classification.basis,
    finalTextDigest,
    textLength: text.length,
    supportReceiptIds: [...(input.supportReceiptIds ?? [])].slice(0, TURN_TERMINAL_LIMITS.maxSupportReceipts),
    owners: [owner],
    supersedes: [],
    recordedAtCdt: new Date(now).toISOString(),
  };
  terminals.set(requestId, receipt);
  while (terminals.size > TURN_TERMINAL_LIMITS.maxTrackedRequests) {
    const oldest = terminals.keys().next();
    if (oldest.done) break;
    terminals.delete(oldest.value);
  }
  return { ok: true, duplicate: false, superseded: false, receipt: terminalFor(requestId)! };
}

// ---------------------------------------------------------------------------
//                                                 
// ---------------------------------------------------------------------------

export type NoticeConsequenceClass = 'unsupported' | 'denied' | 'dangerous' | 'catastrophic';

export interface OperatorNoticeV1 {
  schemaVersion: 'operator_notice_v1';
  consequenceClass: NoticeConsequenceClass;
  severity: 'info' | 'warning' | 'error' | 'critical';
  reversibility: 'reversible' | 'hard-to-reverse' | 'irreversible';
                                                                                  
  accessibilityPriority: 'polite' | 'assertive';
  native: boolean;
  silent: boolean;
  action: string;
  title: string;
  body: string;
  evidenceIds: string[];
}

interface NoticeProfile {
  severity: OperatorNoticeV1['severity'];
  reversibility: OperatorNoticeV1['reversibility'];
  accessibilityPriority: OperatorNoticeV1['accessibilityPriority'];
  native: boolean;
  silent: boolean;
  title: string;
}

const NOTICE_PROFILES: Record<NoticeConsequenceClass, NoticeProfile> = {
                                                                              
  unsupported: {
    severity: 'info',
    reversibility: 'reversible',
    accessibilityPriority: 'polite',
    native: false,
    silent: true,
    title: 'Blocked an unsupported worker action',
  },
                                                   
  denied: {
    severity: 'warning',
    reversibility: 'reversible',
    accessibilityPriority: 'polite',
    native: false,
    silent: true,
    title: 'Denied a worker action by policy',
  },
                                                                        
  dangerous: {
    severity: 'error',
    reversibility: 'hard-to-reverse',
    accessibilityPriority: 'assertive',
    native: true,
    silent: false,
    title: 'Blocked a dangerous worker action',
  },
                                    
  catastrophic: {
    severity: 'critical',
    reversibility: 'irreversible',
    accessibilityPriority: 'assertive',
    native: true,
    silent: false,
    title: 'Blocked a catastrophic worker action',
  },
};

export function operatorNoticeFor(input: {
  consequenceClass: NoticeConsequenceClass;
  action: string;
  summary?: string;
  detail?: string;
  evidenceIds?: readonly string[];
}): OperatorNoticeV1 {
  const profile = NOTICE_PROFILES[input.consequenceClass] ?? NOTICE_PROFILES.denied;
  const summary = String(input.summary ?? '').slice(0, 300);
  const detail = String(input.detail ?? '').slice(0, 300);
  return {
    schemaVersion: 'operator_notice_v1',
    consequenceClass: input.consequenceClass,
    severity: profile.severity,
    reversibility: profile.reversibility,
    accessibilityPriority: profile.accessibilityPriority,
    native: profile.native,
    silent: profile.silent,
    action: input.action,
    title: profile.title,
    body: `${input.action}: ${summary}${detail ? `. ${detail}` : ''}`,
    evidenceIds: [...(input.evidenceIds ?? [])].slice(0, 32),
  };
}
