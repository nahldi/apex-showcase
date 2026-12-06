                                                                                
                                                                                
                                                                                     
  
                                                                             
                                                                                 
                               
  
                                                                                
                                                                                
                                                                     

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Worker } from 'node:worker_threads';

export interface AppErrorEntry {
  ts: number;
  kind: string;
  severity?: 'info' | 'warn' | 'error' | 'critical';
  sessionId?: string;
  provider?: string;
  tool?: string;
  message: string;
  detail?: string;
}

const FILE_NAME = 'error-log.jsonl';
const MESSAGE_CAP = 2000;
const DETAIL_CAP = 8000;
export const APP_ERROR_MAX_ENTRIES = 1000;
const MAX_ENTRIES = APP_ERROR_MAX_ENTRIES;
const MAX_BYTES = 1024 * 1024;        
const TRIM_TO = 500;

                                                                              
                                                                            
let errorLogDir = path.join(os.tmpdir(), 'apex-error-log');

export function setErrorLogDir(d: string): void {
  if (typeof d === 'string' && d.trim()) errorLogDir = d;
}

function filePath(dir?: string): string {
  return path.join(dir || errorLogDir, FILE_NAME);
}

function truncate(s: string, cap: number): string {
  if (typeof s !== 'string') s = String(s);
  return s.length > cap ? s.slice(0, cap) + '…[truncated]' : s;
}

export const PROJECTION_MAX_BYTES = 1024 * 1024;

function projectionWorkerMain(): void {
  const fs = require('node:fs');
  const path = require('node:path');
  const { parentPort, workerData } = require('node:worker_threads');
  const dir = String(workerData.dir);
  const maxBytes = Number(workerData.maxBytes);
  const source = path.join(dir, 'error-log.jsonl');
  const target = path.join(dir, 'APEX-ISSUES.md');
  const line = (value: unknown, cap = 500) => String(value ?? '')
    .slice(0, cap)
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\\`]/g, (char: string) => '\\' + char)
    .trim();
  try {
    fs.mkdirSync(dir, { recursive: true });
    let text = '';
    if (fs.existsSync(source)) {
      const stat = fs.statSync(source);
      const size = Math.min(stat.size, maxBytes);
      const fd = fs.openSync(source, 'r');
      const buffer = Buffer.alloc(size);
      try { fs.readSync(fd, buffer, 0, size, Math.max(0, stat.size - size)); }
      finally { fs.closeSync(fd); }
      text = buffer.toString('utf8');
      if (stat.size > size) text = text.slice(Math.max(0, text.indexOf('\n') + 1));
    }
    const entries: any[] = [];
    for (const raw of text.split('\n')) {
      if (!raw.trim()) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.ts === 'number' && typeof parsed.message === 'string') entries.push(parsed);
      } catch {}
    }
    const recent = entries.slice(-500);
    const groups = new Map<string, { entry: any; count: number }>();
    for (const entry of recent) {
      const key = `${entry.kind}|${entry.tool || ''}|${line(entry.message, 240).replace(/\b\d{4,}\b/g, '#')}`;
      const prior = groups.get(key);
      if (prior) { prior.count += 1; prior.entry = entry; }
      else groups.set(key, { entry, count: 1 });
    }
    const rank: Record<string, number> = { critical: 4, error: 3, warn: 2, info: 1 };
    const rows = [...groups.values()]
      .sort((a, b) => b.entry.ts - a.entry.ts || (rank[b.entry.severity || 'error'] - rank[a.entry.severity || 'error']))
      .slice(0, 100);
    const output = [
      '# Apex issues', '',
      '> Auto-generated from `error-log.jsonl`. Newest unique issues first; repeated matches are collapsed. Do not edit by hand.', '',
      `Updated: ${new Date().toISOString()} · ${recent.length} recent event${recent.length === 1 ? '' : 's'} · ${rows.length} unique issue${rows.length === 1 ? '' : 's'}`,
      '', '## Recent issues', '',
      ...(rows.length ? rows.map(({ entry, count }) => {
        const tool = entry.tool ? ` · \`${line(entry.tool, 160)}\`` : '';
        const repeated = count > 1 ? ` · ×${count}` : '';
        return `- **${entry.severity || 'error'}** · ${new Date(entry.ts).toISOString()} · \`${line(entry.kind, 80)}\`${tool}${repeated} — ${line(entry.message)}`;
      }) : ['- No recorded issues.']), '',
    ].join('\n');
    const temp = target + '.' + process.pid + '.' + Date.now() + '.tmp';
    fs.writeFileSync(temp, output, 'utf8');
    fs.renameSync(temp, target);
  } catch {}
  parentPort?.postMessage({ done: true });
}

