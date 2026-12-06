                                                                        
  
                                                                              
                                                                                
                                                             
  
                                                                     
                                                                                
                                                                              
                                                                                 
                                                                          
  
                                                  
                                                                    
                                       
                                                                            
                                                                                
                                                                  
                                                                                
                                                                   
                                                                                
                                                                              
                                                                            
                                                                             
                                  
  
                                                       
                                                                                 
                                                                             
                                                                                
                                                                                
                                                                                  
                                                                                 
                     
                                                                                
                                                                                  
                                                                            
                                                                              
                                                                                  
                                                                               
                                                                                
                                                                                
                                                                               
                                           
                                                                                  
                                                                               
                                                                                   
                                                                               
                                                                               
                                                                                
                                                                              
                                                          
                                                                            
                                                                            
                                                                         
                                                                               

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

// ----------------------------------------------------------------------------
//                                                             
// ----------------------------------------------------------------------------

export interface ElxrCtx {
                                                                         
  workspaceDir?: string;
}

                                                                                
interface ElxrResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

                                                                                        
const TABLES = ['programs', 'leads', 'findings', 'submissions', 'payouts', 'events'] as const;
type TableName = (typeof TABLES)[number];
const TABLE_SET: Set<string> = new Set(TABLES);

                                                            
const TABLE_CAP = 50_000;

                                                                               
                                                                                
                                                                             
                                                                             
const COMPACT_JSON_ROW_THRESHOLD = 10_000;

                                                                                 
interface Row {
  id: string;
  created: string;
  updated: string;
  [field: string]: unknown;
}

   
                                                                               
                                                                                 
                                                                                  
                                                                           
                                                                                 
                                                                              
   
interface DeskState {
                                                                                     
  headline?: string;
                                                         
  focus?: string;
                                                                                 
  status?: string;
                                                         
  next_actions?: string[];
                                            
  blockers?: string[];
                                                                                    
                                                                                      
                                                                                         
  needs_you?: string[];
                                                 
  note?: string;
                                                                                
  updated?: string;
}

   
                                                                              
                                                                                 
                                                                               
                                                                                 
                                                                                 
                                                                               
                                                                            
   
interface AttestationItem {
                                     
  id: string;
                                                                      
  verdict: 'pass' | 'fail' | 'na';
                                                                       
  evidenceRefs: string[];
                                              
  note?: string;
}

interface SubmissionAttestation {
  findingId: string;
                                                                          
                                                                               
                                                                                 
                                                                                 
                                                                                
                                                                            
  artifactHash: string;
                                                                               
  verifierRunId: string;
                                                                   
  verifierModel: string;
                                                   
  attestedAt: number;
                                                                
  items: AttestationItem[];
                                                                         
  overall: 'pass' | 'fail';
                                                                                  
                                                                                 
                                                                                 
                                                                                   
  sig: string;
}

type Db = { [K in TableName]: Row[] } & {
  desk?: DeskState;
                                                             
  submission_attestations?: Record<string, SubmissionAttestation>;
                                                                             
                                                                           
  daemon_state?: unknown;
};

function rand(n = 8): string {
  return crypto.randomBytes(n).toString('hex');
}

function nowIso(): string {
                                                                                 
                                                                                  
  return new Date().toISOString();
}

   
                                             
                                                                            
                                                                                 
                                                                               
                                                                               
                                                                                 
                                                                        
   
function storeDir(ctx: ElxrCtx): string {
  const env = (process.env.ELXR_HOME || '').trim();
  if (env) return path.join(path.resolve(env), '.elxr');
  const ws = ctx.workspaceDir && ctx.workspaceDir.trim() ? path.resolve(ctx.workspaceDir) : '';
  if (!ws) return path.join(os.tmpdir(), 'elxr');
  let dir = ws;
  for (let i = 0; i < 8; i++) {
    const cand = path.join(dir, '.elxr');
    try {
      if (fs.statSync(cand).isDirectory()) return cand;
    } catch {
                                
    }
    const parent = path.dirname(dir);
    if (!parent || parent === dir) break;
    dir = parent;
  }
  return path.join(ws, '.elxr');
}

function dbPath(ctx: ElxrCtx): string {
  return path.join(storeDir(ctx), 'db.json');
}

function emptyDb(): Db {
  return { programs: [], leads: [], findings: [], submissions: [], payouts: [], events: [] };
}

type JsonGeneration =
  | { kind: 'missing' }
  | { kind: 'valid'; parsed: Record<string, unknown> }
  | { kind: 'corrupt'; error: string };

function backupDbPath(ctx: ElxrCtx): string {
  return path.join(storeDir(ctx), 'db.json.bak');
}

                                                                                
async function readJsonGeneration(file: string): Promise<JsonGeneration> {
  let raw: string;
  try {
    raw = await fsp.readFile(file, 'utf-8');
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { kind: 'missing' };
    throw e;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { kind: 'corrupt', error: 'top level JSON value is not an object' };
    }
    return { kind: 'valid', parsed: parsed as Record<string, unknown> };
  } catch (e) {
    return { kind: 'corrupt', error: e instanceof Error ? e.message : String(e) };
  }
}

function corruptDbError(primary: JsonGeneration, backup: JsonGeneration): Error {
  const reasons = [
    primary.kind === 'corrupt' ? `primary: ${primary.error}` : '',
    backup.kind === 'corrupt' ? `backup: ${backup.error}` : '',
  ].filter(Boolean).join('; ');
  const error = new Error(`ELXR datastore is corrupt and no valid generation can be recovered${reasons ? ` (${reasons})` : ''}`);
  (error as NodeJS.ErrnoException).code = 'ELXR_DB_CORRUPT';
  return error;
}

                                                                 
async function quarantinePrimary(ctx: ElxrCtx): Promise<void> {
  const file = dbPath(ctx);
  const quarantine = path.join(storeDir(ctx), `.db.json.corrupt.${Date.now()}.${rand(4)}`);
  try {
    await fsp.rename(file, quarantine);
  } catch (e: unknown) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
  }
}

   
                                                                             
                                                                                
                                                                           
                                                                            
   
async function loadDb(ctx: ElxrCtx, forMutation = false): Promise<Db> {
  const primary = await readJsonGeneration(dbPath(ctx));
  let parsed: Record<string, unknown> | undefined;
  if (primary.kind === 'valid') {
    parsed = primary.parsed;
  } else {
    const backup = await readJsonGeneration(backupDbPath(ctx));
    if (backup.kind === 'valid') {
      parsed = backup.parsed;
      if (forMutation && primary.kind === 'corrupt') await quarantinePrimary(ctx);
    } else if (primary.kind === 'corrupt' || backup.kind === 'corrupt') {
      throw corruptDbError(primary, backup);
    } else {
      return emptyDb();
    }
  }
  const db = emptyDb();
  if (parsed) {
    const obj = parsed;
    for (const t of TABLES) {
      const v = obj[t];
      if (Array.isArray(v)) {
                                                                        
        db[t] = (v as unknown[]).filter(
          (r): r is Row => !!r && typeof r === 'object' && typeof (r as Row).id === 'string',
        );
      }
    }
                                                                                
                                                                              
                                          
    if (obj.desk && typeof obj.desk === 'object' && !Array.isArray(obj.desk)) {
      db.desk = sanitizeDesk(obj.desk as Record<string, unknown>);
    }
                                                                                 
                                                                              
                                                                              
    if (obj.submission_attestations && typeof obj.submission_attestations === 'object' && !Array.isArray(obj.submission_attestations)) {
      const map = sanitizeAttestations(obj.submission_attestations as Record<string, unknown>);
      if (Object.keys(map).length) db.submission_attestations = map;
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'daemon_state')) {
      db.daemon_state = obj.daemon_state;
    }
  }
  return db;
}

                                                                    
function sanitizeDesk(raw: Record<string, unknown>): DeskState {
  const str = (v: unknown, cap: number): string | undefined => {
    if (v == null) return undefined;
    const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    return s ? s.slice(0, cap) : undefined;
  };
  const list = (v: unknown, cap: number, each: number): string[] | undefined => {
    if (!Array.isArray(v)) return undefined;
    const out = v.map((x) => str(x, each)).filter((x): x is string => !!x).slice(0, cap);
    return out.length ? out : undefined;
  };
  const desk: DeskState = {
    headline: str(raw.headline, 200),
    focus: str(raw.focus, 400),
    status: str(raw.status, 24),
    next_actions: list(raw.next_actions, 8, 200),
    blockers: list(raw.blockers, 8, 200),
    needs_you: list(raw.needs_you, 8, 200),
    note: str(raw.note, 800),
    updated: str(raw.updated, 40),
  };
                                                               
  (Object.keys(desk) as (keyof DeskState)[]).forEach((k) => desk[k] === undefined && delete desk[k]);
  return desk;
}

                                                                               
                                                                               
                                                                               
                                                                                  
                                                                               
                                                                                 
                                                                                  
                                        
