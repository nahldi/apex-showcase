                                                                           
                                                                              
  
                                                                              
                                                                     
  
         
                                                                                  
                                                                                  
                                                                
                                                                                 
                                          
                                                                                  
                                                                          
                                                                               
                                                  
  
                                                  
                                                                                 
                                                                          
                                                                              
                                     
                                                                              
                                       
                                                                              
                                                              
                                                                

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

// ----------------------------------------------------------------------------
//                    
// ----------------------------------------------------------------------------

export interface AgentKitCtx {
                                                                    
  userDataDir?: string;
}

                                                                               
function storeDir(ctx: AgentKitCtx): string {
  const base =
    ctx.userDataDir && String(ctx.userDataDir).trim()
      ? path.resolve(String(ctx.userDataDir))
      : path.join(os.tmpdir(), 'apex-agentkit');
  try {
    fs.mkdirSync(base, { recursive: true });
  } catch {
                                                                                
  }
  return base;
}

const LOCKS_FILE = '.apex-locks.json';
const TASKS_FILE = '.apex-shared-tasks.json';

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function nowIso(): string {
                                                                          
  return new Date().toISOString();
}

function rand(n = 8): string {
  return crypto.randomBytes(n).toString('hex');
}

                                                                            
function readJson<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, 'utf-8');
    const j = JSON.parse(raw);
    return (j ?? fallback) as T;
  } catch {
    return fallback;
  }
}

   
                                                                                
                                                                              
                                                                              
                                                                             
   
