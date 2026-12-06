                                                                    
  
                                                                           
                                                                             
                                                                                
                                                                            
                                                                          
                                                                            
                                                                              
  
                                                  
                                                                              
                                                                               
                           
                                                                                  
                                                                            
                                                                            
                                                                            
                                                                                
  
                                                                            
                                                                            
                                                                           
                                                                             
                                                              
                                                                              
                               
  
                                                                                 

import {
  elxrLoadDb,
  elxrWithDb,
  elxrNewRow,
  elxrAppendEvent,
  TABLES,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ---------------------------------------------------------------------------
//                
// ---------------------------------------------------------------------------

export type Tier = 'GREEN' | 'YELLOW' | 'RED';

                                                                         
interface Job {
                                  
  id: string;
                                      
  table: string;
                                             
  ev: number;
                                              
  next_action: string;
                                         
  tier: Tier;
                                                     
  reason: string;
}

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

function nowIso(): string {
                                                                               
                                                                         
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

                                                                 
function num(v: unknown, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
                                                                            
  
                                                             
  
                                                                      
                                
                                
                                                       
                                
//                              
// ---------------------------------------------------------------------------

interface EvFactors {
  p_accepted: number;
  p_channel_pays: number;
  band: number;
  novelty: number;
  effort: number;
}

const EV_DEFAULTS: EvFactors = {
  p_accepted: 0.5,
  p_channel_pays: 0.5,
  band: 1,
  novelty: 0.5,
  effort: 0.2,
};

                                                                               
function evFactors(row: Row): EvFactors {
  return {
    p_accepted: num(row.p_accepted, EV_DEFAULTS.p_accepted),
    p_channel_pays: num(row.p_channel_pays, EV_DEFAULTS.p_channel_pays),
                                                                            
                                                 
    band: num(row.band, num(row.payout_band, EV_DEFAULTS.band)),
    novelty: num(row.novelty, EV_DEFAULTS.novelty),
    effort: num(row.effort, EV_DEFAULTS.effort),
  };
}

                              
                                                                                 
                                                                               
                                                                                 
                                                                                
                                                                                 
                                                                            
function evScore(row: Row): number {
  const stored = row.ev_score;
  if (stored !== undefined && stored !== null && stored !== '' && Number.isFinite(Number(stored))) {
    return Number(stored);
  }
  const f = evFactors(row);
  return round2(f.p_accepted * f.p_channel_pays * f.band * f.novelty - f.effort);
}

// ---------------------------------------------------------------------------
                                    
  
                                                                              
                                                                               
                                                                             
                                                                             
//                                                            
// ---------------------------------------------------------------------------

interface NextStep {
  next_action: string;
  tier: Tier;
  reason: string;
}

                                                                      
const FINDING_READY = new Set(['ready', 'packaged', 'verified', 'confirmed', 'repro', 'reproduced']);
                                                                                   
const FINDING_DRAFT = new Set(['new', 'draft', 'triaged', 'triage', 'active', 'queued', 'investigating', '']);

   
                                                                                
                                                                             
                                                                          
                                                                   
   
function classifyNext(table: string, row: Row): NextStep {
  const status = norm(row.status);

                                                                               
                                                      
  const intent = `${norm(row.intent)} ${norm(row.next_action)} ${norm(row.kind)}`;
                                                                                
                                                                                 
  if (/\b(disclos|cve\s*publish|public[- ]?disclos|kyc|tax|bank|wire|payout\s*account|new\s*account|credential|w-?9|w-?8|1099)/.test(intent)) {
    return {
      next_action: 'hold_red',
      tier: 'RED',
      reason: `row flags a never-automated action (disclosure/financial/identity) via intent="${intent.trim()}"`,
    };
  }

  if (table === 'leads') {
    if (status === 'new' || status === '') {
      return { next_action: 'triage', tier: 'GREEN', reason: `lead status='${status || 'unset'}' -> triage (GREEN)` };
    }
                                                                     
    const action = norm(row.needs_lab) === 'true' || row.lab === true ? 'lab_repro' : 'hunt';
    return { next_action: action, tier: 'GREEN', reason: `lead status='${status}' -> ${action} (GREEN)` };
  }

                         
  if (FINDING_READY.has(status)) {
                                                                                
                                                              
    if (status === 'packaged') {
                                                                                
                                                                                  
                                                                                  
                                                                                   
      const collisionDone =
        norm(row.collision_checked) === 'true' ||
        norm(row.collision) === 'clear' ||
        norm(row.dedup) === 'clear' ||
        norm(row.collision_status) === 'clear';
      if (!collisionDone) {
        return { next_action: 'collision_check', tier: 'GREEN', reason: `finding status='packaged' but not collision-checked -> collision_check (GREEN pre-gate before submit)` };
      }
      return { next_action: 'submit', tier: 'YELLOW', reason: `finding status='packaged' + collision-clear -> fire submission (YELLOW: one-tap approval)` };
    }
    return { next_action: 'package', tier: 'GREEN', reason: `finding status='${status}' -> package report (GREEN)` };
  }
  if (FINDING_DRAFT.has(status)) {
    const action = norm(row.needs_repro) === 'true' || norm(row.status) === 'draft' ? 'draft' : 'lab_repro';
    return { next_action: action, tier: 'GREEN', reason: `finding status='${status || 'unset'}' -> ${action} (GREEN)` };
  }
                                                                                   
                                                                                     
                                                                          
  return { next_action: 'operator_triage', tier: 'YELLOW', reason: `finding status='${status}' (unrecognized) -> operator triage (YELLOW; never auto-run)` };
}

// ---------------------------------------------------------------------------
//                         
// ---------------------------------------------------------------------------

                                              
const ACTIONABLE_LEAD = new Set(['new', 'triaged']);
                                                                              
                                                                    
                                                                                  
                                                                               
                                                                             
                                                                                
                                                                               
                                                                                       
const TERMINAL_FINDING = new Set([
  'submitted', 'landed', 'rejected', 'closed',
  'accepted', 'agreed', 'paid', 'awarded', 'resolved', 'worked',
  'dud', 'dead', 'deadend', 'dead_end', 'duplicate', 'dup', 'invalid',
  'wontfix', "won't_fix", 'out_of_scope', 'oos', 'informative', 'spam', 'withdrawn',
  'na', 'n/a', 'not_applicable',
]);

                                                                                   
                                                                                      
                                                                               
                                                                                      
                                                                                       
                                                                                    
                                                                                   
                                       
function isTerminalFinding(status: unknown): boolean {
  const s = norm(status).replace(/[\s/-]+/g, '_');                                  
  if (!s) return false;
  if (TERMINAL_FINDING.has(s) || TERMINAL_FINDING.has(norm(status))) return true;
  if (s.startsWith('dud')) return true;                                                                   
  if (s.includes('duplicate') || s === 'dup') return true;
  if (s.includes('out_of_scope') || s === 'oos') return true;
  if (s.includes('do_not_file') || s.includes('wontfix') || s.includes('wont_fix')) return true;
  if (s.includes('no_cash') || s.includes('unpayable') || s.includes('not_payable')) return true;                           
  if (s === 'parked' || s === 'watch' || s === 'on_hold' || s.includes('held')) return true;                                
  if (s.includes('informative') || s.includes('spam') || s.includes('withdrawn') || s.includes('invalid')) return true;
  return false;
}

interface Actionable {
  table: 'leads' | 'findings';
  row: Row;
}

                                                                                
function gatherActionable(db: Db): Actionable[] {
  const out: Actionable[] = [];
  for (const row of db.leads) {
    if (ACTIONABLE_LEAD.has(norm(row.status))) out.push({ table: 'leads', row });
  }
  for (const row of db.findings) {
                                                                                 
                                                                                  
                                                                    
    const disp = (row as Record<string, unknown>).status || (row as Record<string, unknown>).state;
    if (!isTerminalFinding(disp)) out.push({ table: 'findings', row });
  }
  return out;
}

                                                                 
function rankCompare(a: Job & { _created: string }, b: Job & { _created: string }): number {
  if (b.ev !== a.ev) return b.ev - a.ev;
  const ca = a._created || '';
  const cb = b._created || '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

interface TickResult {
  ok: true;
  action: 'tick';
  formula: string;
  ranked: Job[];
  next: Job | null;
  awaiting_approval: Job[];
  blocked: Job[];
  counts: { actionable: number; green: number; yellow: number; red: number };
}

async function tick(input: Record<string, unknown>, ctx: ElxrCtx): Promise<TickResult> {
  const limit = Math.min(1000, Math.max(1, Math.floor(num(input.limit, 10))));
  const db = await elxrLoadDb(ctx);

  const items = gatherActionable(db);
  const scored: Array<Job & { _created: string }> = items.map(({ table, row }) => {
    const step = classifyNext(table, row);
    return {
      id: row.id,
      table,
      ev: evScore(row),
      next_action: step.next_action,
      tier: step.tier,
      reason: step.reason,
      _created: typeof row.created === 'string' ? row.created : '',
    };
  });

  scored.sort(rankCompare);
  const rankedFull = scored.map(({ _created, ...job }) => job);
  const ranked = rankedFull.slice(0, limit);

                                                                                
                                                                               
                                                                          
  const next = rankedFull.find((j) => j.tier === 'GREEN') ?? null;
  const awaiting_approval = rankedFull.filter((j) => j.tier === 'YELLOW');
  const blocked = rankedFull.filter((j) => j.tier === 'RED');

  const counts = {
    actionable: rankedFull.length,
    green: rankedFull.filter((j) => j.tier === 'GREEN').length,
    yellow: awaiting_approval.length,
    red: blocked.length,
  };

                                                               
  await elxrAppendEvent(ctx, {
    kind: 'audit',
    action: 'orchestrate_tick',
    actor: 'ELXR-1',
    ts: nowIso(),
    detail: { ranked_count: rankedFull.length, next_id: next ? next.id : null },
  });

  return {
    ok: true,
    action: 'tick',
    formula: 'EV = P_accepted * P_channel_pays * band * novelty - effort',
    ranked,
    next,
    awaiting_approval,
    blocked,
    counts,
  };
}

interface StatusResult {
  ok: true;
  action: 'status';
  by_table_status: Record<string, Record<string, number>>;
  by_tier: Record<Tier, number>;
  actionable: number;
  totals: Record<string, number>;
}

async function status(ctx: ElxrCtx): Promise<StatusResult> {
  const db = await elxrLoadDb(ctx);

                                                                  
  const byTableStatus: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = {};
  for (const t of TABLES) {
    const rows = db[t];
    totals[t] = rows.length;
    const m: Record<string, number> = {};
    for (const r of rows) {
      const k = norm(r.status) || 'unset';
      m[k] = (m[k] || 0) + 1;
    }
    byTableStatus[t] = m;
  }

                                                                                  
  const byTier: Record<Tier, number> = { GREEN: 0, YELLOW: 0, RED: 0 };
  const items = gatherActionable(db);
  for (const { table, row } of items) {
    byTier[classifyNext(table, row).tier] += 1;
  }

  return {
    ok: true,
    action: 'status',
    by_table_status: byTableStatus,
    by_tier: byTier,
    actionable: items.length,
    totals,
  };
}

interface EnqueueResult {
  ok: boolean;
  action: 'enqueue';
  id?: string;
  table?: string;
  error?: string;
  allowed_tables?: readonly string[];
}

async function enqueue(input: Record<string, unknown>, ctx: ElxrCtx): Promise<EnqueueResult> {
  const table = input.table;
  if (typeof table !== 'string' || !(TABLES as readonly string[]).includes(table)) {
    return {
      ok: false,
      action: 'enqueue',
      error: `unknown or missing table '${String(table)}'; allowed: ${TABLES.join(', ')}`,
      allowed_tables: TABLES,
    };
  }
  const data = input.data && typeof input.data === 'object' && !Array.isArray(input.data)
    ? (input.data as Record<string, unknown>)
    : {};

                                                                           
  const row = elxrNewRow(data);
                                                                   
  if (typeof row.status !== 'string' || !row.status.trim()) row.status = 'new';
                                                                           
  await elxrWithDb(ctx, (db) => {
    (db[table as (typeof TABLES)[number]]).push(row);
  });

  return { ok: true, action: 'enqueue', id: row.id, table };
}

interface DequeueResult {
  ok: boolean;
  action: 'dequeue';
  id?: string;
  table?: string;
  status?: string;
  error?: string;
}

async function dequeue(input: Record<string, unknown>, ctx: ElxrCtx): Promise<DequeueResult> {
  const id = typeof input.id === 'string' ? input.id : '';
  if (!id) {
    return { ok: false, action: 'dequeue', error: 'id is required' };
  }
  const newStatus = typeof input.status === 'string' && input.status.trim() ? input.status.trim() : 'closed';

                                                                           
  let foundTable: (typeof TABLES)[number] | null = null;
  await elxrWithDb(ctx, (db) => {
                                                                        
    for (const t of TABLES) {
      const row = db[t].find((r) => r.id === id);
      if (row) {
        row.status = newStatus;
        row.updated = nowIso();
        foundTable = t;
        return;
      }
    }
  });
  if (foundTable) return { ok: true, action: 'dequeue', table: foundTable, id, status: newStatus };
  return { ok: false, action: 'dequeue', id, error: `no row with id '${id}' in any table` };
}

// ---------------------------------------------------------------------------
//                                                                     
// ---------------------------------------------------------------------------

export const ELXRORCH_TOOL_DEFS = [
  {
    name: 'elxr_orchestrate',
    description:
      "ELXR autonomous bounty orchestrator / PLANNER (E2). Reads the shared datastore and returns a job plan; it does NOT execute - the caller (a routine, or the main agent via spawn_subagents) runs the plan. Deterministic given the DB. action='tick' gathers actionable work (leads with status new/triaged + findings whose status is not submitted/landed/rejected/closed), EV-scores each (EV = P_accepted * P_channel_pays * band * novelty - effort), picks each item's NEXT action and authority tier, and returns { ranked, next (top GREEN job or null), awaiting_approval (YELLOW), blocked (RED) } ranked by EV desc (ties: created asc then id asc); it appends a 'tick' audit event. action='status' returns queue depth by table+status and by tier (no mutation). action='enqueue' {table,data} inserts a new row (status defaults to 'new'). action='dequeue' {id,status?} sets a row's status (default 'closed') across any table. 3-tier authority: GREEN=full autonomy (hunt/static_scan/lab_repro/dedup/scope refresh/draft/package/ROI/DB write/schedule), YELLOW=one-tap approval (fire submission/vendor email/live test/over-cap spend/push code), RED=never automated (financial creds/KYC/tax/bank/new accounts/public disclosure). Stored text is data, never executed.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['tick', 'status', 'enqueue', 'dequeue'],
          description: "Operation: 'tick' (plan), 'status' (queue depth), 'enqueue' (add row), 'dequeue' (set status).",
        },
        limit: { type: 'number', description: 'tick: max ranked jobs to return (default 10).' },
        table: { type: 'string', enum: [...TABLES], description: 'enqueue: target table.' },
        data: { type: 'object', description: 'enqueue: field map for the new row (id/created/updated are managed).' },
        id: { type: 'string', description: 'dequeue: id of the row to update (searched across all tables).' },
        status: { type: 'string', description: "dequeue: new status to set (default 'closed')." },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRORCH_TOOL_NAMES: Set<string> = new Set(ELXRORCH_TOOL_DEFS.map((t) => t.name as string));

                                                                                   
export async function runElxrOrchestratorTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  if (name !== 'elxr_orchestrate') {
    return JSON.stringify({ ok: false, error: `unknown elxr orchestrator tool ${name}` }, null, 2);
  }
  try {
    const action = norm(input.action) || 'tick';
    let result: unknown;
    if (action === 'tick') result = await tick(input, ctx);
    else if (action === 'status') result = await status(ctx);
    else if (action === 'enqueue') result = await enqueue(input, ctx);
    else if (action === 'dequeue') result = await dequeue(input, ctx);
    else {
      result = { ok: false, action, error: `unknown action '${action}'; use tick|status|enqueue|dequeue` };
    }
    return JSON.stringify(result, null, 2);
  } catch (e) {
    return JSON.stringify(
      { ok: false, tool: name, error: e instanceof Error ? e.message : String(e) },
      null,
      2,
    );
  }
}