function sanitizeAttestation(raw: unknown): SubmissionAttestation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown): string => (v == null ? '' : String(v));
  const verdict = (v: unknown): 'pass' | 'fail' | 'na' => {
    const s = str(v).trim().toLowerCase();
    return s === 'pass' ? 'pass' : s === 'na' ? 'na' : 'fail';
  };
  const findingId = str(o.findingId).trim();
  if (!findingId) return null;
                                                                                  
                                                                        
  const sig = str(o.sig).trim();
  if (!sig) return null;
  const rawItems = Array.isArray(o.items) ? o.items : [];
  const items: AttestationItem[] = rawItems
    .filter((it): it is Record<string, unknown> => !!it && typeof it === 'object' && !Array.isArray(it))
    .map((it) => {
      const refs = Array.isArray(it.evidenceRefs)
        ? (it.evidenceRefs as unknown[]).map((x) => str(x)).filter((x) => x).slice(0, 64)
        : [];
      const note = it.note != null ? str(it.note).slice(0, 2000) : undefined;
      return { id: str(it.id).slice(0, 200), verdict: verdict(it.verdict), evidenceRefs: refs, ...(note ? { note } : {}) };
    })
    .slice(0, 500);
  const overall: 'pass' | 'fail' = str(o.overall).trim().toLowerCase() === 'pass' ? 'pass' : 'fail';
  const attestedAt = Number(o.attestedAt);
  return {
    findingId,
    artifactHash: str(o.artifactHash).trim(),
    verifierRunId: str(o.verifierRunId).trim(),
    verifierModel: str(o.verifierModel).trim().slice(0, 200),
    attestedAt: Number.isFinite(attestedAt) ? attestedAt : 0,
    items,
    overall,
    sig,
  };
}

                                                                               
                                                                          
                  
function sanitizeAttestations(raw: Record<string, unknown>): Record<string, SubmissionAttestation> {
  const out: Record<string, SubmissionAttestation> = {};
  for (const [k, v] of Object.entries(raw)) {
    const att = sanitizeAttestation(v);
                                                                                 
                                                                            
    if (att && att.findingId === k) out[k] = att;
  }
  return out;
}

   
                                                                              
                                                                             
                                                                         
                                                                             
                                 
   
async function saveDb(ctx: ElxrCtx, db: Db): Promise<void> {
  const dir = storeDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = dbPath(ctx);
  const backup = backupDbPath(ctx);
  const tmp = path.join(dir, `.db.json.${process.pid}.${rand(4)}.tmp`);
  const rowCount = TABLES.reduce((total, table) => total + db[table].length, 0);
  const payload = rowCount >= COMPACT_JSON_ROW_THRESHOLD
    ? JSON.stringify(db)
    : JSON.stringify(db, null, 2);
  const tmpHandle = await fsp.open(tmp, 'wx', 0o600);
  try {
    await tmpHandle.writeFile(payload, 'utf-8');
    await tmpHandle.sync();
  } finally {
    await tmpHandle.close();
  }

  let movedPrimary = false;
  try {
    const primary = await readJsonGeneration(file);
    if (primary.kind === 'corrupt') {
      const prior = await readJsonGeneration(backup);
      if (prior.kind !== 'valid') throw corruptDbError(primary, prior);
      await quarantinePrimary(ctx);
    } else if (primary.kind === 'valid') {
      try { await fsp.unlink(backup); } catch (e: unknown) {
        if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
      }
      await fsp.rename(file, backup);
      movedPrimary = true;
    } else {
      const prior = await readJsonGeneration(backup);
      if (prior.kind === 'corrupt') throw corruptDbError(primary, prior);
    }
    await fsp.rename(tmp, file);
  } catch (e) {
    if (movedPrimary) {
      try {
        await fsp.rename(backup, file);
        movedPrimary = false;
      } catch {
                                                                                 
      }
    }
    throw e;
  } finally {
    try { await fsp.unlink(tmp); } catch {                                   }
  }
}

// ----------------------------------------------------------------------------
                                                                     
  
                                                    
                                                                           
                                                                          
                                                                               
//                           
// ----------------------------------------------------------------------------

                                                                               
                                                                        
const inProcessLocks = new Map<string, Promise<void>>();

                                                                              
                                                                               
                                                              
const LOCK_STALE_MS = 30_000;
                                                                            
const LOCK_MAX_WAIT_MS = 8_000;
                                                   
const LOCK_RETRY_MS = 60;
                                                                                 
const LOCK_HEARTBEAT_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

                                                             
function lockPath(ctx: ElxrCtx): string {
  return path.join(storeDir(ctx), '.db.lock');
}

   
                                                                             
                                                                                
                                                                                
                                                 
   
interface FileLockHandle { file: string; owner: string }

function processIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: unknown) {
    return (e as NodeJS.ErrnoException)?.code !== 'ESRCH';
  }
}

function lockBusyError(reason: string): Error {
  const error = new Error(`ELXR datastore write lock unavailable: ${reason}. Retry the operation.`);
  (error as NodeJS.ErrnoException).code = 'ELXR_DB_LOCK_BUSY';
  return error;
}

async function acquireFileLock(ctx: ElxrCtx): Promise<FileLockHandle> {
  const file = lockPath(ctx);
  const dir = storeDir(ctx);
  const deadline = Date.now() + LOCK_MAX_WAIT_MS;
  const owner = `${process.pid}-${rand(12)}`;
  await fsp.mkdir(dir, { recursive: true });
  for (;;) {
    try {
      const payload = JSON.stringify({ pid: process.pid, owner, ts: Date.now() });
      await fsp.writeFile(file, payload, { flag: 'wx', mode: 0o600 });
      return { file, owner };
    } catch (e: unknown) {
      const code = (e as NodeJS.ErrnoException)?.code;
      if (code !== 'EEXIST') {
        throw lockBusyError(code || (e instanceof Error ? e.message : String(e)));
      }
      let staleDeadOwner = false;
      try {
        const cur = await fsp.readFile(file, 'utf-8');
        const parsed = JSON.parse(cur) as { pid?: number; ts?: number };
        const ts = Number(parsed?.ts);
        const pid = Number(parsed?.pid);
        const stat = await fsp.stat(file);
        const refreshedAt = Math.max(Number.isFinite(ts) ? ts : 0, stat.mtimeMs);
        staleDeadOwner = refreshedAt > 0
          && Date.now() - refreshedAt > LOCK_STALE_MS
          && Number.isInteger(pid)
          && pid > 0
          && !processIsAlive(pid);
      } catch {
                                                                               
      }
      if (staleDeadOwner) {
        const tombstone = path.join(dir, `.db.lock.stale.${owner}`);
        let recovered = false;
        try {
          await fsp.rename(file, tombstone);
          try { await fsp.unlink(tombstone); } catch {                               }
          recovered = true;
        } catch {
                                                                     
        }
        if (recovered) continue;
      }
      if (Date.now() >= deadline) {
        throw lockBusyError(`contended for ${LOCK_MAX_WAIT_MS}ms`);
      }
      await sleep(LOCK_RETRY_MS);
    }
  }
}

async function lockStillOwned(handle: FileLockHandle): Promise<boolean> {
  try {
    const parsed = JSON.parse(await fsp.readFile(handle.file, 'utf-8')) as { owner?: unknown };
    return parsed.owner === handle.owner;
  } catch {
    return false;
  }
}

                                                                   
async function heartbeatFileLock(handle: FileLockHandle): Promise<void> {
  if (!await lockStillOwned(handle)) return;
  const now = new Date();
  await fsp.utimes(handle.file, now, now);
}

                                                                   
async function releaseFileLock(handle: FileLockHandle): Promise<void> {
  if (!await lockStillOwned(handle)) return;
  try { await fsp.unlink(handle.file); } catch {                    }
}

   
                                                                               
                                                                                
                                                                          
                                                              
   
async function withDbLock<T>(ctx: ElxrCtx, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dbPath(ctx));
  const prev = inProcessLocks.get(key) || Promise.resolve();

                                                                              
                                                                               
                                                                           
  let release!: () => void;
  const mine = new Promise<void>((res) => { release = res; });
  const tail = prev.then(() => mine);
  inProcessLocks.set(key, tail);

                                                                                
                                                                                 
                                                                                  
  await prev.catch(() => {});

  let heldFileLock: FileLockHandle | null = null;
  let heartbeat: NodeJS.Timeout | null = null;
  try {
    heldFileLock = await acquireFileLock(ctx);
    heartbeat = setInterval(() => {
      void heartbeatFileLock(heldFileLock as FileLockHandle).catch(() => {});
    }, LOCK_HEARTBEAT_MS);
    heartbeat.unref();
    return await fn();
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    if (heldFileLock) await releaseFileLock(heldFileLock);
    release();
                                                                                  
                                                                                 
    if (inProcessLocks.get(key) === tail) inProcessLocks.delete(key);
  }
}

function isTable(t: unknown): t is TableName {
  return typeof t === 'string' && TABLE_SET.has(t);
}

                                                                                   
function matchesWhere(row: Row, where: Record<string, unknown> | undefined): boolean {
  if (!where || typeof where !== 'object') return true;
  for (const [k, v] of Object.entries(where)) {
                                                                               
                                                          
    const rv = row[k];
    if (rv === v) continue;
    if (typeof rv === 'object' || typeof v === 'object') {
      if (JSON.stringify(rv) === JSON.stringify(v)) continue;
    }
    return false;
  }
  return true;
}

function clampLimit(n: unknown, def = 100): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return def;
  return Math.min(10_000, Math.max(1, Math.floor(v)));
}

