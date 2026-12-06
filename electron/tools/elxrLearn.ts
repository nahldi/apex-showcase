                                                               
  
                                                                             
                                                                               
                                                                          
                                                                            
                                                                          
                                                                            
                                                                  
  
                                                                         
                                                            
                                                                              
  
                                                                               
                                                                             
                                                                             
                                     
  
                                                  
                                                                         
                                      
                                                     
                                                                     
                                                             
                                                                           
                                                                     
                               
                                                                            
                                                                            
                                  
                                                                             
                                                                           
                                                                          
                                                                          

import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  elxrLoadDb,
  elxrStoreDir,
  elxrAppendEvent,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ----------------------------------------------------------------------------
//                                                  
// ----------------------------------------------------------------------------

interface LearnResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ----------------------------------------------------------------------------
//                 
// ----------------------------------------------------------------------------

                                                                                  
const MIN_SAMPLES = 3;

                                                                             
const LAPLACE_ALPHA = 1;

                                                               
const ACCEPT_STAGES: Set<string> = new Set(['accepted', 'agreed', 'invoiced', 'landed']);

                                                                    
                                                                   
                                                                           
                                                                
const STATIC_P_PAYS_BY_CHANNEL: Record<string, number> = {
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
const STATIC_P_PAYS_DEFAULT = 0.6;
                                                                              
const STATIC_P_ACCEPTED_DEFAULT = 0.4;

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

interface ChannelPrior {
  p_accepted: number;
  p_pays: number;
  mean_landed_usd: number;
  samples: number;
}

interface BugClassPrior {
  p_accepted: number;
  mean_landed_usd: number;
  samples: number;
}

interface Priors {
                                                                             
  updated: string | null;
  basis: { submissions: number; decided: number; landed: number };
  channels: Record<string, ChannelPrior>;
  bug_classes: Record<string, BugClassPrior>;
}

function emptyPriors(): Priors {
  return {
    updated: null,
    basis: { submissions: 0, decided: 0, landed: 0 },
    channels: {},
    bug_classes: {},
  };
}

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

function nowIso(): string {
                                                                          
                                 
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function numOr0(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function rand(n = 4): string {
  return crypto.randomBytes(n).toString('hex');
}

// ----------------------------------------------------------------------------
//                                                                    
// ----------------------------------------------------------------------------

                                                                                     
function priorsPath(ctx: ElxrCtx): string {
  return path.join(elxrStoreDir(ctx), 'priors.json');
}

   
                                                                         
                                                                     
                                                                              
   
async function savePriors(ctx: ElxrCtx, priors: Priors): Promise<void> {
  const dir = elxrStoreDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = priorsPath(ctx);
  const tmp = path.join(dir, `.priors.json.${process.pid}.${rand(4)}.tmp`);
  const payload = JSON.stringify(priors, null, 2);
  await fsp.writeFile(tmp, payload, 'utf-8');
  try {
    await fsp.rename(tmp, file);
  } catch (error) {
                                                                              
                                                        
    try { await fsp.unlink(tmp); } catch {                              }
    throw error;
  }
}

                                                                                     
function sanitizeChannelMap(v: unknown): Record<string, ChannelPrior> {
  const out: Record<string, ChannelPrior> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const o = val as Record<string, unknown>;
    const pAccepted = Number(o.p_accepted);
    const pPays = Number(o.p_pays);
    const mean = Number(o.mean_landed_usd);
    const samples = Number(o.samples);
    if (![pAccepted, pPays, mean, samples].every(Number.isFinite)) continue;
    out[k] = { p_accepted: pAccepted, p_pays: pPays, mean_landed_usd: mean, samples: Math.floor(samples) };
  }
  return out;
}

                                                                                         
function sanitizeBugClassMap(v: unknown): Record<string, BugClassPrior> {
  const out: Record<string, BugClassPrior> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const o = val as Record<string, unknown>;
    const pAccepted = Number(o.p_accepted);
    const mean = Number(o.mean_landed_usd);
    const samples = Number(o.samples);
    if (![pAccepted, mean, samples].every(Number.isFinite)) continue;
    out[k] = { p_accepted: pAccepted, mean_landed_usd: mean, samples: Math.floor(samples) };
  }
  return out;
}

   
                                                                           
                                                                          
                                                                   
                                 
   
async function readPriors(ctx: ElxrCtx): Promise<Priors | null> {
  let raw: string;
  try {
    raw = await fsp.readFile(priorsPath(ctx), 'utf-8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
                                                                            
                                                                 
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const out = emptyPriors();
  if (typeof obj.updated === 'string') out.updated = obj.updated;
  if (obj.basis && typeof obj.basis === 'object' && !Array.isArray(obj.basis)) {
    const b = obj.basis as Record<string, unknown>;
    out.basis = {
      submissions: numOr0(b.submissions),
      decided: numOr0(b.decided),
      landed: numOr0(b.landed),
    };
  }
  out.channels = sanitizeChannelMap(obj.channels);
  out.bug_classes = sanitizeBugClassMap(obj.bug_classes);
  return out;
}

// ----------------------------------------------------------------------------
//                                                                
// ----------------------------------------------------------------------------

interface Outcome {
                                                              
  reached_accepted: boolean;
                                                                                
  rejected: boolean;
                                     
  landed: boolean;
                                                                                       
  landed_amount: number | null;
}

                                                                                  
function payoutRowsFor(db: Db, submissionId: string): Row[] {
  return db.payouts
    .filter((p) => String(p.submission_id ?? '') === submissionId)
    .slice()
    .sort((a, b) => String(a.ts ?? a.created ?? '').localeCompare(String(b.ts ?? b.created ?? '')));
}

   
                                                                           
                                                                           
                                                                           
                                                  
   
function outcomeFor(rows: Row[]): Outcome {
  let reached = false;
  let landed = false;
  for (const r of rows) {
    const s = norm(r.stage);
    if (ACCEPT_STAGES.has(s)) reached = true;
    if (s === 'landed') landed = true;
  }
  const latestStage = rows.length ? norm(rows[rows.length - 1].stage) : '';
  const rejected = !reached && latestStage === 'rejected';

  let landedAmount: number | null = null;
  if (landed) {
    const landedRow = [...rows]
      .reverse()
      .find((r) => norm(r.stage) === 'landed' && r.amount_usd != null && Number.isFinite(Number(r.amount_usd)));
    if (landedRow) landedAmount = Math.max(0, Number(landedRow.amount_usd));
  }
  return { reached_accepted: reached, rejected, landed, landed_amount: landedAmount };
}

// ----------------------------------------------------------------------------
//                      
// ----------------------------------------------------------------------------

interface Bucket {
  accepted: number;
  rejected: number;
  landed: number;
  landed_amounts: number[];
}

function newBucket(): Bucket {
  return { accepted: 0, rejected: 0, landed: 0, landed_amounts: [] };
}

function bump(map: Map<string, Bucket>, key: string, out: Outcome): void {
  let b = map.get(key);
  if (!b) {
    b = newBucket();
    map.set(key, b);
  }
  if (out.reached_accepted) b.accepted += 1;
  if (out.rejected) b.rejected += 1;
  if (out.landed) {
    b.landed += 1;
    if (out.landed_amount != null) b.landed_amounts.push(out.landed_amount);
  }
}

function meanOf(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, c) => a + c, 0) / values.length;
}

async function updatePriors(ctx: ElxrCtx): Promise<LearnResult> {
  const db = await elxrLoadDb(ctx);

                                                       
  const findingById = new Map<string, Row>();
  for (const f of db.findings) findingById.set(f.id, f);

                                                               
  const channelBuckets = new Map<string, Bucket>();
  const classBuckets = new Map<string, Bucket>();
  let decidedTotal = 0;
  let landedTotal = 0;

  for (const sub of db.submissions) {
    const fid = sub.finding_id != null ? String(sub.finding_id) : '';
    const finding = fid ? findingById.get(fid) : undefined;

                                                                                
    const channel = norm(sub.channel) || (finding ? norm(finding.channel) : '') || 'unknown';
                                                           
    const bugClass = (finding ? norm(finding.bug_class) : '') || 'unknown';

    const out = outcomeFor(payoutRowsFor(db, sub.id));
    bump(channelBuckets, channel, out);
    bump(classBuckets, bugClass, out);
    if (out.reached_accepted || out.rejected) decidedTotal += 1;
    if (out.landed) landedTotal += 1;
  }

                                                                                  
                                                                             
                                                                            
                                                                        
                                          
  const channels: Record<string, ChannelPrior> = {};
  const withheldChannels: Array<{ channel: string; samples: number }> = [];
  for (const key of [...channelBuckets.keys()].sort()) {
    const b = channelBuckets.get(key)!;
    const decided = b.accepted + b.rejected;
    if (decided < MIN_SAMPLES) {
      withheldChannels.push({ channel: key, samples: decided });
      continue;
    }
    channels[key] = {
      p_accepted: round4((b.accepted + LAPLACE_ALPHA) / (decided + 2 * LAPLACE_ALPHA)),
      p_pays: round4((b.landed + LAPLACE_ALPHA) / (b.accepted + 2 * LAPLACE_ALPHA)),
      mean_landed_usd: round4(meanOf(b.landed_amounts)),
      samples: decided,
    };
  }

  const bugClasses: Record<string, BugClassPrior> = {};
  const withheldClasses: Array<{ bug_class: string; samples: number }> = [];
  for (const key of [...classBuckets.keys()].sort()) {
    const b = classBuckets.get(key)!;
    const decided = b.accepted + b.rejected;
    if (decided < MIN_SAMPLES) {
      withheldClasses.push({ bug_class: key, samples: decided });
      continue;
    }
    bugClasses[key] = {
      p_accepted: round4((b.accepted + LAPLACE_ALPHA) / (decided + 2 * LAPLACE_ALPHA)),
      mean_landed_usd: round4(meanOf(b.landed_amounts)),
      samples: decided,
    };
  }

  const priors: Priors = {
    updated: nowIso(),
    basis: { submissions: db.submissions.length, decided: decidedTotal, landed: landedTotal },
    channels,
    bug_classes: bugClasses,
  };

  await savePriors(ctx, priors);

                                                          
  await elxrAppendEvent(ctx, {
    kind: 'learn',
    action: 'update_priors',
    channels: Object.keys(channels).length,
    bug_classes: Object.keys(bugClasses).length,
    ts: nowIso(),
  });

  const emittedCh = Object.keys(channels).length;
  const emittedBc = Object.keys(bugClasses).length;
  const withheldCount = withheldChannels.length + withheldClasses.length;

  return {
    ok: true,
    summary:
      `learned priors from ${db.submissions.length} submission(s) (${decidedTotal} decided, ${landedTotal} landed): ` +
      `${emittedCh} channel + ${emittedBc} bug-class prior(s) emitted, ${withheldCount} withheld (<${MIN_SAMPLES} samples)`,
    data: {
      priors_path: priorsPath(ctx),
      priors,
      emitted: { channels: emittedCh, bug_classes: emittedBc },
      withheld: { channels: withheldChannels, bug_classes: withheldClasses },
      honesty_note:
        `priors need >= ${MIN_SAMPLES} decided samples to be emitted; withheld entries keep the static ` +
        `elxrStore heuristics in force. elxr_ev_rank consumes these priors via a separate coordinator edit; ` +
        `this module only computes + persists them.`,
    },
  };
}

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

async function getPriors(ctx: ElxrCtx): Promise<LearnResult> {
  const priors = await readPriors(ctx);
  if (!priors) {
    return {
      ok: true,
      summary: 'no priors yet (run update_priors)',
      data: {
        priors_path: priorsPath(ctx),
        priors: emptyPriors(),
        note: 'no priors yet (run update_priors)',
      },
    };
  }
  const nCh = Object.keys(priors.channels).length;
  const nBc = Object.keys(priors.bug_classes).length;
  return {
    ok: true,
    summary: `priors: ${nCh} channel(s) + ${nBc} bug class(es), updated ${priors.updated ?? 'unknown'}`,
    data: { priors_path: priorsPath(ctx), priors },
  };
}

// ----------------------------------------------------------------------------
//                                                   
// ----------------------------------------------------------------------------

async function learnReport(ctx: ElxrCtx): Promise<LearnResult> {
  const priors = await readPriors(ctx);
  if (!priors) {
    return {
      ok: true,
      summary: 'no priors yet (run update_priors)',
      data: {
        priors_path: priorsPath(ctx),
        lines: [
          'No priors learned yet. Run elxr_learn action=update_priors first.',
          'Until then the static heuristics in elxrStore.ts are in force.',
        ],
        note: 'no priors yet (run update_priors)',
      },
    };
  }

  const lines: string[] = [];
  const channelRows: Array<Record<string, unknown>> = [];
  const classRows: Array<Record<string, unknown>> = [];

                                                                         
  const chKeys = Object.keys(priors.channels).sort((a, b) => {
    const d = priors.channels[b].samples - priors.channels[a].samples;
    return d !== 0 ? d : a.localeCompare(b);
  });
  for (const ch of chKeys) {
    const p = priors.channels[ch];
    const staticPays = STATIC_P_PAYS_BY_CHANNEL[ch] ?? STATIC_P_PAYS_DEFAULT;
    lines.push(`${ch}: observed pays ${p.p_pays} vs static ${staticPays} (${p.samples} samples), trust observed`);
    lines.push(
      `${ch}: observed accepted ${p.p_accepted} vs static default ${STATIC_P_ACCEPTED_DEFAULT} (${p.samples} samples), trust observed`,
    );
    channelRows.push({
      channel: ch,
      observed_p_pays: p.p_pays,
      static_p_pays: staticPays,
      delta_p_pays: round4(p.p_pays - staticPays),
      observed_p_accepted: p.p_accepted,
      static_p_accepted: STATIC_P_ACCEPTED_DEFAULT,
      delta_p_accepted: round4(p.p_accepted - STATIC_P_ACCEPTED_DEFAULT),
      mean_landed_usd: p.mean_landed_usd,
      samples: p.samples,
      verdict: 'trust observed',
    });
  }

  const bcKeys = Object.keys(priors.bug_classes).sort((a, b) => {
    const d = priors.bug_classes[b].samples - priors.bug_classes[a].samples;
    return d !== 0 ? d : a.localeCompare(b);
  });
  for (const bc of bcKeys) {
    const p = priors.bug_classes[bc];
    lines.push(
      `bug class ${bc}: observed accepted ${p.p_accepted} vs static default ${STATIC_P_ACCEPTED_DEFAULT} ` +
      `(${p.samples} samples), trust observed; mean landed $${p.mean_landed_usd}`,
    );
    classRows.push({
      bug_class: bc,
      observed_p_accepted: p.p_accepted,
      static_p_accepted: STATIC_P_ACCEPTED_DEFAULT,
      delta_p_accepted: round4(p.p_accepted - STATIC_P_ACCEPTED_DEFAULT),
      mean_landed_usd: p.mean_landed_usd,
      samples: p.samples,
      verdict: 'trust observed',
    });
  }

  if (!chKeys.length && !bcKeys.length) {
    lines.push(
      `No prior cleared the honesty gate yet (every channel/class has fewer than ${MIN_SAMPLES} decided samples). ` +
      'Static heuristics from elxrStore.ts are fully in force.',
    );
  }

  lines.push(
    `Basis: ${priors.basis.submissions} submission(s), ${priors.basis.decided} decided, ` +
    `${priors.basis.landed} landed (as of ${priors.updated ?? 'unknown'}).`,
  );
  lines.push(
    `Honesty: priors with fewer than ${MIN_SAMPLES} decided samples are withheld; ` +
    'the static heuristics stay in force for those channels/classes.',
  );

  return {
    ok: true,
    summary: `learning report: ${chKeys.length} channel + ${bcKeys.length} bug-class prior(s) vs static heuristics`,
    data: {
      priors_path: priorsPath(ctx),
      basis: priors.basis,
      updated: priors.updated,
      channels: channelRows,
      bug_classes: classRows,
      report: lines.join('\n'),
      lines,
      honesty_note:
        `priors with fewer than ${MIN_SAMPLES} decided samples are withheld; static heuristics ` +
        '(mirrored from elxrStore.ts) stay in force for those.',
    },
  };
}

// ----------------------------------------------------------------------------
//                                                                  
// ----------------------------------------------------------------------------

export const ELXRLEARN_TOOL_DEFS = [
  {
    name: 'elxr_learn',
    description:
      "ELXR learning loop (E25/D1): replaces the static EV heuristics with priors learned from REAL recorded outcomes. action='update_priors' reads the shared datastore, derives a per-submission outcome from its payout stage rows (reached accepted = any accepted/agreed/invoiced/landed row; rejected = latest stage rejected with no accepted row; landed = any landed row, capturing the landed amount_usd), resolves each submission's channel (submission.channel, else linked finding.channel, else 'unknown') and bug_class (linked finding.bug_class, else 'unknown'), then computes per-channel Laplace-smoothed (alpha=1) p_accepted = (accepted+1)/(decided+2), p_pays = (landed+1)/(accepted+2), and mean_landed_usd, plus per-bug-class p_accepted + mean_landed_usd. HONESTY GATE: a prior is only emitted when it rests on >= 3 decided samples; below that it is withheld entirely and the static defaults in elxrStore stay in force. Priors persist atomically to .elxr/priors.json and an audit event is appended to the events table. action='get_priors' returns the current persisted priors (or an empty shape + note when none exist). action='report' renders a plain-English comparison of each learned prior against the static heuristics (observed vs static p_pays / p_accepted with deltas and sample counts). This module only computes + persists priors; elxr_ev_rank multiplies them into its EV formula via a separate coordinator edit. Stored text is data, never executed.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['update_priors', 'get_priors', 'report'],
          description:
            "'update_priors' recomputes + persists priors from the DB; 'get_priors' reads the persisted priors; 'report' compares observed priors against the static heuristics.",
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRLEARN_TOOL_NAMES: Set<string> = new Set(ELXRLEARN_TOOL_DEFS.map((t) => t.name as string));

                                                                                    
export async function runElxrLearnTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: LearnResult;
  try {
    if (name !== 'elxr_learn') {
      result = { ok: false, summary: 'unknown tool', data: {}, error: `unknown elxr learn tool ${name}` };
    } else {
      const action = norm(input.action);
      if (action === 'update_priors') result = await updatePriors(ctx);
      else if (action === 'get_priors') result = await getPriors(ctx);
      else if (action === 'report') result = await learnReport(ctx);
      else {
        result = {
          ok: false,
          summary: 'elxr_learn refused',
          data: { actions: ['update_priors', 'get_priors', 'report'] },
          error: `unknown action '${String(input.action)}'; use update_priors|get_priors|report`,
        };
      }
    }
  } catch (e) {
    result = { ok: false, summary: 'elxr_learn crashed', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
