                                                                               
                                                                                 
                                                                               
                                                   

import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  elxrLoadDb,
  elxrWithDb,
  elxrStoreDir,
  elxrNewRow,
  TABLES,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';
import { runElxrOrchestratorTool } from './elxrOrchestrator.js';

// ---------------------------------------------------------------------------
//                                                                
// ---------------------------------------------------------------------------

interface ElxrResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

function nowIso(): string {
                                     
  return new Date().toISOString();
}

                                                           
function utcDate(iso?: string): string {
  return (iso || nowIso()).slice(0, 10);
}

function rand(n = 8): string {
  return crypto.randomBytes(n).toString('hex');
}

                                                                 
function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

                                                                               
function numOrNull(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

// ---------------------------------------------------------------------------
//                                       
// ---------------------------------------------------------------------------

interface DaemonConfig {
  daily_token_cap: number;
  daily_usd_cap: number;
  tick_interval_s: number;
  max_concurrent_leases: number;
  lease_ttl_s: number;
}

const CONFIG_DEFAULTS: DaemonConfig = {
                                                                                    
                                                                                  
  daily_token_cap: 0,
  daily_usd_cap: 0,
  tick_interval_s: 300,
  max_concurrent_leases: 1,
  lease_ttl_s: 1800,
};

   
                                                                   
                                                                           
                                                                                
                                                                                     
                                                  
   
const CONFIG_BOUNDS: Record<keyof DaemonConfig, [number, number]> = {
  daily_token_cap: [0, 50_000_000],
  daily_usd_cap: [0, 500],
  tick_interval_s: [60, 86_400],
  max_concurrent_leases: [1, 4],
  lease_ttl_s: [120, 21_600],
};

type LeaseStatus = 'active' | 'done' | 'failed' | 'expired' | 'quarantined';
const LEASE_STATUSES: Set<string> = new Set(['active', 'done', 'failed', 'expired', 'quarantined']);

interface Lease {
  lease_id: string;
  job_id: string;
  table: string;
  prev_status: string;
  next_action: string;
  leased_at: string;
  heartbeat_at: string;
  status: LeaseStatus;
}

interface Counters {
  date_utc: string;
  ticks: number;
  jobs_done: number;
  jobs_failed: number;
  tokens_spent: number;
  usd_spent: number;
}

                                                                             
interface LastTick {
  ts: string;
  awaiting_approval: unknown[];
  blocked: unknown[];
}

interface DaemonState {
  armed: boolean;
  armed_at?: string;
  disarmed_at?: string;
                                                                               
                                                                               
                                                                        
                                                                               
                                                                             
                                                                             
                                                                            
  auto_execute: boolean;
  auto_execute_at?: string;
  config: DaemonConfig;
  leases: Lease[];
  counters: Counters;
  last_tick?: LastTick;
}

                                                                      
const MAX_RETIRED_LEASES = 200;

function freshCounters(date: string): Counters {
  return { date_utc: date, ticks: 0, jobs_done: 0, jobs_failed: 0, tokens_spent: 0, usd_spent: 0 };
}

function defaultState(): DaemonState {
                                                                          
                                                           
  return {
    armed: false,
    auto_execute: false,
    config: { ...CONFIG_DEFAULTS },
    leases: [],
    counters: freshCounters(utcDate()),
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

function statePath(ctx: ElxrCtx): string {
                                                                           
                                        
  return path.join(elxrStoreDir(ctx), 'daemon.json');
}

                                                                                  
function sanitizeConfig(v: unknown): DaemonConfig {
  const out = { ...CONFIG_DEFAULTS };
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const obj = v as Record<string, unknown>;
    for (const key of Object.keys(CONFIG_BOUNDS) as Array<keyof DaemonConfig>) {
      const n = numOrNull(obj[key]);
      if (n != null) {
        const [lo, hi] = CONFIG_BOUNDS[key];
        out[key] = clamp(n, lo, hi);
      }
    }
  }
  return out;
}

                                                                                  
function sanitizeLeases(v: unknown): Lease[] {
  if (!Array.isArray(v)) return [];
  const out: Lease[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const l = item as Record<string, unknown>;
    if (typeof l.lease_id !== 'string' || typeof l.job_id !== 'string') continue;
    const status = LEASE_STATUSES.has(norm(l.status)) ? (norm(l.status) as LeaseStatus) : 'expired';
    out.push({
      lease_id: l.lease_id,
      job_id: l.job_id,
      table: typeof l.table === 'string' ? l.table : '',
      prev_status: typeof l.prev_status === 'string' ? l.prev_status : '',
      next_action: typeof l.next_action === 'string' ? l.next_action : '',
      leased_at: typeof l.leased_at === 'string' ? l.leased_at : '',
      heartbeat_at: typeof l.heartbeat_at === 'string' ? l.heartbeat_at : '',
      status,
    });
  }
  return out;
}

function sanitizeCounters(v: unknown): Counters {
  const out = freshCounters(utcDate());
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const c = v as Record<string, unknown>;
    if (typeof c.date_utc === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date_utc)) out.date_utc = c.date_utc;
    out.ticks = Math.max(0, num(c.ticks, 0));
    out.jobs_done = Math.max(0, num(c.jobs_done, 0));
    out.jobs_failed = Math.max(0, num(c.jobs_failed, 0));
    out.tokens_spent = Math.max(0, num(c.tokens_spent, 0));
    out.usd_spent = Math.max(0, num(c.usd_spent, 0));
  }
  return out;
}