function toNum(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

                                                                                    
function sanitizeData(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const { id: _id, created: _created, updated: _updated, ...rest } = data as Record<string, unknown>;
  return rest;
}

// ----------------------------------------------------------------------------
//                                           
// ----------------------------------------------------------------------------

interface ElxrDbInput {
  action?: 'insert' | 'update' | 'get' | 'query' | 'delete' | 'view';
  table?: string;
  id?: string;
  data?: Record<string, unknown>;
  where?: Record<string, unknown>;
  limit?: number;
}

                                                                     
const STATUS_FIELD = 'status';

async function elxrDb(input: ElxrDbInput, ctx: ElxrCtx): Promise<ElxrResult> {
  const action = input.action || 'query';

                                                                       
  if (action === 'view') {
    return dbView(ctx);
  }

  if (!isTable(input.table)) {
    return {
      ok: false,
      summary: 'elxr_db refused',
      data: { allowed_tables: TABLES },
      error: `unknown or missing table '${String(input.table)}'; allowed: ${TABLES.join(', ')}`,
    };
  }
  const table = input.table;

  switch (action) {
    case 'insert': {
                                                                             
                                                                          
      let row!: Row;
      let capped = false;
      const db = await elxrWithDb(ctx, (d) => {
        const rows = d[table];
        if (rows.length >= TABLE_CAP) { capped = true; return; }
        const t = nowIso();
        row = { id: rand(8), created: t, updated: t, ...sanitizeData(input.data) };
        rows.push(row);
      });
      if (capped) return { ok: false, summary: 'elxr_db refused', data: { table, count: db[table].length }, error: `table '${table}' is at the ${TABLE_CAP}-row cap` };
      return { ok: true, summary: `inserted into ${table} (id ${row.id})`, data: { table, row } };
    }
    case 'update': {
      const id = String(input.id || '');
      let row: Row | undefined;
      await elxrWithDb(ctx, (d) => {
        row = d[table].find((r) => r.id === id);
        if (row) Object.assign(row, sanitizeData(input.data), { updated: nowIso() });
      });
      if (!row) return { ok: false, summary: 'elxr_db refused', data: { table, id }, error: `no row ${id} in ${table}` };
      return { ok: true, summary: `updated ${table} (id ${id})`, data: { table, row } };
    }
    case 'get': {
      const rows = (await loadDb(ctx))[table];
      const id = String(input.id || '');
      const row = rows.find((r) => r.id === id);
      if (!row) return { ok: false, summary: 'not found', data: { table, id }, error: `no row ${id} in ${table}` };
      return { ok: true, summary: `got ${table} (id ${id})`, data: { table, row } };
    }
    case 'query': {
      const rows = (await loadDb(ctx))[table];
      const limit = clampLimit(input.limit, 100);
                                                                                     
                                                                                
                                                                            
      const hits = rows
        .filter((r) => matchesWhere(r, input.where))
        .slice()
        .sort((a, b) => (b.created || '').localeCompare(a.created || ''));
      const page = hits.slice(0, limit);
      return {
        ok: true,
        summary: `${hits.length} match(es) in ${table}${hits.length > page.length ? ` (showing ${page.length})` : ''}`,
        data: { table, total: hits.length, count: page.length, limit, rows: page },
      };
    }
    case 'delete': {
      const id = String(input.id || '');
      let removed: Row | undefined;
      await elxrWithDb(ctx, (d) => {
        const rows = d[table];
        const idx = rows.findIndex((r) => r.id === id);
        if (idx !== -1) [removed] = rows.splice(idx, 1);
      });
      if (!removed) return { ok: false, summary: 'elxr_db refused', data: { table, id }, error: `no row ${id} in ${table}` };
      return { ok: true, summary: `deleted ${table} (id ${id})`, data: { table, removed } };
    }
    default:
      return { ok: false, summary: 'elxr_db refused', data: {}, error: `unknown action '${String(action)}'` };
  }
}

                                                                              
                                                                                
                                                                                
function countByStatus(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = rowStatus(r) || 'unset';
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

async function dbView(ctx: ElxrCtx, preloaded?: Db): Promise<ElxrResult> {
  const db = preloaded ?? await loadDb(ctx);
  const counts: Record<string, number> = {};
  for (const t of TABLES) counts[t] = db[t].length;

                                                                            
                                        
  const funnel = {
    findings: countByStatus(db.findings),
    submissions: countByStatus(db.submissions),
  };

                                                                          
                                                                            
                                                                                
  const payoutsByStatus: Record<string, { count: number; amount_usd: number }> = {};
  for (const p of db.payouts) {
    const k = (typeof p.stage === 'string' && p.stage) ? String(p.stage)
      : (typeof p[STATUS_FIELD] === 'string' && p[STATUS_FIELD]) ? String(p[STATUS_FIELD])
      : 'unset';
    const amt = toNum(p.amount_usd, 0);
    if (!payoutsByStatus[k]) payoutsByStatus[k] = { count: 0, amount_usd: 0 };
    payoutsByStatus[k].count += 1;
    payoutsByStatus[k].amount_usd += amt;
  }

  const totalRows = TABLES.reduce((n, t) => n + db[t].length, 0);
  return {
    ok: true,
    summary: `elxr datastore: ${totalRows} rows across ${TABLES.length} tables`,
    data: {
      db_path: dbPath(ctx),
      counts,
      funnel,
      payouts_by_status: payoutsByStatus,
      note: 'payouts_by_status is raw grouping, not cash. Use elxr_ledger reconcile / elxr_analytics for the honest landed-only totals.',
    },
  };
}

// ----------------------------------------------------------------------------
                                                        
  
                                                                        
                     
  
                                                                          
                                                                                
//                                                                   
// ----------------------------------------------------------------------------

                                                
const P_ACCEPTED_BY_SEVERITY: Record<string, number> = {
  critical: 0.7,
  high: 0.55,
  medium: 0.4,
  low: 0.25,
  info: 0.1,
  informational: 0.1,
  none: 0.1,
};
const P_ACCEPTED_DEFAULT = 0.4;                                        

                                                                                  
const BAND_BY_SEVERITY: Record<string, number> = {
  critical: 5000,
  high: 1800,
  medium: 600,
  low: 150,
  info: 0,
  informational: 0,
  none: 0,
};
const BAND_DEFAULT = 600;                                   

                                                      
const P_PAYS_BY_CHANNEL: Record<string, number> = {
  hackerone: 0.9,
  h1: 0.9,
  bugcrowd: 0.85,
  intigriti: 0.85,
  huntr: 0.75,
  github: 0.5,                                                                       
  ghsa: 0.5,
  vdp: 0.2,                                                
  direct: 0.6,                                          
};
const P_PAYS_DEFAULT = 0.6;

                                                                         
const NOVELTY_FACTOR: Record<string, number> = {
  novel: 1.3,
  high: 1.2,
  medium: 1.0,
  known: 0.8,
  low: 0.8,
  duplicate: 0.3,
  dupe: 0.3,
};
const NOVELTY_DEFAULT = 1.0;

                                                                           
const EFFORT_USD_PER_HOUR = 75;
const EFFORT_HOURS_DEFAULT = 4;

                                                          
const RANKABLE_STATUSES = new Set(['new', 'active', 'queued']);

                                                                                  
                                                                                
                                                                             
                                                                          
                                                                            
interface ChannelPrior { p_accepted?: number; p_pays?: number; mean_landed_usd?: number; samples?: number }
interface BugClassPrior { p_accepted?: number; mean_landed_usd?: number; samples?: number }
interface PriorsFile {
  updated?: string;
  channels?: Record<string, ChannelPrior>;
  bug_classes?: Record<string, BugClassPrior>;
}

                                                                                 
async function loadPriors(ctx: ElxrCtx): Promise<PriorsFile | null> {
  try {
    const raw = await fsp.readFile(path.join(storeDir(ctx), 'priors.json'), 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as PriorsFile;
  } catch {                                                 }
  return null;
}

interface EvBreakdown {
  p_accepted: number;
  p_channel_pays: number;
  expected_band_usd: number;
  novelty_factor: number;
                                                                             
  class_adjustment: number;
                                                                        
  priors_applied: string[];
  effort_hours: number;
  effort_cost_usd: number;
  inputs: {
    severity?: string;
    channel?: string;
    novelty?: string;
    est_band_usd?: number;
    effort_hours?: number;
  };
  defaults_used: string[];
}

interface EvScore {
  ev_score: number;
  breakdown: EvBreakdown;
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

   
                                                                               
                                                                         
                                                                           
                                                                            
                                                                                
                                                                                  
   
function rowStatus(r: Record<string, unknown>): string {
  const state = norm(r.state);
  if (state) return state;
  return norm(r.status);
}

                                                                                                 
function scoreFinding(f: Record<string, unknown>, priors?: PriorsFile | null): EvScore {
  const defaults: string[] = [];

  const severity = norm(f.severity);
  const channel = norm(f.channel);
  const novelty = norm(f.novelty);

                                               
  let pAccepted: number;
  if (severity && severity in P_ACCEPTED_BY_SEVERITY) {
    pAccepted = P_ACCEPTED_BY_SEVERITY[severity];
  } else {
    pAccepted = P_ACCEPTED_DEFAULT;
    defaults.push('p_accepted=default(0.4) (no/unknown severity)');
  }

                                               
  let pPays: number;
  if (channel && channel in P_PAYS_BY_CHANNEL) {
    pPays = P_PAYS_BY_CHANNEL[channel];
  } else {
    pPays = P_PAYS_DEFAULT;
    defaults.push('p_channel_pays=default(0.6) (no/unknown channel)');
  }

                                                                            
  let band: number;
  if (f.est_band_usd != null && Number.isFinite(Number(f.est_band_usd))) {
    band = Math.max(0, Number(f.est_band_usd));
  } else if (severity && severity in BAND_BY_SEVERITY) {
    band = BAND_BY_SEVERITY[severity];
  } else {
    band = BAND_DEFAULT;
    defaults.push('expected_band_usd=default(600) (no est_band_usd / unknown severity)');
  }

                                               
  let nov: number;
  if (novelty && novelty in NOVELTY_FACTOR) {
    nov = NOVELTY_FACTOR[novelty];
  } else {
    nov = NOVELTY_DEFAULT;
    defaults.push('novelty_factor=default(1.0) (no/unknown novelty)');
  }

                                                  
  let hours: number;
  if (f.effort_hours != null && Number.isFinite(Number(f.effort_hours))) {
    hours = Math.max(0, Number(f.effort_hours));
  } else {
    hours = EFFORT_HOURS_DEFAULT;
    defaults.push(`effort_hours=default(${EFFORT_HOURS_DEFAULT}h)`);
  }
  const effortCost = hours * EFFORT_USD_PER_HOUR;

                                                                          
                                                                              
                                                                        
                                                                         
  const priorsApplied: string[] = [];
  const chPrior = channel ? priors?.channels?.[channel] : undefined;
  if (chPrior && Number.isFinite(Number(chPrior.p_accepted))) {
    pAccepted = Math.min(1, Math.max(0, Number(chPrior.p_accepted)));
    priorsApplied.push(`p_accepted=${pAccepted} (learned, ${chPrior.samples ?? '?'} samples)`);
  }
  if (chPrior && Number.isFinite(Number(chPrior.p_pays))) {
    pPays = Math.min(1, Math.max(0, Number(chPrior.p_pays)));
    priorsApplied.push(`p_channel_pays=${pPays} (learned)`);
  }
  const bugClass = norm(f.bug_class);
  const bcPrior = bugClass ? priors?.bug_classes?.[bugClass] : undefined;
  let classAdj = 1;
  if (bcPrior && Number.isFinite(Number(bcPrior.p_accepted))) {
    classAdj = Math.min(2, Math.max(0.25, Number(bcPrior.p_accepted) / P_ACCEPTED_DEFAULT));
    classAdj = Math.round(classAdj * 100) / 100;
    priorsApplied.push(`class_adjustment=${classAdj} (learned bug_class prior, ${bcPrior.samples ?? '?'} samples)`);
  }

  const ev = pAccepted * pPays * band * nov * classAdj - effortCost;

  return {
    ev_score: Math.round(ev * 100) / 100,
    breakdown: {
      p_accepted: pAccepted,
      p_channel_pays: pPays,
      expected_band_usd: band,
      novelty_factor: nov,
      class_adjustment: classAdj,
      priors_applied: priorsApplied,
      effort_hours: hours,
      effort_cost_usd: Math.round(effortCost * 100) / 100,
      inputs: {
        severity: severity || undefined,
        channel: channel || undefined,
        novelty: novelty || undefined,
        est_band_usd: f.est_band_usd != null ? Number(f.est_band_usd) : undefined,
        effort_hours: f.effort_hours != null ? Number(f.effort_hours) : undefined,
      },
      defaults_used: defaults,
    },
  };
}

interface EvRankInput {
  finding_id?: string;
  finding?: Record<string, unknown>;
  action?: 'one' | 'rank_all';
}

async function elxrEvRank(input: EvRankInput, ctx: ElxrCtx): Promise<ElxrResult> {
  const action = input.action || (input.finding_id || input.finding ? 'one' : 'rank_all');
                                                                  
  const priors = await loadPriors(ctx);

  if (action === 'rank_all') {
                                                                               
                                                                       
    let ranked: Array<{ id: string; title: unknown; status: unknown; ev_score: number; breakdown: EvBreakdown }> = [];
    await elxrWithDb(ctx, (db) => {
                                                                               
                                                                             
      const open = db.findings.filter((r) => RANKABLE_STATUSES.has(rowStatus(r)));
      ranked = open
        .map((r) => {
          const s = scoreFinding(r, priors);
                                                                                  
          r.ev_score = s.ev_score;
          r.updated = nowIso();
          return { id: r.id, title: r.title, status: rowStatus(r), ev_score: s.ev_score, breakdown: s.breakdown };
        })
        .sort((a, b) => b.ev_score - a.ev_score);
    });
    return {
      ok: true,
      summary: `ranked ${ranked.length} open finding(s) (status in ${[...RANKABLE_STATUSES].join('/')}) by EV desc${priors ? ' (learned priors applied)' : ''}`,
      data: {
        formula: 'EV = P_accepted * P_channel_pays * expected_band_usd * novelty_factor * class_adjustment - effort_cost',
        priors_loaded: !!priors,
        count: ranked.length,
        ranked,
      },
    };
  }

                     
  let score: EvScore;
  let persisted = false;

  if (input.finding_id) {
                                                                                
    let scoredInLock: EvScore | undefined;
    let found = false;
    await elxrWithDb(ctx, (db) => {
      const persistRow = db.findings.find((r) => r.id === String(input.finding_id));
      if (!persistRow) return;
      found = true;
      scoredInLock = scoreFinding(persistRow, priors);
      persistRow.ev_score = scoredInLock.ev_score;
      persistRow.updated = nowIso();
    });
    if (!found || !scoredInLock) {
      return { ok: false, summary: 'elxr_ev_rank refused', data: { finding_id: input.finding_id }, error: `no finding ${input.finding_id}` };
    }
    score = scoredInLock;
    persisted = true;
  } else if (input.finding && typeof input.finding === 'object') {
                                                                       
    score = scoreFinding(input.finding, priors);
  } else {
    return { ok: false, summary: 'elxr_ev_rank refused', data: {}, error: 'provide finding_id or an inline finding object' };
  }

  return {
    ok: true,
    summary: `EV ${score.ev_score} for finding ${input.finding_id || '(inline)'}`,
    data: {
      formula: 'EV = P_accepted * P_channel_pays * expected_band_usd * novelty_factor * class_adjustment - effort_cost',
      priors_loaded: !!priors,
      finding_id: input.finding_id || undefined,
      persisted,
      ...score,
    },
  };
}

// ----------------------------------------------------------------------------
                                                                             
  
                                                                              
                                                                               
                                                                              
                                                                                 
//                                                                           
// ----------------------------------------------------------------------------

                                                                                    
const LEDGER_STAGES = ['submitted', 'triaged', 'accepted', 'agreed', 'invoiced', 'landed', 'rejected'] as const;
export type LedgerStage = (typeof LEDGER_STAGES)[number];
const LEDGER_STAGE_SET: Set<string> = new Set(LEDGER_STAGES);

export interface ElxrLedgerResolution {
                                                                     
  rows: Row[];
                                                                     
  stage: LedgerStage | null;
                                                  
  stageRow: Row | null;
                                                               
  stageProgression: LedgerStage[];
}

export interface ElxrLandedCashSummary {
                                                                                   
  rows: Row[];
                                                                                     
  totalUsd: number;
                                                                       
  missingAmountRows: Row[];
}

function ledgerTime(row: Row, field: 'ts' | 'created' | 'updated'): { ms: number; raw: string } {
  const raw = String(row[field] ?? '');
  const parsed = Date.parse(raw);
  return { ms: Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY, raw };
}

   
                                                                               
                                                                              
                                                                               
                           
   
export function elxrChronologicalLedgerRows(rows: Row[]): Row[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      for (const field of ['ts', 'created', 'updated'] as const) {
        const left = ledgerTime(a.row, field);
        const right = ledgerTime(b.row, field);
        if (left.ms !== right.ms) return left.ms - right.ms;
        const rawCmp = left.raw.localeCompare(right.raw);
        if (rawCmp !== 0) return rawCmp;
      }
      const leftSequence = Number(a.row.ledger_sequence);
      const rightSequence = Number(b.row.ledger_sequence);
      const leftHasSequence = Number.isFinite(leftSequence) && leftSequence >= 0;
      const rightHasSequence = Number.isFinite(rightSequence) && rightSequence >= 0;
      if (leftHasSequence !== rightHasSequence) return leftHasSequence ? 1 : -1;
      if (leftHasSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      const idCmp = String(a.row.id ?? '').localeCompare(String(b.row.id ?? ''));
      return idCmp || a.index - b.index;
    })
    .map(({ row }) => row);
}

                                                                                    
export function elxrNextLedgerSequence(rows: Row[], submissionId: string): number {
  const submissionRows = rows.filter((row) => String(row.submission_id ?? '') === submissionId);
  const maxSequence = submissionRows.reduce((max, row) => {
    const sequence = Number(row.ledger_sequence);
    return Number.isFinite(sequence) && sequence >= 0 ? Math.max(max, sequence) : max;
  }, 0);
  return Math.max(maxSequence + 1, submissionRows.length + 1);
}

   
                                                                             
                                                                           
                                                                            
   
export function elxrResolveLedgerStage(rows: Row[]): ElxrLedgerResolution {
  const ordered = elxrChronologicalLedgerRows(rows)
    .filter((row) => LEDGER_STAGE_SET.has(norm(row.stage)));
  const landedRows = ordered.filter((row) => norm(row.stage) === 'landed');
  const stageRow = landedRows.length > 0
    ? landedRows[landedRows.length - 1]
    : ordered[ordered.length - 1] ?? null;
  return {
    rows: ordered,
    stage: stageRow ? norm(stageRow.stage) as LedgerStage : null,
    stageRow,
    stageProgression: ordered.map((row) => norm(row.stage) as LedgerStage),
  };
}

                                                                                
export function elxrBuildReceiptIdentity(
  submissionId: string,
  source: 'explicit' | 'transaction' | 'reference' | 'fallback',
  value: string,
): string {
                                                                              
                                                                                
                                                                     
  const namespace = source === 'explicit' || source === 'transaction' ? 'external_id' : source;
  return crypto.createHash('sha256')
    .update(JSON.stringify([String(submissionId), namespace, String(value).trim()]), 'utf8')
    .digest('hex');
}

                                                                                                
export function elxrReceiptIdentityOf(row: Row): string | null {
  const stored = typeof row.receipt_identity === 'string' ? row.receipt_identity.trim().toLowerCase() : '';
  const evidence = row.evidence && typeof row.evidence === 'object' && !Array.isArray(row.evidence)
    ? row.evidence as Record<string, unknown>
    : null;
  const parsed = evidence?.parsed && typeof evidence.parsed === 'object' && !Array.isArray(evidence.parsed)
    ? evidence.parsed as Record<string, unknown>
    : null;
  const reference = typeof parsed?.reference === 'string' ? parsed.reference.trim() : '';
  const referenceKind = typeof parsed?.reference_kind === 'string' ? parsed.reference_kind : '';
  const storedSource = typeof row.receipt_identity_source === 'string' ? row.receipt_identity_source : '';
  const submissionId = String(row.submission_id ?? '');
                                                                               
                                                                              
                                    
  if (stored && storedSource === 'explicit') return stored;
  const isTransactionAlias = storedSource === 'transaction'
    || referenceKind === 'transaction_labeled'
    || referenceKind === 'transaction_url'
                                                                           
                                                                              
                                                               
    || referenceKind === 'labeled';
  if (reference && submissionId && isTransactionAlias) {
    return elxrBuildReceiptIdentity(submissionId, 'transaction', reference);
  }
  if (stored) return stored;
  return reference && submissionId
    ? elxrBuildReceiptIdentity(submissionId, 'reference', reference)
    : null;
}

   
                                                                            
                                                                               
                                                                         
   
export function elxrLandedCashSummary(rows: Row[]): ElxrLandedCashSummary {
  const ordered = elxrChronologicalLedgerRows(rows)
    .filter((row) => norm(row.stage) === 'landed');
  const identityRows = new Map<string, Row>();
  const independentRows: Row[] = [];
  for (const row of ordered) {
    const identity = elxrReceiptIdentityOf(row);
    if (identity) {
                                                                                     
      identityRows.set(`${String(row.submission_id ?? '')}\u0000${identity}`, row);
    } else {
      independentRows.push(row);
    }
  }
  const selected = elxrChronologicalLedgerRows([...independentRows, ...identityRows.values()]);
  const missingAmountRows = selected.filter((row) => row.amount_usd == null || !Number.isFinite(Number(row.amount_usd)));
  const totalUsd = selected.reduce((sum, row) => sum + toNum(row.amount_usd, 0), 0);
  return { rows: selected, totalUsd, missingAmountRows };
}

interface LedgerInput {
  action?: 'record' | 'list' | 'reconcile';
  submission_id?: string;
  stage?: string;
  amount_usd?: number;
  note?: string;
  evidence?: unknown;
}

                                                                             
function ledgerRowsFor(db: Db, submissionId: string): Row[] {
  return elxrChronologicalLedgerRows(
    db.payouts.filter((p) => String(p.submission_id ?? '') === submissionId),
  );
}

                                                            
function submissionIdsInLedger(db: Db): string[] {
  const ids = new Set<string>();
  for (const p of db.payouts) {
    const sid = String(p.submission_id ?? '');
    if (sid) ids.add(sid);
  }
  return [...ids];
}

interface ReconcileEntry {
  submission_id: string;
  latest_stage: string;
  is_landed: boolean;
                                                                  
  amount_usd: number;
                                                                          
  classification: 'landed' | 'projected' | 'rejected';
                                                                                   
  still_owed: boolean;
  stage_progression: string[];
}

async function elxrLedger(input: LedgerInput, ctx: ElxrCtx): Promise<ElxrResult> {
  const action = input.action || 'list';

  if (action === 'record') {
    const submissionId = String(input.submission_id || '');
    if (!submissionId) return { ok: false, summary: 'elxr_ledger refused', data: {}, error: 'submission_id is required to record a ledger stage' };
    const stage = norm(input.stage) as LedgerStage;
    if (!LEDGER_STAGE_SET.has(stage)) {
      return { ok: false, summary: 'elxr_ledger refused', data: { stages: LEDGER_STAGES }, error: `stage must be one of ${LEDGER_STAGES.join('|')} (got '${String(input.stage)}')` };
    }
    const t = nowIso();
    const row: Row = {
      id: rand(8),
      created: t,
      updated: t,
      ts: t,
      submission_id: submissionId,
      stage,
      ...(input.amount_usd != null ? { amount_usd: Math.max(0, toNum(input.amount_usd, 0)) } : {}),
      ...(input.note != null ? { note: String(input.note).slice(0, 2000) } : {}),
      ...(input.evidence != null ? { evidence: input.evidence } : {}),
    };
                                                                                  
                                                                                
                                                                         
    let capped = false;
    await elxrWithDb(ctx, (db) => {
      if (db.payouts.length >= TABLE_CAP) { capped = true; return; }
      row.ledger_sequence = elxrNextLedgerSequence(db.payouts, submissionId);
      db.payouts.push(row);
                                                                            
      if (db.events.length < TABLE_CAP) {
        db.events.push({ id: rand(8), created: t, updated: t, ts: t, kind: 'ledger', submission_id: submissionId, stage, amount_usd: row.amount_usd, ledger_sequence: row.ledger_sequence });
      }
    });
    if (capped) return { ok: false, summary: 'elxr_ledger refused', data: {}, error: `payouts table is at the ${TABLE_CAP}-row cap` };
    return {
      ok: true,
      summary: `recorded ${stage} for submission ${submissionId}${row.amount_usd != null ? ` ($${row.amount_usd})` : ''}`,
      data: {
        row,
        honesty_note: stage === 'landed'
          ? 'stage=landed -> this amount counts as CASH.'
          : `stage=${stage} -> PROJECTED only; not cash until stage=landed.`,
      },
    };
  }

                                                     
  const db = await loadDb(ctx);

  if (action === 'list') {
    const submissionId = input.submission_id ? String(input.submission_id) : '';
    if (submissionId) {
      const rows = ledgerRowsFor(db, submissionId);
      const resolved = elxrResolveLedgerStage(rows);
      return {
        ok: true,
        summary: `${rows.length} ledger entr(ies) for submission ${submissionId}`,
        data: { submission_id: submissionId, stage_progression: resolved.stageProgression, latest_stage: resolved.stage, entries: rows },
      };
    }
                                                             
    const byId: Record<string, { stages: string[]; entries: Row[] }> = {};
    for (const sid of submissionIdsInLedger(db)) {
      const rows = ledgerRowsFor(db, sid);
      byId[sid] = { stages: elxrResolveLedgerStage(rows).stageProgression, entries: rows };
    }
    return {
      ok: true,
      summary: `ledger across ${Object.keys(byId).length} submission(s), ${db.payouts.length} total entr(ies)`,
      data: { submissions: byId },
    };
  }

  if (action === 'reconcile') {
    const targetIds = input.submission_id ? [String(input.submission_id)] : submissionIdsInLedger(db);
    const entries: ReconcileEntry[] = [];
    let projectedTotal = 0;
    let landedTotal = 0;
    let owedTotal = 0;

    for (const sid of targetIds) {
      const rows = ledgerRowsFor(db, sid);
      if (rows.length === 0) continue;

      const resolved = elxrResolveLedgerStage(rows);
      if (!resolved.stage || !resolved.stageRow) continue;
      const latestStage = resolved.stage;
      const isLanded = latestStage === 'landed';

                                                                               
                                                                                
      const cash = elxrLandedCashSummary(rows);
      const lastWithAmount = [...resolved.rows].reverse().find((r) => r.amount_usd != null);
      const amount = isLanded ? cash.totalUsd : toNum(lastWithAmount?.amount_usd, 0);

                                                                            
      const stillOwed = !isLanded && latestStage !== 'rejected' &&
        (['accepted', 'agreed', 'invoiced'].includes(latestStage));

      if (isLanded) landedTotal += amount;
      else if (latestStage !== 'rejected') projectedTotal += amount;
      if (stillOwed) owedTotal += amount;

      entries.push({
        submission_id: sid,
        latest_stage: latestStage,
        is_landed: isLanded,
        amount_usd: amount,
                                                                                 
                                                                  
        classification: isLanded ? 'landed' : latestStage === 'rejected' ? 'rejected' : 'projected',
        still_owed: stillOwed,
        stage_progression: resolved.stageProgression,
      });
    }

                                                                                
                                                                         
                                                            
    if (!input.submission_id) landedTotal = elxrLandedCashSummary(db.payouts).totalUsd;

    return {
      ok: true,
      summary: `reconcile: $${landedTotal} LANDED (cash) vs $${projectedTotal} PROJECTED (not cash); $${owedTotal} accepted-but-not-landed (still owed)`,
      data: {
        landed_total_usd: Math.round(landedTotal * 100) / 100,
        projected_total_usd: Math.round(projectedTotal * 100) / 100,
        still_owed_total_usd: Math.round(owedTotal * 100) / 100,
        entries,
        honesty_note: 'landed_total_usd is the ONLY cash figure. projected/still_owed are pipeline expectations, not money received.',
      },
    };
  }

  return { ok: false, summary: 'elxr_ledger refused', data: {}, error: `unknown action '${String(action)}'` };
}

// ----------------------------------------------------------------------------
                                                             
  
                                                                               
                                                                                
                                                                             
//                                      
// ----------------------------------------------------------------------------

interface FindingLink {
  bug_class?: string;
  channel?: string;
}

async function elxrAnalytics(_input: Record<string, unknown>, ctx: ElxrCtx, preloaded?: Db): Promise<ElxrResult> {
  const db = preloaded ?? await loadDb(ctx);

                                            
  const findingById = new Map<string, Row>();
  for (const f of db.findings) findingById.set(f.id, f);
  const submissionById = new Map<string, Row>();
  for (const s of db.submissions) submissionById.set(s.id, s);

                                                                                    
  function linkFor(submissionId: string): FindingLink {
    const sub = submissionById.get(submissionId);
    const out: FindingLink = {};
    if (sub) {
      if (typeof sub.channel === 'string') out.channel = sub.channel;
      const fid = sub.finding_id != null ? String(sub.finding_id) : '';
      if (fid && findingById.has(fid)) {
        const f = findingById.get(fid)!;
        if (out.channel == null && typeof f.channel === 'string') out.channel = f.channel;
        if (typeof f.bug_class === 'string') out.bug_class = f.bug_class;
      }
    }
    return out;
  }

                                                                                 
                                                                             
  const landedBySubmission = new Map<string, { amount: number; landedTs?: string }>();
  const submittedTs = new Map<string, string>();
  let projectedPipelineUsd = 0;
  const acceptedSubs = new Set<string>();
  const rejectedSubs = new Set<string>();
  const submittedSubs = new Set<string>();
  const rowsBySubmission = new Map<string, Row[]>();
  for (const p of db.payouts) {
    const sid = String(p.submission_id ?? '');
    if (!sid) continue;
    const group = rowsBySubmission.get(sid) ?? [];
    group.push(p);
    rowsBySubmission.set(sid, group);
  }
  for (const [sid, rows] of rowsBySubmission) {
    const resolved = elxrResolveLedgerStage(rows);
    const submitted = resolved.rows.find((row) => norm(row.stage) === 'submitted');
    if (submitted) {
      submittedSubs.add(sid);
      submittedTs.set(sid, String(submitted.ts ?? submitted.created ?? ''));
    }
    if (resolved.stage === 'landed' || ['accepted', 'agreed', 'invoiced'].includes(resolved.stage ?? '')) {
      acceptedSubs.add(sid);
    } else if (resolved.stage === 'rejected') {
      rejectedSubs.add(sid);
    }
    if (resolved.stage && resolved.stage !== 'landed' && resolved.stage !== 'rejected') {
      const projectionRow = [...resolved.rows].reverse().find((row) => row.amount_usd != null);
      projectedPipelineUsd += toNum(projectionRow?.amount_usd, 0);
    }
  }

                                                                             
                                                                            
  const cash = elxrLandedCashSummary(db.payouts);
  for (const p of cash.rows) {
    const sid = String(p.submission_id ?? '') || '__unlinked__';
    const prev = landedBySubmission.get(sid) ?? { amount: 0 };
    const ts = String(p.ts ?? p.created ?? '');
    landedBySubmission.set(sid, {
      amount: prev.amount + toNum(p.amount_usd, 0),
      landedTs: prev.landedTs || ts || undefined,
    });
  }

                                                  
  const byChannel: Record<string, { landed_usd: number; landed_count: number }> = {};
  const byBugClass: Record<string, { landed_usd: number; landed_count: number }> = {};
  const landedTotal = cash.totalUsd;
  const timeToPayDays: number[] = [];

  for (const [sid, info] of landedBySubmission) {
    const link = sid === '__unlinked__' ? {} : linkFor(sid);
    const ch = link.channel || 'unknown';
    const bc = link.bug_class || 'unknown';
    if (!byChannel[ch]) byChannel[ch] = { landed_usd: 0, landed_count: 0 };
    byChannel[ch].landed_usd += info.amount;
    byChannel[ch].landed_count += 1;
    if (!byBugClass[bc]) byBugClass[bc] = { landed_usd: 0, landed_count: 0 };
    byBugClass[bc].landed_usd += info.amount;
    byBugClass[bc].landed_count += 1;

                                                                             
    const st = submittedTs.get(sid);
    if (st && info.landedTs) {
      const ms = Date.parse(info.landedTs) - Date.parse(st);
      if (Number.isFinite(ms) && ms >= 0) timeToPayDays.push(ms / 86_400_000);
    }
  }

                                                                                
                                                                                 
                                                                            
                                                                                  
                                                                                  
                                                                                 
                                                                               
          
  const distinctSubmissionIds = new Set<string>(submissionIdsInLedger(db));
  for (const s of db.submissions) distinctSubmissionIds.add(s.id);
  const totalSubmissions = distinctSubmissionIds.size;
  const acceptedCount = acceptedSubs.size;
  const rejectedCount = rejectedSubs.size;
  const winRate = totalSubmissions > 0 ? acceptedCount / totalSubmissions : 0;
  const dudRate = totalSubmissions > 0 ? rejectedCount / totalSubmissions : 0;

  const avgTimeToPay = timeToPayDays.length
    ? timeToPayDays.reduce((a, b) => a + b, 0) / timeToPayDays.length
    : null;

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const humanLines = [
    `LANDED (cash): $${round2(landedTotal)} across ${landedBySubmission.size} paid submission(s).`,
    `Pipeline (projected, NOT cash): $${round2(projectedPipelineUsd)}.`,
    `Win rate: ${(winRate * 100).toFixed(1)}% (${acceptedCount}/${totalSubmissions} accepted).`,
    `Dud rate: ${(dudRate * 100).toFixed(1)}% (${rejectedCount}/${totalSubmissions} rejected).`,
    avgTimeToPay != null ? `Avg time-to-pay: ${round2(avgTimeToPay)} day(s) (submitted -> landed).` : 'Avg time-to-pay: n/a (no submitted->landed pair yet).',
    `$/compute: n/a (no compute-cost data wired in yet).`,
  ];

  return {
    ok: true,
    summary: `analytics: $${round2(landedTotal)} landed (cash), $${round2(projectedPipelineUsd)} projected pipeline, win ${(winRate * 100).toFixed(0)}% / dud ${(dudRate * 100).toFixed(0)}%`,
    data: {
      landed_total_usd: round2(landedTotal),
      projected_pipeline_usd: round2(projectedPipelineUsd),
      by_channel: Object.fromEntries(Object.entries(byChannel).map(([k, v]) => [k, { landed_usd: round2(v.landed_usd), landed_count: v.landed_count }])),
      by_bug_class: Object.fromEntries(Object.entries(byBugClass).map(([k, v]) => [k, { landed_usd: round2(v.landed_usd), landed_count: v.landed_count }])),
      win_rate: round2(winRate),
      dud_rate: round2(dudRate),
                                                                               
                                                                             
                                                                                
                                                            
      win_rate_basis: { accepted: acceptedCount, rejected: rejectedCount, submitted: totalSubmissions, submitted_stage: submittedSubs.size },
      time_to_pay_days: avgTimeToPay != null ? round2(avgTimeToPay) : null,
      time_to_pay_samples: timeToPayDays.length,
      cost_per_compute_usd: null,
      human_summary: humanLines.join('\n'),
      honesty_note: 'Only stage=landed payouts count as cash (landed_total_usd / by_channel / by_bug_class). projected_pipeline_usd is expectation, not money received. Win/dud rates use distinct submissions (union of ledger + submissions table) as the denominator, so they never exceed 100%. $/compute is a stub pending compute-cost data.',
    },
  };
}

// ----------------------------------------------------------------------------
//                                                                            
// ----------------------------------------------------------------------------

   
                                                                                    
                                                                                 
                                                                                   
                                                           
   
async function elxrDashboard(_input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const dbAll = await loadDb(ctx);
                                                                                 
                                                                                 
                                                                                
  const view = await dbView(ctx, dbAll);
  const analytics = await elxrAnalytics({}, ctx, dbAll);
  const desk = dbAll.desk ?? null;
  const subsRaw = (Array.isArray(dbAll.submissions) ? dbAll.submissions : []) as Array<Record<string, any>>;
  const v = view.data as Record<string, any>;
  const a = analytics.data as Record<string, any>;

                                                                                    
  const counts = { ...((v.counts || {}) as Record<string, number>) };
  const landed = toNum(a.landed_total_usd, 0);

                                                                                    
                                                                                    
                                                                                      
                                                                                        
                                                                                      
                                                                                          
  const classifySub = (st: string): 'paid' | 'turned_down' | 'waiting' => {
    const s = String(st).toLowerCase();
    if (/land|paid/.test(s)) return 'paid';
    if (/reject|dispute|duplicate|invalid|spam|wontfix|out.?of.?scope|informativ|withdraw|closed|dud|\bna\b/.test(s)) return 'turned_down';
    return 'waiting';                                                          
  };

                                                                               
                                                                           
                                                                                  
                                                                                 
                                                                                 
                                                                                
                                                                                 
  const landedSubmissionIds = new Set<string>();
  for (const p of elxrLandedCashSummary(dbAll.payouts).rows) {
    const sid = String(p.submission_id ?? '');
    if (sid) landedSubmissionIds.add(sid);
  }
                                                                                   
  const groupForSub = (id: string, status: string): 'paid' | 'turned_down' | 'waiting' =>
    id && landedSubmissionIds.has(id) ? 'paid' : classifySub(status);

                                                                              
                                                                               
                                                                                  
                                                                        
  let paidCount = 0, waitingCount = 0, turnedDownCount = 0;
  for (const s of subsRaw) {
    const status = rowStatus(s) || norm(s.stage);
    const c = groupForSub(String(s.id || ''), status);
    if (c === 'paid') paidCount += 1; else if (c === 'turned_down') turnedDownCount += 1; else waitingCount += 1;
  }
  const filedTotal = paidCount + waitingCount + turnedDownCount;
  counts.payouts = paidCount;                                                                               

                                                                           
                                                                              

  const httpLink = (s: Record<string, any>): string => {
    for (const k of ['report_url', 'url', 'poc_url', 'link']) {
      const u = s[k]; if (u && /^https?:\/\//i.test(String(u))) return String(u);
    }
    return '';
  };
  const groupRank = { paid: 0, waiting: 1, turned_down: 2 } as Record<string, number>;
  const reports = subsRaw.slice(0, 80).map((s) => {
    const status = String(s.status || s.stage || '').trim();
    const id = String(s.id || '');
    return {
      id,
      title: String(s.title || 'Untitled report').slice(0, 160),
      group: groupForSub(id, status),                                                                
      status,
      channel: String(s.channel || s.platform || s.program || '').slice(0, 50),
      bug_class: String(s.bug_class || '').slice(0, 50),
      est_usd: toNum(s.est_band_usd, 0),
      date: String(s.submit_date || s.submitted_cdt || s.filed_at || s.sent_date || '').slice(0, 30),
      url: httpLink(s),                                                                          
      reason: String(s.verdict || s.notes || s.last_inbox_excerpt || '').slice(0, 400),                           
    };
  }).sort((x, y) => (groupRank[x.group] ?? 9) - (groupRank[y.group] ?? 9) || y.est_usd - x.est_usd);

                                                              
  let topChannel = 'n/a';
  let topChannelUsd = 0;
  for (const [k, val] of Object.entries((a.by_channel || {}) as Record<string, { landed_usd: number }>)) {
    if (toNum(val.landed_usd, 0) > topChannelUsd) { topChannelUsd = toNum(val.landed_usd, 0); topChannel = k; }
  }

  const briefLines = [
    'ELXR daily brief',
    `Found ${counts.findings || 0}, filed ${filedTotal} reports, ${paidCount} paid. ${waitingCount} waiting to hear back, ${turnedDownCount} turned down.`,
    `Money: $${landed} LANDED (the only real cash). No projected guess - real counts only.`,
    `Top paying channel: ${topChannel}${topChannelUsd ? ` ($${topChannelUsd} landed)` : ''}.`,
  ];

  return {
    ok: true,
    summary: `dashboard: $${landed} landed, ${paidCount} paid / ${filedTotal} filed, ${counts.findings || 0} findings`,
    data: {
      funnel: { counts, findings: v.funnel?.findings || {}, submissions: v.funnel?.submissions || {} },
      money: {
        landed_total_usd: landed,
                                                                                          
        filed: { total: filedTotal, paid: paidCount, waiting: waitingCount, turned_down: turnedDownCount },
        by_channel: a.by_channel || {},
        by_bug_class: a.by_bug_class || {},
      },
      performance: { win_rate: a.win_rate, dud_rate: a.dud_rate, time_to_pay_days: a.time_to_pay_days },
                                                                                 
                                                                           
      reports,
      brief: briefLines.join('\n'),
      honesty_note: 'landed_total_usd is the ONLY cash. Everything else is reports still waiting or turned down, shown as real counts, never a projected dollar guess.',
                                                                                  
                                                                               
      desk,
    },
  };
}

// ----------------------------------------------------------------------------
                                                                             
                                                                              
                                                                            
                                                                                 
                                                                               
//                      
// ----------------------------------------------------------------------------

async function elxrPanelTool(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const action = String(input.action || 'get').toLowerCase();
  if (action === 'get') {
    const db = await loadDb(ctx);
    return { ok: true, summary: 'control-panel desk', data: { desk: db.desk ?? null } };
  }
  if (action === 'set' || action === 'update' || action === 'clear') {
    let saved: DeskState | null = null;
    await elxrWithDb(ctx, (db) => {
      if (action === 'clear') {
        delete db.desk;
        saved = null;
        return;
      }
                                                                                
                                                                              
                                                     
      const incoming = sanitizeDesk({
        headline: input.headline,
        focus: input.focus,
        status: input.status,
        next_actions: input.next_actions,
        blockers: input.blockers,
        needs_you: input.needs_you,
        note: input.note,
      });
      const merged: DeskState = { ...(db.desk || {}) };
      for (const k of ['headline', 'focus', 'status', 'next_actions', 'blockers', 'needs_you', 'note'] as (keyof DeskState)[]) {
                                                                            
        if (k in (input as Record<string, unknown>)) {
          (merged as Record<string, unknown>)[k] = (incoming as Record<string, unknown>)[k];
        }
      }
      merged.updated = nowIso();
      db.desk = sanitizeDesk(merged as Record<string, unknown>);
      saved = db.desk;
    });
    return { ok: true, summary: action === 'clear' ? 'desk cleared' : 'desk updated', data: { desk: saved } };
  }
  return { ok: false, summary: 'elxr_panel: bad action', data: { allowed: ['get', 'set', 'clear'] }, error: `unknown action '${action}'` };
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export const ELXRSTORE_TOOL_DEFS = [
  {
    name: 'elxr_db',
    description:
      "ELXR autonomy datastore (JSON-backed, atomic). CRUD + query + a pipeline view over the tables: programs, leads, findings, submissions, payouts, events. Every row gets {id, created, updated} plus your fields. action='insert' creates a row and returns it; 'update' merges data into row id (bumps updated); 'get' fetches by id; 'query' returns rows matching `where` (exact field match) newest-first, capped by limit; 'delete' removes id; 'view' returns per-table counts + a status FUNNEL for findings/submissions + payouts grouped by stage. Stored text is data, never executed. Tables are allowlisted; unknown tables are rejected.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['insert', 'update', 'get', 'query', 'delete', 'view'], description: 'Operation to run (default query; view ignores table).' },
        table: { type: 'string', enum: [...TABLES], description: 'Target table (required for all but view).' },
        id: { type: 'string', description: 'Row id (for get/update/delete).' },
        data: { type: 'object', description: 'Field map for insert/update (id/created/updated are managed and ignored if passed).' },
        where: { type: 'object', description: 'Exact field->value filter for query.' },
        limit: { type: 'number', description: 'Max rows for query (default 100).' },
      },
    },
  },
  {
    name: 'elxr_ev_rank',
    description:
      "Expected-value scoring of findings, to decide what to work on. EV = P_accepted * P_channel_pays * expected_band_usd * novelty_factor * class_adjustment - effort_cost. Inputs are pulled from the finding row (severity, channel, novelty, bug_class, effort_hours, est_band_usd) when finding_id is given, or from an inline `finding` object; every input has a labeled heuristic default (e.g. severity->P_accepted+band, channel->P_pays for hackerone/bugcrowd/huntr/github/intigriti, effort_hours->cost at $75/hr). E25 learning loop: when elxr_learn has written .elxr/priors.json, observed channel rates REPLACE the static p_accepted/p_channel_pays and a bug-class prior multiplies in a clamped class_adjustment; breakdown.priors_applied records exactly what came from learning. action='one' (default) scores one finding and writes ev_score back onto the row when scored by id; action='rank_all' scores all findings whose status is new/active/queued and returns them sorted by EV desc. Returns {ev_score, breakdown} per finding.",
    input_schema: {
      type: 'object',
      properties: {
        finding_id: { type: 'string', description: 'Id of a stored finding to score (its ev_score is updated).' },
        finding: { type: 'object', description: 'Inline finding object to score instead of looking one up.' },
        action: { type: 'string', enum: ['one', 'rank_all'], description: "'one' (default) scores a single finding; 'rank_all' ranks all open (new/active/queued) findings." },
      },
    },
  },
  {
    name: 'elxr_ledger',
    description:
      "Money-pipeline ledger that keeps filed != paid and agreed != landed HONEST. action='record' appends a stage row for a submission (stage in submitted|triaged|accepted|agreed|invoiced|landed|rejected, optional amount_usd/note/evidence). action='list' shows deterministic chronological stage progression. action='reconcile' uses that chronology: a later rejection overrides any non-landed state, while landed is terminal cash and cannot be downgraded. Independent landed installments add together; rows sharing a stable receipt identity are revisions and count once. It flags accepted/agreed/invoiced but not landed as still-owed and returns clearly-separated projected vs landed totals. Only stage=landed is ever treated as cash.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['record', 'list', 'reconcile'], description: 'record a stage, list the progression, or reconcile projected vs landed.' },
        submission_id: { type: 'string', description: 'The submission this ledger entry / query is about (required for record).' },
        stage: { type: 'string', enum: [...LEDGER_STAGES], description: 'Pipeline stage (required for record).' },
        amount_usd: { type: 'number', description: 'Dollar amount for this stage (e.g. the agreed bounty, or the landed payout).' },
        note: { type: 'string', description: 'Optional free-text note.' },
        evidence: { description: 'Optional evidence payload (kept as data, never executed).' },
      },
    },
  },
  {
    name: 'elxr_analytics',
    description:
      "ROI / channel P&L over the datastore. Joins payouts with submissions + findings to compute $/channel, $/bug-class (from finding.bug_class), win rate, dud rate, and time-to-pay (submitted->landed days). HONESTY rule: only canonical stage=landed payouts count as cash; independent installments add and duplicate/revised stable receipt identities count once, using the same total as both reconcile tools and landed_feed. Projected pipeline money is reported separately and never as cash. $/compute is a labeled stub until compute-cost data is wired in. Returns a structured object plus a short human_summary.",
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'elxr_dashboard',
    description:
      "Live exec dashboard (E17) over the datastore: the pipeline FUNNEL (lead->finding->submission->payout counts + per-stage status), MONEY (landed cash vs projected pipeline, by channel + bug-class), PERFORMANCE (win/dud rate, time-to-pay), and BLOCKED-ON-YOU (pending approvals, passed in by the host). Also returns a plain-English `brief` for a daily phone push, plus the agent-authored `desk` (see elxr_panel). Same honesty rule: landed is the only cash figure. Pass pending_approvals to fill blocked-on-you.",
    input_schema: { type: 'object', properties: { pending_approvals: { type: 'number', description: 'Count of approvals currently waiting on the operator (host-supplied).' } } },
  },
  {
    name: 'elxr_panel',
    description:
      "Update the operator-facing CONTROL PANEL that the operator sees on the desktop (the ELXR view) and on the phone. This is YOUR own status surface: write a plain-English headline + what you're focused on + your next actions + any blockers, and both panels render it at the top in real time. Use it whenever your situation changes (started a finding, blocked on an approval, filed a report, going idle) so the operator always has an accurate live picture of what you're doing — it is separate from the auto-computed funnel/money (those come from elxr_db/elxr_ledger). action='set' merges only the fields you pass (so you can bump just the headline without wiping next_actions); pass an empty string/array to clear one field. action='get' returns the current desk. action='clear' wipes it. Keep it honest and current; never claim money here (landed cash lives in the ledger).",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'clear'], description: "'set' (default for a write) merges the provided fields; 'get' reads the desk; 'clear' wipes it." },
        headline: { type: 'string', description: 'One-line status, e.g. "Re-filing the GitLab RAT report; 1 blocked on you" (<=200 chars).' },
        focus: { type: 'string', description: 'What you are actively working on right now (<=400 chars).' },
        status: { type: 'string', description: 'A short status token the panel colours: working | blocked | review | idle.' },
        next_actions: { type: 'array', items: { type: 'string' }, description: 'Ordered next steps / your plan (up to 8).' },
        blockers: { type: 'array', items: { type: 'string' }, description: 'What is blocking your progress that you will resolve yourself (up to 8).' },
        needs_you: { type: 'array', items: { type: 'string' }, description: 'Things that GENUINELY need the human investor and only them (their bank details, KYC, tax identity, creating an account in their name). Each a short "what I need + why". Shown PROMINENTLY on both panels as NEEDS YOU. Keep working on everything else; never block on these (up to 8).' },
        note: { type: 'string', description: 'Any extra free-form note to surface to the operator (<=800 chars).' },
      },
    },
  },
] as const;