function writeJsonAtomic(file: string, value: unknown): void {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${rand(4)}.tmp`);
  const data = JSON.stringify(value, null, 2);
  fs.writeFileSync(tmp, data, 'utf-8');
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
                                                                      
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

interface KitResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ----------------------------------------------------------------------------
//                                                  
// ----------------------------------------------------------------------------

interface LockEntry {
  key: string;
  owner: string;
  acquired_at: number;             
  expires_at: number;              
}

type LockStore = Record<string, LockEntry>;

                                                                                   
function collectExpired(store: LockStore, now: number): { live: LockStore; dropped: string[] } {
  const live: LockStore = {};
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(store)) {
    if (v && typeof v.expires_at === 'number' && v.expires_at > now) live[k] = v;
    else dropped.push(k);
  }
  return { live, dropped };
}

function crossSessionLock(input: Record<string, unknown>, ctx: AgentKitCtx): KitResult {
  const action = String(input.action || '').toLowerCase();
  const key = input.key != null ? String(input.key) : '';
  if (!key) return { ok: false, summary: 'refused', data: {}, error: 'key is required' };
  if (action !== 'acquire' && action !== 'release' && action !== 'status') {
    return { ok: false, summary: 'refused', data: {}, error: "action must be 'acquire' | 'release' | 'status'" };
  }

  const owner = input.owner != null && String(input.owner).trim() ? String(input.owner) : `anon-${rand(3)}`;
  const ttlSec = Math.min(86_400, Math.max(1, Number(input.ttl_sec) || 300));
  const file = path.join(storeDir(ctx), LOCKS_FILE);
  const now = nowSec();

                                                                               
                                                                               
                                                                              
                                               
  let store = readJson<LockStore>(file, {});
  const collected = collectExpired(store, now);
  store = collected.live;

  if (action === 'status') {
    const held = store[key];
                                                                      
    if (collected.dropped.length) { try { writeJsonAtomic(file, store); } catch {} }
    if (!held) {
      return { ok: true, summary: `lock '${key}' is free`, data: { key, held: false, collected_expired: collected.dropped } };
    }
    return {
      ok: true,
      summary: `lock '${key}' held by ${held.owner} (expires in ${held.expires_at - now}s)`,
      data: { key, held: true, held_by: held.owner, owner: held.owner, expires_at: held.expires_at, ttl_remaining_sec: held.expires_at - now },
    };
  }

  if (action === 'acquire') {
    const existing = store[key];
    const free = !existing;
    const mine = !!existing && existing.owner === owner;
                                                                             
    if (free || mine) {
      const entry: LockEntry = { key, owner, acquired_at: free ? now : existing!.acquired_at, expires_at: now + ttlSec };
      store[key] = entry;
      try {
        writeJsonAtomic(file, store);
      } catch (e) {
        return { ok: false, summary: 'lock write failed', data: { key }, error: e instanceof Error ? e.message : String(e) };
      }
      return {
        ok: true,
        summary: `acquired lock '${key}' as ${owner} (ttl ${ttlSec}s)${mine ? ' [renewed]' : ''}`,
        data: { ok: true, acquired: true, key, owner, expires_at: entry.expires_at, renewed: mine, collected_expired: collected.dropped },
      };
    }
                                            
    if (collected.dropped.length) { try { writeJsonAtomic(file, store); } catch {} }
    return {
      ok: true,
      summary: `lock '${key}' is held by ${existing!.owner} (expires in ${existing!.expires_at - now}s)`,
      data: { ok: true, acquired: false, key, owner, held_by: existing!.owner, expires_at: existing!.expires_at },
    };
  }

            
  const existing = store[key];
  if (!existing) {
    if (collected.dropped.length) { try { writeJsonAtomic(file, store); } catch {} }
    return { ok: true, summary: `lock '${key}' was not held`, data: { ok: true, released: false, key, reason: 'not held' } };
  }
  if (existing.owner !== owner) {
    return {
      ok: false,
      summary: `refused: lock '${key}' is held by ${existing.owner}, not ${owner}`,
      data: { ok: false, released: false, key, held_by: existing.owner },
      error: 'owner mismatch',
    };
  }
  delete store[key];
  try {
    writeJsonAtomic(file, store);
  } catch (e) {
    return { ok: false, summary: 'lock write failed', data: { key }, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, summary: `released lock '${key}'`, data: { ok: true, released: true, key, owner } };
}

// ----------------------------------------------------------------------------
                                                                               
                                                                              
                                                                            
                                                                            
                                                                            
                                                                               
                                                             
//                                                                         
// ----------------------------------------------------------------------------

const FILE_LEASE_PREFIX = 'file-lease::';

export interface FileLeaseInfo { owner: string; canonicalPath: string; expires_at: number }

                                                                             
                                                                              
                                                         
export function acquireFileLease(ctx: AgentKitCtx, canonicalPath: string, owner: string, ttlSec: number): { acquired: boolean; owner: string; expires_at: number } {
  const file = path.join(storeDir(ctx), LOCKS_FILE);
  const now = nowSec();
  const ttl = Math.min(86_400, Math.max(1, Math.floor(ttlSec) || 300));
  const key = FILE_LEASE_PREFIX + canonicalPath;
  const store = collectExpired(readJson<LockStore>(file, {}), now).live;
  const existing = store[key];
  if (existing && existing.owner !== owner) {
    return { acquired: false, owner: existing.owner, expires_at: existing.expires_at };
  }
  const entry: LockEntry = { key, owner, acquired_at: existing ? existing.acquired_at : now, expires_at: now + ttl };
  store[key] = entry;
  try { writeJsonAtomic(file, store); } catch {                                                            }
  return { acquired: true, owner, expires_at: entry.expires_at };
}

                                                                               
                                                                             
export function allLiveFileLeases(ctx: AgentKitCtx): FileLeaseInfo[] {
  const file = path.join(storeDir(ctx), LOCKS_FILE);
  const store = collectExpired(readJson<LockStore>(file, {}), nowSec()).live;
  const out: FileLeaseInfo[] = [];
  for (const [k, v] of Object.entries(store)) {
    if (!k.startsWith(FILE_LEASE_PREFIX) || !v) continue;
    out.push({ owner: v.owner, canonicalPath: k.slice(FILE_LEASE_PREFIX.length), expires_at: v.expires_at });
  }
  return out;
}

                                                                          
                                                                        
export function releaseFileLeasesForOwner(ctx: AgentKitCtx, owner: string): string[] {
  const file = path.join(storeDir(ctx), LOCKS_FILE);
  const store = collectExpired(readJson<LockStore>(file, {}), nowSec()).live;
  const freed: string[] = [];
  for (const [k, v] of Object.entries(store)) {
    if (k.startsWith(FILE_LEASE_PREFIX) && v && v.owner === owner) { freed.push(k.slice(FILE_LEASE_PREFIX.length)); delete store[k]; }
  }
  if (freed.length) { try { writeJsonAtomic(file, store); } catch {} }
  return freed;
}

// ----------------------------------------------------------------------------
//                                         
// ----------------------------------------------------------------------------

type TaskStatus = 'open' | 'claimed' | 'done';

interface SharedTask {
  id: string;
  title: string;
  note?: string;
  status: TaskStatus;
  owner?: string;
  created: string;
  updated: string;
}

type TaskStore = { tasks: SharedTask[] };

const MAX_TASKS = 500;

function loadTasks(file: string): SharedTask[] {
  const s = readJson<TaskStore>(file, { tasks: [] });
  return Array.isArray(s.tasks) ? s.tasks : [];
}

function crossSessionTask(input: Record<string, unknown>, ctx: AgentKitCtx): KitResult {
  const action = String(input.action || '').toLowerCase();
  const valid = ['add', 'list', 'claim', 'complete', 'drop'];
  if (!valid.includes(action)) {
    return { ok: false, summary: 'refused', data: {}, error: `action must be one of ${valid.join(' | ')}` };
  }
  const file = path.join(storeDir(ctx), TASKS_FILE);
  let tasks = loadTasks(file);

  const persist = (): string | null => {
    try { writeJsonAtomic(file, { tasks } satisfies TaskStore); return null; }
    catch (e) { return e instanceof Error ? e.message : String(e); }
  };
  const owner = input.owner != null && String(input.owner).trim() ? String(input.owner) : undefined;
  const id = input.id != null ? String(input.id) : '';

  if (action === 'list') {
    const filt = input.status != null ? String(input.status).toLowerCase() : '';
    const out = filt ? tasks.filter((t) => t.status === filt) : tasks;
    return { ok: true, summary: `${out.length} task(s)${filt ? ` with status '${filt}'` : ''}`, data: { tasks: out, total: tasks.length } };
  }

  if (action === 'add') {
    const title = input.title != null ? String(input.title).trim() : '';
    if (!title) return { ok: false, summary: 'refused', data: {}, error: 'title is required to add a task' };
    if (tasks.length >= MAX_TASKS) {
      return { ok: false, summary: 'refused', data: { total: tasks.length }, error: `task queue is full (cap ${MAX_TASKS}); complete/drop some first` };
    }
    const t: SharedTask = {
      id: rand(6),
      title: title.slice(0, 500),
      note: input.note != null ? String(input.note).slice(0, 4000) : undefined,
      status: 'open',
      owner,
      created: nowIso(),
      updated: nowIso(),
    };
    tasks.push(t);
    const err = persist();
    if (err) return { ok: false, summary: 'task write failed', data: {}, error: err };
    return { ok: true, summary: `added task ${t.id}: ${t.title}`, data: { task: t, tasks } };
  }

                                           
  if (!id) return { ok: false, summary: 'refused', data: {}, error: `id is required for '${action}'` };
  const idx = tasks.findIndex((t) => t.id === id);
  if (idx === -1) return { ok: false, summary: 'refused', data: { tasks }, error: `no task with id '${id}'` };
  const task = tasks[idx];

  if (action === 'claim') {
    if (task.status !== 'open') {
      return { ok: false, summary: `refused: task ${id} is '${task.status}', not open`, data: { task, tasks }, error: 'not open' };
    }
    task.status = 'claimed';
    task.owner = owner || `anon-${rand(3)}`;
    task.updated = nowIso();
    const err = persist();
    if (err) return { ok: false, summary: 'task write failed', data: {}, error: err };
    return { ok: true, summary: `claimed task ${id} as ${task.owner}`, data: { task, tasks } };
  }

  if (action === 'complete') {
    task.status = 'done';
    if (owner) task.owner = owner;
    task.updated = nowIso();
    const err = persist();
    if (err) return { ok: false, summary: 'task write failed', data: {}, error: err };
    return { ok: true, summary: `completed task ${id}`, data: { task, tasks } };
  }

         
  tasks.splice(idx, 1);
  const err = persist();
  if (err) return { ok: false, summary: 'task write failed', data: {}, error: err };
  return { ok: true, summary: `dropped task ${id}`, data: { dropped: task, tasks } };
}

// ----------------------------------------------------------------------------
//                                                 
// ----------------------------------------------------------------------------

interface WatchEvent {
  ts: string;
  path: string;
  kind: string;                                                 
}

interface Watcher {
  id: string;
  path: string;
  recursive: boolean;
  ignore: string[];
  debounceMs: number;
  watcher: fs.FSWatcher;
  events: WatchEvent[];                    
  pendingTimer: NodeJS.Timeout | null;
  pendingKinds: Set<string>;                                   
  lastChangedRel: string;                                        
  created: string;
  totalSeen: number;                                                
}

const MAX_WATCHERS = 8;
const EVENT_RING_CAP = 200;
const watchers = new Map<string, Watcher>();

function isIgnored(rel: string, ignore: string[]): boolean {
  if (!rel) return false;
                                                                    
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  return parts.some((seg) => ignore.includes(seg));
}

                                                             
function flushWatcher(w: Watcher): void {
  if (w.pendingTimer) { clearTimeout(w.pendingTimer); w.pendingTimer = null; }
  if (w.pendingKinds.size === 0) return;
  const kind = w.pendingKinds.has('rename') && w.pendingKinds.has('change')
    ? 'change+rename'
    : Array.from(w.pendingKinds)[0];
  w.pendingKinds.clear();
  const ev: WatchEvent = { ts: nowIso(), path: w.lastChangedRel || w.path, kind };
  w.events.push(ev);
                                
  if (w.events.length > EVENT_RING_CAP) w.events.splice(0, w.events.length - EVENT_RING_CAP);
}

function startWatch(input: Record<string, unknown>, _ctx: AgentKitCtx): KitResult {
  const target = input.path != null ? path.resolve(String(input.path)) : '';
  if (!target) return { ok: false, summary: 'refused', data: {}, error: 'path is required to start a watcher' };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return { ok: false, summary: 'refused', data: {}, error: `path does not exist: ${target}` };
  }
  if (watchers.size >= MAX_WATCHERS) {
    return { ok: false, summary: 'refused', data: { active: watchers.size }, error: `watcher cap reached (${MAX_WATCHERS}); stop one first` };
  }

  const wantRecursive = input.recursive == null ? true : !!input.recursive;
  const debounceMs = Math.min(10_000, Math.max(0, Number(input.debounce_ms) || 400));
  const ignore = Array.isArray(input.ignore)
    ? (input.ignore as unknown[]).map(String).filter(Boolean)
    : ['node_modules', '.git', 'dist'];
  const id = `w_${rand(4)}`;

  let recursive = wantRecursive && stat.isDirectory();
  let recursiveNote: string | undefined;

  const w: Watcher = {
    id,
    path: target,
    recursive,
    ignore,
    debounceMs,
    watcher: undefined as unknown as fs.FSWatcher,                  
    events: [],
    pendingTimer: null,
    pendingKinds: new Set(),
    lastChangedRel: '',
    created: nowIso(),
    totalSeen: 0,
  };

  const onChange = (eventType: string, filename: string | Buffer | null) => {
    const name = filename == null ? '' : (Buffer.isBuffer(filename) ? filename.toString('utf-8') : String(filename));
    if (name && isIgnored(name, w.ignore)) return;
    w.totalSeen++;
    w.lastChangedRel = name ? path.join(w.path, name) : w.path;
    w.pendingKinds.add(eventType === 'rename' ? 'rename' : 'change');
    if (w.pendingTimer) clearTimeout(w.pendingTimer);
    if (w.debounceMs === 0) { flushWatcher(w); return; }
    w.pendingTimer = setTimeout(() => flushWatcher(w), w.debounceMs);
                                                                         
    if (typeof w.pendingTimer.unref === 'function') w.pendingTimer.unref();
  };

  const makeWatcher = (rec: boolean): fs.FSWatcher => {
    const fw = fs.watch(target, { recursive: rec, persistent: false });
    fw.on('change', onChange);
    fw.on('error', () => {                                                   });
    return fw;
  };

  try {
    w.watcher = makeWatcher(recursive);
  } catch (e) {
                                                                               
                                                    
    if (recursive) {
      try {
        recursive = false;
        w.recursive = false;
        w.watcher = makeWatcher(false);
        recursiveNote = 'recursive watch unsupported on this platform; fell back to non-recursive (top-level changes only)';
      } catch (e2) {
        return { ok: false, summary: 'watch failed', data: {}, error: e2 instanceof Error ? e2.message : String(e2) };
      }
    } else {
      return { ok: false, summary: 'watch failed', data: {}, error: e instanceof Error ? e.message : String(e) };
    }
  }

  watchers.set(id, w);
  return {
    ok: true,
    summary: `watching ${target}${recursive ? ' (recursive)' : ''} as ${id}${recursiveNote ? `: ${recursiveNote}` : ''}`,
    data: { ok: true, watcher_id: id, path: target, recursive, debounce_ms: debounceMs, ignore, active: watchers.size, note: recursiveNote },
  };
}

                                  
function closeWatcher(w: Watcher): void {
  if (w.pendingTimer) { clearTimeout(w.pendingTimer); w.pendingTimer = null; }
  try { w.watcher?.close(); } catch {}
  watchers.delete(w.id);
}

function stopWatch(input: Record<string, unknown>): KitResult {
  const id = input.watcher_id != null ? String(input.watcher_id) : '';
  if (!id) {
                
    const ids = Array.from(watchers.keys());
    for (const w of Array.from(watchers.values())) closeWatcher(w);
    return { ok: true, summary: `stopped ${ids.length} watcher(s)`, data: { ok: true, stopped: ids, active: watchers.size } };
  }
  const w = watchers.get(id);
  if (!w) return { ok: false, summary: 'refused', data: { active: watchers.size }, error: `no watcher with id '${id}'` };
  closeWatcher(w);
  return { ok: true, summary: `stopped watcher ${id}`, data: { ok: true, stopped: [id], active: watchers.size } };
}

function listWatch(): KitResult {
  const list = Array.from(watchers.values()).map((w) => {
                                                          
    const pendingFlush = w.pendingKinds.size > 0 ? 1 : 0;
    return {
      watcher_id: w.id,
      path: w.path,
      recursive: w.recursive,
      debounce_ms: w.debounceMs,
      ignore: w.ignore,
      pending_events: w.events.length + pendingFlush,
      total_changes_seen: w.totalSeen,
      created: w.created,
    };
  });
  return { ok: true, summary: `${list.length} active watcher(s) (cap ${MAX_WATCHERS})`, data: { watchers: list, active: list.length, cap: MAX_WATCHERS } };
}

function watchPath(input: Record<string, unknown>, ctx: AgentKitCtx): KitResult {
  const action = String(input.action || '').toLowerCase();
  if (action === 'start') return startWatch(input, ctx);
  if (action === 'stop') return stopWatch(input);
  if (action === 'list') return listWatch();
  return { ok: false, summary: 'refused', data: {}, error: "action must be 'start' | 'stop' | 'list'" };
}

function watchEventsDrain(input: Record<string, unknown>): KitResult {
  const id = input.watcher_id != null ? String(input.watcher_id) : '';
  const clear = input.clear == null ? true : !!input.clear;

  const drainOne = (w: Watcher) => {
                                                                                
    flushWatcher(w);
    const events = w.events.slice();
    if (clear) w.events = [];
    return { watcher_id: w.id, path: w.path, events, remaining: clear ? 0 : events.length };
  };

  if (id) {
    const w = watchers.get(id);
    if (!w) return { ok: false, summary: 'refused', data: { active: watchers.size }, error: `no watcher with id '${id}'` };
    const r = drainOne(w);
    return { ok: true, summary: `${r.events.length} event(s) from ${id}${clear ? ' (cleared)' : ''}`, data: { ok: true, ...r } };
  }

               
  const all = Array.from(watchers.values()).map(drainOne);
  const total = all.reduce((n, r) => n + r.events.length, 0);
  return { ok: true, summary: `${total} event(s) across ${all.length} watcher(s)${clear ? ' (cleared)' : ''}`, data: { ok: true, watchers: all, total } };
}

function watchEvents(input: Record<string, unknown>): KitResult {
  return watchEventsDrain(input);
}

                                                                         
export function stopAllWatchers(): void {
  for (const w of Array.from(watchers.values())) {
    if (w.pendingTimer) { try { clearTimeout(w.pendingTimer); } catch {} w.pendingTimer = null; }
    try { w.watcher?.close(); } catch {}
  }
  watchers.clear();
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export const AGENTKIT_TOOL_DEFS = [
  {
    name: 'cross_session_lock',
    description:
      "Coordinate work across concurrent Apex sessions/agents with a file-backed advisory lock (mutex). Use it so two sessions don't edit the same resource at once: acquire a lock on a key before touching a shared file/area, release it when done. acquire succeeds if the key is free, you already own it (renews the ttl), or the prior holder's ttl expired. Expired locks are auto-collected. Backed by <userData>/.apex-locks.json with atomic writes.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['acquire', 'release', 'status'], description: 'acquire = take/renew the lock; release = free it (owner must match); status = who holds it + ttl left.' },
        key: { type: 'string', description: 'The resource id to lock (e.g. a file path or logical area name).' },
        owner: { type: 'string', description: 'Your session/agent id. Required to release a lock you took; defaults to a random anon id on acquire.' },
        ttl_sec: { type: 'number', description: 'Lock lifetime in seconds (default 300, max 86400). After this the lock auto-expires so a crashed holder never deadlocks the key.' },
      },
      required: ['action', 'key'],
    },
  },
  {
    name: 'cross_session_task',
    description:
      'A shared task/work queue visible to all Apex sessions/agents, so one session can hand work to another (or a fan-out of agents can pull from one backlog). add a task, list the queue (optionally filtered by status), claim an open task (sets it to claimed + your owner), complete it, or drop it. Backed by <userData>/.apex-shared-tasks.json with atomic writes.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'list', 'claim', 'complete', 'drop'], description: 'add/list/claim/complete/drop a shared task.' },
        id: { type: 'string', description: 'Task id (required for claim/complete/drop).' },
        title: { type: 'string', description: 'Short task title (required for add).' },
        note: { type: 'string', description: 'Optional longer detail for add.' },
        owner: { type: 'string', description: 'Your session/agent id (recorded on claim/complete; optional on add).' },
        status: { type: 'string', enum: ['open', 'claimed', 'done'], description: "Optional filter for action='list'." },
      },
      required: ['action'],
    },
  },
  {
    name: 'watch_path',
    description:
      "Start a file-change event trigger on a path (the event-bus, beyond time schedules). On a debounced change it records an event you later drain with watch_events. Use it to react to edits: start a watcher, kick off a build/another tool, then poll watch_events between turns. action='start' returns a watcher_id; 'stop' closes one (or all if no id); 'list' shows active watchers + pending event counts. Bursts of saves collapse into one event (debounce). Recursive by default for directories (falls back to non-recursive + a note if the platform can't do recursive). Watchers are capped and all torn down on app quit.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'stop', 'list'], description: 'start a watcher / stop one (or all) / list active watchers.' },
        path: { type: 'string', description: 'Absolute path (file or dir) to watch. Required for start.' },
        recursive: { type: 'boolean', description: 'Watch subdirectories too (default true; only meaningful for a directory).' },
        debounce_ms: { type: 'number', description: 'Collapse a burst of changes within this window into one event (default 400, max 10000).' },
        ignore: { type: 'array', items: { type: 'string' }, description: "Path segments to ignore (default ['node_modules','.git','dist'])." },
        watcher_id: { type: 'string', description: "For action='stop': which watcher to close. Omit to stop all." },
      },
      required: ['action'],
    },
  },
  {
    name: 'watch_events',
    description:
      'Drain the change events a watcher (from watch_path) has recorded. Returns the events [{ts, path, kind}] and how many remain. By default it clears them after returning (set clear=false to peek without draining). Omit watcher_id to drain every watcher at once. This is how the agent picks up file changes that happened since the last turn.',
    input_schema: {
      type: 'object',
      properties: {
        watcher_id: { type: 'string', description: 'Which watcher to drain. Omit to drain all watchers.' },
        clear: { type: 'boolean', description: 'Clear the events after returning them (default true). false = peek without draining.' },
      },
      required: [],
    },
  },
] as const;

export const AGENTKIT_TOOL_NAMES: Set<string> = new Set(AGENTKIT_TOOL_DEFS.map((t) => t.name as string));

                                                                                   
export async function runAgentKitTool(
  name: string,
  input: Record<string, unknown>,
  ctx: AgentKitCtx,
): Promise<string> {
  let result: KitResult;
  try {
    if (name === 'cross_session_lock') result = crossSessionLock(input, ctx);
    else if (name === 'cross_session_task') result = crossSessionTask(input, ctx);
    else if (name === 'watch_path') result = watchPath(input, ctx);
    else if (name === 'watch_events') result = watchEvents(input);
    else return JSON.stringify({ ok: false, error: `unknown agentKit tool ${name}` });
  } catch (e) {
    result = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