function sanitizeLastTick(v: unknown): LastTick | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const t = v as Record<string, unknown>;
  return {
    ts: typeof t.ts === 'string' ? t.ts : '',
    awaiting_approval: Array.isArray(t.awaiting_approval) ? t.awaiting_approval : [],
    blocked: Array.isArray(t.blocked) ? t.blocked : [],
  };
}

function sanitizeState(parsed: unknown): DaemonState {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const error = new Error('embedded ELXR daemon state is corrupt; mutation was blocked to preserve lease history');
    (error as NodeJS.ErrnoException).code = 'ELXR_DAEMON_STATE_CORRUPT';
    throw error;
  }
  const obj = parsed as Record<string, unknown>;
  const state: DaemonState = {
    armed: obj.armed === true,
                                                                                 
                                                                         
    auto_execute: obj.auto_execute === true,
    config: sanitizeConfig(obj.config),
    leases: sanitizeLeases(obj.leases),
    counters: sanitizeCounters(obj.counters),
  };
  if (typeof obj.armed_at === 'string') state.armed_at = obj.armed_at;
  if (typeof obj.disarmed_at === 'string') state.disarmed_at = obj.disarmed_at;
  if (typeof obj.auto_execute_at === 'string') state.auto_execute_at = obj.auto_execute_at;
  const lt = sanitizeLastTick(obj.last_tick);
  if (lt) state.last_tick = lt;
  return state;
}

                                                                             
                                                                            
async function readLegacyState(ctx: ElxrCtx): Promise<DaemonState> {
  let raw: string;
  try {
    raw = await fsp.readFile(statePath(ctx), 'utf-8');
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return defaultState();
    throw e;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('top level JSON value is not an object');
    return sanitizeState(parsed);
  } catch (e) {
    const error = new Error(`legacy ELXR daemon state is corrupt; migration was blocked to preserve lease history (${e instanceof Error ? e.message : String(e)})`);
    (error as NodeJS.ErrnoException).code = 'ELXR_DAEMON_STATE_CORRUPT';
    throw error;
  }
}

const EVENTS_CAP = 50_000;

function appendEvent(db: Db, event: Record<string, unknown>): Row {
  const row = elxrNewRow(event);
  db.events.push(row);
  if (db.events.length > EVENTS_CAP) db.events.splice(0, db.events.length - EVENTS_CAP);
  return row;
}

                                                                                
                                                                                 
                                                                                 
                                                                                  
                                                                             
function reconcileLeaseOwnership(state: DaemonState, db: Db, now: string, scanAllOrphans = false): void {
  const groups = new Map<string, Lease[]>();
  for (const lease of state.leases) {
    if (lease.status !== 'active') continue;
    const group = groups.get(lease.job_id) ?? [];
    group.push(lease);
    groups.set(lease.job_id, group);
  }
  const canonicalByJob = new Map<string, Lease>();
  const restoreOrphan = (row: Row): void => {
    const previous = typeof row.elxr_prev_status === 'string' ? row.elxr_prev_status : 'orphaned_lease';
    row.status = previous;
    row.updated = now;
    delete row.elxr_lease_id;
    delete row.elxr_prev_status;
    appendEvent(db, { kind: 'daemon', action: 'orphaned_lease_recovered', job_id: row.id, restored_status: previous, ts: now });
  };
  const compareLease = (a: Lease, b: Lease): number => {
    const aTime = Date.parse(a.leased_at);
    const bTime = Date.parse(b.leased_at);
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return aTime - bTime;
    if (Number.isFinite(aTime) !== Number.isFinite(bTime)) return Number.isFinite(aTime) ? -1 : 1;
    return a.lease_id.localeCompare(b.lease_id);
  };
  for (const [jobId, unsorted] of groups) {
    const leases = unsorted.slice().sort(compareLease);
    const found = findRowAcrossTables(db, jobId);
    if (!found || norm(found.row.status) !== 'leased') {
      for (const lease of leases) {
        lease.status = found && norm(found.row.status) === 'worked' ? 'done' : 'expired';
        appendEvent(db, { kind: 'daemon', action: found ? 'lease_recovered_row_advanced' : 'lease_recovered_missing_row', job_id: jobId, lease_id: lease.lease_id, ...(found ? { row_status: found.row.status } : {}), ts: now });
      }
      continue;
    }
    const rowOwner = typeof found.row.elxr_lease_id === 'string' && found.row.elxr_lease_id ? found.row.elxr_lease_id : '';
    const ownerMatches = rowOwner ? leases.filter((lease) => lease.lease_id === rowOwner) : [];
    const canonical = rowOwner ? ownerMatches[0] : leases[0];
    if (!canonical) {
      for (const lease of leases) {
        lease.status = 'quarantined';
        appendEvent(db, { kind: 'daemon', action: 'active_lease_quarantined', reason: 'row_owner_mismatch', job_id: jobId, lease_id: lease.lease_id, row_lease_id: rowOwner, ts: now });
      }
      restoreOrphan(found.row);
      continue;
    }
    canonicalByJob.set(jobId, canonical);
    if (!rowOwner) {
      found.row.elxr_lease_id = canonical.lease_id;
      found.row.elxr_prev_status = canonical.prev_status;
    } else if (typeof found.row.elxr_prev_status === 'string') {
      canonical.prev_status = found.row.elxr_prev_status;
    }
    let keptCanonical = false;
    for (const lease of leases) {
      if (lease === canonical && !keptCanonical) {
        keptCanonical = true;
        continue;
      }
      lease.status = 'quarantined';
      appendEvent(db, { kind: 'daemon', action: 'active_lease_quarantined', reason: 'duplicate_active_lease', job_id: jobId, lease_id: lease.lease_id, canonical_lease_id: canonical.lease_id, ts: now });
    }
  }
  if (scanAllOrphans) {
    for (const table of TABLES) {
      for (const row of db[table]) {
        if (norm(row.status) !== 'leased') continue;
        const canonical = canonicalByJob.get(row.id);
        if (canonical && row.elxr_lease_id === canonical.lease_id && canonical.status === 'active') continue;
        restoreOrphan(row);
      }
    }
  }
  pruneRetiredLeases(state);
}

                                                                            
                                                                          