export const ELXRSTORE_TOOL_NAMES: Set<string> = new Set(ELXRSTORE_TOOL_DEFS.map((t) => t.name as string));

                                                                                    
export async function runElxrStoreTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: ElxrResult;
  try {
    if (name === 'elxr_db') result = await elxrDb(input as ElxrDbInput, ctx);
    else if (name === 'elxr_ev_rank') result = await elxrEvRank(input as EvRankInput, ctx);
    else if (name === 'elxr_ledger') result = await elxrLedger(input as LedgerInput, ctx);
    else if (name === 'elxr_analytics') result = await elxrAnalytics(input, ctx);
    else if (name === 'elxr_dashboard') result = await elxrDashboard(input, ctx);
    else if (name === 'elxr_panel') result = await elxrPanelTool(input, ctx);
    else return JSON.stringify({ ok: false, error: `unknown elxr tool ${name}` });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    result = {
      ok: false,
      summary: `${name} crashed`,
      data: code ? { code, retryable: code === 'ELXR_DB_LOCK_BUSY' } : {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
  return JSON.stringify(result, null, 2);
}

// ----------------------------------------------------------------------------
                                                      
  
                                                                              
                                                                            
//                                                                 
// ----------------------------------------------------------------------------

export type { Db, Row, TableName };
export { TABLES };

                                                                               
                                                                               
                                                                               
                                                                                   
export async function elxrLoadDb(ctx: ElxrCtx): Promise<Db> {
  return loadDb(ctx);
}

   
                                                                                 
                                                                              
                                                                             
                                                                                
                                                                              
                                                                     
  
                                                                                
                                                                               
                                                                              
                                           
   
export async function elxrWithDb(ctx: ElxrCtx, mutator: (db: Db) => void | Promise<void>): Promise<Db> {
  return withDbLock(ctx, async () => {
    const db = await loadDb(ctx, true);
    await mutator(db);
    await saveDb(ctx, db);
    return db;
  });
}

   
                                                                           
                                                                         
                                                                               
                                                                                 
                                                                                  
                                                                               
   
export async function elxrSaveDb(ctx: ElxrCtx, db: Db): Promise<void> {
  return withDbLock(ctx, () => saveDb(ctx, db));
}

                                                            
export function elxrStoreDir(ctx: ElxrCtx): string {
  return storeDir(ctx);
}

                                                                                    
export function elxrNewRow(data: unknown): Row {
  const t = nowIso();
  return { id: rand(8), created: t, updated: t, ...sanitizeData(data) };
}

   
                                                                                  
                                                                               
                                                                               
                                                                              
                                                         
   
export async function elxrAppendEvent(ctx: ElxrCtx, event: Record<string, unknown>): Promise<Row> {
  const row = elxrNewRow(event);
  await elxrWithDb(ctx, (db) => {
    db.events.push(row);
    if (db.events.length > TABLE_CAP) db.events.splice(0, db.events.length - TABLE_CAP);
  });
  return row;
}

// ----------------------------------------------------------------------------
                                                                         
  
                                                                             
                                                                           
                                                                             
                                                                                
                                                                               
                                                                             
                                                                                 
//                                                    
// ----------------------------------------------------------------------------

export type { SubmissionAttestation, AttestationItem };

   
                                                                                
                                                                               
                                                                                 
                                                                                
                                                                                
                                                                              
                                                                                
                                                                                
   
function stableStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  const walk = (v: unknown): string => {
    if (v === null) return 'null';
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v as number) ? JSON.stringify(v) : 'null';
    if (t === 'boolean' || t === 'string') return JSON.stringify(v);
    if (t === 'bigint') return JSON.stringify((v as bigint).toString());
    if (t !== 'object') return 'null';                                         
    const obj = v as object;
    if (seen.has(obj)) throw new Error('stableStringify: cyclic value');
    seen.add(obj);
    let out: string;
    if (Array.isArray(obj)) {
      out = `[${obj.map((x) => walk(x)).join(',')}]`;
    } else {
      const keys = Object.keys(obj as Record<string, unknown>).sort();
      const parts: string[] = [];
      for (const k of keys) {
        const val = (obj as Record<string, unknown>)[k];
        if (typeof val === 'undefined' || typeof val === 'function' || typeof val === 'symbol') continue;
        parts.push(`${JSON.stringify(k)}:${walk(val)}`);
      }
      out = `{${parts.join(',')}}`;
    }
    seen.delete(obj);
    return out;
  };
  return walk(value);
}

   
                                                                                  
                                                                            
                                                                                  
                                                                                 
                                       
                                                                 
                                                                                   
                       
                                                            
                                                                               
                                                                                 
                                                                               
                                                                                 
                                                                                  
                                                                                  
                                                                               
                                                
   
export async function elxrComputeEnvelopeHash(env: {
  platform: string;
  method: string;
  target: string;
  payload: unknown;
  proofPaths?: string[];
}): Promise<string> {
  const platform = String(env?.platform ?? '');
  const method = String(env?.method ?? '').toUpperCase();
  const target = String(env?.target ?? '');
  const payloadCanon = stableStringify(env?.payload);
  const paths = Array.from(
    new Set((env?.proofPaths || []).map((p) => String(p ?? '').trim()).filter((p) => p)),
  ).sort();

  const h = crypto.createHash('sha256');
  h.update('elxr-env-v1\n');
  h.update('platform:'); h.update(platform); h.update('\n');
  h.update('method:'); h.update(method); h.update('\n');
  h.update('target:'); h.update(target); h.update('\n');
  h.update('payload:'); h.update(payloadCanon); h.update('\n');
  h.update('proofs:\n');
  for (const p of paths) {
    let buf: Buffer;
    try {
      buf = await fsp.readFile(p);
    } catch (e) {
                                                                                 
                                                                                  
                                                                            
      throw new Error(`elxrComputeEnvelopeHash: declared proof file is missing or unreadable: ${p} (${e instanceof Error ? e.message : String(e)})`);
    }
    const fileHash = crypto.createHash('sha256').update(buf).digest('hex');
    h.update(p); h.update('\n');
    h.update(fileHash); h.update('\n');
  }
  return h.digest('hex');
}

                                                                            
                                                                         
                                             
export interface ElxrOutboundEnvelope {
  platform: string;
  method: string;
  target: string;
  payload: unknown;
  proofPaths: string[];
}

                                                                                 
                                                                              
