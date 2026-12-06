                                                                                  
                                                                  
                                                         
  
                                         
                                                  
  
                             
                                                                          
                                                                             
                                                                           
                                                                              
                                                      
                                                                            
                                                                          
                                          
                                                                              
                                                   
                                                                        
                                                                            
                                              

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { writeAllSync } from './durableFs.js';

// ---------------------------------------------------------------------------
//      
// ---------------------------------------------------------------------------

export interface ContinuityTodo {
  content: string;
  status: string;
}

export interface ContinuityWorker {
  id: string;
  jobId?: string;
  title: string;
  status: string;
  provider?: string;
  model?: string;
  effort?: string;
  startedAt?: number;
  lastActivityAt?: number;
}

                                                                         
export interface ContinuityDigest {
  sessionId: string;
                                                            
  title: string;
                                                                            
  updatedAt: number;
                                                                 
  goal: string;
                                                                             
  status: string;
                                                                  
  filesTouched: string[];
                                                             
  decisions: string[];
                                                                        
  lastActions: string[];
                                                                 
  messageCount: number;
                                                                                
  todos: ContinuityTodo[];
                                                                     
  workers: ContinuityWorker[];
                                                                              
  provider?: string;
                                                   
  model?: string;
                                                                     
  effort?: string;
}

   
                                                                  
                                                                            
   
export type ContinuityDigestUpdate = Partial<
  Omit<ContinuityDigest, 'sessionId' | 'updatedAt'>
> & { provider?: string; model?: string; effort?: string };

export interface ContinuityDigestStoreOptions {
                                                                                     
  debounceMs?: number;
                                                                        
  heartbeatMs?: number;
                                                    
  now?: () => number;
                                                                                    
  onError?: (err: unknown, context: string) => void;
                                                                               
  onSemanticUpdate?: (
    sessionId: string,
    previous: ContinuityDigest,
    next: ContinuityDigest,
  ) => void | Promise<void>;
}

// ---------------------------------------------------------------------------
//                                                                        
// ---------------------------------------------------------------------------

const DIGEST_SUFFIX = '.digest.json';

                            
export function continuityDir(userDataDir: string): string {
  return path.join(userDataDir, 'continuity');
}

function digestPath(userDataDir: string, sessionId: string): string {
                                                                             
                                         
  const safe = String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(continuityDir(userDataDir), safe + DIGEST_SUFFIX);
}

function emptyDigest(sessionId: string, now: number): ContinuityDigest {
  return {
    sessionId,
    title: '',
    updatedAt: now,
    goal: '',
    status: '',
    filesTouched: [],
    decisions: [],
    lastActions: [],
    messageCount: 0,
    todos: [],
    workers: [],
  };
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function asTodos(v: unknown): ContinuityTodo[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.content !== 'string' || !row.content.trim()) return [];
    return [{ content: row.content, status: typeof row.status === 'string' ? row.status : 'pending' }];
  });
}

function asWorkers(v: unknown): ContinuityWorker[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !row.id || typeof row.title !== 'string') return [];
    return [{
      id: row.id,
      ...(typeof row.jobId === 'string' ? { jobId: row.jobId } : {}),
      title: row.title,
      status: typeof row.status === 'string' ? row.status : 'running',
      ...(typeof row.provider === 'string' ? { provider: row.provider } : {}),
      ...(typeof row.model === 'string' ? { model: row.model } : {}),
      ...(typeof row.effort === 'string' ? { effort: row.effort } : {}),
      ...(typeof row.startedAt === 'number' ? { startedAt: row.startedAt } : {}),
      ...(typeof row.lastActivityAt === 'number' ? { lastActivityAt: row.lastActivityAt } : {}),
    }];
  });
}

                                                                                
function parseDigest(raw: string): ContinuityDigest | null {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    if (!j || typeof j !== 'object') return null;
    if (typeof j.sessionId !== 'string' || !j.sessionId) return null;
    return {
      sessionId: j.sessionId,
      title: typeof j.title === 'string' ? j.title : '',
      updatedAt: typeof j.updatedAt === 'number' ? j.updatedAt : 0,
      goal: typeof j.goal === 'string' ? j.goal : '',
      status: typeof j.status === 'string' ? j.status : '',
      filesTouched: asStringArray(j.filesTouched),
      decisions: asStringArray(j.decisions),
      lastActions: asStringArray(j.lastActions),
      messageCount: typeof j.messageCount === 'number' ? j.messageCount : 0,
      todos: asTodos(j.todos),
      workers: asWorkers(j.workers),
      provider: typeof j.provider === 'string' ? j.provider : undefined,
      model: typeof j.model === 'string' ? j.model : undefined,
      effort: typeof j.effort === 'string' ? j.effort : undefined,
    };
  } catch {
    return null;
  }
}

   
                                                                           
                                                                              
   
