                                                                                       
  
                                                                                
                                                                           
                                                                              
                                                                                
                                                                             
                                                                               
                                                                           
                                                                             
                                                                                
  
                                                  
                                                                         
                                      
                                                                             
                                                                   
                                                                        
                             
                                                     
                                                                            
                                                                               
                                                                            
                                                              
                                                                              
                                                                               
                                                                    
                                                                         
  
                                                                          
                                                                              
                                                                              
                                                                              
                                                 
                                                                            
                                                                     
                                                                           
                                                                 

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

                                                                                
const STATE_FILE = 'session-health.json';

                                                                                
const EXCERPT_CAP = 500;

                                                                                
const EVIDENCE_INTAKE_CAP = 10_000;

                                                                       
const CHANNEL_KEY_CAP = 100;

                                                                   
const MAX_CHANNELS = 200;

                                                                           
const STALE_AFTER_HOURS = 24;
const STALE_AFTER_MS = STALE_AFTER_HOURS * 60 * 60 * 1000;

                                                                                        
const ESCALATE_AFTER_FAILURES = 2;

                                                                                      
const KNOWN_CHANNELS = ['hackerone', 'bugcrowd', 'intigriti', 'huntr', 'github', 'gmail', 'other'] as const;

const CHANNEL_STATES = ['healthy', 'expired', 'reauth_failed', 'unknown'] as const;
type ChannelState = (typeof CHANNEL_STATES)[number];
const CHANNEL_STATE_SET: Set<string> = new Set(CHANNEL_STATES);

                                                                            
const MARKABLE_STATES = ['healthy', 'expired', 'reauth_failed'] as const;

                                                                             
                                                                               
                                                               
const LOGIN_URL_RE = /\/(log[-_]?in|sign[-_]?in|sessions\/new|auth|sso)([\/?#]|$)/i;
                                                                      
const LOGIN_TEXT_RE = /sign in|log in|session (has )?expired|verify (it'?s )?you|authentication required/i;

                                                                         
const REAUTH_HOW =
  'load stored cookies/headers from the auth_scope vault, mint a TOTP via auth_totp when the login asks for 2FA, re-probe after';
const ESCALATE_REASON = 'auto-reauth failing repeatedly, needs a human';

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

function nowIso(): string {
                                                                               
                                                
  return new Date().toISOString();
}

function rand(n = 4): string {
  return crypto.randomBytes(n).toString('hex');
}

                                                                              
function normChannel(v: unknown): string {
  return String(v ?? '').trim().toLowerCase().slice(0, CHANNEL_KEY_CAP);
}

                                                      
function capText(v: unknown, cap: number): string {
  if (typeof v !== 'string') return '';
  return v.length > cap ? v.slice(0, cap) : v;
}

// ---------------------------------------------------------------------------
                                             
  
                                                                   
//                                                                                    
// ---------------------------------------------------------------------------

interface ChannelHealth {
  state: ChannelState;
  last_probe: string;
  last_healthy?: string;
  consecutive_failures: number;
  note?: string;
  evidence_excerpt?: string;
}

interface HealthFile {
  channels: Record<string, ChannelHealth>;
}

function stateFilePath(ctx: ElxrCtx): string {
  return path.join(elxrStoreDir(ctx), STATE_FILE);
}

function emptyState(): HealthFile {
  return { channels: {} };
}

                                                                               
function coerceChannel(v: unknown): ChannelHealth | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const state: ChannelState =
    typeof o.state === 'string' && CHANNEL_STATE_SET.has(o.state) ? (o.state as ChannelState) : 'unknown';
  const fails = Number(o.consecutive_failures);
  const out: ChannelHealth = {
    state,
    last_probe: typeof o.last_probe === 'string' ? o.last_probe : '',
    consecutive_failures: Number.isFinite(fails) && fails > 0 ? Math.floor(fails) : 0,
  };
  if (typeof o.last_healthy === 'string' && o.last_healthy) out.last_healthy = o.last_healthy;
  if (typeof o.note === 'string' && o.note) out.note = capText(o.note, EXCERPT_CAP);
  if (typeof o.evidence_excerpt === 'string' && o.evidence_excerpt) {
    out.evidence_excerpt = capText(o.evidence_excerpt, EXCERPT_CAP);
  }
  return out;
}

                                                                             
async function loadState(ctx: ElxrCtx): Promise<HealthFile> {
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
  const out = emptyState();
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const ch = (parsed as Record<string, unknown>).channels;
    if (ch && typeof ch === 'object' && !Array.isArray(ch)) {
      for (const [k, v] of Object.entries(ch as Record<string, unknown>)) {
        const key = normChannel(k);
        if (!key) continue;
        const entry = coerceChannel(v);
        if (entry) out.channels[key] = entry;
      }
    }
  }
  return out;
}

   
                                                                                
                                                                        
                                                                          
                       
   
async function saveState(ctx: ElxrCtx, state: HealthFile): Promise<void> {
  const dir = elxrStoreDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = stateFilePath(ctx);
  const tmp = path.join(dir, `.${STATE_FILE}.${process.pid}.${rand(4)}.tmp`);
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

interface ProbeEvidence {
  status_code?: number;
  final_url?: string;
  title?: string;
  body_excerpt?: string;
}

                                                                          
function readEvidence(v: unknown): { ev: ProbeEvidence; has: boolean } {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ev: {}, has: false };
  const o = v as Record<string, unknown>;
  const ev: ProbeEvidence = {};
  let has = false;
  if (o.status_code != null) {
    const code = Number(o.status_code);
    if (Number.isFinite(code)) {
      ev.status_code = Math.floor(code);
      has = true;
    }
  }
  if (typeof o.final_url === 'string' && o.final_url.trim()) {
    ev.final_url = capText(o.final_url, EVIDENCE_INTAKE_CAP);
    has = true;
  }
  if (typeof o.title === 'string' && o.title.trim()) {
    ev.title = capText(o.title, EVIDENCE_INTAKE_CAP);
    has = true;
  }
  if (typeof o.body_excerpt === 'string' && o.body_excerpt.trim()) {
    ev.body_excerpt = capText(o.body_excerpt, EVIDENCE_INTAKE_CAP);
    has = true;
  }
  return { ev, has };
}

type Verdict = 'healthy' | 'expired' | 'unknown';

   
                         
                                                                       
                                                                         
                                                              
                                                             
   
function classifyEvidence(ev: ProbeEvidence, has: boolean): { verdict: Verdict; signals: string[] } {
  if (!has) return { verdict: 'unknown', signals: ['no evidence fields provided'] };

  const signals: string[] = [];
  if (ev.status_code === 401 || ev.status_code === 403) {
    signals.push(`status_code ${ev.status_code} (auth rejected)`);
  }
  if (ev.final_url && LOGIN_URL_RE.test(ev.final_url)) {
    signals.push('final_url landed on a login/sign-in/sso path');
  }
  if ((ev.title || ev.body_excerpt) && LOGIN_TEXT_RE.test(`${ev.title ?? ''}\n${ev.body_excerpt ?? ''}`)) {
    signals.push('title/body wording matches sign-in / session-expired / verify-you');
  }
  if (signals.length > 0) return { verdict: 'expired', signals };

  if (ev.status_code != null && ev.status_code >= 200 && ev.status_code < 300) {
    return { verdict: 'healthy', signals: [`status_code ${ev.status_code} (2xx) with no login signal`] };
  }
  return { verdict: 'unknown', signals: ['no expired signal, but no 2xx status_code either'] };
}

                                                                                   
function buildExcerpt(ev: ProbeEvidence): string {
  const parts: string[] = [];
  if (ev.status_code != null) parts.push(`status=${ev.status_code}`);
  if (ev.final_url) parts.push(`url=${ev.final_url}`);
  if (ev.title) parts.push(`title=${ev.title}`);
  if (ev.body_excerpt) parts.push(`body=${ev.body_excerpt}`);
  return capText(parts.join(' | '), EXCERPT_CAP);
}

// ---------------------------------------------------------------------------
//                                                            
// ---------------------------------------------------------------------------

type RecommendedAction =
  | { action: 'none' }
  | { action: 'probe_again_with_evidence' }
  | { action: 'reauth'; tier: 'GREEN'; how: string }
  | { action: 'escalate_operator'; tier: 'YELLOW'; reason: string };

   
                                                                          
                                                                             
                                                                             
   
function recommend(verdict: Verdict, prevState: ChannelState, failures: number): RecommendedAction {
  if (verdict === 'healthy') return { action: 'none' };
  if (verdict === 'unknown') return { action: 'probe_again_with_evidence' };
  if (failures >= ESCALATE_AFTER_FAILURES || prevState === 'reauth_failed') {
    return { action: 'escalate_operator', tier: 'YELLOW', reason: ESCALATE_REASON };
  }
  return { action: 'reauth', tier: 'GREEN', how: REAUTH_HOW };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

                                                                                     
function ensureChannel(state: HealthFile, channel: string): ChannelHealth | null {
  const existing = state.channels[channel];
  if (existing) return existing;
  if (Object.keys(state.channels).length >= MAX_CHANNELS) return null;
  const fresh: ChannelHealth = { state: 'unknown', last_probe: '', consecutive_failures: 0 };
  state.channels[channel] = fresh;
  return fresh;
}

async function probe(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const channel = normChannel(input.channel);
  if (!channel) {
    return {
      ok: false,
      summary: 'elxr_session_health refused',
      data: { known_channels: KNOWN_CHANNELS },
      error: 'channel is required (any nonempty string; normalized lowercase)',
    };
  }

  const { ev, has } = readEvidence(input.evidence);
  const { verdict, signals } = classifyEvidence(ev, has);

  const state = await loadState(ctx);
  const entry = ensureChannel(state, channel);
  if (!entry) {
    return {
      ok: false,
      summary: 'elxr_session_health refused',
      data: { channel, max_channels: MAX_CHANNELS },
      error: `channel cap reached (${MAX_CHANNELS}); not adding '${channel}'`,
    };
  }

  const prevState = entry.state;
  const ts = nowIso();
  entry.last_probe = ts;
  const excerpt = buildExcerpt(ev);
  if (excerpt) entry.evidence_excerpt = excerpt;

  if (verdict === 'healthy') {
    entry.state = 'healthy';
    entry.consecutive_failures = 0;
    entry.last_healthy = ts;
  } else if (verdict === 'expired') {
    entry.state = 'expired';
    entry.consecutive_failures += 1;
  }
                                                                             
                                                                          
                            

  await saveState(ctx, state);
  await elxrAppendEvent(ctx, {
    kind: 'session_health',
    action: 'probe',
    channel,
    verdict,
    consecutive_failures: entry.consecutive_failures,
    ts,
  });

  const recommended = recommend(verdict, prevState, entry.consecutive_failures);
  return {
    ok: true,
    summary: `probe ${channel}: ${verdict}${verdict === 'expired' ? ` (failure #${entry.consecutive_failures})` : ''} -> ${recommended.action}`,
    data: {
      channel,
      verdict,
      signals,
      previous_state: prevState,
      channel_state: { ...entry },
      recommended_action: recommended,
      state_file: stateFilePath(ctx),
    },
  };
}

async function statusAction(ctx: ElxrCtx): Promise<ElxrResult> {
  const state = await loadState(ctx);
  const now = Date.now();
  const stale: string[] = [];
  const byState: Record<ChannelState, number> = { healthy: 0, expired: 0, reauth_failed: 0, unknown: 0 };

  for (const [channel, entry] of Object.entries(state.channels)) {
    byState[entry.state] += 1;
    const lh = entry.last_healthy ? Date.parse(entry.last_healthy) : NaN;
    if (!Number.isFinite(lh) || now - lh > STALE_AFTER_MS) stale.push(channel);
  }

  const total = Object.keys(state.channels).length;
  return {
    ok: true,
    summary: `${total} channel(s): ${byState.healthy} healthy, ${byState.expired} expired, ${byState.reauth_failed} reauth_failed, ${byState.unknown} unknown; ${stale.length} stale (no last_healthy within ${STALE_AFTER_HOURS}h)`,
    data: {
      channels: state.channels,
      stale,
      stale_after_hours: STALE_AFTER_HOURS,
      counts: { total, by_state: byState },
      state_file: stateFilePath(ctx),
    },
  };
}

async function mark(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const channel = normChannel(input.channel);
  if (!channel) {
    return {
      ok: false,
      summary: 'elxr_session_health refused',
      data: { known_channels: KNOWN_CHANNELS },
      error: 'channel is required (any nonempty string; normalized lowercase)',
    };
  }
  const wanted = String(input.state ?? '').trim().toLowerCase();
  if (!(MARKABLE_STATES as readonly string[]).includes(wanted)) {
    return {
      ok: false,
      summary: 'elxr_session_health refused',
      data: { allowed_states: MARKABLE_STATES },
      error: `state must be one of ${MARKABLE_STATES.join('|')} (got '${wanted || 'nothing'}')`,
    };
  }

  const state = await loadState(ctx);
  const entry = ensureChannel(state, channel);
  if (!entry) {
    return {
      ok: false,
      summary: 'elxr_session_health refused',
      data: { channel, max_channels: MAX_CHANNELS },
      error: `channel cap reached (${MAX_CHANNELS}); not adding '${channel}'`,
    };
  }

  const prevState = entry.state;
  const ts = nowIso();
  entry.state = wanted as ChannelState;
                                                                              
                                                                            
  entry.last_probe = ts;
  if (wanted === 'healthy') {
    entry.consecutive_failures = 0;
    entry.last_healthy = ts;
  } else if (wanted === 'reauth_failed') {
    entry.consecutive_failures += 1;
  }
                                                                            
                                                                     
  if (typeof input.note === 'string' && input.note.trim()) {
    entry.note = capText(input.note, EXCERPT_CAP);
  }

  await saveState(ctx, state);
  await elxrAppendEvent(ctx, {
    kind: 'session_health',
    action: 'mark',
    channel,
    state: wanted,
    consecutive_failures: entry.consecutive_failures,
    ts,
  });

                                                                          
                                                                      
  let recommended: RecommendedAction;
  if (wanted === 'healthy') recommended = { action: 'none' };
  else if (wanted === 'reauth_failed') {
    recommended = { action: 'escalate_operator', tier: 'YELLOW', reason: ESCALATE_REASON };
  } else recommended = recommend('expired', prevState, entry.consecutive_failures);

  return {
    ok: true,
    summary: `marked ${channel}: ${wanted} (failures ${entry.consecutive_failures}) -> ${recommended.action}`,
    data: {
      channel,
      previous_state: prevState,
      channel_state: { ...entry },
      recommended_action: recommended,
      state_file: stateFilePath(ctx),
    },
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

export const ELXRSESSION_TOOL_DEFS = [
  {
    name: 'elxr_session_health',
    description:
      "ELXR session health + auto-reauth DETECTOR (E24/C3). The number one silent failure of unattended runs: a platform session expires and every later automated step no-ops on a login page. This tool performs NO network IO and NO reauth itself; the browser/http agent passes in what it saw and this classifies it, tracks a per-channel state machine (healthy|expired|reauth_failed|unknown), and says what to do next. action='probe' {channel, evidence:{status_code?, final_url?, title?, body_excerpt?}}: 401/403, a login/sign-in/sso final_url, or sign-in/session-expired/verify-you wording -> 'expired' (increments consecutive_failures); 2xx with none of those -> 'healthy' (resets failures, stamps last_healthy); else 'unknown'. Returns verdict + recommended_action: fresh expiry -> {action:'reauth', tier:'GREEN'} (load stored cookies/headers from the auth_scope vault, mint a TOTP via auth_totp for 2FA, re-probe); repeated failures (>=2) or prior reauth_failed -> {action:'escalate_operator', tier:'YELLOW'} (truly stuck, ping the operator phone); healthy -> none; unknown -> probe_again_with_evidence. action='status': every channel's state + a stale list (no last_healthy within 24h) + counts, for the daemon/dashboard. action='mark' {channel, state: healthy|expired|reauth_failed, note?}: the agent reports back after a reauth attempt (reauth_failed increments failures; healthy resets + stamps last_healthy). Channel is any nonempty string normalized lowercase (hackerone, bugcrowd, intigriti, huntr, github, gmail, other...). State persists atomically in .elxr/session-health.json; every probe/mark appends a session_health audit event. Evidence is UNTRUSTED data: regex-classified, stored as 500-char excerpts, never executed, never followed.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['probe', 'status', 'mark'],
          description: "Operation: 'probe' (classify evidence), 'status' (all channels + stale list), 'mark' (manual override after a reauth attempt).",
        },
        channel: {
          type: 'string',
          description:
            'Platform key, normalized lowercase: hackerone, bugcrowd, intigriti, huntr, github, gmail, other (any nonempty string accepted). Required for probe/mark.',
        },
        evidence: {
          type: 'object',
          description:
            'probe: what the agent saw on its last request to the channel. All fields optional; untrusted data, regex-classified only, never followed.',
          properties: {
            status_code: { type: 'number', description: 'HTTP status observed (401/403 -> expired; a 2xx is required for healthy).' },
            final_url: { type: 'string', description: 'URL after redirects (a /login, /signin, /sessions/new, /auth or /sso path -> expired).' },
            title: { type: 'string', description: 'Page title text the agent saw.' },
            body_excerpt: { type: 'string', description: 'Short page-body excerpt (sign in / log in / session expired / verify you / authentication required -> expired).' },
          },
        },
        state: {
          type: 'string',
          enum: ['healthy', 'expired', 'reauth_failed'],
          description: "mark: the state the agent reports back after a reauth attempt ('unknown' is probe-only).",
        },
        note: { type: 'string', description: 'mark: optional free-text note (stored capped at 500 chars).' },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRSESSION_TOOL_NAMES: Set<string> = new Set(ELXRSESSION_TOOL_DEFS.map((t) => t.name as string));

                                                                             
export async function runElxrSessionTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: ElxrResult;
  try {
    if (name !== 'elxr_session_health') {
      result = { ok: false, summary: 'unknown tool', data: {}, error: `unknown elxr session tool ${name}` };
    } else {
      const action = String(input.action ?? '').trim().toLowerCase();
      if (action === 'probe') result = await probe(input, ctx);
      else if (action === 'status') result = await statusAction(ctx);
      else if (action === 'mark') result = await mark(input, ctx);
      else {
        result = {
          ok: false,
          summary: 'elxr_session_health refused',
          data: { allowed_actions: ['probe', 'status', 'mark'] },
          error: `unknown action '${action || 'nothing'}'; use probe|status|mark`,
        };
      }
    }
  } catch (e) {
    result = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