function arrayifyStrings(v: unknown): string[] {
  if (typeof v === 'string') {
    const s = v.trim();
    return s ? [s] : [];
  }
  if (Array.isArray(v)) {
    return v.map((x) => (x == null ? '' : String(x).trim())).filter((x) => x);
  }
  return [];
}

   
                                                                                
                                                                                
                                                                            
                                                                    
                                                                                 
                                                                          
                                                                             
                                                             
  
                                                                                
                                                                          
                            
  
                                                                             
                                                                         
                                                          
                                                                               
                                                                               
                                                                                
                                               
                                                                           
                                             
                                                                          
                                                
                                                                        
                                                  
                                                                               
                                                                         
                                                                                
                                                                
                                                            
                                                                
   
export function elxrOutboundEnvelope(
  toolName: string,
  input: Record<string, unknown>,
): ElxrOutboundEnvelope | null {
  const tool = String(toolName ?? '');
  const inp: Record<string, unknown> = input && typeof input === 'object' ? input : {};
  const str = (v: unknown): string => (v == null ? '' : String(v));
  const orNull = (v: unknown): unknown => (v === undefined ? null : v);

  if (tool === 'elxr_platform') {
    const action = str(inp.action).trim().toLowerCase();
    const platform = str(inp.platform);
    if (action === 'submit') {
      return {
        platform,
        method: 'POST',
        target: `elxr_platform:submit:${platform}`,
        payload: {
          title: inp.title ?? null,
          severity: inp.severity ?? null,
          team_handle: inp.team_handle ?? null,
          asset: inp.asset ?? null,
          body: inp.vulnerability_information ?? inp.body_md ?? inp.body ?? null,
        },
        proofPaths: arrayifyStrings(inp.proof_paths ?? inp.proofPaths),
      };
    }
    if (action === 'request') {
      const method = str(inp.method || 'GET').toUpperCase();
      const path = str(inp.path || inp.url);
      return {
        platform,
        method,
        target: `elxr_platform:request:${platform}:${path}`,
        payload: orNull(inp.body),
        proofPaths: [],
      };
    }
                                                                                  
    return null;
  }

  if (tool === 'elxr_email') {
    const action = str(inp.action).trim().toLowerCase();
    if (action === 'send') {
      const recipients = [
        ...arrayifyStrings(inp.to),
        ...arrayifyStrings(inp.cc),
        ...arrayifyStrings(inp.bcc),
      ];
      return {
        platform: 'email',
        method: 'SEND',
        target: `email:${recipients.join(',')}`,
        payload: {
          subject: inp.subject ?? null,
          body: inp.body ?? null,
          html: inp.html ?? null,
        },
        proofPaths: arrayifyStrings(
          inp.proof_paths ?? inp.proofPaths ?? inp.attachments ?? inp.attachment_paths,
        ),
      };
    }
    return null;
  }

  if (
    tool === 'http_request' ||
    tool === 'request_replay' ||
    tool === 'request_compare' ||
    tool === 'request_capture'
  ) {
    const method = str(inp.method || 'GET').toUpperCase();
    const targetUrl = str(inp.url || inp.target);
    return {
      platform: 'raw',
      method,
      target: `raw:${tool}:${targetUrl}`,
      payload: orNull(inp.body ?? inp.data),
      proofPaths: [],
    };
  }

  return null;
}

   
                                                                   
                                                                               
                                                                                 
                                                                                  
                                                                                  
                                                                           
                                                                   
                                                           
   
