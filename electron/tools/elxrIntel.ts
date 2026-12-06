                                                                                 
  
                                                                                 
                                                                                
                                                                                
                                                                                  
                                                          
  
                                                                                
                                                    
                                                                                
                                                               
                                                                             
  
                            
                                                                        
                                                                            
                                              
  
                                                                    
                                                                            
                                                  
                                                                                 
                                                                                  
                                                                            
                                                                                   
                                                                                
                                                                            
                                                                   
                                                                                
                                                                         
                                                                                  
                 
                                                                         
                               
                                                    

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

                                                                       
const PROGRAM_KEY_CHARS = 200;
                                                                 
const TEXT_CHARS = 500;
                             
const GOTCHA_CHARS = 500;
                                                               
const MAX_GOTCHAS = 200;
                               
const CLASS_CHARS = 120;
                                                   
const MAX_CLASSES = 200;
                                                                             
const PROGRAM_CAP = 5000;

function nowIso(): string {
                                                                              
                                                                
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

                                                                             
function normProgram(v: unknown): string {
  return norm(v).slice(0, PROGRAM_KEY_CHARS);
}

                                                                
function capText(v: unknown, max: number): string {
  return String(v ?? '').trim().slice(0, max);
}

   
                                                                               
                                                                                
                                                                      
   
function capList(v: unknown, itemMax: number, maxItems: number): string[] {
  const raw: unknown[] = Array.isArray(v) ? v : v != null && v !== '' ? [v] : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const s = capText(item, itemMax);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

                                                                                  
function numOrUndef(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, n);
}

function refused(error: string, data: Record<string, unknown> = {}): ElxrResult {
  return { ok: false, summary: 'elxr_intel refused', data, error };
}

// ---------------------------------------------------------------------------
//                                                                              
// ---------------------------------------------------------------------------

                                                                                  
interface BandsUsd {
  low?: number;
  typical?: number;
  high?: number;
}

                                      
interface ProgramEntry {
  program: string;
  target?: string;
  package?: string;
                                                                              
  model?: string;
  bands_usd?: BandsUsd;
  paid_classes?: string[];
  zero_pay_classes?: string[];
  dup_risk_notes?: string;
  gotchas?: string[];
  updated_at: string;
}

interface IntelState {
  programs: Record<string, ProgramEntry>;
}

function stateFilePath(ctx: ElxrCtx): string {
                                                                               
  return path.join(elxrStoreDir(ctx), 'program-intel.json');
}

function emptyState(): IntelState {
  return { programs: {} };
}

                                                                              
function sanitizeBands(v: unknown): BandsUsd | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const out: BandsUsd = {};
  const low = numOrUndef(o.low);
  const typical = numOrUndef(o.typical);
  const high = numOrUndef(o.high);
  if (low !== undefined) out.low = low;
  if (typical !== undefined) out.typical = typical;
  if (high !== undefined) out.high = high;
  return Object.keys(out).length ? out : undefined;
}

                                                                  
function sanitizeEntry(key: string, v: unknown): ProgramEntry | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const entry: ProgramEntry = {
    program: key,
    updated_at: typeof o.updated_at === 'string' ? o.updated_at : '',
  };
  const target = capText(o.target, TEXT_CHARS);
  if (target) entry.target = target;
  const pkg = capText(o.package, TEXT_CHARS);
  if (pkg) entry.package = pkg;
  const model = capText(o.model, TEXT_CHARS);
  if (model) entry.model = model;
  const bands = sanitizeBands(o.bands_usd);
  if (bands) entry.bands_usd = bands;
  const paid = capList(o.paid_classes, CLASS_CHARS, MAX_CLASSES);
  if (paid.length) entry.paid_classes = paid;
  const zero = capList(o.zero_pay_classes, CLASS_CHARS, MAX_CLASSES);
  if (zero.length) entry.zero_pay_classes = zero;
  const dup = capText(o.dup_risk_notes, TEXT_CHARS);
  if (dup) entry.dup_risk_notes = dup;
  const gotchas = capList(o.gotchas, GOTCHA_CHARS, MAX_GOTCHAS);
  if (gotchas.length) entry.gotchas = gotchas;
  return entry;
}

   
                                                                             
                                                                                  
   