async function loadState(ctx: ElxrCtx): Promise<DaemonState> {
  const initial = await elxrLoadDb(ctx);
  if (Object.prototype.hasOwnProperty.call(initial, 'daemon_state')) return sanitizeState(initial.daemon_state);
  const legacy = await readLegacyState(ctx);
  let persisted = legacy;
  await elxrWithDb(ctx, (db) => {
    if (Object.prototype.hasOwnProperty.call(db, 'daemon_state')) {
      persisted = sanitizeState(db.daemon_state);
      return;
    }
    reconcileLeaseOwnership(legacy, db, nowIso(), true);
    db.daemon_state = legacy;
    persisted = legacy;
  });
  return persisted;
}

interface StateMutationResult<T> { state: DaemonState; value: T }

                                                                             
async function withState<T>(ctx: ElxrCtx, mutator: (state: DaemonState, db: Db) => T | Promise<T>): Promise<StateMutationResult<T>> {
  await loadState(ctx);
  let result!: StateMutationResult<T>;
  await elxrWithDb(ctx, async (db) => {
    const state = sanitizeState(db.daemon_state);
    reconcileLeaseOwnership(state, db, nowIso());
    const value = await mutator(state, db);
    db.daemon_state = state;
    result = { state, value };
  });
  return result;
}

// ---------------------------------------------------------------------------
//                                                                        
// ---------------------------------------------------------------------------

                                                                                
function rollCountersIfNeeded(state: DaemonState, now: string): boolean {
  const today = utcDate(now);
  if (state.counters.date_utc === today) return false;
  state.counters = freshCounters(today);
  return true;
}

                                                                                    
function pruneRetiredLeases(state: DaemonState): void {
  const active = state.leases.filter((l) => l.status === 'active');
  const retired = state.leases
    .filter((l) => l.status !== 'active')
    .sort((a, b) => (a.leased_at || '').localeCompare(b.leased_at || ''));
  if (retired.length > MAX_RETIRED_LEASES) retired.splice(0, retired.length - MAX_RETIRED_LEASES);
  state.leases = [...retired, ...active].sort((a, b) => (a.leased_at || '').localeCompare(b.leased_at || ''));
}

                                                                      
function findRowAcrossTables(db: Db, id: string): { table: string; row: Row } | null {
  for (const t of TABLES) {
    const row = db[t].find((r) => r.id === id);
    if (row) return { table: t, row };
  }
  return null;
}

   
                                                                        
                                                                       
                                                                           
                                                                       
                                                                            
                              
   
function expireStaleLeases(state: DaemonState, db: Db, now: string): Lease[] {
  const nowMs = Date.parse(now);
  const ttlMs = state.config.lease_ttl_s * 1000;
  const expired: Lease[] = [];
  for (const lease of state.leases) {
    if (lease.status !== 'active') continue;
    const hb = Date.parse(lease.heartbeat_at);
    if (!Number.isFinite(hb) || hb + ttlMs < nowMs) {
      lease.status = 'expired';
      expired.push(lease);
    }
  }
  if (expired.length === 0) return expired;

  for (const lease of expired) {
    const found = findRowAcrossTables(db, lease.job_id);
    if (found && found.row.elxr_lease_id === lease.lease_id) {
      found.row.status = lease.prev_status;
      found.row.updated = now;
      delete found.row.elxr_lease_id;
      delete found.row.elxr_prev_status;
    }
    appendEvent(db, {
      kind: 'daemon',
      action: 'lease_expired',
      job_id: lease.job_id,
      lease_id: lease.lease_id,
      ts: now,
    });
  }
  pruneRetiredLeases(state);
  return expired;
}

function hasMaintenanceDue(state: DaemonState, now: string): boolean {
  if (state.counters.date_utc !== utcDate(now)) return true;
  const activeJobs = new Set<string>();
  for (const lease of state.leases) {
    if (lease.status !== 'active') continue;
    if (activeJobs.has(lease.job_id)) return true;
    activeJobs.add(lease.job_id);
  }
  const nowMs = Date.parse(now);
  const ttlMs = state.config.lease_ttl_s * 1000;
  return state.leases.some((lease) => {
    if (lease.status !== 'active') return false;
    const heartbeat = Date.parse(lease.heartbeat_at);
    return !Number.isFinite(heartbeat) || heartbeat + ttlMs < nowMs;
  });
}

                                                                        
async function loadMaintainedState(ctx: ElxrCtx, now: string): Promise<{ state: DaemonState; expired: Lease[] }> {
  const snapshot = await loadState(ctx);
  if (!hasMaintenanceDue(snapshot, now)) return { state: snapshot, expired: [] };
  const { state, value: expired } = await withState(ctx, (fresh, db) => {
    rollCountersIfNeeded(fresh, now);
    return expireStaleLeases(fresh, db, now);
  });
  return { state, expired };
}