export async function elxrComputeArtifactHash(reportBody: string, proofPaths: string[] = []): Promise<string> {
  return elxrComputeEnvelopeHash({
    platform: '',
    method: '',
    target: '',
    payload: { body: String(reportBody ?? '').replace(/\r\n?/g, '\n').trim() },
    proofPaths,
  });
}

// ----------------------------------------------------------------------------
//                                                                           
// ----------------------------------------------------------------------------

   
                                                                                 
                                                                           
                                                                                  
                                                                                  
                                                                           
                                                                                   
  
                                                                
                                                                                 
                                                                                 
                                                                                   
                                                                                  
                                                                                   
                                                                                
                                                                             
                                                                            
                                                                                 
                                                                               
                                                                                  
                                                                                  
                                                                        
                                                                                 
                                                                                   
                                                                                  
                                                                        
                                                                                
                                                       
   
export const ELXR_NA_ALLOWLIST: Set<string> = new Set(['9', '14', '16', '24']);

   
                                                                               
                                                                                 
                                                                                  
                                                                                 
                                                                          
                                                                                  
                                                                            
   
export function elxrSignAttestation(att: Omit<SubmissionAttestation, 'sig'>, secret: Buffer | string): string {
  const core = {
    findingId: String(att.findingId ?? ''),
    artifactHash: String(att.artifactHash ?? ''),
    verifierRunId: String(att.verifierRunId ?? ''),
    verifierModel: String(att.verifierModel ?? ''),
    attestedAt: Number.isFinite(Number(att.attestedAt)) ? Number(att.attestedAt) : 0,
    items: (Array.isArray(att.items) ? att.items : []).map((it) => ({
      id: String(it?.id ?? ''),
      verdict: it?.verdict === 'pass' ? 'pass' : it?.verdict === 'na' ? 'na' : 'fail',
      evidenceRefs: Array.isArray(it?.evidenceRefs) ? it.evidenceRefs.map((x) => String(x ?? '')) : [],
      ...(it?.note != null ? { note: String(it.note) } : {}),
    })),
    overall: att.overall === 'pass' ? 'pass' : 'fail',
  };
  return crypto.createHmac('sha256', secret).update(stableStringify(core)).digest('hex');
}

   
                                                                                 
                                                                              
                                                                                  
                                                                              
                                                                                  
                                                                                
   
