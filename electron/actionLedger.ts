                                                                               
                                                                                
                                            

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { writeAllSync } from './durableFs.js';

export type ActionLedgerDecision = 'approve' | 'deny' | 'auto-allow';

export interface ActionLedgerEntry {
  ts: number;
  sessionId?: string;
  tool: string;
  tier: 'A' | 'B' | 'C';
  riskClass: string;
  decision: ActionLedgerDecision;
  reason: string;
  blastRadius: 'local' | 'workspace' | 'external' | 'system';
  reversibility: 'reversible' | 'hard-to-reverse';
  summary: string;
}

export interface ActionLedgerFilter {
  tool?: string;
  decision?: ActionLedgerDecision;
  sessionId?: string;
  limit?: number;
}

const FILE_NAME = 'action-ledger.jsonl';
export const ACTION_LEDGER_MAX_LINES = 2_000;
export const ACTION_LEDGER_MAX_BYTES = 2 * 1024 * 1024;
const ACTION_LEDGER_DEFAULT_LIMIT = 200;
const ACTION_LEDGER_MAX_READ = 1_000;
let actionLedgerDir = path.join(os.tmpdir(), 'apex-action-ledger');

export function setActionLedgerDir(dir: string): void {
  if (typeof dir === 'string' && dir.trim()) actionLedgerDir = dir;
}

function ledgerPath(dir = actionLedgerDir): string {
  return path.join(dir, FILE_NAME);
}

function rotatedLedgerPath(dir = actionLedgerDir): string {
  return ledgerPath(dir) + '.1';
}

export function redactActionSummary(value: unknown, cap = 2_000): string {
  let text = '';
  try { text = typeof value === 'string' ? value : JSON.stringify(value); }
  catch { text = String(value ?? ''); }
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|github_pat_[A-Za-z0-9_]{12,}|gh[opusr]_[A-Za-z0-9]{12,})\b/g, '[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passwd|secret|cookie|authorization)\s*[:=]\s*)(["']?)[^\s,"'}]+\2/gi, '$1[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.min(8_000, cap)));
}

                                                                          
export function rotateActionLedger(dir = actionLedgerDir): void {
  try {
    const file = ledgerPath(dir);
    if (!fs.existsSync(file)) return;
    const stat = fs.statSync(file);
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim());
    if (stat.size < ACTION_LEDGER_MAX_BYTES && lines.length < ACTION_LEDGER_MAX_LINES) return;
    fs.rmSync(rotatedLedgerPath(dir), { force: true });
    fs.renameSync(file, rotatedLedgerPath(dir));
  } catch {
                                                                   
  }
}

                                                                               
export function appendActionLedger(
  entry: Omit<ActionLedgerEntry, 'ts' | 'summary'> & { ts?: number; summary: unknown },
  opts?: { dir?: string },
): boolean {
  try {
    const dir = opts?.dir || actionLedgerDir;
    fs.mkdirSync(dir, { recursive: true });
    rotateActionLedger(dir);
    const full: ActionLedgerEntry = {
      ts: typeof entry.ts === 'number' && Number.isFinite(entry.ts) ? entry.ts : Date.now(),
      ...(entry.sessionId ? { sessionId: String(entry.sessionId).slice(0, 200) } : {}),
      tool: String(entry.tool || 'unknown').slice(0, 200),
      tier: entry.tier === 'A' || entry.tier === 'C' ? entry.tier : 'B',
      riskClass: String(entry.riskClass || 'unknown').slice(0, 200),
      decision: entry.decision === 'deny' || entry.decision === 'auto-allow' ? entry.decision : 'approve',
      reason: redactActionSummary(entry.reason, 1_000),
      blastRadius: ['local', 'workspace', 'external', 'system'].includes(entry.blastRadius)
        ? entry.blastRadius
        : 'external',
      reversibility: entry.reversibility === 'reversible' ? 'reversible' : 'hard-to-reverse',
      summary: redactActionSummary(entry.summary),
    };
    writeLedgerLineSynced(ledgerPath(dir), JSON.stringify(full) + '\n', String(entry.tool || 'unknown'));
    rotateActionLedger(dir);
    return true;
  } catch {
    return false;
  }
}

                                                                                
                                                                            
                                                                                
                                                                          
                                                                            
                                     
function writeLedgerLineSynced(file: string, line: string, tool: string): void {
  try {
    const fd = fs.openSync(file, 'a');
    try {
      writeAllSync(fd, line, null);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    recordLedgerIncident(tool, error);
    throw error;
  }
}

export interface ActionLedgerIncident {
  schemaVersion: 'action_ledger_incident_v1';
  at: number;
  tool: string;
  detail: string;
}

const MAX_LEDGER_INCIDENTS = 128;
const ledgerIncidents: ActionLedgerIncident[] = [];
let ledgerIncidentSink: ((incident: ActionLedgerIncident) => void) | null = null;

                                                                      
export function setActionLedgerIncidentSink(sink: ((incident: ActionLedgerIncident) => void) | null): void {
  ledgerIncidentSink = sink;
}

                                                                             
export function listActionLedgerIncidents(): ActionLedgerIncident[] {
  return ledgerIncidents.slice();
}

function recordLedgerIncident(tool: string, error: unknown): void {
  const incident: ActionLedgerIncident = {
    schemaVersion: 'action_ledger_incident_v1',
    at: Date.now(),
    tool: tool.slice(0, 200),
    detail: (error instanceof Error ? error.message : String(error)).slice(0, 500),
  };
  ledgerIncidents.push(incident);
  while (ledgerIncidents.length > MAX_LEDGER_INCIDENTS) ledgerIncidents.shift();
  try { ledgerIncidentSink?.(incident); } catch {}
}

function readSegment(file: string): ActionLedgerEntry[] {
  try {
    if (!fs.existsSync(file)) return [];
    const out: ActionLedgerEntry[] = [];
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as ActionLedgerEntry;
        if (parsed && typeof parsed.ts === 'number' && typeof parsed.tool === 'string') out.push(parsed);
      } catch {}
    }
    return out;
  } catch {
    return [];
  }
}

export function readActionLedger(filter: ActionLedgerFilter = {}, opts?: { dir?: string }): ActionLedgerEntry[] {
  try {
    const dir = opts?.dir || actionLedgerDir;
    const limit = typeof filter.limit === 'number' && Number.isFinite(filter.limit)
      ? Math.max(1, Math.min(ACTION_LEDGER_MAX_READ, Math.floor(filter.limit)))
      : ACTION_LEDGER_DEFAULT_LIMIT;
    return [...readSegment(rotatedLedgerPath(dir)), ...readSegment(ledgerPath(dir))]
      .filter((entry) => !filter.tool || entry.tool === filter.tool)
      .filter((entry) => !filter.decision || entry.decision === filter.decision)
      .filter((entry) => !filter.sessionId || entry.sessionId === filter.sessionId)
      .sort((a, b) => b.ts - a.ts)
      .slice(0, limit);
  } catch {
    return [];
  }
}
