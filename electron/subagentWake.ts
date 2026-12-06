                                                                                                                                                                                                                                          
                                                                      
  
                                                                                
                                                            
  
                                                                                
                                                                               
                                                                                  
                                                                               
  
                                                                            
                                                                               
                                                                               
                                                            
  
                                      
                                                                              
                                                                         
                                                                         
                                            
                                                                               
                                                                          
                                                                                   
                                                                                 
                                                                                
                                                                        
                                                                                                                                                                                                                                          

export type AgentTarget =
  | { kind: 'session'; sessionId: string }
  | { kind: 'subagent'; agentId: string; jobId?: string; sessionId?: string }
  | { kind: 'routine'; routineId: string; runId: string; sessionId?: string };

                                                                              
                                                                                
                                                                                
export function agentTargetKey(t: AgentTarget | null | undefined): string {
  if (!t) return '';
  if (t.kind === 'session') return `session:${t.sessionId}`;
  if (t.kind === 'subagent') return `subagent:${t.agentId}`;
  return `routine:${t.routineId}:${t.runId}`;
}

                                                                                       
export function agentIdForTarget(t: AgentTarget | null | undefined): string {
  if (!t) return '';
  if (t.kind === 'subagent') return t.agentId;
  if (t.kind === 'routine') return `rtn-${t.runId}`;
  return '';
}

export interface ModelFallbackInfo {
  fromModel: string;
  toModel: string;
  at: number;                                           
  why: string;                                                                                     
  kind?: string;                                                           
}

export interface RunningJobRecord {
  jobId: string;
  agentId: string;
  title: string;
  parent: AgentTarget | null;
  model?: string;
  startedAt: number;
  attempt: number;
                                                                        
                                                                              
                                                                           
  checkpointPath?: string;
                                                                             
                                                                                
  lastProgressAt?: number;
}

export type EnvelopeState = 'queued' | 'leased' | 'acked';

export interface SubagentCompletionEnvelope {
  eventId: string;                                                               
  seq: number;                                                                      
  jobId: string;
  agentId: string;
  attempt: number;
  parent: AgentTarget;
  status: 'done' | 'error';
  title: string;
  body: string;                                                                   
  fallbackNote?: string;                                                                  
  capNote?: string;                                                                               
  spillPath?: string;                                          
  createdAt: number;
  state: EnvelopeState;
  leaseAt?: number;
  attempts: number;                                                     
  nextAttemptAt: number;                                       
  orphaned?: boolean;                                                                   
  orphanReason?: string;
                                                                            
                                                                         
  heldAt?: number;
  holdReason?: 'archived';
                                                                      
  lastError?: string;
  lastFailureAt?: number;
  lastFailureKind?: string;
                                                                              
                                                                                 
  suppressAutoResume?: boolean;
                                                                            
                                                                                   
  terminationKind?: string;
                                                                           
  partialPath?: string;
}

export type ContinuationReceiptDisposition = 'append' | 'no-bubble';

                                                                               
                                                                                 
                                                                          
                                                                               
export interface ContinuationReceipt {
  receiptId: string;
  seq: number;
  parent: AgentTarget;
  sourceEventIds: string[];
  requestId: string;
  messageId: string;
  text: string;
  disposition: ContinuationReceiptDisposition;
  createdAt: number;
                                                                             
                                                                      
  sourceArtifacts?: Array<{ partialPath?: string; spillPath?: string }>;
}

export interface WakeStoreState {
  seqCounter: number;
  receiptSeqCounter: number;
  envelopes: SubagentCompletionEnvelope[];
  running: RunningJobRecord[];
  tombstones: Array<{ eventId: string; ackedAt: number }>;
  receipts: ContinuationReceipt[];
  receiptTombstones: Array<{
    receiptId: string;
    ackedAt: number;
    messageId: string;
    disposition: ContinuationReceiptDisposition;
  }>;
}

export const LEASE_TTL_MS = 2 * 60_000;
export const TOMBSTONE_TTL_MS = 7 * 24 * 3600_000;
export const TOMBSTONE_MAX = 10_000;
export const CONTINUATION_RECEIPT_MAX = 2_000;
export const CONTINUATION_RECEIPT_PER_PARENT_MAX = 200;
export const MAX_DELIVERY_ATTEMPTS = 8;

                                                                              
export function retryBackoffMs(attempts: number): number {
  const n = Math.max(0, Math.floor(attempts));
  return Math.min(60_000, 1000 * Math.pow(2, Math.min(n, 6)));
}

function emptyState(): WakeStoreState {
  return {
    seqCounter: 0,
    receiptSeqCounter: 0,
    envelopes: [],
    running: [],
    tombstones: [],
    receipts: [],
    receiptTombstones: [],
  };
}