export async function elxrSaveAttestation(
  ctx: ElxrCtx,
  findingId: string,
  attestation: Omit<SubmissionAttestation, 'sig'>,
  secret: Buffer | string,
): Promise<SubmissionAttestation | null> {
  const fid = String(findingId ?? '').trim();
  if (!fid) return null;
                                                                               
                                                                              
  const core = { ...attestation, findingId: fid };
  const sig = elxrSignAttestation(core, secret);
  const clean = sanitizeAttestation({ ...core, sig });
  if (!clean) return null;
  await elxrWithDb(ctx, (db) => {
    const map = db.submission_attestations || (db.submission_attestations = {});
    map[fid] = clean;
  });
  return clean;
}

                                                                                     
export async function elxrGetAttestation(ctx: ElxrCtx, findingId: string): Promise<SubmissionAttestation | undefined> {
  const fid = String(findingId ?? '').trim();
  if (!fid) return undefined;
  const db = await loadDb(ctx);
  return db.submission_attestations?.[fid];
}

   
                                                                            
                                                                             
                                                                              
                                                                           
   
export async function elxrInvalidateAttestation(ctx: ElxrCtx, findingId: string, reason: string): Promise<boolean> {
  const fid = String(findingId ?? '').trim();
  if (!fid) return false;
  let removed = false;
  await elxrWithDb(ctx, (db) => {
    if (db.submission_attestations && db.submission_attestations[fid]) {
      delete db.submission_attestations[fid];
      removed = true;
      if (Object.keys(db.submission_attestations).length === 0) delete db.submission_attestations;
    }
  });
  if (removed) {
                                                                       
    try {
      await elxrAppendEvent(ctx, { kind: 'attestation_invalidated', finding_id: fid, reason: String(reason ?? '').slice(0, 500) });
    } catch {                            }
  }
  return removed;
}

                                                                                  
                                                                  
