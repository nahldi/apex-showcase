                                                                                
                                                                                
                                                                              
                                                                             
                                                                                
                                                                  
  
                                                                       

import fs from 'node:fs';

import path from 'node:path';
import { BountyCtx, bountyRoot } from './bounty.js';

interface Scope {
  in_scope: string[];
  out_scope: string[];
  max_requests?: number;
  request_count?: number;
  notes?: string;
  updated: string;
}

function scopePath(ctx: BountyCtx): string {
  return path.join(bountyRoot(ctx), 'scope.json');
}

function readScopeSync(workspaceDir: string | undefined): Scope | null {
  try {
    const raw = fs.readFileSync(scopePath({ workspaceDir }), 'utf-8');
    const j = JSON.parse(raw);
    if (j && (Array.isArray(j.in_scope) || Array.isArray(j.out_scope))) {
      return {
        in_scope: j.in_scope || [],
        out_scope: j.out_scope || [],
        max_requests: j.max_requests,
        request_count: j.request_count,
        notes: j.notes,
        updated: j.updated || '',
      };
    }
  } catch {}
  return null;
}

function hostOf(urlOrHost: string): string {
  let s = (urlOrHost || '').trim().toLowerCase();
  try { if (/^[a-z]+:\/\//.test(s)) s = new URL(s).hostname; } catch {}
  return s.replace(/:\d+$/, '');
}

                                                                              
                                        
function hostMatches(host: string, pattern: string): boolean {
  const h = hostOf(host);
  let p = hostOf(pattern);
  if (!p || !h) return false;
  if (p.startsWith('*.')) { const base = p.slice(2); return h === base || h.endsWith('.' + base); }
  if (p === h) return true;
  return h.endsWith('.' + p);                         
}

export interface ScopeVerdict { configured: boolean; inScope: boolean; reason: string; }
export interface ScopeBudgetVerdict {
  configured: boolean;
  capped: boolean;
  ok: boolean;
  reason: string;
  maxRequests?: number;
  used?: number;
  remaining?: number;
  requested?: number;
}

                                                                         
export function isUrlInScope(workspaceDir: string | undefined, url: string): ScopeVerdict {
  const scope = readScopeSync(workspaceDir);
  if (!scope || (scope.in_scope.length === 0 && scope.out_scope.length === 0)) {
    return { configured: false, inScope: true, reason: 'no ROE scope configured' };
  }
  const host = hostOf(url);
  if (scope.out_scope.some((p) => hostMatches(host, p))) {
    return { configured: true, inScope: false, reason: `host ${host} matches an out-of-scope rule` };
  }
  if (scope.in_scope.length > 0) {
    const ok = scope.in_scope.some((p) => hostMatches(host, p));
    return { configured: true, inScope: ok, reason: ok ? `host ${host} is in scope` : `host ${host} is not in the in-scope allowlist` };
  }
                                                            
  return { configured: true, inScope: true, reason: `host ${host} not denied` };
}

                                                                                 
function syncSleep(ms: number): void {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {}
}

                                                                             
                                                                               
                                                                       
function withScopeFileLock<T>(scopeFilePath: string, fn: () => T): T {
  fs.mkdirSync(path.dirname(scopeFilePath), { recursive: true });
  const lock = scopeFilePath + '.lock';
  let held = false;
  let lastError: unknown;
  for (let i = 0; i < 50; i++) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      held = true;
      break;
    } catch (error) {
      lastError = error;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 5000) {
          fs.unlinkSync(lock);
          continue;
        }
      } catch {}
      syncSleep(20);
    }
  }
  if (!held) {
    throw new Error(
      `ROE budget lock unavailable: ${lastError instanceof Error ? lastError.message : String(lastError || 'busy')}`,
    );
  }
  try {
    return fn();
  } finally {
    try { fs.unlinkSync(lock); } catch {}
  }
}

                                                                   
export function consumeScopeRequests(workspaceDir: string | undefined, count = 1, label = 'request'): ScopeBudgetVerdict {
  const p = scopePath({ workspaceDir });
  try {
    return withScopeFileLock(p, (): ScopeBudgetVerdict => {
      let scope: Scope | null = null;
      try {
        const raw = fs.readFileSync(p, 'utf-8');
        const j = JSON.parse(raw);
        if (j && (Array.isArray(j.in_scope) || Array.isArray(j.out_scope))) {
          scope = {
            in_scope: j.in_scope || [],
            out_scope: j.out_scope || [],
            max_requests: j.max_requests,
            request_count: j.request_count,
            notes: j.notes,
            updated: j.updated || '',
          };
        }
      } catch {}
      if (!scope) return { configured: false, capped: false, ok: true, reason: 'no ROE scope configured' };
      const max = Math.floor(Number(scope.max_requests));
      if (!Number.isFinite(max) || max <= 0) {
        return { configured: true, capped: false, ok: true, reason: 'ROE scope has no request cap' };
      }
      const requested = Math.max(1, Math.min(10_000, Math.floor(Number(count) || 1)));
      const used = Math.max(0, Math.floor(Number(scope.request_count) || 0));
      const remaining = Math.max(0, max - used);
      if (requested > remaining) {
        return {
          configured: true,
          capped: true,
          ok: false,
          maxRequests: max,
          used,
          remaining,
          requested,
          reason: `${label} would exceed ROE request cap: ${used}/${max} used, ${requested} requested, ${remaining} remaining`,
        };
      }
      const nextCount = used + requested;
      const next: Scope = { ...scope, request_count: nextCount, updated: new Date().toISOString() };
      try {
        fs.writeFileSync(p, JSON.stringify(next, null, 2), 'utf-8');
      } catch (error) {
        return {
          configured: true,
          capped: true,
          ok: false,
          maxRequests: max,
          used,
          remaining,
          requested,
          reason: `could not update ROE request counter: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
      return {
        configured: true,
        capped: true,
        ok: true,
        maxRequests: max,
        used: nextCount,
        remaining: Math.max(0, max - nextCount),
        requested,
        reason: `${label}: ROE request budget ${nextCount}/${max}`,
      };
    });
  } catch (error) {
    return {
      configured: true,
      capped: true,
      ok: false,
      requested: Math.max(1, Math.min(10_000, Math.floor(Number(count) || 1))),
      reason: error instanceof Error ? error.message : `ROE budget lock unavailable: ${String(error)}`,
    };
  }
}

interface SResult { ok: boolean; summary: string; data: Record<string, unknown>; error?: string; }

async function setScope(input: Record<string, unknown>, ctx: BountyCtx): Promise<SResult> {
  const inScope = Array.isArray(input.in_scope) ? (input.in_scope as unknown[]).map(String).filter(Boolean) : [];
  const outScope = Array.isArray(input.out_scope) ? (input.out_scope as unknown[]).map(String).filter(Boolean) : [];
  if (inScope.length === 0 && outScope.length === 0) {
    return { ok: false, summary: 'refused', data: {}, error: 'provide at least one in_scope or out_scope entry (host, *.wildcard, or url)' };
  }
  const scope: Scope = {
    in_scope: inScope, out_scope: outScope,
    max_requests: input.max_requests != null ? Number(input.max_requests) : undefined,
    request_count: 0,
    notes: input.notes != null ? String(input.notes) : undefined,
    updated: new Date().toISOString(),
  };
  const p = scopePath(ctx);
  try {
    withScopeFileLock(p, () => fs.writeFileSync(p, JSON.stringify(scope, null, 2), 'utf-8'));
  } catch (error) {
    return {
      ok: false,
      summary: 'refused',
      data: {},
      error: error instanceof Error ? error.message : `ROE budget lock unavailable: ${String(error)}`,
    };
  }
  return { ok: true, summary: `ROE scope set: ${inScope.length} in-scope, ${outScope.length} out-of-scope`, data: { scope, path: p } };
}

async function getScope(_input: Record<string, unknown>, ctx: BountyCtx): Promise<SResult> {
  const scope = readScopeSync(ctx.workspaceDir);
  if (!scope) return { ok: true, summary: 'no ROE scope configured (all hosts allowed, still SSRF-guarded)', data: { configured: false } };
  return { ok: true, summary: `${scope.in_scope.length} in-scope, ${scope.out_scope.length} out-of-scope`, data: { configured: true, scope } };
}

async function clearScope(_input: Record<string, unknown>, ctx: BountyCtx): Promise<SResult> {
  const p = scopePath(ctx);
  try {
    withScopeFileLock(p, () => fs.rmSync(p, { force: true }));
    return { ok: true, summary: 'ROE scope cleared', data: {} };
  } catch (error) {
    return {
      ok: false,
      summary: 'refused',
      data: {},
      error: error instanceof Error ? error.message : `ROE budget lock unavailable: ${String(error)}`,
    };
  }
}

async function checkScope(input: Record<string, unknown>, ctx: BountyCtx): Promise<SResult> {
  const url = String(input.url || '');
  if (!url) return { ok: false, summary: 'refused', data: {}, error: 'url required' };
  const v = isUrlInScope(ctx.workspaceDir, url);
  return { ok: true, summary: `${hostOf(url)}: ${v.inScope ? 'IN SCOPE' : 'OUT OF SCOPE'} (${v.reason})`, data: v as unknown as Record<string, unknown> };
}

export const SCOPE_TOOL_DEFS = [
  {
    name: 'scope_guard_set',
    description: "Set the rules-of-engagement (ROE) allowlist for real-target testing. Once set, network tools REFUSE hosts not in scope (unless allow_out_of_scope) and enforce max_requests when provided. Patterns: exact host, *.wildcard, subdomain, or a full URL. This is the safety gate for touching live targets — set it before any real-target interaction.",
    input_schema: { type: 'object', properties: {
      in_scope: { type: 'array', items: { type: 'string' }, description: 'Allowed hosts/patterns (e.g. ["*.example.com","api.foo.io"]).' },
      out_scope: { type: 'array', items: { type: 'string' }, description: 'Explicitly denied hosts/patterns (deny wins).' },
      max_requests: { type: 'number', description: 'Optional enforced request cap for this engagement.' },
      notes: { type: 'string', description: 'ROE notes (program name, constraints).' },
    }, required: [] },
  },
  { name: 'scope_guard_get', description: 'Show the current ROE scope (in/out lists, caps, notes).', input_schema: { type: 'object', properties: {} } },
  { name: 'scope_guard_clear', description: 'Clear the ROE scope (all hosts allowed again; SSRF private-host guard still applies).', input_schema: { type: 'object', properties: {} } },
  { name: 'scope_check', description: 'Check whether a URL/host is in the configured ROE scope. Returns in/out + reason.', input_schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
] as const;

export const SCOPE_TOOL_NAMES: Set<string> = new Set(SCOPE_TOOL_DEFS.map((t) => t.name as string));

export async function runScopeTool(name: string, input: Record<string, unknown>, ctx: BountyCtx): Promise<string> {
  let r: SResult;
  try {
    if (name === 'scope_guard_set') r = await setScope(input, ctx);
    else if (name === 'scope_guard_get') r = await getScope(input, ctx);
    else if (name === 'scope_guard_clear') r = await clearScope(input, ctx);
    else if (name === 'scope_check') r = await checkScope(input, ctx);
    else return JSON.stringify({ ok: false, error: `unknown scope tool ${name}` });
  } catch (e) {
    r = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(r, null, 2);
}