function atomicWriteDigest(userDataDir: string, digest: ContinuityDigest): void {
  const dir = continuityDir(userDataDir);
  fs.mkdirSync(dir, { recursive: true });
  const target = digestPath(userDataDir, digest.sessionId);
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      writeAllSync(fd, JSON.stringify(digest, null, 2) + '\n', 0);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, target);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {                   }
    throw err;
  }
}

                                                                        
export function readDigest(
  userDataDir: string,
  sessionId: string,
): ContinuityDigest | null {
  try {
    const raw = fs.readFileSync(digestPath(userDataDir, sessionId), 'utf8');
    return parseDigest(raw);
  } catch {
    return null;
  }
}

                                                                      
export function listDigests(userDataDir: string): ContinuityDigest[] {
  const dir = continuityDir(userDataDir);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: ContinuityDigest[] = [];
  for (const name of names) {
    if (!name.endsWith(DIGEST_SUFFIX)) continue;
    try {
      const parsed = parseDigest(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (parsed) out.push(parsed);
    } catch {                       }
  }
  return out;
}

   
                                                                              
                                                                              
                                                 
   
export function readLastSession(userDataDir: string): ContinuityDigest | null {
  let best: ContinuityDigest | null = null;
  for (const d of listDigests(userDataDir)) {
    if (!best || d.updatedAt > best.updatedAt) best = d;
  }
  return best;
}


const CONTINUITY_POSTLUDE_MAX_CHARS = 8_000;
const CONTINUITY_POSTLUDE_ITEM_MAX_CHARS = 320;

function continuityPostludeLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, CONTINUITY_POSTLUDE_ITEM_MAX_CHARS);
}

                                                                           
                                                                               
                                                      
export function formatContinuityDigestPostlude(digest: ContinuityDigest | null | undefined): string {
  if (!digest) return '';
  const updated = Number.isFinite(digest.updatedAt) && digest.updatedAt > 0
    ? new Date(digest.updatedAt).toISOString()
    : 'unknown';
  const lines: string[] = [
    '<continuity_digest source=apex-continuity-digest updated_at=' + updated + '>',
    'session: ' + continuityPostludeLine(digest.sessionId),
    'title: ' + continuityPostludeLine(digest.title),
    'goal: ' + continuityPostludeLine(digest.goal),
    'status: ' + continuityPostludeLine(digest.status),
    'provider: ' + continuityPostludeLine(digest.provider || ''),
    'model: ' + continuityPostludeLine(digest.model || ''),
    'effort: ' + continuityPostludeLine(digest.effort || ''),
    'message_count: ' + Math.max(0, Math.floor(Number(digest.messageCount) || 0)),
    'todos:',
    ...digest.todos.slice(0, 50).map((todo) =>
      '- [' + continuityPostludeLine(todo.status || 'pending') + '] ' + continuityPostludeLine(todo.content)),
    'workers:',
    ...digest.workers.slice(0, 20).map((worker) =>
      '- ' + continuityPostludeLine(worker.id) + ' [' + continuityPostludeLine(worker.status) + '] '
        + continuityPostludeLine(worker.title) + ' ' + continuityPostludeLine(worker.provider || '')
        + '/' + continuityPostludeLine(worker.model || '')),
    'decisions:',
    ...digest.decisions.slice(0, 20).map((item) => '- ' + continuityPostludeLine(item)),
    'files_touched:',
    ...digest.filesTouched.slice(0, 30).map((item) => '- ' + continuityPostludeLine(item)),
    'recent_actions:',
    ...digest.lastActions.slice(-20).map((item) => '- ' + continuityPostludeLine(item)),
    '</continuity_digest>',
  ];
  const text = lines.join('\n');
  if (text.length <= CONTINUITY_POSTLUDE_MAX_CHARS) return text;
  const closing = '\n[continuity digest truncated]\n</continuity_digest>';
  return text.slice(0, CONTINUITY_POSTLUDE_MAX_CHARS - closing.length) + closing;
}
   
                                                                               
                                                                    
                                                                             
   
export function pruneDigests(userDataDir: string, keep = 200): number {
  const all = listDigests(userDataDir).sort((a, b) => b.updatedAt - a.updatedAt);
  let removed = 0;
  for (const d of all.slice(Math.max(0, keep))) {
    try {
      fs.unlinkSync(digestPath(userDataDir, d.sessionId));
      removed++;
    } catch {                   }
  }
  return removed;
}

// ---------------------------------------------------------------------------
//                                            
// ---------------------------------------------------------------------------

interface PendingEntry {
                                                                   
  merged: ContinuityDigest;
                                                                 
  timer: ReturnType<typeof setTimeout> | null;
                                                                              