function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(String(a), 'utf8');
    const bb = Buffer.from(String(b), 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

   
                                                                               
                                                            
                                               
                                                                               
                            
                                                                                 
                                     
                                                                               
                                                                             
                                                                              
                                           
                                    
                                                                           
   
export async function elxrAttestationValid(
  ctx: ElxrCtx,
  findingId: string,
  currentEnvelopeHash: string,
  requiredJudgeIds: string[],
  secret: Buffer | string,
): Promise<{ valid: boolean; reason?: string }> {
  try {
    const fid = String(findingId ?? '').trim();
    if (!fid) return { valid: false, reason: 'no findingId supplied' };

    let att: SubmissionAttestation | undefined;
    try {
      att = await elxrGetAttestation(ctx, fid);
    } catch (e) {
      return { valid: false, reason: `attestation read failed: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (!att) return { valid: false, reason: `no verifier attestation on record for finding ${fid}` };

                                                                                
                                                                                
                                                                                 
    if (!att.sig) return { valid: false, reason: 'attestation has no signature' };
    const expectedSig = elxrSignAttestation(att, secret);
    if (!timingSafeHexEqual(att.sig, expectedSig)) {
      return { valid: false, reason: 'attestation signature does not verify (forged or tampered)' };
    }

                                  
    if (att.overall !== 'pass') return { valid: false, reason: `attestation overall verdict is '${att.overall}', not 'pass'` };

                                        
    if (!att.verifierRunId) return { valid: false, reason: 'attestation has no verifierRunId (no separate verifier run)' };

    const items = Array.isArray(att.items) ? att.items : [];
    if (items.length === 0) return { valid: false, reason: 'attestation has no checklist items' };

                                                                       
    const failed = items.filter((it) => it.verdict === 'fail');
    if (failed.length) {
      return { valid: false, reason: `${failed.length} checklist item(s) verdict=fail: ${failed.map((f) => f.id || '?').slice(0, 8).join(', ')}` };
    }

                                                                           
                                                                     
    const byId = new Map<string, AttestationItem>();
    for (const it of items) {
                                                                             
      byId.set(String(it.id ?? ''), it);
    }
    const required = Array.from(new Set((requiredJudgeIds || []).map((x) => String(x ?? '').trim()).filter((x) => x)));
    for (const id of required) {
      const it = byId.get(id);
      if (!it) return { valid: false, reason: `required checklist item '${id}' is missing from the attestation` };
      if (it.verdict === 'pass') continue;
      if (it.verdict === 'na') {
        if (!ELXR_NA_ALLOWLIST.has(id)) {
          return { valid: false, reason: `checklist item '${id}' is 'na' but is not on the NA allowlist (must be 'pass')` };
        }
        if (!Array.isArray(it.evidenceRefs) || it.evidenceRefs.length === 0) {
          return { valid: false, reason: `checklist item '${id}' is an allowlisted 'na' but carries no evidenceRefs (the verifier must show why it is inapplicable)` };
        }
        continue;
      }
                                                                                  
      return { valid: false, reason: `checklist item '${id}' has verdict '${it.verdict}', not 'pass'` };
    }

                                                                                  
    const cur = String(currentEnvelopeHash ?? '').trim();
    if (!cur) return { valid: false, reason: 'no current envelope hash supplied to validate against' };
    if (att.artifactHash !== cur) {
      return { valid: false, reason: 'attestation is STALE: envelope hash does not match the current outbound submission (re-verify required)' };
    }

    return { valid: true };
  } catch (e) {
                                                                            
    return { valid: false, reason: `attestation validity check failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}