const PROJECTION_WORKER_SOURCE = `(${projectionWorkerMain.toString()})()`;
const projectionStates = new Map<string, { running: boolean; dirty: boolean }>();

                                                                                 
                                                                               
                                    
export function refreshAppIssuesMarkdown(opts?: { dir?: string }): void {
  const dir = opts?.dir || errorLogDir;
  const state = projectionStates.get(dir) || { running: false, dirty: false };
  projectionStates.set(dir, state);
  if (state.running) { state.dirty = true; return; }
  state.running = true;
  try {
    const worker = new Worker(PROJECTION_WORKER_SOURCE, {
      eval: true,
      workerData: { dir, maxBytes: PROJECTION_MAX_BYTES },
    });
    worker.unref();
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      state.running = false;
      if (state.dirty) {
        state.dirty = false;
        refreshAppIssuesMarkdown({ dir });
      } else {
        projectionStates.delete(dir);
      }
    };
    worker.once('error', settle);
    worker.once('exit', settle);
  } catch {
    state.running = false;
    projectionStates.delete(dir);
  }
}

                                                                               
function rotateIfNeeded(fp: string): void {
  try {
    const st = fs.statSync(fp);
    const raw = fs.readFileSync(fp, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim());
    if (lines.length <= MAX_ENTRIES && st.size <= MAX_BYTES) return;
    const kept = lines.slice(-TRIM_TO);
    fs.writeFileSync(fp, kept.join('\n') + '\n', 'utf8');
  } catch {
                                                         
  }
}

   
                                                                    
                                                                     
   
export function recordAppError(
  entry: Omit<AppErrorEntry, 'ts'> & { ts?: number },
  opts?: { dir?: string },
): void {
  try {
    const dir = opts?.dir || errorLogDir;
    fs.mkdirSync(dir, { recursive: true });
    const fp = filePath(dir);
    rotateIfNeeded(fp);
    const full: AppErrorEntry = {
      ts: typeof entry.ts === 'number' ? entry.ts : Date.now(),
      kind: String(entry.kind || 'unknown'),
      ...(entry.severity ? { severity: entry.severity } : {}),
      ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
      ...(entry.provider ? { provider: entry.provider } : {}),
      ...(entry.tool ? { tool: entry.tool } : {}),
      message: truncate(entry.message ?? '', MESSAGE_CAP),
      ...(entry.detail != null ? { detail: truncate(entry.detail, DETAIL_CAP) } : {}),
    };
    fs.appendFileSync(fp, JSON.stringify(full) + '\n', 'utf8');
    refreshAppIssuesMarkdown({ dir });
  } catch {
                                                                 
  }
}

/**
 * Read the most-recent entries                                                 
                                                                            
                                           
 */
export function readAppErrors(limit = 200, opts?: { dir?: string }): AppErrorEntry[] {
  try {
    const raw = fs.readFileSync(filePath(opts?.dir), 'utf8');
    const out: AppErrorEntry[] = [];
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try {
        const e = JSON.parse(t);
        if (e && typeof e === 'object' && typeof e.ts === 'number' && typeof e.message === 'string') {
          out.push(e as AppErrorEntry);
        }
      } catch {
                                 
      }
    }
    return out.slice(-Math.max(1, limit));
  } catch {
    return [];
  }
}

export interface ClearAppErrorsResult {
  ok: boolean;
  cleared: number;
  error?: string;
}

                                                                               
                                                                                
                        
export function clearAppErrors(opts?: { dir?: string }): ClearAppErrorsResult {
  const dir = opts?.dir || errorLogDir;
  const fp = filePath(dir);
  try {
    let cleared = 0;
    try {
      const raw = fs.readFileSync(fp, 'utf8');
      for (const line of raw.split('\n')) {
        const value = line.trim();
        if (!value) continue;
        try {
          const parsed = JSON.parse(value);
          if (parsed && typeof parsed === 'object' && typeof parsed.ts === 'number' && typeof parsed.message === 'string') cleared += 1;
        } catch {}
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
    }
    fs.rmSync(fp, { force: true });
    refreshAppIssuesMarkdown({ dir });
    return { ok: true, cleared };
  } catch (error) {
    return {
      ok: false,
      cleared: 0,
      error: `error log clear failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500),
    };
  }
}
