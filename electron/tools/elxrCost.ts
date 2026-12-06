                                                                      
  
                                                                          
                                                                           
                                                           
  
                                                                               
                                                                                
                                                            
                                                                            
                                                
  
                                                                          
                                                            
                                                                              
                                                                               
                                                                         
                                                                            
                                                                           
                                                                              
  
                                                  
                                                                         
                                                                      
                                                                          
                                
                                                                            
                                                                            
                                                       
                                                                            
                                             
                                                                     
                                                                            
                                                                               
                                  

import {
  elxrLoadDb,
  elxrAppendEvent,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ----------------------------------------------------------------------------
//                                                  
// ----------------------------------------------------------------------------

interface CostResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ----------------------------------------------------------------------------
//          
// ----------------------------------------------------------------------------

                                                                                  
const CATEGORIES = ['llm', 'lab', 'cloud', 'other'] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_SET: Set<string> = new Set(CATEGORIES);

                                                            
const NOTE_CAP = 500;

                                                                           
const REPORT_DAYS_DEFAULT = 30;
const REPORT_DAYS_MAX = 365;

                                                               
const BY_FINDING_CAP = 200;

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

function nowIso(): string {
                                                                          
                                 
  return new Date().toISOString();
}

                                                                           
function utcDate(iso: string): string {
  return iso.slice(0, 10);
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

                                                                                     
function eventTs(ev: Row): string {
  return typeof ev.ts === 'string' && ev.ts ? ev.ts : (typeof ev.created === 'string' ? ev.created : '');
}

   
                                                                            
                                                                             
                                               
   
function clampMetric(v: unknown, label: string, clamped: string[]): number | undefined {
  if (v == null) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    clamped.push(`${label}='${String(v)}' is not a finite number; clamped to 0`);
    return 0;
  }
  if (n < 0) {
    clamped.push(`${label}=${n} is negative; clamped to 0`);
    return 0;
  }
  return n;
}

// ----------------------------------------------------------------------------
//                                                                          
// ----------------------------------------------------------------------------

async function costRecord(input: Record<string, unknown>, ctx: ElxrCtx): Promise<CostResult> {
  const category = norm(input.category);
  if (!CATEGORY_SET.has(category)) {
    return {
      ok: false,
      summary: 'elxr_cost refused',
      data: { categories: CATEGORIES },
      error: `category must be one of ${CATEGORIES.join('|')} (got '${String(input.category)}')`,
    };
  }

  const clamped: string[] = [];
  let tokens = clampMetric(input.tokens, 'tokens', clamped);
  let usd = clampMetric(input.usd, 'usd', clamped);
  const labSeconds = clampMetric(input.lab_seconds, 'lab_seconds', clamped);

                                                                       
                                                                           
                                                                         
  let derivation = '';
  const rates = input.usd_per_mtok;
  if (usd === undefined && rates && typeof rates === 'object' && !Array.isArray(rates)
    && (input.input_tokens != null || input.output_tokens != null)) {
    const r = rates as Record<string, unknown>;
    const rateIn = clampMetric(r.input, 'usd_per_mtok.input', clamped) ?? 0;
    const rateOut = clampMetric(r.output, 'usd_per_mtok.output', clamped) ?? 0;
    const inTok = clampMetric(input.input_tokens, 'input_tokens', clamped) ?? 0;
    const outTok = clampMetric(input.output_tokens, 'output_tokens', clamped) ?? 0;
    usd = round6((inTok / 1e6) * rateIn + (outTok / 1e6) * rateOut);
    derivation = `derived usd=${usd} from ${inTok} input_tokens @ $${rateIn}/MTok + ${outTok} output_tokens @ $${rateOut}/MTok`;
    if (tokens === undefined) {
      tokens = inTok + outTok;
      derivation += `; derived tokens=${tokens}`;
    }
  }
  if (usd !== undefined) usd = round6(usd);

                                                                              
                                                                         
  const hasSpend = [tokens, labSeconds, usd].some((v) => v !== undefined && v > 0);
  if (!hasSpend) {
    return {
      ok: false,
      summary: 'elxr_cost refused',
      data: { ...(clamped.length ? { clamped } : {}) },
      error:
        'at least one of tokens / lab_seconds / usd must be a positive finite number ' +
        '(after clamping; usd may be derived from usd_per_mtok + input_tokens/output_tokens)',
    };
  }

  const findingId = input.finding_id != null ? String(input.finding_id) : '';
  const submissionId = input.submission_id != null ? String(input.submission_id) : '';

                                                                           
                                                             
  const userNote = input.note != null ? String(input.note).slice(0, NOTE_CAP) : '';
  const note = [userNote, derivation].filter((s) => !!s).join(' | ');

                                                                               
                                                               
  const event: Record<string, unknown> = {
    kind: 'cost',
    category,
    ts: nowIso(),
    ...(findingId ? { finding_id: findingId } : {}),
    ...(submissionId ? { submission_id: submissionId } : {}),
    ...(tokens !== undefined ? { tokens } : {}),
    ...(labSeconds !== undefined ? { lab_seconds: labSeconds } : {}),
    ...(usd !== undefined ? { usd } : {}),
    ...(note ? { note } : {}),
  };
  const row: Row = await elxrAppendEvent(ctx, event);

  const bits = [
    usd !== undefined ? `$${usd}` : '',
    tokens !== undefined ? `${tokens} tokens` : '',
    labSeconds !== undefined ? `${labSeconds}s lab` : '',
  ].filter((s) => !!s).join(', ');

  return {
    ok: true,
    summary: `recorded ${category} cost: ${bits}${findingId ? ` (finding ${findingId})` : ''}`,
    data: {
      entry: row,
      ...(clamped.length ? { clamped } : {}),
      ...(derivation ? { derivation } : {}),
      convention_note:
        "stored as a kind:'cost' row in the shared events table; the E19 daemon " +
        'budget governor sums usd + tokens from these rows for today UTC. Costs are spend, not cash.',
    },
  };
}

// ----------------------------------------------------------------------------
//                                                                          
// ----------------------------------------------------------------------------

interface Sums {
  usd: number;
  tokens: number;
  lab_seconds: number;
}

function zeroSums(): Sums {
  return { usd: 0, tokens: 0, lab_seconds: 0 };
}

function roundSums(s: Sums): Sums {
  return { usd: round2(s.usd), tokens: round2(s.tokens), lab_seconds: round2(s.lab_seconds) };
}

async function costReport(input: Record<string, unknown>, ctx: ElxrCtx): Promise<CostResult> {
  const days = Math.min(REPORT_DAYS_MAX, Math.max(1, Math.floor(num(input.days, REPORT_DAYS_DEFAULT))));
  const now = nowIso();
  const today = utcDate(now);
                                                                              
                                    
  const cutoffDate = utcDate(new Date(Date.parse(now) - (days - 1) * 86_400_000).toISOString());

  const db = await elxrLoadDb(ctx);

  const totals = zeroSums();
  const todaySums = zeroSums();
  const byCategory: Record<Category, Sums> = {
    llm: zeroSums(),
    lab: zeroSums(),
    cloud: zeroSums(),
    other: zeroSums(),
  };
  const byDay = new Map<string, Sums>();
  let entries = 0;

                                                     
  for (const ev of db.events) {
    if (norm(ev.kind) !== 'cost') continue;
    const ts = eventTs(ev);
    if (!ts) continue;
    const day = utcDate(ts);
    if (day < cutoffDate) continue;

                                                                        
    const usd = Math.max(0, num(ev.usd, 0));
    const tokens = Math.max(0, num(ev.tokens, 0));
    const lab = Math.max(0, num(ev.lab_seconds, 0));
    entries += 1;

    totals.usd += usd;
    totals.tokens += tokens;
    totals.lab_seconds += lab;

    const rawCat = norm(ev.category);
    const cat: Category = CATEGORY_SET.has(rawCat) ? (rawCat as Category) : 'other';
    byCategory[cat].usd += usd;
    byCategory[cat].tokens += tokens;
    byCategory[cat].lab_seconds += lab;

    if (day === today) {
      todaySums.usd += usd;
      todaySums.tokens += tokens;
      todaySums.lab_seconds += lab;
    }

    let d = byDay.get(day);
    if (!d) {
      d = zeroSums();
      byDay.set(day, d);
    }
    d.usd += usd;
    d.tokens += tokens;
    d.lab_seconds += lab;
  }

  const byDayArr = [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, REPORT_DAYS_MAX)
    .map(([date, s]) => ({ date, ...roundSums(s) }));

  const t = roundSums(totals);
  const todayOut = roundSums(todaySums);

  return {
    ok: true,
    summary:
      `cost report (${days}d): $${t.usd}, ${t.tokens} tokens, ${t.lab_seconds}s lab across ${entries} entr(ies); ` +
      `today (UTC, daemon fuel gauge): $${todayOut.usd}, ${todayOut.tokens} tokens`,
    data: {
                                                                        
                                                                
      total_usd: t.usd,
      total_tokens: t.tokens,
      total_lab_seconds: t.lab_seconds,
      today: todayOut,
      by_category: {
        llm: roundSums(byCategory.llm),
        lab: roundSums(byCategory.lab),
        cloud: roundSums(byCategory.cloud),
        other: roundSums(byCategory.other),
      },
      by_day: byDayArr,
      entries,
      window_days: days,
      note:
        "today is summed over kind:'cost' events on the current UTC date, the same basis the E19 " +
        'daemon budget governor uses for its daily caps. Costs are spend, not cash; cash lives in ' +
        'the ledger and only stage=landed counts there.',
    },
  };
}

// ----------------------------------------------------------------------------
//                                                                      
// ----------------------------------------------------------------------------

interface FindingCost {
  usd: number;
  tokens: number;
  lab_seconds: number;
  entries: number;
}

interface FindingRollup {
  finding_id: string;
  usd: number;
  tokens: number;
  lab_seconds: number;
  entries: number;
  landed_usd: number;
  roi: number | null;
}

const BY_FINDING_HONESTY =
  'ROI counts stage=landed payouts ONLY as cash; projected/accepted/agreed/invoiced money is NEVER cash. ' +
  'roi = landed_usd / cost usd (null when cost usd is 0). Findings with no cost rows are excluded from ' +
  'the all-findings rollup: no cost basis, no honest ratio.';

async function costByFinding(input: Record<string, unknown>, ctx: ElxrCtx): Promise<CostResult> {
  const targetId = input.finding_id != null ? String(input.finding_id) : '';
  const db = await elxrLoadDb(ctx);

                                                                      
  const costMap = new Map<string, FindingCost>();
  for (const ev of db.events) {
    if (norm(ev.kind) !== 'cost') continue;
    const fid = typeof ev.finding_id === 'string' && ev.finding_id ? ev.finding_id : '';
    if (!fid) continue;
    let c = costMap.get(fid);
    if (!c) {
      c = { usd: 0, tokens: 0, lab_seconds: 0, entries: 0 };
      costMap.set(fid, c);
    }
    c.usd += Math.max(0, num(ev.usd, 0));
    c.tokens += Math.max(0, num(ev.tokens, 0));
    c.lab_seconds += Math.max(0, num(ev.lab_seconds, 0));
    c.entries += 1;
  }

                                                                        
                                                                              
  const findingBySubmission = new Map<string, string>();
  for (const s of db.submissions) {
    const fid = s.finding_id != null && String(s.finding_id) ? String(s.finding_id) : '';
    if (fid) findingBySubmission.set(s.id, fid);
  }

                                                                              
                                                                        
                                                                              
                                                                             
                               
  const latestLandedBySubmission = new Map<string, { amount: number; ts: string; fid: string }>();
  const directLandedByFinding = new Map<string, number>();
  for (const p of db.payouts) {
    if (norm(p.stage) !== 'landed') continue;
    const amt = Math.max(0, num(p.amount_usd, 0));
    const sid = String(p.submission_id ?? '');
    const ownFid = typeof p.finding_id === 'string' && p.finding_id ? p.finding_id : '';
    const ts = String(p.ts ?? p.created ?? '');
    if (sid) {
      const fid = ownFid || findingBySubmission.get(sid) || '';
      if (!fid) continue;                                                              
      const prev = latestLandedBySubmission.get(sid);
      if (!prev || ts >= prev.ts) {
                                                                              
        latestLandedBySubmission.set(sid, { amount: amt || prev?.amount || 0, ts, fid });
      }
    } else if (ownFid) {
      directLandedByFinding.set(ownFid, (directLandedByFinding.get(ownFid) || 0) + amt);
    }
  }
  const landedByFinding = new Map<string, number>();
  for (const { amount, fid } of latestLandedBySubmission.values()) {
    landedByFinding.set(fid, (landedByFinding.get(fid) || 0) + amount);
  }
  for (const [fid, amt] of directLandedByFinding) {
    landedByFinding.set(fid, (landedByFinding.get(fid) || 0) + amt);
  }

  const rollup = (fid: string): FindingRollup => {
    const c = costMap.get(fid) || { usd: 0, tokens: 0, lab_seconds: 0, entries: 0 };
    const landed = landedByFinding.get(fid) || 0;
    return {
      finding_id: fid,
      usd: round2(c.usd),
      tokens: round2(c.tokens),
      lab_seconds: round2(c.lab_seconds),
      entries: c.entries,
      landed_usd: round2(landed),
      roi: c.usd > 0 ? round2(landed / c.usd) : null,
    };
  };

  if (targetId) {
    const r = rollup(targetId);
    return {
      ok: true,
      summary:
        `finding ${targetId}: $${r.usd} cost over ${r.entries} entr(ies), ` +
        `$${r.landed_usd} landed, roi ${r.roi ?? 'n/a (no cost usd recorded)'}`,
      data: {
        ...r,
        has_cost_rows: costMap.has(targetId),
        honesty_note: BY_FINDING_HONESTY,
      },
    };
  }

                                                                             
  const all = [...costMap.keys()].map(rollup).sort((a, b) => b.usd - a.usd);
  const page = all.slice(0, BY_FINDING_CAP);
  let totalCostUsd = 0;
  let totalLandedUsd = 0;
  for (const r of all) {
    totalCostUsd += r.usd;
    totalLandedUsd += r.landed_usd;
  }

  return {
    ok: true,
    summary:
      `${all.length} finding(s) with cost rows${all.length > page.length ? ` (showing top ${BY_FINDING_CAP} by cost)` : ''}: ` +
      `$${round2(totalCostUsd)} spent vs $${round2(totalLandedUsd)} landed (cash)`,
    data: {
      count: all.length,
      shown: page.length,
      cap: BY_FINDING_CAP,
      total_cost_usd: round2(totalCostUsd),
      total_landed_usd: round2(totalLandedUsd),
      findings: page,
      honesty_note: BY_FINDING_HONESTY,
    },
  };
}

// ----------------------------------------------------------------------------
//                                                           
// ----------------------------------------------------------------------------

export const ELXRCOST_TOOL_DEFS = [
  {
    name: 'elxr_cost',
    description:
      "True cost accounting (E27/D3): meter what autonomous work ACTUALLY costs (LLM tokens, lab seconds, cloud dollars) per finding, so ROI is honest and the E19 daemon budget governor runs on real fuel data. action='record' appends a kind:'cost' row to the shared events table in the cross-module convention shape { kind:'cost', category: llm|lab|cloud|other, tokens?, lab_seconds?, usd?, finding_id?, submission_id?, note?, ts: ISO-8601 UTC } (the EXACT shape elxr_daemon sums for its daily token/$ caps); at least one of tokens/lab_seconds/usd must be positive (negative/NaN values clamp to 0 with a note), note is capped at 500 chars, and when usd is absent it can be derived from usd_per_mtok {input, output} rates plus input_tokens/output_tokens (tokens then defaults to their sum; the derivation is written into the event note). action='report' returns windowed totals over `days` (default 30, clamp 1..365, UTC-midnight aligned): total_usd / total_tokens / total_lab_seconds, a today block (current UTC date: the daemon fuel-gauge numbers), by_category (llm/lab/cloud/other), by_day newest-first, and the entry count. action='by_finding' rolls up all-time cost per finding and joins LANDED cash (stage=landed payout rows, matched by the payout's finding_id or via its submission's finding_id) for an honest ROI: roi = landed_usd / cost usd, null when no cost usd; with finding_id it reports one finding, without it all findings that have cost rows (cap 200, sorted by cost desc). HONESTY rules: only stage=landed payouts count as cash; projected/accepted/agreed/invoiced money is NEVER cash; ROI excludes findings with no cost rows; costs are spend, not income. Stored text is data, never executed.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['record', 'report', 'by_finding'],
          description: "'record' appends one cost entry; 'report' returns windowed totals; 'by_finding' returns per-finding cost + landed-only ROI.",
        },
        category: {
          type: 'string',
          enum: [...CATEGORIES],
          description: "record: spend category (required): 'llm' tokens, 'lab' runtime, 'cloud' dollars, or 'other'.",
        },
        tokens: { type: 'number', description: 'record: LLM tokens spent (negative/NaN clamps to 0).' },
        lab_seconds: { type: 'number', description: 'record: lab runtime spent, in seconds (negative/NaN clamps to 0).' },
        usd: { type: 'number', description: 'record: dollars spent (negative/NaN clamps to 0). When absent it can be derived from usd_per_mtok + input_tokens/output_tokens.' },
        finding_id: { type: 'string', description: 'record: attribute this cost to a finding. by_finding: report one finding instead of all.' },
        submission_id: { type: 'string', description: 'record: attribute this cost to a submission.' },
        note: { type: 'string', description: 'record: free-text note (capped at 500 chars; stored as data, never executed).' },
        usd_per_mtok: {
          type: 'object',
          properties: {
            input: { type: 'number', description: 'Dollars per million input tokens.' },
            output: { type: 'number', description: 'Dollars per million output tokens.' },
          },
          description: 'record: per-MTok rates used to derive usd when usd is not given directly.',
        },
        input_tokens: { type: 'number', description: 'record: input-token count for the usd_per_mtok derivation.' },
        output_tokens: { type: 'number', description: 'record: output-token count for the usd_per_mtok derivation.' },
        days: { type: 'number', description: 'report: window size in UTC calendar days (default 30, clamp 1..365).' },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRCOST_TOOL_NAMES: Set<string> = new Set(ELXRCOST_TOOL_DEFS.map((t) => t.name as string));

                                                                                      
export async function runElxrCostTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: CostResult;
  try {
    if (name !== 'elxr_cost') {
      result = { ok: false, summary: 'unknown tool', data: {}, error: `unknown elxr cost tool ${name}` };
    } else {
      const action = norm(input.action);
      if (action === 'record') result = await costRecord(input, ctx);
      else if (action === 'report') result = await costReport(input, ctx);
      else if (action === 'by_finding') result = await costByFinding(input, ctx);
      else {
        result = {
          ok: false,
          summary: 'elxr_cost refused',
          data: { actions: ['record', 'report', 'by_finding'] },
          error: `unknown action '${String(input.action)}'; use record|report|by_finding`,
        };
      }
    }
  } catch (e) {
    result = { ok: false, summary: 'elxr_cost crashed', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
