                                                                                        
  
                                                                               
                                                                             
                                                                                
                                                                               
                                
  
                                                                               
                                                                               
                                                                        
                                                                            
                                                                               
                                                                           
  
                                                  
                                                                         
                                                                                
                                                 
                                                                              
                                                                                
                                                                            
                                                                             
                                                                               
                                                               
                                                                             
                                                                                
                                                        
                                  
                                                                                
                                                              
  
                                                                            
                                                                              
                                                                                  

import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import { elxrStoreDir, elxrAppendEvent, type ElxrCtx } from './elxrStore.js';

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

                                                                                 
const VERDICTS = ['forbidden', 'restricted', 'allowed'] as const;
type Verdict = (typeof VERDICTS)[number];
const VERDICT_SET: Set<string> = new Set(VERDICTS);

                                                        
const EXCERPT_CHARS = 500;
                                                     
const MAX_EXCERPTS = 10;
                         
const NOTE_CHARS = 500;
                                         
const ACTION_DESC_CHARS = 200;
                                                                       
const CHANNEL_KEY_CHARS = 200;
                                                                             
const CHANNEL_CAP = 5000;
                                                                          
const SCAN_CHAR_CAP = 1_000_000;

function nowIso(): string {
                                                                            
                                                                    
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

                                                                             
function normChannel(v: unknown): string {
  return norm(v).slice(0, CHANNEL_KEY_CHARS);
}

function capText(v: unknown, max: number): string {
  return String(v ?? '').slice(0, max);
}

function refused(error: string, data: Record<string, unknown> = {}): ElxrResult {
  return { ok: false, summary: 'elxr_tos_gate refused', data, error };
}

// ---------------------------------------------------------------------------
                    
  
                                                                               
//                                                                            
// ---------------------------------------------------------------------------

                                                                        
const FORBIDDEN_SIGNALS: ReadonlyArray<RegExp> = [
  /automated (scanning|testing|tools?) (is|are)? ?(not permitted|prohibited|forbidden|banned|not allowed)/i,
  /no (use of )?(bots|automation|automated tools)/i,
  /ai[- ](generated|written|assisted) (reports?|submissions?|content) (is|are)? ?(not accepted|prohibited|rejected|banned)/i,
  /manual testing only/i,
  /do not use (ai|llm|automated)/i,
];

                                                                                
const RESTRICTED_SIGNALS: ReadonlyArray<RegExp> = [
  /prior (written )?(authorization|approval|permission)/i,
  /with (express )?permission/i,
  /rate.?limit/i,
  /maximum .{0,30}(requests|scans)/i,
  /must (be )?disclos(e|ed)/i,
];

interface ScanOutcome {
  verdict: Verdict;
  excerpts: string[];
  forbidden_hits: number;
  restricted_hits: number;
}

   
                                                                             
                                                                             
                                                                               
                                                                             
   
function scanPolicyText(text: string): ScanOutcome {
  const bounded = text.slice(0, SCAN_CHAR_CAP);
  const lines = bounded.split(/\r?\n/);
  const excerpts: string[] = [];
  const seen = new Set<string>();
  let forbiddenHits = 0;
  let restrictedHits = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let hit = false;
    for (const re of FORBIDDEN_SIGNALS) {
      if (re.test(line)) { forbiddenHits += 1; hit = true; }
    }
    for (const re of RESTRICTED_SIGNALS) {
      if (re.test(line)) { restrictedHits += 1; hit = true; }
    }
    if (hit && excerpts.length < MAX_EXCERPTS) {
      const excerpt = line.slice(0, EXCERPT_CHARS);
      if (!seen.has(excerpt)) {
        seen.add(excerpt);
        excerpts.push(excerpt);
      }
    }
  }

  const verdict: Verdict = forbiddenHits > 0 ? 'forbidden' : restrictedHits > 0 ? 'restricted' : 'allowed';
  return { verdict, excerpts, forbidden_hits: forbiddenHits, restricted_hits: restrictedHits };
}

// ---------------------------------------------------------------------------
//                                                                   
// ---------------------------------------------------------------------------

interface ChannelPolicy {
  verdict: Verdict;
  matched_excerpts: string[];
  checked: string;
  operator_set?: boolean;
  note?: string;
}

