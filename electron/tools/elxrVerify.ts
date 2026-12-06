                                                                            
             
  
                                                                           
                                                                             
                                                                            
                                                    
  
                                                                             
                                                                           
                                                  
                                                                              
                                                                               
  
                                                                        
                                                                       
                                                                             
                                                                        
                                                                      
                                                                      
                                                                       
                          
  
                                                  
                                                                            
                                         
                                                                              
                                                                           
                                                             
                                                                             
                                                                            
                                                                            
                                              
                                                                            
                                                                           
                                                                            
                        
                                  
                                                                              
                                                                        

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

                                                                
const KINDS = ['captcha', 'verify_device', 'email_link', '2fa', 'other'] as const;
type ChallengeKind = (typeof KINDS)[number];
const KIND_SET: Set<string> = new Set(KINDS);

                                                            
const OUTCOMES = ['done', 'failed', 'skipped'] as const;
type ChallengeOutcome = (typeof OUTCOMES)[number];
const OUTCOME_SET: Set<string> = new Set(OUTCOMES);

type ChallengeStatus = 'pending' | 'resolved';

                                                 
interface Challenge {
                                    
  id: string;
  kind: ChallengeKind;
                                                                           
  context: string;
  url?: string;
                                                                               
  screenshot_path?: string;
                                                                              
  run_token: string;
  status: ChallengeStatus;
  outcome?: ChallengeOutcome;
  note?: string;
                      
  created: string;
                                          
  resolved?: string;
}

interface VerifyState {
  challenges: Challenge[];
}

                                                                         
const PENDING_CAP = 200;
                                                                    
const RESOLVED_TTL_MS = 30 * 86_400_000;           
                                                                          
const CONTEXT_MAX = 2000;
const NOTE_MAX = 500;
const URL_MAX = 2000;
const SCREENSHOT_PATH_MAX = 1024;
const RUN_TOKEN_MAX = 2000;

const CAPTURE_INSTRUCTIONS =
  "pending operator: the host surfaces this challenge as a YELLOW one-tap approval card on the operator's phone. " +
  "Poll elxr_verify action='status' with this id until status='resolved', then resume the stalled run using run_token.";

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

function rand(n = 8): string {
  return crypto.randomBytes(n).toString('hex');
}

