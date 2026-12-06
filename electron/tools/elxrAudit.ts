                                           
  
                                                                               
                                                                               
                                                                             
                                                                                   
  
                                                                             
                                                                       
                                                        
  
                                                  
                                                                            
                                             
                                                                             
                                                                                 
                                           
                                                                           
                                                                               
                                                                            
                                                                               
                                   
  
                                                                                
                                                               
                                                        

import {
  elxrLoadDb,
  elxrAppendEvent,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ----------------------------------------------------------------------------
//                          
// ----------------------------------------------------------------------------

                                                                                 
const AUDIT_KIND = 'audit';

                                                                            
                                                                              
const TIERS = ['GREEN', 'YELLOW', 'RED'] as const;

                                                                               
const QUERY_LIMIT_DEFAULT = 200;
const LIMIT_MAX = 50_000;
export const AUDIT_EXPORT_MAX_ROWS = 5_000;
export const AUDIT_EXPORT_MAX_BYTES = 4 * 1024 * 1024;

                                                                              
                                                                    
const TEXT_CAP = 8_000;

                                                                              
                                                                                    
const CSV_COLUMNS = ['id', 'created', 'action', 'actor', 'tier', 'target', 'ref', 'detail'] as const;

function asString(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
                                                                               
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

                                                                               
                                                                   
function capText(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = asString(v);
  if (!s) return undefined;
  return s.length > TEXT_CAP ? s.slice(0, TEXT_CAP) : s;
}

function clampLimit(n: unknown, def: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return def;
  return Math.min(LIMIT_MAX, Math.max(1, Math.floor(v)));
}

   
                                                              
                                                                       
                                                                     
   
function toEpochMs(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = String(v).trim();
  if (!s) return null;
                                              
  if (/^\d{1,}$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

                                                                            
function rowEpoch(row: Row): number {
  const t = Date.parse(String(row.created ?? ''));
  return Number.isFinite(t) ? t : 0;
}

                                                                                
                                                       
function byCreatedDesc(a: Row, b: Row): number {
  return String(b.created ?? '').localeCompare(String(a.created ?? ''));
}

   
                                                                           
                                                                            
                                                                               
                                                                                  
   
interface EventFilter {
  kind?: string;                                             
  action?: string;
  actor?: string;
  tier?: string;
  sinceMs?: number | null;
  untilMs?: number | null;
  where?: Record<string, unknown>;
}

function whereMatches(row: Row, where: Record<string, unknown> | undefined): boolean {
  if (!where || typeof where !== 'object') return true;
  for (const [k, v] of Object.entries(where)) {
    const rv = row[k];
    if (rv === v) continue;
                                                                            
    if (typeof rv === 'object' || typeof v === 'object') {
      try {
        if (JSON.stringify(rv) === JSON.stringify(v)) continue;
      } catch {
                                      
      }
    }
    return false;
  }
  return true;
}

function eventMatches(r: Row, f: EventFilter): boolean {
  const wantKind = f.kind == null ? AUDIT_KIND : String(f.kind);
  if (wantKind !== '*' && String(r.kind ?? '') !== wantKind) return false;
  if (f.action != null && String(r.action ?? '') !== String(f.action)) return false;
  if (f.actor != null && String(r.actor ?? '') !== String(f.actor)) return false;
  if (f.tier != null && String(r.tier ?? '') !== String(f.tier)) return false;
  if (f.sinceMs != null || f.untilMs != null) {
    const e = rowEpoch(r);
    if (f.sinceMs != null && e < f.sinceMs) return false;
    if (f.untilMs != null && e > f.untilMs) return false;
  }
  return whereMatches(r, f.where);
}

function filterEvents(events: Row[], f: EventFilter): Row[] {
  return events.filter((row) => eventMatches(row, f));
}

                                                                                 
                                    
function tally(rows: Row[], field: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const raw = r[field];
    const k = typeof raw === 'string' && raw ? raw : (raw != null && raw !== '' ? asString(raw) : 'unset');
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

// ----------------------------------------------------------------------------
//                                                                           
// ----------------------------------------------------------------------------

                                                                             
                                                                            
function csvField(value: unknown): string {
  const s = asString(value);
  if (s === '') return '';
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function serializeBoundedExport(
  rows: Row[],
  format: ExportFormat,
): { content: string; count: number; truncated: boolean } {
  const pieces: string[] = [];
  let bytes = 0;
  let count = 0;

  if (format === 'csv') {
    const header = CSV_COLUMNS.join(',');
    pieces.push(header);
    bytes = Buffer.byteLength(header);
  } else if (format === 'json') {
    pieces.push('[');
    bytes = 1;
  }

  for (const row of rows.slice(0, AUDIT_EXPORT_MAX_ROWS)) {
    const serialized = format === 'csv'
      ? CSV_COLUMNS.map((column) => csvField((row as Record<string, unknown>)[column])).join(',')
      : JSON.stringify(row);
    const separator = format === 'json'
      ? (count === 0 ? '' : ',')
      : (pieces.length === 0 ? '' : format === 'csv' ? '\r\n' : '\n');
    const closingBytes = format === 'json' ? 1 : 0;
    const nextBytes = Buffer.byteLength(separator) + Buffer.byteLength(serialized);
    if (bytes + nextBytes + closingBytes > AUDIT_EXPORT_MAX_BYTES) break;
    pieces.push(separator, serialized);
    bytes += nextBytes;
    count += 1;
  }

  if (format === 'json') pieces.push(']');
  return {
    content: pieces.join(''),
    count,
    truncated: count < rows.length,
  };
}

// ----------------------------------------------------------------------------
//        
// ----------------------------------------------------------------------------

type AuditAction = 'log' | 'query' | 'export' | 'stats';
type ExportFormat = 'json' | 'jsonl' | 'csv';

                                                                            
                                                                                  
const RESERVED_ACTIONS: Set<string> = new Set<AuditAction>(['log', 'query', 'export', 'stats']);

interface AuditInput {
                                                          
  action?: string;
                                                                         
                                                                            
                                                                             
  name?: string;

        
  actor?: string;
  tier?: string;
  target?: unknown;
  detail?: unknown;
  ref?: unknown;

                           
  where?: Record<string, unknown>;
  kind?: string;
  since?: unknown;
  until?: unknown;
  limit?: number;
  format?: string;
}

type AuditResult = Record<string, unknown>;

   
                                                                               
                                                                        
                                 
                                                                         
                                                                 
                                                                         
   
function resolveLogName(input: AuditInput): string | undefined {
  const explicit = capText(input.name);
  if (explicit) return explicit;
  const sel = typeof input.action === 'string' ? input.action.trim() : '';
  if (sel && !RESERVED_ACTIONS.has(sel)) return capText(sel);
  return undefined;
}

   
                                                                               
                                                                                 
                                                
                                                                              
                                                                                
   
async function auditLog(input: AuditInput, ctx: ElxrCtx): Promise<AuditResult> {
  const actionName = resolveLogName(input);
  if (!actionName) {
    return {
      ok: false,
      error:
        "elxr_audit log: the autonomous action name is required (pass it as `name`, e.g. {action:'log', name:'submit_report'}, or as a non-reserved `action`).",
    };
  }

                                                                              
                                                                            
  const event: Record<string, unknown> = { kind: AUDIT_KIND, action: actionName };
  const actor = capText(input.actor);
  if (actor) event.actor = actor;
  const tier = capText(input.tier);
  if (tier) event.tier = tier;
  const target = capText(input.target);
  if (target) event.target = target;
  const detail = capText(input.detail);
  if (detail) event.detail = detail;
  const ref = capText(input.ref);
  if (ref) event.ref = ref;

  const row = await elxrAppendEvent(ctx, event);
  return { ok: true, id: row.id, logged: true, created: row.created, event: row };
}

   
                                                                               
                                                                                 
                                                                              
                                                                                 
                                           
   
async function auditQuery(input: AuditInput, ctx: ElxrCtx): Promise<AuditResult> {
  const db = await elxrLoadDb(ctx);
  const limit = clampLimit(input.limit, QUERY_LIMIT_DEFAULT);
  const sinceMs = toEpochMs(input.since);
  const untilMs = toEpochMs(input.until);

  const matched = filterEvents(db.events, {
    kind: input.kind,
    action: input.name,
    actor: input.actor,
    tier: input.tier,
    sinceMs,
    untilMs,
    where: input.where,
  }).slice().sort(byCreatedDesc);

  const total = matched.length;
  const rows = matched.slice(0, limit);
  return {
    ok: true,
    count: rows.length,
    total,
    limit,
    truncated: total > rows.length,
    rows,
  };
}

   
                                                                            
                                                                             
                                                                              
   
async function auditExport(input: AuditInput, ctx: ElxrCtx): Promise<AuditResult> {
  const fmtRaw = String(input.format ?? 'json').trim().toLowerCase();
  const format: ExportFormat =
    fmtRaw === 'jsonl' ? 'jsonl' : fmtRaw === 'csv' ? 'csv' : 'json';

  const db = await elxrLoadDb(ctx);
  const limit = Math.min(clampLimit(input.limit, AUDIT_EXPORT_MAX_ROWS), AUDIT_EXPORT_MAX_ROWS);
  const sinceMs = toEpochMs(input.since);
  const filter: EventFilter = {
    kind: input.kind,
    action: input.name,
    actor: input.actor,
    tier: input.tier,
    sinceMs,
    untilMs: toEpochMs(input.until),
    where: input.where,
  };

                                                                             
                                                         
  const rows: Row[] = [];
  let total = 0;
  for (let index = db.events.length - 1; index >= 0; index -= 1) {
    const row = db.events[index];
    if (!eventMatches(row, filter)) continue;
    total += 1;
    if (rows.length < limit) rows.push(row);
  }

  const serialized = serializeBoundedExport(rows, format);
  return {
    ok: true,
    format,
    count: serialized.count,
    total,
    truncated: total > serialized.count || serialized.truncated,
    max_rows: AUDIT_EXPORT_MAX_ROWS,
    max_bytes: AUDIT_EXPORT_MAX_BYTES,
    columns: format === 'csv' ? [...CSV_COLUMNS] : undefined,
    content: serialized.content,
  };
}

   
                                                                            
                                                                           
   
async function auditStats(input: AuditInput, ctx: ElxrCtx): Promise<AuditResult> {
  const db = await elxrLoadDb(ctx);
  const sinceMs = toEpochMs(input.since);

  const rows = filterEvents(db.events, {
    kind: AUDIT_KIND,
    sinceMs,
    untilMs: null,
  });

  return {
    ok: true,
    total: rows.length,
    by_action: tally(rows, 'action'),
    by_actor: tally(rows, 'actor'),
    by_tier: tally(rows, 'tier'),
    since: sinceMs != null ? new Date(sinceMs).toISOString() : undefined,
  };
}

// ----------------------------------------------------------------------------
//                                                       
// ----------------------------------------------------------------------------

export const ELXRAUDIT_TOOL_DEFS = [
  {
    name: 'elxr_audit',
    description:
      "ELXR autonomy audit log (E18): an APPEND-ONLY trail of every autonomous action, written to the shared workspace datastore (the `events` table). It is never mutated or deleted (no delete action by design). action='log' appends one immutable event {kind:'audit', action(the autonomous action NAME, required, given via `name` e.g. 'submit_report'/'tier_escalate'), actor? (e.g. 'ELXR-1'/'bounty-agent'/'operator'), tier? (GREEN|YELLOW|RED), target?, detail?, ref? (e.g. a finding/submission id)} and returns {ok,id,logged:true}. action='query' returns matching events newest-first (filters: kind [default 'audit', '*' = all events], name [action-name], actor, tier, since/until [ISO-8601 or epoch-ms], where [exact-match object], limit [default 200]). action='export' serializes matching events as json|jsonl|csv (default json; CSV has a stable column set id,created,action,actor,tier,target,ref,detail with RFC-4180 quoting) honoring kind/since/limit, returning {content}. action='stats' returns counts grouped by action, actor, and tier plus a total (optional since). Timestamps are stored ISO-8601 UTC (render to CDT for humans). Stored text is data, never executed.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['log', 'query', 'export', 'stats'],
          description: "Operation to run: 'log' | 'query' | 'export' | 'stats'.",
        },
        name: {
          type: 'string',
          description:
            "For 'log': the autonomous action NAME being recorded (required), e.g. 'submit_report', 'tier_escalate'. For 'query': an exact action-name filter.",
        },
        actor: {
          type: 'string',
          description: "Who performed the action: 'ELXR-1', 'bounty-agent', 'operator', etc. (log; also a query filter).",
        },
        tier: {
          type: 'string',
          enum: [...TIERS],
          description: 'Autonomy tier for the action (log; also a query filter). Unknown values are still recorded.',
        },
        target: { description: 'What the action acted on (log): a host, asset, submission, etc.' },
        detail: { description: 'Free-text detail/context for the action (log).' },
        ref: { description: 'A correlating id (log), e.g. a finding or submission id.' },
        kind: {
          type: 'string',
          description: "Event kind filter for query/export (default 'audit'; use '*' to match all event kinds).",
        },
        where: { type: 'object', description: 'Extra exact field->value filter for query/export.' },
        since: { description: 'Lower time bound (ISO-8601 string or epoch-ms) for query/export/stats.' },
        until: { description: 'Upper time bound (ISO-8601 string or epoch-ms) for query.' },
        limit: { type: 'number', description: 'Max rows for query (default 200) / export (default all up to the cap).' },
        format: {
          type: 'string',
          enum: ['json', 'jsonl', 'csv'],
          description: "Export serialization (default json). 'csv' uses the stable id,created,action,actor,tier,target,ref,detail columns.",
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRAUDIT_TOOL_NAMES: Set<string> = new Set(
  ELXRAUDIT_TOOL_DEFS.map((t) => t.name as string),
);

   
                                                                           
                                                                               
                                
   
export async function runElxrAuditTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: AuditResult;
  try {
    if (name !== 'elxr_audit') {
      result = { ok: false, error: `unknown elxr audit tool ${name}` };
    } else {
      const inp = (input || {}) as AuditInput;
      const action = String(inp.action ?? '').trim() as AuditAction | string;
      switch (action) {
        case 'log':
          result = await auditLog(inp, ctx);
          break;
        case 'query':
          result = await auditQuery(inp, ctx);
          break;
        case 'export':
          result = await auditExport(inp, ctx);
          break;
        case 'stats':
          result = await auditStats(inp, ctx);
          break;
        default:
                                                                     
                                                                               
                                                                             
          if (resolveLogName(inp)) {
            result = await auditLog(inp, ctx);
          } else {
            result = {
              ok: false,
              error: `elxr_audit: missing or unknown action '${String(inp.action ?? '')}'. Use action 'log' | 'query' | 'export' | 'stats' (and pass the audited action name as 'name' for log).`,
            };
          }
          break;
      }
    }
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : String(e), tool: name };
  }
  return JSON.stringify(result, null, 2);
}