interface Budget {
  tokens_spent_today: number;
  usd_spent_today: number;
  token_cap: number;
  usd_cap: number;
  tokens_remaining: number;
  usd_remaining: number;
                                                           
  fuel_pct: number;
}

   
                                                                           
                                                                    
                                                                        
   
async function computeBudget(state: DaemonState, ctx: ElxrCtx, now: string): Promise<Budget> {
  const today = utcDate(now);
  const db = await elxrLoadDb(ctx);
  let evTokens = 0;
  let evUsd = 0;
  for (const ev of db.events) {
    if (norm(ev.kind) !== 'cost') continue;
    const ts = typeof ev.ts === 'string' && ev.ts ? ev.ts : (typeof ev.created === 'string' ? ev.created : '');
    if (utcDate(ts) !== today) continue;
    evTokens += Math.max(0, num(ev.tokens, 0));
    evUsd += Math.max(0, num(ev.usd, 0));
  }
  const tokensSpent = Math.max(evTokens, state.counters.tokens_spent);
  const usdSpent = Math.max(evUsd, state.counters.usd_spent);
  const tokenCap = state.config.daily_token_cap;
  const usdCap = state.config.daily_usd_cap;
  const tokensRemaining = Math.max(0, tokenCap - tokensSpent);
  const usdRemaining = Math.max(0, usdCap - usdSpent);
                                                                                   
                                                                                  
  const fracTokens = tokenCap > 0 ? tokensRemaining / tokenCap : 1;
  const fracUsd = usdCap > 0 ? usdRemaining / usdCap : 1;
  return {
    tokens_spent_today: round2(tokensSpent),
    usd_spent_today: round2(usdSpent),
    token_cap: tokenCap,
    usd_cap: usdCap,
    tokens_remaining: round2(tokensRemaining),
    usd_remaining: round2(usdRemaining),
    fuel_pct: clamp(Math.round(Math.min(fracTokens, fracUsd) * 100), 0, 100),
  };
}

// ---------------------------------------------------------------------------
//                                                                   
// ---------------------------------------------------------------------------

interface PlannedJob {
  id: string;
  table: string;
  ev: number;
  next_action: string;
  tier: string;
  reason: string;
}

                                                                                 
function asPlannedJob(v: unknown): PlannedJob | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const j = v as Record<string, unknown>;
  if (typeof j.id !== 'string' || !j.id) return null;
  return {
    id: j.id,
    table: typeof j.table === 'string' ? j.table : '',
    ev: num(j.ev, 0),
    next_action: typeof j.next_action === 'string' ? j.next_action : '',
    tier: typeof j.tier === 'string' ? j.tier : '',
    reason: typeof j.reason === 'string' ? j.reason : '',
  };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

async function armAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const now = nowIso();
  const note = input.note != null ? String(input.note).slice(0, 2000) : undefined;
  const { state, value: changed } = await withState(ctx, (fresh, db) => {
    if (fresh.armed) return false;
    fresh.armed = true;
    fresh.armed_at = now;
    appendEvent(db, { kind: 'daemon', action: 'arm', ts: now, ...(note ? { note } : {}) });
    return true;
  });
  if (!changed) {
    return {
      ok: true,
      summary: 'daemon already armed (idempotent no-op)',
      data: { armed: true, armed_at: state.armed_at, idempotent: true },
    };
  }
  return {
    ok: true,
    summary: 'daemon ARMED by operator; the host loop may now tick',
    data: { armed: true, armed_at: now, config: state.config },
  };
}

async function disarmAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const now = nowIso();
  const note = input.note != null ? String(input.note).slice(0, 2000) : undefined;
  const { state, value: changed } = await withState(ctx, (fresh, db) => {
    if (!fresh.armed) return false;
    fresh.armed = false;
    fresh.disarmed_at = now;
    appendEvent(db, { kind: 'daemon', action: 'disarm', ts: now, ...(note ? { note } : {}) });
    return true;
  });
  if (!changed) {
    return {
      ok: true,
      summary: 'daemon already disarmed (idempotent no-op)',
      data: { armed: false, disarmed_at: state.disarmed_at, idempotent: true },
    };
  }
  const active = state.leases.filter((l) => l.status === 'active');
  return {
    ok: true,
    summary: `daemon DISARMED; ${active.length} active lease(s) remain and will finish or expire`,
    data: { armed: false, disarmed_at: now, active_leases: active },
  };
}

   
                                                                               
                                                                                
                                                                                
                                                                               
                                                                        
   
async function setAutoExecuteAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const current = await loadState(ctx);
  const now = nowIso();
                                                                                 
                                                                                 
  if (typeof input.enabled !== 'boolean') {
    return {
      ok: true,
      summary: `auto-execute is ${current.auto_execute ? 'ON' : 'OFF'} (pass { enabled: true|false } to change)`,
      data: { auto_execute: current.auto_execute, ...(current.auto_execute_at ? { auto_execute_at: current.auto_execute_at } : {}) },
    };
  }
  const note = input.note != null ? String(input.note).slice(0, 2000) : undefined;
  const { state, value: changed } = await withState(ctx, (fresh, db) => {
    if (fresh.auto_execute === input.enabled) return false;
    fresh.auto_execute = input.enabled as boolean;
    if (input.enabled) fresh.auto_execute_at = now;
    appendEvent(db, { kind: 'daemon', action: 'set_auto_execute', enabled: input.enabled, ts: now, ...(note ? { note } : {}) });
    return true;
  });
  if (!changed) {
    return {
      ok: true,
      summary: `auto-execute already ${input.enabled ? 'ON' : 'OFF'} (idempotent no-op)`,
      data: { auto_execute: state.auto_execute, idempotent: true },
    };
  }
  return {
    ok: true,
    summary: input.enabled
      ? 'auto-execute ENABLED by operator; the host heartbeat may now run leased GREEN jobs'
      : 'auto-execute DISABLED; the host heartbeat reverts to plan-only',
    data: { auto_execute: state.auto_execute, ...(state.auto_execute_at ? { auto_execute_at: state.auto_execute_at } : {}) },
  };
}