function cloneWakeState(state: WakeStoreState): WakeStoreState {
  return JSON.parse(JSON.stringify(state)) as WakeStoreState;
}

function stableHash(input: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

                                                                               
                                                                                   
export function continuationReceiptId(parent: AgentTarget, sourceEventIds: string[], requestId: string): string {
  const sources = [...new Set(sourceEventIds.filter(Boolean))].sort();
  const identity = sources.length ? `events:${sources.join('|')}` : `request:${requestId}`;
  return `continuation-${stableHash(`${agentTargetKey(parent)}|${identity}`)}`;
}

const CONTINUATION_CONTROL_LINE_RE = /^\s*(?:STATUS:\s*(?:complete|blocked)\b.*|_?\(auto-continued from background workers\)_?)\s*$/i;

                                                                              
                                                                                
export function sanitizeContinuationProse(text: string): string {
  return String(text || '')
    .split(/\r?\n/)
    .filter((line) => !CONTINUATION_CONTROL_LINE_RE.test(line))
    .join('\n')
    .trim();
}

                                                                       
export function normalizeWakeState(raw: unknown): WakeStoreState {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Partial<WakeStoreState>;
  if (typeof r.seqCounter === 'number' && Number.isFinite(r.seqCounter)) s.seqCounter = Math.max(0, Math.floor(r.seqCounter));
  if (typeof r.receiptSeqCounter === 'number' && Number.isFinite(r.receiptSeqCounter)) {
    s.receiptSeqCounter = Math.max(0, Math.floor(r.receiptSeqCounter));
  }
  if (Array.isArray(r.tombstones)) {
    for (const t of r.tombstones) {
      if (t && typeof t === 'object' && (t as { eventId?: string }).eventId) {
        s.tombstones.push(t as { eventId: string; ackedAt: number });
      }
    }
  }
  if (Array.isArray(r.receiptTombstones)) {
    for (const t of r.receiptTombstones) {
      const row = t as WakeStoreState['receiptTombstones'][number];
      if (!row || typeof row.receiptId !== 'string' || typeof row.messageId !== 'string') continue;
      if (row.disposition !== 'append' && row.disposition !== 'no-bubble') continue;
      s.receiptTombstones.push(row);
    }
  }
  const ackedReceiptIds = new Set(s.receiptTombstones.map((t) => t.receiptId));
  const receiptIds = new Set<string>();
  if (Array.isArray(r.receipts)) {
    for (const value of r.receipts) {
      const receipt = value as ContinuationReceipt;
      if (!receipt || typeof receipt.receiptId !== 'string' || !receipt.parent) continue;
      if (receipt.disposition !== 'append' && receipt.disposition !== 'no-bubble') continue;
      if (typeof receipt.requestId !== 'string' || typeof receipt.messageId !== 'string' || typeof receipt.text !== 'string') continue;
      if (ackedReceiptIds.has(receipt.receiptId) || receiptIds.has(receipt.receiptId)) continue;
      const normalized: ContinuationReceipt = {
        ...receipt,
        sourceEventIds: Array.isArray(receipt.sourceEventIds)
          ? [...new Set(receipt.sourceEventIds.filter((id): id is string => typeof id === 'string' && !!id))]
          : [],
        seq: Number.isFinite(receipt.seq) ? Math.max(1, Math.floor(receipt.seq)) : ++s.receiptSeqCounter,
        createdAt: Number.isFinite(receipt.createdAt) ? receipt.createdAt : 0,
      };
      s.receipts.push(normalized);
      receiptIds.add(normalized.receiptId);
      if (normalized.seq > s.receiptSeqCounter) s.receiptSeqCounter = normalized.seq;
    }
  }
  const sourceReceiptEventIds = new Set(s.receipts.flatMap((receipt) => receipt.sourceEventIds));
  const sourceTombstones = new Set(s.tombstones.map((t) => t.eventId));
  if (Array.isArray(r.envelopes)) {
    for (const e of r.envelopes) {
      if (!e || typeof e !== 'object') continue;
      const env = e as SubagentCompletionEnvelope;
      if (!env.eventId || !env.parent || typeof env.body !== 'string') continue;
      if (env.state !== 'queued' && env.state !== 'leased') continue;                                     
                                                                                
                                                                                  
                                                                                  
      if (sourceReceiptEventIds.has(env.eventId)) {
        if (!sourceTombstones.has(env.eventId)) {
          s.tombstones.push({ eventId: env.eventId, ackedAt: 0 });
          sourceTombstones.add(env.eventId);
        }
        continue;
      }
      s.envelopes.push({
        ...env,
        attempts: Number.isFinite(env.attempts) ? env.attempts : 0,
        nextAttemptAt: Number.isFinite(env.nextAttemptAt) ? env.nextAttemptAt : 0,
        seq: Number.isFinite(env.seq) ? env.seq : ++s.seqCounter,
      });
      if (env.seq > s.seqCounter) s.seqCounter = env.seq;
    }
  }
  if (Array.isArray(r.running)) {
    for (const j of r.running) {
      if (j && typeof j === 'object' && (j as RunningJobRecord).jobId) s.running.push(j as RunningJobRecord);
    }
  }
  if (s.tombstones.length > TOMBSTONE_MAX) s.tombstones = s.tombstones.slice(-TOMBSTONE_MAX);
  if (s.receiptTombstones.length > TOMBSTONE_MAX) s.receiptTombstones = s.receiptTombstones.slice(-TOMBSTONE_MAX);
  return s;
}

export class SubagentWakeStore {
  private state: WakeStoreState;
  private persistFn: (s: WakeStoreState) => void;

  constructor(persist: (s: WakeStoreState) => void, initial?: unknown) {
    this.persistFn = persist;
    this.state = normalizeWakeState(initial);
  }

                                                                                
                                                                            
  private commit<T>(mutate: (next: WakeStoreState) => T): T {
    const next = cloneWakeState(this.state);
    const result = mutate(next);
    this.persistFn(next);
    this.state = next;
    return result;
  }

  snapshot(): WakeStoreState {
    return this.state;
  }

                                                                                                                                                   
  recordLaunch(rec: RunningJobRecord): void {
    this.commit((next) => {
      next.running = next.running.filter((r) => r.jobId !== rec.jobId);
      next.running.push({ ...rec });
    });
  }

                                                                              
                                                                              
                                                                                
                                                                                     
  noteProgress(jobId: string, at: number, checkpointPath?: string): void {
    const rec = this.state.running.find((r) => r.jobId === jobId);
    if (!rec) return;
                                                                             
                                                                               
    const dirty = (checkpointPath && rec.checkpointPath !== checkpointPath) || at - (rec.lastProgressAt || 0) >= 10_000;
    if (!dirty) {
      rec.lastProgressAt = at;
      if (checkpointPath) rec.checkpointPath = checkpointPath;
      return;
    }
    this.commit((next) => {
      const target = next.running.find((r) => r.jobId === jobId);
      if (!target) return;
      target.lastProgressAt = at;
      if (checkpointPath) target.checkpointPath = checkpointPath;
    });
  }

                                                                              
                                                                           
  clearLaunch(jobId: string): void {
    const before = this.state.running.length;
    if (!before || !this.state.running.some((r) => r.jobId === jobId)) return;
    this.commit((next) => { next.running = next.running.filter((r) => r.jobId !== jobId); });
  }

                                                                                                                                                                                              
                                                                              
                                                                               
  enqueue(input: {
    jobId: string;
    agentId: string;
    attempt: number;
    parent: AgentTarget;
    status: 'done' | 'error';
    title: string;
    body: string;
    fallbackNote?: string;
    capNote?: string;
    spillPath?: string;
    suppressAutoResume?: boolean;
    orphaned?: boolean;
    terminationKind?: string;
    partialPath?: string;
    now?: number;
  }): SubagentCompletionEnvelope | null {
    const now = input.now ?? Date.now();
    const eventId = `${input.jobId}:${input.attempt}`;
    if (this.state.envelopes.some((e) => e.eventId === eventId)) return null;
    if (this.state.tombstones.some((t) => t.eventId === eventId)) return null;
    return this.commit((next) => {
      const env: SubagentCompletionEnvelope = {
        eventId,
        seq: ++next.seqCounter,
        jobId: input.jobId,
        agentId: input.agentId,
        attempt: input.attempt,
        parent: input.parent,
        status: input.status,
        title: input.title,
        body: input.body,
        fallbackNote: input.fallbackNote,
        capNote: input.capNote,
        spillPath: input.spillPath,
        suppressAutoResume: input.suppressAutoResume,
        terminationKind: input.terminationKind,
        partialPath: input.partialPath,
        ...(input.orphaned ? { orphaned: true, orphanReason: 'parent-unaddressable' } : {}),
        createdAt: now,
        state: 'queued',
        attempts: 0,
        nextAttemptAt: now,
      };
      next.envelopes.push(env);
                                                                            
                                                                                   
      next.running = next.running.filter((r) => r.jobId !== input.jobId);
      return env;
    });
  }

                                                                               
                                                                              
                                                                                
                                                                                 
                                                                                
                                                                                         
  hasTerminalForJob(jobId: string): boolean {
    if (!jobId) return false;
    const prefix = `${jobId}:`;
    if (this.state.envelopes.some((e) => e.jobId === jobId || e.eventId.startsWith(prefix))) return true;
    if (this.state.tombstones.some((t) => t.eventId.startsWith(prefix))) return true;
    if (this.state.receipts.some((r) => r.sourceEventIds.some((id) => id.startsWith(prefix)))) return true;
    return false;
  }

                                                                                
                                                                               
  leaseForTarget(targetKey: string, now?: number): SubagentCompletionEnvelope[] {
    const t = now ?? Date.now();
    const due = this.state.envelopes.some(
      (e) => e.state === 'queued' && !e.orphaned && !e.heldAt
        && e.attempts < MAX_DELIVERY_ATTEMPTS
        && e.nextAttemptAt <= t && agentTargetKey(e.parent) === targetKey,
    );
    if (!due) return [];
    return this.commit((next) => {
      const out: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (e.state !== 'queued' || e.orphaned || e.heldAt || e.attempts >= MAX_DELIVERY_ATTEMPTS) continue;
        if (e.nextAttemptAt > t || agentTargetKey(e.parent) !== targetKey) continue;
        e.state = 'leased';
        e.leaseAt = t;
        out.push(e);
      }
      out.sort((a, b) => a.seq - b.seq);
      return out;
    });
  }

                                                                        
                                                                              
                                                                            
                                                                               
  ack(eventIds: string[], now?: number): SubagentCompletionEnvelope[] {
    if (!eventIds.length) return [];
    const t = now ?? Date.now();
    const ids = new Set(eventIds);
    if (!this.state.envelopes.some((e) => ids.has(e.eventId))) return [];
    return this.commit((next) => {
      const acked: SubagentCompletionEnvelope[] = [];
      next.envelopes = next.envelopes.filter((e) => {
        if (!ids.has(e.eventId)) return true;
        if (!next.tombstones.some((row) => row.eventId === e.eventId)) next.tombstones.push({ eventId: e.eventId, ackedAt: t });
        acked.push(e);
        return false;
      });
      this.compactTombstones(next, t);
      return acked;
    });
  }

                                                                                 
                                                                             
                                                                            
                                                                              
                                                                    
  ackByJobIds(jobIds: string[], now?: number): SubagentCompletionEnvelope[] {
    const ids = this.state.envelopes.filter((e) => jobIds.includes(e.jobId)).map((e) => e.eventId);
    return this.ack(ids, now);
  }

                                                                                
                                                                              
                                                                                   
  release(eventIds: string[], opts?: {
    retry?: boolean;
    now?: number;
    error?: string;
    failureKind?: string;
  }): SubagentCompletionEnvelope[] {
    if (!eventIds.length) return [];
    const t = opts?.now ?? Date.now();
    const ids = new Set(eventIds);
    if (!this.state.envelopes.some((e) => ids.has(e.eventId) && !e.orphaned && !e.heldAt)) return [];
    return this.commit((next) => {
      const released: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (!ids.has(e.eventId) || e.orphaned || e.heldAt) continue;
        e.state = 'queued';
        e.leaseAt = undefined;
        e.attempts += 1;
        e.nextAttemptAt = opts?.retry === false ? t : t + retryBackoffMs(e.attempts);
        if (opts?.error) e.lastError = String(opts.error).slice(0, 2_000);
        e.lastFailureAt = t;
        if (opts?.failureKind) e.lastFailureKind = String(opts.failureKind).slice(0, 80);
        released.push(e);
      }
      return released;
    });
  }

                                                                              
  recoverExpiredLeases(now?: number): number {
    const t = now ?? Date.now();
    const hasExpired = this.state.envelopes.some(
      (e) => e.state === 'leased' && !e.orphaned && !e.heldAt && (e.leaseAt ?? 0) + LEASE_TTL_MS <= t,
    );
    if (!hasExpired) return 0;
    return this.commit((next) => {
      let count = 0;
      for (const e of next.envelopes) {
        if (e.state !== 'leased' || e.orphaned || e.heldAt || (e.leaseAt ?? 0) + LEASE_TTL_MS > t) continue;
        e.state = 'queued';
        e.leaseAt = undefined;
        e.attempts += 1;
        e.nextAttemptAt = t + retryBackoffMs(e.attempts);
        e.lastError = 'delivery lease expired before a durable continuation receipt';
        e.lastFailureAt = t;
        e.lastFailureKind = 'lease-expired';
        count += 1;
      }
      return count;
    });
  }

                                                                                  
                                                                                  
  deadLetterExhausted(now?: number): SubagentCompletionEnvelope[] {
    const t = now ?? Date.now();
    if (!this.state.envelopes.some((e) => !e.orphaned && e.attempts >= MAX_DELIVERY_ATTEMPTS)) return [];
    return this.commit((next) => {
      const out: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (e.orphaned || e.attempts < MAX_DELIVERY_ATTEMPTS) continue;
        e.orphaned = true;
        e.orphanReason = 'max-retries-exceeded';
        e.heldAt = undefined;
        e.holdReason = undefined;
        if (e.state === 'leased') { e.state = 'queued'; e.leaseAt = undefined; }
        if (!e.lastFailureAt) e.lastFailureAt = t;
        if (!e.lastFailureKind) e.lastFailureKind = 'max-retries-exceeded';
        out.push(e);
      }
      return out;
    });
  }

                                                                             
                                                        
  markOrphanedForTarget(targetKey: string, reason = 'deleted'): SubagentCompletionEnvelope[] {
    if (!this.state.envelopes.some((e) => agentTargetKey(e.parent) === targetKey && !e.orphaned)) return [];
    return this.commit((next) => {
      const out: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (agentTargetKey(e.parent) !== targetKey || e.orphaned) continue;
        e.orphaned = true;
        e.orphanReason = reason.slice(0, 120);
        e.heldAt = undefined;
        e.holdReason = undefined;
        if (e.state === 'leased') { e.state = 'queued'; e.leaseAt = undefined; }
        out.push(e);
      }
      return out;
    });
  }

                                                                                
                                                                          
  holdForTarget(targetKey: string, reason: 'archived', now?: number): SubagentCompletionEnvelope[] {
    const t = now ?? Date.now();
    if (!this.state.envelopes.some((e) => agentTargetKey(e.parent) === targetKey && !e.orphaned && !e.heldAt)) return [];
    return this.commit((next) => {
      const out: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (agentTargetKey(e.parent) !== targetKey || e.orphaned || e.heldAt) continue;
        e.heldAt = t;
        e.holdReason = reason;
        e.state = 'queued';
        e.leaseAt = undefined;
        out.push(e);
      }
      return out;
    });
  }

  releaseHeldForTarget(targetKey: string, now?: number): SubagentCompletionEnvelope[] {
    const t = now ?? Date.now();
    if (!this.state.envelopes.some((e) => agentTargetKey(e.parent) === targetKey && !!e.heldAt && !e.orphaned)) return [];
    return this.commit((next) => {
      const out: SubagentCompletionEnvelope[] = [];
      for (const e of next.envelopes) {
        if (agentTargetKey(e.parent) !== targetKey || !e.heldAt || e.orphaned) continue;
        e.heldAt = undefined;
        e.holdReason = undefined;
        e.nextAttemptAt = t;
        out.push(e);
      }
      return out;
    });
  }

                                                                                                                                                                                                                    
  hasUnackedForTarget(targetKey: string): boolean {
    return this.state.envelopes.some((e) => agentTargetKey(e.parent) === targetKey && !e.orphaned && !e.heldAt);
  }

  hasQueuedForTarget(targetKey: string, now?: number): boolean {
    const t = now ?? Date.now();
    return this.state.envelopes.some(
      (e) => e.state === 'queued' && !e.orphaned && !e.heldAt
        && e.attempts < MAX_DELIVERY_ATTEMPTS
        && e.nextAttemptAt <= t && agentTargetKey(e.parent) === targetKey,
    );
  }

                                                                                   
                                                                                   
                                              
  hasResumableQueuedForTarget(targetKey: string, now?: number): boolean {
    const t = now ?? Date.now();
    return this.state.envelopes.some(
      (e) => e.state === 'queued' && !e.orphaned && !e.heldAt && !e.suppressAutoResume
        && e.attempts < MAX_DELIVERY_ATTEMPTS
        && e.nextAttemptAt <= t && agentTargetKey(e.parent) === targetKey,
    );
  }

                                                                            
  deliverableTargets(now?: number): Array<{ targetKey: string; parent: AgentTarget }> {
    const t = now ?? Date.now();
    const seen = new Map<string, AgentTarget>();
    for (const e of this.state.envelopes) {
      if (e.state !== 'queued' || e.orphaned || e.heldAt
        || e.attempts >= MAX_DELIVERY_ATTEMPTS || e.nextAttemptAt > t) continue;
      const k = agentTargetKey(e.parent);
      if (!seen.has(k)) seen.set(k, e.parent);
    }
    return [...seen.entries()].map(([targetKey, parent]) => ({ targetKey, parent }));
  }

                                                                                    
  hasAnyUnacked(): boolean {
    return this.state.envelopes.some((e) => !e.orphaned && !e.heldAt);
  }

  orphanedEnvelopes(): SubagentCompletionEnvelope[] {
    return this.state.envelopes.filter((e) => e.orphaned);
  }

  heldTargets(): Array<{ targetKey: string; parent: AgentTarget; heldAt: number }> {
    const seen = new Map<string, { parent: AgentTarget; heldAt: number }>();
    for (const e of this.state.envelopes) {
      if (!e.heldAt || e.orphaned) continue;
      const targetKey = agentTargetKey(e.parent);
      const current = seen.get(targetKey);
      if (!current || e.heldAt < current.heldAt) seen.set(targetKey, { parent: e.parent, heldAt: e.heldAt });
    }
    return [...seen.entries()].map(([targetKey, row]) => ({ targetKey, ...row }));
  }

  envelopesForJob(jobId: string): SubagentCompletionEnvelope[] {
    return this.state.envelopes.filter((e) => e.jobId === jobId);
  }

                                                                            
                                                                                  
  nextAttemptForJob(jobId: string): number {
    let max = 0;
    const prefix = `${jobId}:`;
    for (const e of this.state.envelopes) if (e.jobId === jobId && e.attempt > max) max = e.attempt;
    for (const tb of this.state.tombstones) {
      if (!tb.eventId.startsWith(prefix)) continue;
      const n = Number(tb.eventId.slice(prefix.length));
      if (Number.isFinite(n) && n > max) max = n;
    }
    return max + 1;
  }

                                                                                                                                                       
                                                                        
                                                                      
  commitContinuationReceipt(input: {
    parent: AgentTarget;
    sourceEventIds: string[];
    requestId: string;
    messageId: string;
    text: string;
    disposition: ContinuationReceiptDisposition;
    now?: number;
  }): { receipt: ContinuationReceipt; created: boolean; ackedEnvelopes: SubagentCompletionEnvelope[] } {
    const now = input.now ?? Date.now();
    const sourceEventIds = [...new Set((input.sourceEventIds || []).filter(Boolean))];
    const receiptId = continuationReceiptId(input.parent, sourceEventIds, input.requestId);
    const existing = this.state.receipts.find((receipt) => receipt.receiptId === receiptId);
    const survivingSources = this.state.envelopes.filter((env) => sourceEventIds.includes(env.eventId));
    if (existing && !survivingSources.length) return { receipt: existing, created: false, ackedEnvelopes: [] };
    if (!existing) {
      if (this.state.receipts.length >= CONTINUATION_RECEIPT_MAX) {
        throw new Error(`continuation receipt store is full (${CONTINUATION_RECEIPT_MAX}); source envelopes remain retryable`);
      }
      const parentCount = this.state.receipts.filter((receipt) => agentTargetKey(receipt.parent) === agentTargetKey(input.parent)).length;
      if (parentCount >= CONTINUATION_RECEIPT_PER_PARENT_MAX) {
        throw new Error(`continuation receipt queue for ${agentTargetKey(input.parent)} is full; source envelopes remain retryable`);
      }
    }
    return this.commit((next) => {
      let receipt = next.receipts.find((row) => row.receiptId === receiptId);
      const ackedEnvelopes = next.envelopes.filter((env) => sourceEventIds.includes(env.eventId));
      if (!receipt) {
        if (input.disposition !== 'append' && input.disposition !== 'no-bubble') throw new Error('invalid continuation receipt disposition');
        const sourceArtifacts = ackedEnvelopes
          .filter((env) => !!env.partialPath || !!env.spillPath)
          .map((env) => ({ partialPath: env.partialPath, spillPath: env.spillPath }));
        receipt = {
          receiptId,
          seq: ++next.receiptSeqCounter,
          parent: input.parent,
          sourceEventIds,
          requestId: String(input.requestId || receiptId),
          messageId: String(input.messageId || input.requestId || receiptId),
          text: input.disposition === 'append' ? String(input.text || '') : '',
          disposition: input.disposition,
          createdAt: now,
          ...(sourceArtifacts.length ? { sourceArtifacts } : {}),
        };
        next.receipts.push(receipt);
      }
      if (sourceEventIds.length) {
        next.envelopes = next.envelopes.filter((env) => !sourceEventIds.includes(env.eventId));
        for (const eventId of sourceEventIds) {
          if (!next.tombstones.some((row) => row.eventId === eventId)) next.tombstones.push({ eventId, ackedAt: now });
        }
      }
      this.compactTombstones(next, now);
      return { receipt, created: !existing, ackedEnvelopes };
    });
  }

  pendingReceiptsForTarget(targetKey: string): ContinuationReceipt[] {
    return this.state.receipts
      .filter((receipt) => agentTargetKey(receipt.parent) === targetKey)
      .sort((a, b) => a.seq - b.seq)
      .map((receipt) => ({ ...receipt, sourceEventIds: [...receipt.sourceEventIds] }));
  }

  receipt(receiptId: string): ContinuationReceipt | undefined {
    return this.state.receipts.find((receipt) => receipt.receiptId === receiptId);
  }

  ackReceipt(receiptId: string, now?: number): {
    acked: boolean;
    already: boolean;
    receipt?: ContinuationReceipt;
  } {
    const existing = this.state.receipts.find((receipt) => receipt.receiptId === receiptId);
    if (!existing) {
      return {
        acked: false,
        already: this.state.receiptTombstones.some((row) => row.receiptId === receiptId),
      };
    }
    const t = now ?? Date.now();
    return this.commit((next) => {
      const receipt = next.receipts.find((row) => row.receiptId === receiptId);
      if (!receipt) return { acked: false, already: true };
      next.receipts = next.receipts.filter((row) => row.receiptId !== receiptId);
      if (!next.receiptTombstones.some((row) => row.receiptId === receiptId)) {
        next.receiptTombstones.push({
          receiptId,
          ackedAt: t,
          messageId: receipt.messageId,
          disposition: receipt.disposition,
        });
      }
      this.compactTombstones(next, t);
      return { acked: true, already: false, receipt };
    });
  }

                                                                              
                                                                           
                                                                              
                                                                           
  scrubMissingCheckpoints(exists: (p: string) => boolean): number {
    const missing = new Set<string>();
    for (const rec of this.state.running) {
      if (!rec.checkpointPath) continue;
      let ok = false;
      try { ok = exists(rec.checkpointPath); } catch { ok = false; }
      if (!ok) missing.add(rec.jobId);
    }
    if (!missing.size) return 0;
    return this.commit((next) => {
      let count = 0;
      for (const rec of next.running) {
        if (!missing.has(rec.jobId) || !rec.checkpointPath) continue;
        delete rec.checkpointPath;
        count += 1;
      }
      return count;
    });
  }

                                                                                                                                                                                                        
                                                                                
                                                                               
                                                                                 
                                                                      
  bootRecoverInterrupted(_now?: number): RunningJobRecord[] {
    const records = [...this.state.running];
    if (!records.length) return [];
    return this.commit((next) => {
      next.running = [];
      return records;
    });
  }

  private compactTombstones(state: WakeStoreState, now: number): void {
                                                                              
                                                                               
    state.tombstones = state.tombstones.filter((t) => t.ackedAt === 0 || t.ackedAt + TOMBSTONE_TTL_MS > now);
    if (state.tombstones.length > TOMBSTONE_MAX) {
      state.tombstones = state.tombstones.slice(state.tombstones.length - TOMBSTONE_MAX);
    }
    state.receiptTombstones = state.receiptTombstones.filter((t) => t.ackedAt + TOMBSTONE_TTL_MS > now);
    if (state.receiptTombstones.length > TOMBSTONE_MAX) {
      state.receiptTombstones = state.receiptTombstones.slice(state.receiptTombstones.length - TOMBSTONE_MAX);
    }
  }
}

                                                                                
                                                                              
                                                                             
export function extractEventIds(text: string): string[] {
  const out: string[] = [];
  const re = /\[event:([A-Za-z0-9_.:\-]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text || ''))) !== null) out.push(m[1]);
  return out;
}

                                                                            
                                                                       