  lastWriteAt: number;
}

   
                                                                        
                                                                             
                                                  
   
export class ContinuityDigestStore {
  private readonly userDataDir: string;
  private readonly debounceMs: number;
  private readonly heartbeatMs: number;
  private readonly now: () => number;
  private readonly onError: (err: unknown, context: string) => void;
  private readonly onSemanticUpdate?: NonNullable<ContinuityDigestStoreOptions['onSemanticUpdate']>;
  private readonly pending = new Map<string, PendingEntry>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  constructor(userDataDir: string, opts: ContinuityDigestStoreOptions = {}) {
    if (!userDataDir) throw new Error('ContinuityDigestStore: userDataDir is required');
    this.userDataDir = userDataDir;
    this.debounceMs = Math.max(0, opts.debounceMs ?? 5_000);
    this.heartbeatMs = Math.max(1_000, opts.heartbeatMs ?? 30_000);
    this.now = opts.now ?? Date.now;
    this.onError =
      opts.onError ??
      ((err, context) => {
        try { console.error(`[continuityDigest] ${context}:`, err); } catch {            }
      });
    this.onSemanticUpdate = opts.onSemanticUpdate;
  }

                                                                      
  get dir(): string {
    return continuityDir(this.userDataDir);
  }

     
                                                                               
                                                                            
                                                                              
                                                             
     
  update(sessionId: string, partial: ContinuityDigestUpdate): void {
    if (!sessionId) return;
    const now = this.now();
    let entry = this.pending.get(sessionId);
    if (!entry) {
                                                                                
      const base = readDigest(this.userDataDir, sessionId) ?? emptyDigest(sessionId, now);
      entry = { merged: base, timer: null, lastWriteAt: 0 };
      this.pending.set(sessionId, entry);
    }
    const previous = entry.merged;
    entry.merged = this.mergeDigest(previous, partial, now);
    if (this.onSemanticUpdate) {
      Promise.resolve(this.onSemanticUpdate(sessionId, previous, entry.merged)).catch((err) => {
        this.onError(err, `semantic update for ${sessionId}`);
      });
    }
    this.scheduleWrite(sessionId, entry);
  }

                                                                                
  flushNow(sessionId: string): void {
    const entry = this.pending.get(sessionId);
    if (!entry) return;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    this.writeEntry(sessionId, entry);
  }

                                                                                      
  removeSession(sessionId: string): void {
    const entry = this.pending.get(sessionId);
    if (entry?.timer) clearTimeout(entry.timer);
    this.pending.delete(sessionId);
    try { fs.rmSync(digestPath(this.userDataDir, sessionId), { force: true }); } catch {}
  }

                                                             
  flushAll(): void {
    for (const sessionId of [...this.pending.keys()]) this.flushNow(sessionId);
  }

     
                                                                            
                                                                             
                                                             
     
  startHeartbeat(): void {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      try { this.flushAll(); } catch (err) { this.onError(err, 'heartbeat flush'); }
    }, this.heartbeatMs);
                                                           
    this.heartbeat.unref?.();
  }

                                                                                   
  stopHeartbeat(): void {
    if (!this.heartbeat) return;
    clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

                                                                                
  readDigest(sessionId: string): ContinuityDigest | null {
    const entry = this.pending.get(sessionId);
    if (entry) return { ...entry.merged };
    return readDigest(this.userDataDir, sessionId);
  }

                                                                  
  readLastSession(): ContinuityDigest | null {
    return readLastSession(this.userDataDir);
  }

                                                           
  prune(keep = 200): number {
    return pruneDigests(this.userDataDir, keep);
  }

                                                                              

  private mergeDigest(
    base: ContinuityDigest,
    partial: ContinuityDigestUpdate,
    now: number,
  ): ContinuityDigest {
    return {
      sessionId: base.sessionId,
      title: partial.title ?? base.title,
      updatedAt: now,
      goal: partial.goal ?? base.goal,
      status: partial.status ?? base.status,
      filesTouched: partial.filesTouched !== undefined
        ? asStringArray(partial.filesTouched)
        : base.filesTouched,
      decisions: partial.decisions !== undefined
        ? asStringArray(partial.decisions)
        : base.decisions,
      lastActions: partial.lastActions !== undefined
        ? asStringArray(partial.lastActions)
        : base.lastActions,
      messageCount: partial.messageCount ?? base.messageCount,
      todos: partial.todos !== undefined ? asTodos(partial.todos) : base.todos,
      workers: partial.workers !== undefined ? asWorkers(partial.workers) : base.workers,
      provider: partial.provider ?? base.provider,
      model: partial.model ?? base.model,
      effort: partial.effort ?? base.effort,
    };
  }

  private scheduleWrite(sessionId: string, entry: PendingEntry): void {
    if (entry.timer) return;                                                       
                                                                               
                                                                            
    entry.timer = setTimeout(() => {
      entry.timer = null;
      this.writeEntry(sessionId, entry);
    }, this.debounceMs);
    entry.timer.unref?.();
  }

  private writeEntry(sessionId: string, entry: PendingEntry): void {
    try {
      atomicWriteDigest(this.userDataDir, entry.merged);
      entry.lastWriteAt = this.now();
                                                                           
                                                                          
      if (!entry.timer) this.pending.delete(sessionId);
    } catch (err) {
      this.onError(err, `write digest for ${sessionId}`);
                                                          
    }
  }
}