async function configAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const set = input.set;
  if (!set || typeof set !== 'object' || Array.isArray(set)) {
    const state = await loadState(ctx);
    return {
      ok: true,
      summary: 'daemon config (read-only; pass set to change)',
      data: { config: state.config, bounds: CONFIG_BOUNDS },
    };
  }
  const obj = set as Record<string, unknown>;
  const { state, value } = await withState(ctx, (fresh, db) => {
    const changed: Record<string, { from: number; to: number }> = {};
    const ignored: string[] = [];
    for (const [key, inputValue] of Object.entries(obj)) {
      if (!(key in CONFIG_BOUNDS)) {
        ignored.push(key);
        continue;
      }
      const k = key as keyof DaemonConfig;
      const n = numOrNull(inputValue);
      if (n == null) {
        ignored.push(key);
        continue;
      }
      const [lo, hi] = CONFIG_BOUNDS[k];
      const next = clamp(n, lo, hi);
      if (next !== fresh.config[k]) {
        changed[k] = { from: fresh.config[k], to: next };
        fresh.config[k] = next;
      }
    }
    if (Object.keys(changed).length > 0) appendEvent(db, { kind: 'daemon', action: 'config', changed, ts: nowIso() });
    return { changed, ignored };
  });
  const { changed, ignored } = value;
  return {
    ok: true,
    summary: Object.keys(changed).length
      ? `daemon config updated: ${Object.keys(changed).join(', ')}`
      : 'daemon config unchanged',
    data: { config: state.config, changed, ignored, bounds: CONFIG_BOUNDS },
  };
}

async function statusAction(ctx: ElxrCtx): Promise<ElxrResult> {
  const now = nowIso();
  const { state, expired } = await loadMaintainedState(ctx, now);
  const budget = await computeBudget(state, ctx, now);
  const active = state.leases.filter((l) => l.status === 'active');
  return {
    ok: true,
    summary: `daemon ${state.armed ? 'ARMED' : 'DISARMED'}${state.auto_execute ? ' (auto-execute ON)' : ' (plan-only)'}; ${active.length} active lease(s); fuel ${budget.fuel_pct}%`,
    data: {
      armed: state.armed,
      auto_execute: state.auto_execute,
      ...(state.auto_execute_at ? { auto_execute_at: state.auto_execute_at } : {}),
      ...(state.armed_at ? { armed_at: state.armed_at } : {}),
      ...(state.disarmed_at ? { disarmed_at: state.disarmed_at } : {}),
      config: state.config,
      counters: state.counters,
      active_leases: active,
      expired_now: expired.length,
      budget,
      pending_yellow_from_last_tick: state.last_tick ? state.last_tick.awaiting_approval : [],
      last_tick: state.last_tick ?? null,
    },
  };
}

                                                                              
                                                                              
                                                                              
type GatePlan =
  | { early: ElxrResult }
  | {
      early?: undefined;
      now: string;
      budget: Budget;
      next: PlannedJob | null;
      awaiting_approval: unknown[];
      blocked: unknown[];
    };

   
                                                                           
                                                                               
                                                                               
                                                                             
                                                                        
   