function nowIso(): string {
                                                                             
                                       
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function statePath(ctx: ElxrCtx): string {
                                                                                
  return path.join(elxrStoreDir(ctx), 'verify.json');
}

                                                                                    
function isChallenge(v: unknown): v is Challenge {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return typeof c.id === 'string' && (c.status === 'pending' || c.status === 'resolved');
}

function countsOf(state: VerifyState): { pending: number; resolved: number } {
  let pending = 0;
  let resolved = 0;
  for (const c of state.challenges) {
    if (c.status === 'pending') pending += 1;
    else resolved += 1;
  }
  return { pending, resolved };
}

// ---------------------------------------------------------------------------
//                                                                     
// ---------------------------------------------------------------------------

async function readStateFile(ctx: ElxrCtx): Promise<VerifyState> {
  const file = statePath(ctx);
  let raw: string;
  try {
    raw = await fsp.readFile(file, 'utf-8');
  } catch {
    return { challenges: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
                                                                            
                                                        
    return { challenges: [] };
  }
  const challenges: Challenge[] = [];
  if (parsed && typeof parsed === 'object') {
    const arr = (parsed as Record<string, unknown>).challenges;
    if (Array.isArray(arr)) {
      for (const v of arr) if (isChallenge(v)) challenges.push(v);
    }
  }
  return { challenges };
}

   
                                                                         
                                                                               
                                                                              
                                                                               
   
async function saveState(ctx: ElxrCtx, state: VerifyState): Promise<void> {
  const dir = elxrStoreDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = statePath(ctx);
  const tmp = path.join(dir, `.verify.json.${process.pid}.${rand(4)}.tmp`);
  const payload = JSON.stringify(state, null, 2);
  await fsp.writeFile(tmp, payload, 'utf-8');
  try {
    await fsp.rename(tmp, file);
  } catch (error) {
                                                                              
                                                        
    try { await fsp.unlink(tmp); } catch {                              }
    throw error;
  }
}

   
                                                                             
                                                                          
                                                  
   
function pruneResolved(state: VerifyState): number {
  const cutoff = Date.now() - RESOLVED_TTL_MS;
  const before = state.challenges.length;
  state.challenges = state.challenges.filter((c) => {
    if (c.status !== 'resolved') return true;
    const ts = Date.parse(c.resolved || c.created || '');
    if (!Number.isFinite(ts)) return true;
    return ts >= cutoff;
  });
  return before - state.challenges.length;
}

   
                                                                              
                                                                          
   
async function loadState(ctx: ElxrCtx): Promise<VerifyState> {
  const state = await readStateFile(ctx);
  const pruned = pruneResolved(state);
  if (pruned > 0) await saveState(ctx, state);
  return state;
}

// ---------------------------------------------------------------------------
//                                                       
// ---------------------------------------------------------------------------

async function captureChallenge(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const kind = norm(input.kind);
  if (!KIND_SET.has(kind)) {
    return {
      ok: false,
      summary: 'elxr_verify refused',
      data: { allowed_kinds: KINDS },
      error: `kind must be one of ${KINDS.join('|')} (got '${String(input.kind)}')`,
    };
  }

  const context = String(input.context ?? '').trim().slice(0, CONTEXT_MAX);
  if (!context) {
    return {
      ok: false,
      summary: 'elxr_verify refused',
      data: {},
      error: 'context is required: a short human description of where the run stalled',
    };
  }

  const state = await loadState(ctx);
  const counts = countsOf(state);
  if (counts.pending >= PENDING_CAP) {
    return {
      ok: false,
      summary: 'elxr_verify refused',
      data: { counts, pending_cap: PENDING_CAP },
      error: `${counts.pending} challenges already pending (cap ${PENDING_CAP}); resolve or skip some before capturing more`,
    };
  }

  const id = rand(8);
                                                                               
  const runTokenRaw = String(input.run_token ?? '').trim();
  const runToken = (runTokenRaw || id).slice(0, RUN_TOKEN_MAX);
  const url = String(input.url ?? '').trim().slice(0, URL_MAX);
  const screenshotPath = String(input.screenshot_path ?? '').trim().slice(0, SCREENSHOT_PATH_MAX);

  const challenge: Challenge = {
    id,
    kind: kind as ChallengeKind,
    context,
    ...(url ? { url } : {}),
    ...(screenshotPath ? { screenshot_path: screenshotPath } : {}),
    run_token: runToken,
    status: 'pending',
    created: nowIso(),
  };
  state.challenges.push(challenge);
  await saveState(ctx, state);

                                                                  
  await elxrAppendEvent(ctx, {
    kind: 'verify_challenge',
    action: 'capture',
    challenge_id: id,
    challenge_kind: challenge.kind,
    ts: challenge.created,
  });

  return {
    ok: true,
    summary: `captured ${challenge.kind} challenge ${id}; run paused pending operator`,
    data: {
      challenge,
      instructions: CAPTURE_INSTRUCTIONS,
      counts: countsOf(state),
    },
  };
}

// ---------------------------------------------------------------------------
//                                                      
// ---------------------------------------------------------------------------

async function challengeStatus(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const state = await loadState(ctx);
  const counts = countsOf(state);

  const id = String(input.id ?? '').trim();
  if (id) {
    const challenge = state.challenges.find((c) => c.id === id);
    if (!challenge) {
      return {
        ok: false,
        summary: `no challenge ${id}`,
        data: { id, counts },
        error: `unknown challenge id '${id}'`,
      };
    }
    return {
      ok: true,
      summary: `challenge ${id}: ${challenge.status}${challenge.outcome ? ` (${challenge.outcome})` : ''}`,
      data: { challenge, counts },
    };
  }

                                                                              
  const pending = state.challenges
    .filter((c) => c.status === 'pending')
    .slice()
    .sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  return {
    ok: true,
    summary: `${counts.pending} pending / ${counts.resolved} resolved challenge(s)`,
    data: { pending, counts },
  };
}

// ---------------------------------------------------------------------------
//                                                                      
// ---------------------------------------------------------------------------

async function resolveChallenge(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const id = String(input.id ?? '').trim();
  if (!id) {
    return { ok: false, summary: 'elxr_verify refused', data: {}, error: 'id is required to resolve a challenge' };
  }

  const outcome = norm(input.outcome);
  if (!OUTCOME_SET.has(outcome)) {
    return {
      ok: false,
      summary: 'elxr_verify refused',
      data: { allowed_outcomes: OUTCOMES },
      error: `outcome must be one of ${OUTCOMES.join('|')} (got '${String(input.outcome)}')`,
    };
  }

  const state = await loadState(ctx);
  const counts = countsOf(state);
  const challenge = state.challenges.find((c) => c.id === id);

  if (!challenge) {
    return {
      ok: false,
      summary: `no challenge ${id}`,
      data: { id, counts },
      error: `unknown challenge id '${id}'; current counts returned`,
    };
  }
  if (challenge.status === 'resolved') {
                                                                             
    return {
      ok: false,
      summary: `challenge ${id} already resolved (${challenge.outcome ?? 'unknown outcome'})`,
      data: { challenge, counts },
      error: `challenge ${id} was already resolved at ${challenge.resolved ?? '?'}; current state returned`,
    };
  }

  challenge.status = 'resolved';
  challenge.outcome = outcome as ChallengeOutcome;
  challenge.resolved = nowIso();
  if (input.note != null) {
    const note = String(input.note).trim().slice(0, NOTE_MAX);
    if (note) challenge.note = note;
  }
  await saveState(ctx, state);

                                                                  
  await elxrAppendEvent(ctx, {
    kind: 'verify_challenge',
    action: 'resolve',
    challenge_id: id,
    outcome: challenge.outcome,
    ts: challenge.resolved,
  });

  return {
    ok: true,
    summary: `challenge ${id} resolved (${challenge.outcome}); resume the run with its run_token`,
    data: {
      challenge,
      run_token: challenge.run_token,
      resume: 'hand run_token back to the stalled run so it continues exactly where it left off',
      counts: countsOf(state),
    },
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

export const ELXRVERIFY_TOOL_DEFS = [
  {
    name: 'elxr_verify',
    description:
      "ELXR human-verification fallback primitive (E23/C2). When an unattended run hits a CAPTCHA, a 'verify this device' interstitial, an emailed magic link, or a 2FA prompt: capture the challenge here, pause, poll, resume. action='capture' {kind in captcha|verify_device|email_link|2fa|other, context (short description of where the run stalled, max 2000 chars), url?, screenshot_path? (stored as an opaque string, never opened here), run_token? (opaque resume token, default = the new challenge id)} records a pending challenge and returns it with operator instructions; refused when 200 challenges are already pending. action='status' {id?} returns that challenge by id (ok:false when unknown), or without id every pending challenge newest-first plus {pending, resolved} counts; this is the poll target for a waiting run. action='resolve' {id, outcome in done|failed|skipped, note? (max 500 chars)} marks the challenge resolved and returns it INCLUDING run_token so the stalled run resumes exactly where it left off; resolving an unknown or already-resolved id returns ok:false with the current state. Resolved challenges older than 30 days are pruned automatically. The HOST (Electron main) watches pending challenges, surfaces each as a YELLOW one-tap approval card on the operator's phone, and calls resolve; this tool itself NEVER solves or bypasses a verification: it hands the challenge to the human.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['capture', 'status', 'resolve'],
          description: "Operation: 'capture' (record a challenge + pause), 'status' (poll), 'resolve' (human cleared it).",
        },
        kind: {
          type: 'string',
          enum: [...KINDS],
          description: 'capture: the challenge type (required for capture).',
        },
        context: {
          type: 'string',
          description: 'capture: short human description of where the run stalled (required for capture; max 2000 chars).',
        },
        url: { type: 'string', description: 'capture: page/URL where the challenge appeared (optional; stored as data).' },
        screenshot_path: {
          type: 'string',
          description: 'capture: path to a screenshot of the challenge for the operator (optional; opaque string, never opened by this tool).',
        },
        run_token: {
          type: 'string',
          description: 'capture: opaque resume token for the stalled run (default: the new challenge id).',
        },
        id: { type: 'string', description: 'status/resolve: challenge id (required for resolve).' },
        outcome: {
          type: 'string',
          enum: [...OUTCOMES],
          description: 'resolve: how the human cleared it (required for resolve).',
        },
        note: { type: 'string', description: 'resolve: optional operator note (max 500 chars).' },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRVERIFY_TOOL_NAMES: Set<string> = new Set(ELXRVERIFY_TOOL_DEFS.map((t) => t.name as string));

                                                                                           
export async function runElxrVerifyTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  if (name !== 'elxr_verify') {
    return JSON.stringify({ ok: false, error: `unknown elxr verify tool ${name}` }, null, 2);
  }
  let result: ElxrResult;
  try {
    const action = norm(input.action);
    if (action === 'capture') result = await captureChallenge(input, ctx);
    else if (action === 'status') result = await challengeStatus(input, ctx);
    else if (action === 'resolve') result = await resolveChallenge(input, ctx);
    else {
      result = {
        ok: false,
        summary: 'elxr_verify refused',
        data: { allowed_actions: ['capture', 'status', 'resolve'] },
        error: `unknown action '${String(input.action)}'; use capture|status|resolve`,
      };
    }
  } catch (e) {
    result = {
      ok: false,
      summary: 'elxr_verify crashed',
      data: {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
  return JSON.stringify(result, null, 2);
}