async function loadState(ctx: ElxrCtx): Promise<IntelState> {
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
    const programs = (parsed as Record<string, unknown>).programs;
    if (programs && typeof programs === 'object' && !Array.isArray(programs)) {
      for (const [key, value] of Object.entries(programs as Record<string, unknown>)) {
        const program = normProgram(key);
        if (!program) continue;
        const entry = sanitizeEntry(program, value);
        if (entry) state.programs[program] = entry;
        if (Object.keys(state.programs).length >= PROGRAM_CAP) break;
      }
    }
  }
  return state;
}

   
                                                                               
                                                                                 
                                        
   
async function saveState(ctx: ElxrCtx, state: IntelState): Promise<void> {
  const dir = elxrStoreDir(ctx);
  await fsp.mkdir(dir, { recursive: true });
  const file = stateFilePath(ctx);
  const tmp = path.join(dir, `.program-intel.json.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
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

const writeLocks = new Map<string, Promise<void>>();

async function withWriteLock<T>(ctx: ElxrCtx, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(stateFilePath(ctx));
  const prev = writeLocks.get(key) || Promise.resolve();

  let release!: () => void;
  const mine = new Promise<void>((res) => { release = res; });
  const tail = prev.then(() => mine);
  writeLocks.set(key, tail);

                                                                      
                                                                              
                                                                                
          
  await prev.catch(() => {});

  try {
    return await fn();
  } finally {
    release();
                                                                                  
                                                                      
    if (writeLocks.get(key) === tail) writeLocks.delete(key);
  }
}

// ---------------------------------------------------------------------------
//            
// ---------------------------------------------------------------------------

                                                       
function compactView(e: ProgramEntry): Record<string, unknown> {
  const b = e.bands_usd || {};
  return {
    program: e.program,
    model: e.model || 'unknown',
    bands_usd: { low: b.low ?? null, typical: b.typical ?? null, high: b.high ?? null },
    paid_classes: e.paid_classes?.length ?? 0,
    zero_pay_classes: e.zero_pay_classes?.length ?? 0,
    gotchas: e.gotchas?.length ?? 0,
    updated_at: e.updated_at || null,
  };
}

// ---------------------------------------------------------------------------
//                                                              
// ---------------------------------------------------------------------------

async function intelSet(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const program = normProgram(input.program);
  if (!program) return refused('program is required (a non-empty key, e.g. huntr)');

  return withWriteLock(ctx, async () => {
    const state = await loadState(ctx);
    if (!(program in state.programs) && Object.keys(state.programs).length >= PROGRAM_CAP) {
      return refused(`program store is at the ${PROGRAM_CAP}-program cap`, { program });
    }

    const prior = state.programs[program];
    const updatedAt = nowIso();
                                                                                  
                                                                                 
                                                                             
    const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
    const entry: ProgramEntry = prior ? { ...prior, program, updated_at: updatedAt } : { program, updated_at: updatedAt };

    if (has('target')) {
      const t = capText(input.target, TEXT_CHARS);
      if (t) entry.target = t; else delete entry.target;
    }
    if (has('package')) {
      const p = capText(input.package, TEXT_CHARS);
      if (p) entry.package = p; else delete entry.package;
    }
    if (has('model')) {
      const m = capText(input.model, TEXT_CHARS);
      if (m) entry.model = m; else delete entry.model;
    }
    if (has('bands_usd')) {
      const b = sanitizeBands(input.bands_usd);
      if (b) entry.bands_usd = b; else delete entry.bands_usd;
    }
    if (has('paid_classes')) {
      const c = capList(input.paid_classes, CLASS_CHARS, MAX_CLASSES);
      if (c.length) entry.paid_classes = c; else delete entry.paid_classes;
    }
    if (has('zero_pay_classes')) {
      const c = capList(input.zero_pay_classes, CLASS_CHARS, MAX_CLASSES);
      if (c.length) entry.zero_pay_classes = c; else delete entry.zero_pay_classes;
    }
    if (has('dup_risk_notes')) {
      const d = capText(input.dup_risk_notes, TEXT_CHARS);
      if (d) entry.dup_risk_notes = d; else delete entry.dup_risk_notes;
    }
    if (has('gotchas')) {
                                                                                  
      const g = capList(input.gotchas, GOTCHA_CHARS, MAX_GOTCHAS);
      if (g.length) entry.gotchas = g; else delete entry.gotchas;
    }

    state.programs[program] = entry;
    await saveState(ctx, state);

    await elxrAppendEvent(ctx, {
      kind: 'program_intel',
      action: 'set',
      program,
      ts: updatedAt,
    });

    return {
      ok: true,
      summary: `program-intel ${prior ? 'updated' : 'created'}: ${program}`,
      data: { program, entry, created: !prior },
    };
  });
}

// ---------------------------------------------------------------------------
//                                                           
// ---------------------------------------------------------------------------

async function intelGet(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const state = await loadState(ctx);

                                      
  if (input.program == null || input.program === '') {
    const programs = state.programs;
    const count = Object.keys(programs).length;
    return {
      ok: true,
      summary: `program-intel: ${count} program(s)`,
      data: { count, programs },
    };
  }

  const program = normProgram(input.program);
  if (!program) return refused('program must be a non-empty key when provided');
  const entry = state.programs[program];
  if (!entry) {
    return {
      ok: true,
      summary: `program-intel: no entry for '${program}'`,
      data: { program, found: false, known_programs: Object.keys(state.programs) },
    };
  }
  return {
    ok: true,
    summary: `program-intel: '${program}' (${entry.model || 'unknown'} model)`,
    data: { program, found: true, entry },
  };
}

// ---------------------------------------------------------------------------
//                                                    
// ---------------------------------------------------------------------------

async function intelList(_input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const state = await loadState(ctx);
  const rows = Object.values(state.programs)
    .map(compactView)
    .sort((a, b) => String(a.program).localeCompare(String(b.program)));
  return {
    ok: true,
    summary: `program-intel index: ${rows.length} program(s)`,
    data: { count: rows.length, programs: rows },
  };
}

// ---------------------------------------------------------------------------
//                                                             
// ---------------------------------------------------------------------------

async function intelNote(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ElxrResult> {
  const program = normProgram(input.program);
  if (!program) return refused('program is required (a non-empty key, e.g. huntr)');
  const gotcha = capText(input.gotcha, GOTCHA_CHARS);
  if (!gotcha) return refused('gotcha is required (a non-empty note string)');

  return withWriteLock(ctx, async () => {
    const state = await loadState(ctx);
    if (!(program in state.programs) && Object.keys(state.programs).length >= PROGRAM_CAP) {
      return refused(`program store is at the ${PROGRAM_CAP}-program cap`, { program });
    }

    const updatedAt = nowIso();
    const prior = state.programs[program];
    const entry: ProgramEntry = prior ? { ...prior, program, updated_at: updatedAt } : { program, updated_at: updatedAt };

    const gotchas = Array.isArray(entry.gotchas) ? entry.gotchas.slice() : [];
                                                        
    if (!gotchas.includes(gotcha)) gotchas.push(gotcha);
                                                           
    if (gotchas.length > MAX_GOTCHAS) gotchas.splice(0, gotchas.length - MAX_GOTCHAS);
    entry.gotchas = gotchas;

    state.programs[program] = entry;
    await saveState(ctx, state);

    await elxrAppendEvent(ctx, {
      kind: 'program_intel',
      action: 'note',
      program,
      ts: updatedAt,
    });

    return {
      ok: true,
      summary: `program-intel note appended to '${program}' (${gotchas.length} gotcha(s) total)`,
      data: { program, gotcha, gotchas_count: gotchas.length, created: !prior },
    };
  });
}

// ---------------------------------------------------------------------------
//                                                         
// ---------------------------------------------------------------------------

export const ELXRINTEL_TOOL_DEFS = [
  {
    name: 'elxr_intel',
    description:
      "Durable program-intel base (Rook #6): persist 'what pays where' per program so the EV ranker + the agent use REAL knowledge, not just heuristics. One fixed-name JSON file per workspace (.elxr/program-intel.json), atomic + serialized writes, untrusted-data-safe (every field coerced + capped, never executed), seeds nothing. Per-program schema: { program, target?, package?, model (conventionally vds|cash|cve-credit-only), bands_usd {low,typical,high}, paid_classes[] (e.g. 'incomplete-fix-of-CVE'), zero_pay_classes[], dup_risk_notes, gotchas[], updated_at }. action='set' {program, ...fields}: UPSERT that merges ONLY the fields you pass (passing just bands_usd never wipes paid_classes; pass a field empty/null to clear it; gotchas here REPLACES the list, use 'note' to append one). action='get' {program?}: one program by key, or ALL programs when program is omitted. action='list': a compact one-line-per-program index (model, bands, counts, updated_at). action='note' {program, gotcha}: append one gotcha string to the program's gotchas list (de-duped, newest-capped). set + note are audited to the shared events table.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['set', 'get', 'list', 'note'],
          description: "Operation: 'set' (upsert program fields), 'get' (one program or all), 'list' (compact index), 'note' (append one gotcha).",
        },
        program: {
          type: 'string',
          description: 'Program key, e.g. huntr, hackerone, github-security-lab. Normalized to lowercase. Required for set/note; optional for get (omit to fetch all).',
        },
        target: {
          type: 'string',
          description: 'set: the scope/target this intel is about (a host, org, or product line). Capped at 500 chars.',
        },
        package: {
          type: 'string',
          description: 'set: a specific package/repo this intel is scoped to (e.g. an npm/pypi package). Capped at 500 chars.',
        },
        model: {
          type: 'string',
          description: "set: the pay model, conventionally 'vds' (disclosure-only), 'cash', or 'cve-credit-only' (free-text, capped at 500 chars).",
        },
        bands_usd: {
          type: 'object',
          description: 'set: typical USD payout band { low, typical, high } (each coerced to a non-negative number; partial bands allowed).',
          properties: {
            low: { type: 'number', description: 'Low end of the payout band (USD).' },
            typical: { type: 'number', description: 'Typical payout (USD).' },
            high: { type: 'number', description: 'High end of the payout band (USD).' },
          },
        },
        paid_classes: {
          type: 'array',
          items: { type: 'string' },
          description: "set: bug classes this program PAYS for (e.g. 'incomplete-fix-of-CVE', 'rce', 'auth-bypass'). Deduped + capped.",
        },
        zero_pay_classes: {
          type: 'array',
          items: { type: 'string' },
          description: "set: bug classes this program does NOT pay for (e.g. 'self-xss', 'missing-best-practice'). Deduped + capped.",
        },
        dup_risk_notes: {
          type: 'string',
          description: 'set: notes on duplicate risk for this program (what is already heavily reported). Capped at 500 chars.',
        },
        gotchas: {
          type: 'array',
          items: { type: 'string' },
          description: "set: REPLACES the gotchas list wholesale (program-specific quirks). Use action='note' to append a single gotcha instead.",
        },
        gotcha: {
          type: 'string',
          description: "note: a single gotcha string to APPEND to the program's gotchas list (deduped, newest-capped). Capped at 500 chars.",
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRINTEL_TOOL_NAMES: Set<string> = new Set(ELXRINTEL_TOOL_DEFS.map((t) => t.name as string));

                                                                                   
export async function runElxrIntelTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: ElxrResult;
  try {
    if (name !== 'elxr_intel') {
      result = { ok: false, summary: 'elxr_intel refused', data: {}, error: `unknown elxr intel tool ${name}` };
    } else {
      const action = norm(input.action);
      if (action === 'set') result = await intelSet(input, ctx);
      else if (action === 'get') result = await intelGet(input, ctx);
      else if (action === 'list') result = await intelList(input, ctx);
      else if (action === 'note') result = await intelNote(input, ctx);
      else {
        result = refused(`unknown action '${String(input.action)}'; use set|get|list|note`, {
          actions: ['set', 'get', 'list', 'note'],
        });
      }
    }
  } catch (e) {
    result = { ok: false, summary: 'elxr_intel crashed', data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