async function gateAndPlan(ctx: ElxrCtx, gateCapacity: boolean): Promise<GatePlan> {
  const now = nowIso();
  const { state } = await loadMaintainedState(ctx, now);

                                                                     
  if (!state.armed) {
    return { early: { ok: true, summary: 'daemon is disarmed (no-op)', data: { armed: false, leased: null, reason: 'disarmed' } } };
  }

                                                                                

                                                                                   
                                                                                  
  const budget = await computeBudget(state, ctx, now);

                                                                              
                                                                
  const active = state.leases.filter((l) => l.status === 'active');
  if (gateCapacity && active.length >= state.config.max_concurrent_leases) {
    return { early: { ok: true, summary: `waiting, at lease capacity (${active.length}/${state.config.max_concurrent_leases})`, data: { waiting: true, reason: 'at lease capacity', active_leases: active } } };
  }

                                                                           
  const planRaw = await runElxrOrchestratorTool('elxr_orchestrate', { action: 'tick', limit: 5 }, ctx);
  let plan: Record<string, unknown>;
  try {
    const parsed = JSON.parse(planRaw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('plan is not an object');
    plan = parsed as Record<string, unknown>;
  } catch (e) {
    return { early: { ok: false, summary: 'tick failed: orchestrator returned unparseable output', data: { raw_head: planRaw.slice(0, 400) }, error: e instanceof Error ? e.message : String(e) } };
  }
  if (plan.ok !== true) {
    return { early: { ok: false, summary: 'tick failed: orchestrator tick reported not-ok', data: { orchestrator: plan }, error: typeof plan.error === 'string' ? plan.error : 'orchestrator tick not ok' } };
  }
  const next = asPlannedJob(plan.next);
  const awaiting_approval = Array.isArray(plan.awaiting_approval) ? plan.awaiting_approval : [];
  const blocked = Array.isArray(plan.blocked) ? plan.blocked : [];

  return { now, budget, next, awaiting_approval, blocked };
}

   
                                                                             
                                                                                
                                                                              
                                                                             
                                        
   
async function planAction(ctx: ElxrCtx): Promise<ElxrResult> {
  const gp = await gateAndPlan(ctx,                    false);
  if (gp.early) return gp.early;
  const { awaiting_approval, blocked, budget, next, now } = gp;
  const { value: recorded } = await withState(ctx, (state) => {
    if (!state.armed) return false;
    state.last_tick = { ts: now, awaiting_approval, blocked };
    state.counters.ticks += 1;
    return true;
  });
  if (!recorded) {
    return { ok: true, summary: 'daemon became disarmed before plan commit (no-op)', data: { armed: false, leased: null, reason: 'disarmed' } };
  }
  return {
    ok: true,
    summary: next
      ? `plan: top GREEN candidate ${next.table}/${next.id} -> ${next.next_action} (EV ${next.ev}); not leased (plan-only)`
      : `plan: no GREEN job available (${awaiting_approval.length} YELLOW awaiting approval)`,
    data: { plan_only: true, leased: null, next: next ?? null, awaiting_approval, blocked, budget },
  };
}

   
                                                                           
                                                                              
                                                                        
                                                                        
   
async function tickAction(ctx: ElxrCtx): Promise<ElxrResult> {
                                                                            
                                                                               
                                                                          
  const state = await loadState(ctx);
  if (!state.armed) {
    return { ok: true, summary: 'tick: daemon is disarmed (no-op)', data: { armed: false, leased: null, reason: 'disarmed' } };
  }
  const gp = await gateAndPlan(ctx,                    true);
                                                                              
                                                                            
  if (gp.early) return gp.early;
  const { now, budget, next, awaiting_approval, blocked } = gp;

  type ClaimResult =
    | { outcome: 'leased'; lease: Lease; table: string }
    | { outcome: 'idle' | 'missing' | 'disarmed' | 'capacity' | 'already_leased'; active?: Lease[] };
  const { value: claim } = await withState<ClaimResult>(ctx, (fresh, db) => {
    rollCountersIfNeeded(fresh, now);
    expireStaleLeases(fresh, db, now);
    if (!fresh.armed) return { outcome: 'disarmed' };
    const active = fresh.leases.filter((lease) => lease.status === 'active');
    if (active.length >= fresh.config.max_concurrent_leases) return { outcome: 'capacity', active };
    fresh.last_tick = { ts: now, awaiting_approval, blocked };
    if (!next) {
      fresh.counters.ticks += 1;
      return { outcome: 'idle' };
    }
    const found = findRowAcrossTables(db, next.id);
    if (!found) return { outcome: 'missing' };
    if (norm(found.row.status) === 'leased') return { outcome: 'already_leased' };
    const prevStatus = typeof found.row.status === 'string' ? found.row.status : '';
    const lease: Lease = {
      lease_id: rand(8),
      job_id: next.id,
      table: found.table,
      prev_status: prevStatus,
      next_action: next.next_action,
      leased_at: now,
      heartbeat_at: now,
      status: 'active',
    };
    found.row.status = 'leased';
    found.row.updated = now;
    found.row.elxr_lease_id = lease.lease_id;
    found.row.elxr_prev_status = prevStatus;
    fresh.leases.push(lease);
    pruneRetiredLeases(fresh);
    fresh.counters.ticks += 1;
    appendEvent(db, { kind: 'daemon', action: 'lease', job_id: next.id, lease_id: lease.lease_id, ev: next.ev, ts: now });
    return { outcome: 'leased', lease, table: found.table };
  });

  if (claim.outcome === 'disarmed') {
    return { ok: true, summary: 'tick: daemon became disarmed before lease commit (no-op)', data: { armed: false, leased: null, reason: 'disarmed' } };
  }
  if (claim.outcome === 'capacity') {
    return { ok: true, summary: 'tick: lease capacity changed before commit; waiting', data: { waiting: true, leased: null, reason: 'at lease capacity', active_leases: claim.active ?? [] } };
  }
  if (claim.outcome === 'idle') {
    return {
      ok: true,
      summary: `tick: idle, no GREEN job available (${awaiting_approval.length} YELLOW awaiting approval)`,
      data: { leased: null, idle: true, awaiting_approval, reason: 'no GREEN job available' },
    };
  }
  if (claim.outcome === 'missing' || claim.outcome === 'already_leased') {
    const reason = claim.outcome === 'missing' ? 'planned job row missing from DB' : 'planned job was leased concurrently';
    return {
      ok: true,
      summary: `tick: planned job ${next?.id ?? ''} unavailable at commit; skipped`,
      data: { leased: null, skipped_job: next, awaiting_approval, reason },
    };
  }
  if (claim.outcome !== 'leased') {
    return { ok: false, summary: 'tick failed to commit lease', data: { leased: null }, error: `unexpected claim outcome '${claim.outcome}'` };
  }

                                                                              
  return {
    ok: true,
    summary: `tick: leased ${claim.table}/${next?.id ?? ''} -> ${next?.next_action ?? ''} (EV ${next?.ev ?? 0}); host must run it and heartbeat`,
    data: { leased: { lease: claim.lease, job: next }, awaiting_approval, budget },
  };
}

async function heartbeatAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const jobId = typeof input.job_id === 'string' ? input.job_id : '';
  if (!jobId) {
    return { ok: false, summary: 'heartbeat refused', data: {}, error: 'job_id is required' };
  }
  const now = nowIso();
  const { value: lease } = await withState(ctx, (state) => {
    const active = state.leases.find((item) => item.status === 'active' && item.job_id === jobId);
    if (active) active.heartbeat_at = now;
    return active;
  });
  if (!lease) {
    return {
      ok: false,
      summary: 'heartbeat refused',
      data: { job_id: jobId },
      error: `no active lease for job_id '${jobId}'`,
    };
  }
                                                                              
                                                 
  return { ok: true, summary: `heartbeat recorded for job ${jobId}`, data: { lease } };
}