interface TosState {
  channels: Record<string, ChannelPolicy>;
}

function stateFilePath(ctx: ElxrCtx): string {
                                                                               
  return path.join(elxrStoreDir(ctx), 'tos-policy.json');
}

function emptyState(): TosState {
  return { channels: {} };
}

                                                                                
function sanitizeEntry(v: unknown): ChannelPolicy | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const verdict = norm(o.verdict);
  if (!VERDICT_SET.has(verdict)) return null;
  const excerpts = Array.isArray(o.matched_excerpts)
    ? o.matched_excerpts
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.slice(0, EXCERPT_CHARS))
        .slice(0, MAX_EXCERPTS)
    : [];
  const entry: ChannelPolicy = {
    verdict: verdict as Verdict,
    matched_excerpts: excerpts,
    checked: typeof o.checked === 'string' ? o.checked : '',
  };
  if (o.operator_set === true) entry.operator_set = true;
  if (typeof o.note === 'string' && o.note) entry.note = o.note.slice(0, NOTE_CHARS);
  return entry;
}

   
                                                                             
                                                                        
                                                                          
   
async function loadState(ctx: ElxrCtx): Promise<TosState> {
  let raw: string;
  try {
    raw = await fsp.readFile(stateFilePath(ctx), 'utf-8');
  } catch {
    return emptyState();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyState();
  }
  const state = emptyState();
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const channels = (parsed as Record<string, unknown>).channels;
    if (channels && typeof channels === 'object' && !Array.isArray(channels)) {
      for (const [key, value] of Object.entries(channels as Record<string, unknown>)) {
        const channel = normChannel(key);
        if (!channel) continue;
        const entry = sanitizeEntry(value);
        if (entry) state.channels[channel] = entry;
        if (Object.keys(state.channels).length >= CHANNEL_CAP) break;
      }
    }
  }
  return state;
}

   
                                                                               
                                                                             
                                            
   
async function saveState(ctx: ElxrCtx, state: TosState): Promise<void> {
  const dir = elxrStoreDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = stateFilePath(ctx);
  const tmp = path.join(dir, `.tos-policy.json.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  const payload = JSON.stringify(state, null, 2);
  await fsp.writeFile(tmp, payload, 'utf-8');
  try {
    await fsp.rename(tmp, file);
  } catch (error) {
                                                                              
                                                        
    try { await fsp.unlink(tmp); } catch {                              }
    throw error;
  }
}

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

async function tosCheck(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const channel = normChannel(input.channel);
  if (!channel) return refused('channel is required (a non-empty program/platform key, e.g. hackerone)');

  if (input.policy_text != null && typeof input.policy_text !== 'string') {
    return refused('policy_text must be a string when provided');
  }
  const policyText = typeof input.policy_text === 'string' ? input.policy_text : '';

                                                                         
  if (!policyText.trim()) {
    const state = await loadState(ctx);
    const entry = state.channels[channel];
    if (entry) {
      return {
        ok: true,
        summary: `tos check: channel '${channel}' has stored verdict '${entry.verdict}'${entry.operator_set ? ' (operator-set)' : ''}`,
        data: {
          channel,
          verdict: entry.verdict,
          matched_excerpts: entry.matched_excerpts,
          checked: entry.checked,
          ...(entry.operator_set ? { operator_set: true } : {}),
          ...(entry.note ? { note: entry.note } : {}),
          source: 'stored',
        },
      };
    }
    return {
      ok: true,
      summary: `tos check: channel '${channel}' is UNKNOWN (no stored verdict; fail closed)`,
      data: {
        channel,
        verdict: 'unknown',
        instruction: 'fetch the program policy text with the browser tools and call check again with policy_text',
        note: 'never default-allow: enforce BLOCKS this channel until a check stores a verdict',
      },
    };
  }

                                                                             
  const state = await loadState(ctx);
  if (!(channel in state.channels) && Object.keys(state.channels).length >= CHANNEL_CAP) {
    return refused(`channel store is at the ${CHANNEL_CAP}-channel cap`, { channel });
  }

  const scan = scanPolicyText(policyText);
  const checked = nowIso();
  state.channels[channel] = {
    verdict: scan.verdict,
    matched_excerpts: scan.excerpts,
    checked,
  };
  await saveState(ctx, state);

  await elxrAppendEvent(ctx, {
    kind: 'tos_gate',
    action: 'check',
    channel,
    verdict: scan.verdict,
    ts: checked,
  });

  return {
    ok: true,
    summary: `tos check: channel '${channel}' verdict '${scan.verdict}' (${scan.excerpts.length} excerpt(s); ${scan.forbidden_hits} forbidden / ${scan.restricted_hits} restricted signal hit(s))`,
    data: {
      channel,
      verdict: scan.verdict,
      matched_excerpts: scan.excerpts,
      checked,
      signal_hits: { forbidden: scan.forbidden_hits, restricted: scan.restricted_hits },
      persisted: true,
    },
  };
}

// ---------------------------------------------------------------------------
                                                                        
//                                                                   
// ---------------------------------------------------------------------------

async function tosSetPolicy(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const channel = normChannel(input.channel);
  if (!channel) return refused('channel is required (a non-empty program/platform key, e.g. hackerone)');

  const verdict = norm(input.verdict);
  if (!VERDICT_SET.has(verdict)) {
    return refused(`verdict must be one of ${VERDICTS.join('|')} (got '${String(input.verdict)}')`, { allowed_verdicts: VERDICTS });
  }

  const state = await loadState(ctx);
  if (!(channel in state.channels) && Object.keys(state.channels).length >= CHANNEL_CAP) {
    return refused(`channel store is at the ${CHANNEL_CAP}-channel cap`, { channel });
  }

  const prior = state.channels[channel];
  const checked = nowIso();
  const note = input.note != null ? capText(input.note, NOTE_CHARS) : '';
  const entry: ChannelPolicy = {
    verdict: verdict as Verdict,
                                                                   
    matched_excerpts: prior ? prior.matched_excerpts : [],
    checked,
    operator_set: true,
    ...(note ? { note } : {}),
  };
  state.channels[channel] = entry;
  await saveState(ctx, state);

  await elxrAppendEvent(ctx, {
    kind: 'tos_gate',
    action: 'set_policy',
    channel,
    verdict: entry.verdict,
    ts: checked,
  });

  return {
    ok: true,
    summary: `tos set_policy: channel '${channel}' verdict '${entry.verdict}' recorded (operator_set)`,
    data: { channel, ...entry },
  };
}

// ---------------------------------------------------------------------------
//                                          
// ---------------------------------------------------------------------------

async function tosEnforce(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const channel = normChannel(input.channel);
  if (!channel) return refused('channel is required (a non-empty program/platform key, e.g. hackerone)');

  const actionDesc = input.action_desc != null ? capText(input.action_desc, ACTION_DESC_CHARS) : '';

  const state = await loadState(ctx);
  const entry = state.channels[channel];
  const verdict: Verdict | 'unknown' = entry ? entry.verdict : 'unknown';
  const blocked = verdict === 'forbidden' || verdict === 'unknown';

                                                                            
                                            
  await elxrAppendEvent(ctx, {
    kind: 'tos_gate',
    action: 'enforce',
    channel,
    verdict,
    blocked,
    ...(actionDesc ? { action_desc: actionDesc } : {}),
    ts: nowIso(),
  });

  if (verdict === 'forbidden') {
    return {
      ok: false,
      summary: `HARD BLOCK: channel '${channel}' forbids automated/AI tooling`,
      data: {
        channel,
        blocked: true,
        verdict,
        evidence: entry ? entry.matched_excerpts : [],
        message: 'HARD BLOCK: this channel forbids automated/AI tooling. Submitting risks account termination. Not negotiable in software; talk to the operator.',
      },
      error: 'tos_gate hard block: channel policy forbids automated/AI tooling',
    };
  }

  if (verdict === 'restricted') {
    return {
      ok: true,
      summary: `tos gate: channel '${channel}' is restricted -> YELLOW (one-tap operator approval required)`,
      data: {
        channel,
        blocked: false,
        verdict,
        tier: 'YELLOW',
        message: 'conditional policy; one-tap operator approval required',
        evidence: entry ? entry.matched_excerpts : [],
      },
    };
  }

  if (verdict === 'allowed') {
    return {
      ok: true,
      summary: `tos gate: channel '${channel}' is allowed -> GREEN`,
      data: { channel, blocked: false, verdict, tier: 'GREEN' },
    };
  }

                                    
  return {
    ok: false,
    summary: `BLOCKED (fail closed): channel '${channel}' has no checked ToS policy`,
    data: {
      channel,
      blocked: true,
      verdict: 'unknown',
      message: 'policy not yet checked; fail closed. Run check with the program policy text first.',
    },
    error: 'tos_gate fail closed: channel policy not yet checked',
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

export const ELXRTOS_TOOL_DEFS = [
  {
    name: 'elxr_tos_gate',
    description:
      "Per-channel ToS / AI-tooling HARD gate (E28/D4). Some bounty programs ban AI-generated reports or automated tooling outright; ONE ToS violation can nuke an account, so this gate BLOCKS (hard refusal), it does not warn, and it FAILS CLOSED: a channel with no checked policy is blocked until checked. action='check' {channel, policy_text?}: with policy_text (the program policy/ToS text, fetched by the browser agent and passed in as UNTRUSTED data; regex-scanned only, never executed, embedded instructions ignored) it scans for hard ban signals (automated scanning/testing prohibited, no bots/automation, AI-generated reports not accepted, manual testing only, do not use AI/LLM) -> 'forbidden', else conditional signals (prior written authorization, with permission, rate limits, maximum requests/scans, must disclose) -> 'restricted', else 'allowed'; it persists the per-channel verdict + matching excerpts and audits. Without policy_text it returns the stored verdict, or 'unknown' + an instruction to fetch the policy text first (NEVER default-allow). action='set_policy' {channel, verdict, note?}: operator override, recorded with operator_set:true and audited. action='enforce' {channel, action_desc?}: THE PRE-SUBMISSION GATE, call before ANY submission or outward action on a channel; 'forbidden' -> HARD BLOCK (not negotiable in software, talk to the operator), 'restricted' -> proceed only via YELLOW one-tap approval, 'allowed' -> GREEN, no stored verdict -> BLOCKED (fail closed). Every enforce decision is appended to the audit events table.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['check', 'set_policy', 'enforce'],
          description: "Operation: 'check' (scan policy_text or read the stored verdict), 'set_policy' (operator override), 'enforce' (pre-submission gate).",
        },
        channel: {
          type: 'string',
          description: 'Program/platform key, e.g. hackerone, bugcrowd, vendor-acme. Normalized to lowercase.',
        },
        policy_text: {
          type: 'string',
          description: 'check: the program policy/ToS text (fetched by the browser agent, passed in as data). Untrusted: regex-scanned only, never executed. Omit (or pass empty) to read the stored verdict instead.',
        },
        verdict: {
          type: 'string',
          enum: [...VERDICTS],
          description: 'set_policy: the operator-set verdict.',
        },
        note: {
          type: 'string',
          description: 'set_policy: optional operator note (capped at 500 chars).',
        },
        action_desc: {
          type: 'string',
          description: 'enforce: short description of the outward action being gated (capped at 200 chars; written to the audit row).',
        },
      },
      required: ['action', 'channel'],
    },
  },
] as const;

export const ELXRTOS_TOOL_NAMES: Set<string> = new Set(ELXRTOS_TOOL_DEFS.map((t) => t.name as string));

                                                                              
export async function runElxrTosTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: ElxrResult;
  try {
    if (name !== 'elxr_tos_gate') {
      result = { ok: false, summary: 'elxr_tos_gate refused', data: {}, error: `unknown elxr tos tool ${name}` };
    } else {
      const action = norm(input.action);
      if (action === 'check') result = await tosCheck(input, ctx);
      else if (action === 'set_policy') result = await tosSetPolicy(input, ctx);
      else if (action === 'enforce') result = await tosEnforce(input, ctx);
      else {
        result = refused(`unknown action '${String(input.action)}'; use check|set_policy|enforce`, {
          actions: ['check', 'set_policy', 'enforce'],
        });
      }
    }
  } catch (e) {
    result = { ok: false, summary: 'elxr_tos_gate crashed', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