export function formatFallbackNote(fallbacks: ModelFallbackInfo[]): string {
  if (!fallbacks || !fallbacks.length) return '';
  const lines = fallbacks.map(
    (f) =>
      `model fallback: ${f.fromModel} -> ${f.toModel} at ${new Date(f.at).toISOString()}` +
      ` (why: ${f.why}${f.kind ? `, class: ${f.kind}` : ''})`,
  );
  return `[${lines.join('; ')} - the worker continued on the fallback model; weigh its output accordingly]`;
}

                                                                                                                                                                  
                                                                             
                                                                             
                                                                          
                                                                                
                                                                                

export type WorkerFailureKind =
  | 'usage-limit'
  | 'rate-limit'
  | 'auth-error'
  | 'missing-model'
  | 'protocol-error'
  | 'provider-error'
  | 'generic';
export type WorkerFailureProvider = 'openai' | 'anthropic' | 'xai' | 'moonshot' | 'unknown';

export interface WorkerFailureClass {
  kind: WorkerFailureKind;
  provider?: WorkerFailureProvider;
                                                                                    
  resetAt?: string;
                                                                      
  retryHint?: string;
}

                                                                               
                                                                            
                                                                    
                                                                             
                                                                            
                                                                              
                                                                                 
                                                                                 
   
export function classifyWorkerFailure(errorMessage: string): WorkerFailureClass {
  try {
    const msg = String(errorMessage ?? '');
    if (!msg.trim()) return { kind: 'generic' };

                                                                   
    let provider: WorkerFailureProvider = 'unknown';
    if (/\b(openai|codex|chatgpt)\b|chatgpt\.com|platform\.openai\.com|\bgpt-\d/i.test(msg)) provider = 'openai';
    else if (/\b(anthropic|claude)\b|overloaded_error|api\.anthropic\.com/i.test(msg)) provider = 'anthropic';
    else if (/\bxai\b|\bx\.ai\b|\bgrok\b|console\.x\.ai/i.test(msg)) provider = 'xai';
    else if (/\bmoonshot\b|\bkimi\b|api\.moonshot\.ai|platform\.kimi\.ai/i.test(msg)) provider = 'moonshot';

                                                                               
    let resetAt: string | undefined;
    const rm = /(?:try again (?:at|after)|resets? (?:at|on)|will reset (?:at|on))\s+([^\n]{3,80}?)(?:\s*[.;!]\s|\s*[.;!]?\s*$|\n)/i.exec(msg);
    if (rm && rm[1].trim()) {
      const raw = rm[1].trim();
      const cleaned = raw.replace(/(\d+)(st|nd|rd|th)\b/gi, '$1');                          
      const t = Date.parse(cleaned);
      resetAt = Number.isFinite(t) ? new Date(t).toISOString() : raw;
    }

                                                         
    const usageLimit =
      /usage limit|hit your limit|spending limit|monthly limit/i.test(msg) ||
      /insufficient_quota|quota exceeded|exceeded your (?:current )?quota|out of quota|used up .{0,20}quota/i.test(msg) ||
      /insufficient credits?|out of credits?|no credits?\b|credits? (?:are )?exhausted|credit balance (?:is )?too low|purchase more credits?|used up (?:all )?(?:your|their|its) credits?/i.test(msg);
    if (usageLimit) {
      return {
        kind: 'usage-limit',
        provider,
        resetAt,
        retryHint: resetAt
          ? `switch provider now, or retry after the cap resets (${resetAt})`
          : 'switch provider now, or retry after the usage cap resets',
      };
    }

                                                     
    const http429 = /(?:http|status|code|api)[^0-9]{0,16}\b429\b/i.test(msg) || /\b429\b[^0-9]{0,16}too many/i.test(msg);
    const rateLimit = /rate[_ -]?limit/i.test(msg) || /too many requests/i.test(msg) || http429;
    if (rateLimit) {
      return {
        kind: 'rate-limit',
        provider,
        resetAt,
        retryHint: 'retry after a short backoff, or switch provider if it persists',
      };
    }

                                                                             
                                                                                
    const authError =
      /\b(?:http|status|code|api)[^0-9]{0,16}(?:401|403)\b/i.test(msg) ||
      /unauthori[sz]ed|forbidden|authentication (?:failed|required)|invalid (?:api[ _-]?key|token|credential)|expired (?:api[ _-]?key|token|credential)|revoked (?:api[ _-]?key|token|credential|auth)|not signed in/i.test(msg);
    if (authError) {
      return {
        kind: 'auth-error',
        provider,
        retryHint: 'provider authentication is unavailable; use another healthy provider',
      };
    }

                                                                                 
    const missingModel =
      /(?:\b404\b|not[_ -]?found)[\s\S]{0,180}\b(?:model|claude-|gpt-|grok-|kimi-)/i.test(msg) ||
      /\b(?:model|claude-|gpt-|grok-|kimi-)[\s\S]{0,180}(?:\b404\b|not[_ -]?found|does not exist|not available|unsupported model)/i.test(msg);
    if (missingModel) {
      return {
        kind: 'missing-model',
        provider,
        retryHint: 'the requested model is unavailable; retry on a canonical model target',
      };
    }

                                                                                
                                                                               
    const protocolError =
      /protocol error|malformed (?:json|response|event)|invalid (?:json|sse|stream) response|unexpected end of (?:json|stream)|truncated (?:json|response|stream)|empty provider response|invalid stop[_ -]?reason/i.test(msg);
    if (protocolError) {
      return {
        kind: 'protocol-error',
        provider,
        retryHint: 'provider protocol failed; continue the same job on another healthy target',
      };
    }

                                                                  
    if (/overloaded_error|\boverloaded\b|service unavailable|server is busy|\b(?:http|status|code|api)[^0-9]{0,16}5\d\d\b|fetch failed|connection (?:reset|refused|closed)|socket hang up|provider request timed out/i.test(msg)) {
      return {
        kind: 'provider-error',
        provider,
        resetAt,
        retryHint: 'transient provider outage; continue on another healthy target',
      };
    }

                                                                                  
                                                                               
    if (/Codex app-server (?:exited|stdin unavailable|stopped responding|request failed|.+ timed out)|app-server transport stopped|Could not stop Codex app-server process tree/i.test(msg)) {
      return {
        kind: 'provider-error',
        provider: 'openai',
        retryHint: 'the local provider host process died; it restarts on the next attempt or continue on another provider',
      };
    }

    return { kind: 'generic' };
  } catch {
    return { kind: 'generic' };
  }
}