async function completeAction(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const jobId = typeof input.job_id === 'string' ? input.job_id : '';
  const outcome = norm(input.outcome);
  if (!jobId) {
    return { ok: false, summary: 'complete refused', data: {}, error: 'job_id is required' };
  }
  if (outcome !== 'done' && outcome !== 'failed') {
    return {
      ok: false,
      summary: 'complete refused',
      data: { job_id: jobId },
      error: `outcome must be 'done' or 'failed' (got '${String(input.outcome)}')`,
    };
  }
  const now = nowIso();
  const tokens = numOrNull(input.tokens);
  const usd = numOrNull(input.usd);
  const spendPassed = tokens != null || usd != null;
  const note = input.note != null ? String(input.note).slice(0, 2000) : undefined;
  type CompletionAttempt =
    | { outcome: 'completed'; lease: Lease; rowUpdated: true }
    | { outcome: 'no_active_lease' }
    | { outcome: 'lease_row_mismatch'; rowLeaseId: string; activeLeaseIds: string[]; rowStatus: string };
  const { state, value: completed } = await withState<CompletionAttempt>(ctx, (fresh, db) => {
    const active = fresh.leases.filter((item) => item.status === 'active' && item.job_id === jobId);
    if (active.length === 0) return { outcome: 'no_active_lease' };
    const found = findRowAcrossTables(db, jobId);
    const rowLeaseId = found && typeof found.row.elxr_lease_id === 'string' ? found.row.elxr_lease_id : '';
    const lease = rowLeaseId ? active.find((item) => item.lease_id === rowLeaseId) : undefined;
    if (!found || norm(found.row.status) !== 'leased' || !lease) {
      return {
        outcome: 'lease_row_mismatch',
        rowLeaseId,
        activeLeaseIds: active.map((item) => item.lease_id),
        rowStatus: found ? norm(found.row.status) : 'missing',
      };
    }
    rollCountersIfNeeded(fresh, now);
    lease.status = outcome === 'done' ? 'done' : 'failed';
    lease.heartbeat_at = now;
    const previous = typeof found.row.elxr_prev_status === 'string' ? found.row.elxr_prev_status : lease.prev_status;
    found.row.status = outcome === 'done' ? 'worked' : previous;
    found.row.updated = now;
    delete found.row.elxr_lease_id;
    delete found.row.elxr_prev_status;
    if (outcome === 'done') fresh.counters.jobs_done += 1;
    else fresh.counters.jobs_failed += 1;
    if (spendPassed) {
      fresh.counters.tokens_spent += Math.max(0, tokens ?? 0);
      fresh.counters.usd_spent += Math.max(0, usd ?? 0);
      appendEvent(db, {
        kind: 'cost',
        tokens: Math.max(0, tokens ?? 0),
        usd: Math.max(0, usd ?? 0),
        category: 'llm',
        note: 'daemon job ' + jobId,
        ts: now,
      });
    }
    appendEvent(db, {
      kind: 'daemon',
      action: 'complete',
      job_id: jobId,
      lease_id: lease.lease_id,
      outcome,
      ts: now,
      ...(note ? { note } : {}),
    });
    pruneRetiredLeases(fresh);
    return { outcome: 'completed', lease, rowUpdated: true };
  });
  if (completed.outcome === 'no_active_lease') {
    return {
      ok: false,
      summary: 'complete refused',
      data: { job_id: jobId },
      error: `no active lease for job_id '${jobId}'`,
    };
  }
  if (completed.outcome === 'lease_row_mismatch') {
    return {
      ok: false,
      summary: 'complete refused: lease ownership mismatch',
      data: { job_id: jobId, row_lease_id: completed.rowLeaseId || null, active_lease_ids: completed.activeLeaseIds, row_status: completed.rowStatus },
      error: `active lease for job_id '${jobId}' does not exactly own the leased row`,
    };
  }

                                                                              
  const budget = await computeBudget(state, ctx, now);
  return {
    ok: true,
    summary: `job ${jobId} completed as '${outcome}'; lease closed; fuel ${budget.fuel_pct}%`,
    data: { closed_lease: completed.lease, job_id: jobId, outcome, row_updated: completed.rowUpdated, budget },
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

export const ELXRDAEMON_TOOL_DEFS = [
  {
    name: 'elxr_daemon',
    description:
      "ELXR daemon governor + job-lease state machine (E19, keystone): the BRAIN of the operator-armed autonomous work loop. DISARMED BY DEFAULT and it never self-arms: only an explicit operator 'arm' (via the control panel) enables ticking, 'disarm' stops it (active leases finish or expire). TWO independent operator gates: 'arm' starts the host's planning heartbeat; 'set_auto_execute' {enabled} (DEFAULT OFF, never self-enables) additionally permits unattended EXECUTION of leased jobs. Budget caps are UNLIMITED by default and NEVER halt the loop: the bounty pipeline runs continuously with no $/token ceiling (daily_token_cap/daily_usd_cap default 0 = unlimited; today's spend is still tracked for the visibility gauge). Backpressure is via max_concurrent_leases (one lease at a time) + main-process pacing; the only stop is 'disarm'. Lease TTL crash recovery: a leased job whose heartbeat goes stale is expired and its row status restored, so a crashed run never wedges the pipeline. 'plan' (B1a, the default heartbeat posture) runs the gates + asks elxr_orchestrate for the ranked plan and records last_tick + bumps ticks but LEASES NOTHING (reports the top GREEN candidate under `next`). 'tick' (B1b, used only when auto-execute is ON) does the same gates then LEASES the single top GREEN job, returning { leased: { lease, job }, awaiting_approval, budget }. The host's governed interval calls one of these (this module has NO timers). YELLOW jobs are surfaced (and persisted under last_tick) for the HOST to escalate into approval cards. This tool NEVER executes jobs, never spawns anything, and never touches the approval queue itself: it only decides and reports what the host should run or escalate. 'heartbeat' {job_id} keeps a running lease alive; 'complete' {job_id, outcome done|failed, tokens?, usd?} closes the lease (done -> row status 'worked', failed -> restore), bumps counters, and mirrors spend as a kind='cost' event; 'status' returns armed/auto_execute/config/counters/active leases/budget fuel gauge + pending YELLOW from the last tick; 'config' {set?} reads or updates clamped caps (daily_token_cap, daily_usd_cap, tick_interval_s, max_concurrent_leases, lease_ttl_s). State persists inside .elxr/db.json so lease and row changes commit together; a valid legacy daemon.json migrates once, and corrupt persisted state blocks mutation rather than erasing leases.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['arm', 'disarm', 'status', 'tick', 'plan', 'set_auto_execute', 'heartbeat', 'complete', 'config'],
          description: 'Operation to run.',
        },
        note: { type: 'string', description: 'Optional operator note (arm/disarm/complete/set_auto_execute), audited.' },
        enabled: { type: 'boolean', description: 'set_auto_execute: turn unattended execution ON (true) or OFF (false). Omit to read the current value. Default posture is OFF.' },
        set: {
          type: 'object',
          description:
            'config: partial config to merge. Known keys only, clamped: daily_token_cap [0..50000000] (0 = unlimited, the default, and caps never halt the loop), daily_usd_cap [0..500] (0 = unlimited), tick_interval_s [60..86400], max_concurrent_leases [1..4] (backpressure, keep at 1), lease_ttl_s [120..21600].',
        },
        job_id: { type: 'string', description: 'heartbeat/complete: the leased job id.' },
        outcome: { type: 'string', enum: ['done', 'failed'], description: "complete: how the job ended ('done' or 'failed')." },
        tokens: { type: 'number', description: 'complete: tokens this job spent (metered into counters + a cost event).' },
        usd: { type: 'number', description: 'complete: dollars this job spent (metered into counters + a cost event).' },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRDAEMON_TOOL_NAMES: Set<string> = new Set(ELXRDAEMON_TOOL_DEFS.map((t) => t.name as string));

                                                                                           
export async function runElxrDaemonTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  if (name !== 'elxr_daemon') {
    return JSON.stringify({ ok: false, error: `unknown elxr daemon tool ${name}` }, null, 2);
  }
  let result: ElxrResult;
  try {
    const action = norm(input.action);
    if (action === 'arm') result = await armAction(input, ctx);
    else if (action === 'disarm') result = await disarmAction(input, ctx);
    else if (action === 'status') result = await statusAction(ctx);
    else if (action === 'tick') result = await tickAction(ctx);
    else if (action === 'plan') result = await planAction(ctx);
    else if (action === 'set_auto_execute') result = await setAutoExecuteAction(input, ctx);
    else if (action === 'heartbeat') result = await heartbeatAction(input, ctx);
    else if (action === 'complete') result = await completeAction(input, ctx);
    else if (action === 'config') result = await configAction(input, ctx);
    else {
      result = {
        ok: false,
        summary: 'elxr_daemon refused',
        data: {},
        error: `unknown action '${String(input.action)}'; use arm|disarm|status|tick|plan|set_auto_execute|heartbeat|complete|config`,
      };
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    result = {
      ok: false,
      summary: 'elxr_daemon crashed',
      data: code ? { code, retryable: code === 'ELXR_DB_LOCK_BUSY' } : {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
  return JSON.stringify(result, null, 2);
}
