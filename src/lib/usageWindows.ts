import type { OpenAIUsageSnapshot } from '../types';

export type UsageSnapshot = { headers: Record<string, string | null>; at: number } | null;

export interface UsageWindowInfo {
  key: string;
  label: string;
  limit: number | null;
  remaining: number | null;
  usedPct: number;
  resetAt: number | null;
  status: string | null;
}

const LABELS: Record<string, string> = {
  'unified-5h': '5-hour',
  'unified-7d': 'Weekly',
  unified: 'Plan',
  requests: 'Requests/min',
  tokens: 'Tokens/min',
  'input-tokens': 'Input tokens/min',
  'output-tokens': 'Output tokens/min',
  'requests-day': 'Requests/day',
  'tokens-day': 'Tokens/day',
  'requests-week': 'Requests/week',
  'tokens-week': 'Tokens/week',
};

const ORDER = [
  'unified-5h',
  'unified-7d',
  'unified',
  'requests',
  'tokens',
  'input-tokens',
  'output-tokens',
  'requests-day',
  'tokens-day',
  'requests-week',
  'tokens-week',
];

                                                                                      
                                                                                         
                                                                                     
                                       
export function usageWindowLabel(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const m = key.match(/^(.+?)-(5h|1d|7d|weekly|monthly)$/);
  if (m) {
    const win: Record<string, string> = { '5h': '5-hour', '1d': 'Daily', '7d': 'Weekly', weekly: 'Weekly', monthly: 'Monthly' };
    const model = m[1].replace(/[-_]/g, ' ').replace(/\bunified\b/gi, '').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
    return model ? `${model} ${win[m[2]] || m[2]}` : (win[m[2]] || m[2]);
  }
  return key;
}

function parseReset(v: string | undefined): number | null {
  if (!v) return null;
  const iso = Date.parse(v);
  if (!Number.isNaN(iso)) return iso;
  const num = Number(v);
  if (!Number.isFinite(num)) return null;
  return num > 1e9 ? num * 1000 : Date.now() + num * 1000;
}

type Facet = 'limit' | 'remaining' | 'reset' | 'status' | 'utilization';

export function parseAnthropicRateLimitWindows(snap: UsageSnapshot): UsageWindowInfo[] {
  if (!snap) return [];
  const groups: Record<string, Partial<Record<Facet, string>>> = {};
  for (const [k, v] of Object.entries(snap.headers)) {
    if (v == null) continue;
    const m = k.match(/^anthropic-ratelimit-(.+)-(limit|remaining|reset|status|utilization)$/);
    if (!m) continue;
    (groups[m[1]] ||= {})[m[2] as Facet] = v;
  }
  const out: UsageWindowInfo[] = [];
  for (const [key, g] of Object.entries(groups)) {
    const limit = Number(g.limit);
    const remaining = Number(g.remaining);
    const utilization = Number(g.utilization);
    let usedPct: number;
    let abs: { limit: number; remaining: number } | null = null;
    if (Number.isFinite(limit) && Number.isFinite(remaining) && limit > 0) {
      usedPct = (limit - remaining) / limit;
      abs = { limit, remaining };
    } else if (Number.isFinite(utilization)) {
      usedPct = utilization;
    } else {
      continue;
    }
    out.push({
      key,
      label: usageWindowLabel(key),
      limit: abs?.limit ?? null,
      remaining: abs?.remaining ?? null,
      usedPct: Math.min(1, Math.max(0, usedPct)),
      resetAt: parseReset(g.reset),
      status: g.status || null,
    });
  }
  out.sort((a, b) => {
    const ia = ORDER.indexOf(a.key);
    const ib = ORDER.indexOf(b.key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.key.localeCompare(b.key);
  });
  return out;
}

type HeaderRateLimitFacet = 'limit' | 'remaining' | 'reset';
type HeaderRateLimitField = {
  resource: 'requests' | 'tokens';
  window: string;
  facet: HeaderRateLimitFacet;
};

function normalizeHeaderWindow(raw: string | undefined): string {
  const value = (raw || '').toLowerCase().replace(/_/g, '-');
  if (!value || value === 'minute' || value === 'min' || value === '1m') return '';
  if (value === 'day' || value === 'daily' || value === '1d') return 'day';
  if (value === 'week' || value === 'weekly' || value === '7d') return 'week';
  return value;
}

function parseHeaderRateLimitField(header: string): HeaderRateLimitField | null {
  const key = header.toLowerCase().replace(/_/g, '-');
  let match = key.match(/^x-ratelimit-(limit|remaining|reset)-(requests|tokens)(?:-(.+))?$/);
  if (match) {
    return {
      facet: match[1] as HeaderRateLimitFacet,
      resource: match[2] as 'requests' | 'tokens',
      window: normalizeHeaderWindow(match[3]),
    };
  }

  match = key.match(/^x-ratelimit-(requests|tokens)-(limit|remaining|reset)$/);
  if (match) {
    return {
      resource: match[1] as 'requests' | 'tokens',
      facet: match[2] as HeaderRateLimitFacet,
      window: '',
    };
  }

  match = key.match(/^x-ratelimit-(requests|tokens)-(.+)-(limit|remaining|reset)$/);
  if (match) {
    return {
      resource: match[1] as 'requests' | 'tokens',
      window: normalizeHeaderWindow(match[2]),
      facet: match[3] as HeaderRateLimitFacet,
    };
  }

  match = key.match(/^x-ratelimit-(limit|remaining|reset)-(.+)-(requests|tokens)$/);
  if (match) {
    return {
      facet: match[1] as HeaderRateLimitFacet,
      window: normalizeHeaderWindow(match[2]),
      resource: match[3] as 'requests' | 'tokens',
    };
  }
  return null;
}

function parseHeaderRateLimitWindows(snap: UsageSnapshot): UsageWindowInfo[] {
  if (!snap) return [];
  const groups: Record<string, Partial<Record<HeaderRateLimitFacet, string>>> = {};
  for (const [header, value] of Object.entries(snap.headers)) {
    if (value == null) continue;
    const field = parseHeaderRateLimitField(header);
    if (!field) continue;
    const key = field.window ? `${field.resource}-${field.window}` : field.resource;
    (groups[key] ||= {})[field.facet] = value;
  }

  const out: UsageWindowInfo[] = [];
  for (const [key, group] of Object.entries(groups)) {
    const limit = Number(group.limit);
    const remaining = Number(group.remaining);
    if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0) continue;
    const usedPct = (limit - remaining) / limit;
    out.push({
      key,
      label: usageWindowLabel(key),
      limit,
      remaining,
      usedPct: Math.min(1, Math.max(0, usedPct)),
      resetAt: parseReset(group.reset),
      status: null,
    });
  }
  out.sort((a, b) => {
    const ia = ORDER.indexOf(a.key);
    const ib = ORDER.indexOf(b.key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.key.localeCompare(b.key);
  });
  return out;
}

export function parseXaiRateLimitWindows(snap: UsageSnapshot): UsageWindowInfo[] {
  return parseHeaderRateLimitWindows(snap);
}

export function parseMoonshotRateLimitWindows(snap: UsageSnapshot): UsageWindowInfo[] {
  return parseHeaderRateLimitWindows(snap);
}

                                                               
                                                                 
                                       
                                                                                              
                                                                                 
                                                                                
                                                                                
                                                                         
                                                                              
                                                                                
                                                                                 
                                                                               
                                                                 
                                                                              
                                                                           
                                   
function numField(obj: any, ...names: string[]): number | null {
  if (!obj) return null;
  for (const n of names) {
    const v = obj[n];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}
function resetAtFromWindow(obj: any): number | null {
                                                                                 
                                                                              
  for (const n of ['resetsAt', 'resets_at', 'resetAt', 'reset_at']) {
    const v = obj?.[n];
    if (typeof v === 'string' && v.trim()) {
      const iso = Date.parse(v);
      if (!Number.isNaN(iso)) return iso;
    }
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      return v > 1e12 ? Math.round(v) : Math.round(v * 1000);
    }
  }
  return null;
}
function windowMins(obj: any): number | null {
  return numField(obj, 'windowDurationMins', 'window_duration_mins', 'windowMinutes', 'window_minutes');
}

export function parseOpenAIRateLimitWindows(snap: OpenAIUsageSnapshot | null): UsageWindowInfo[] {
  if (!snap) return [];
  const candidates: Array<[string, any]> = [];
  if (snap.rateLimits) candidates.push([snap.rateLimits.limitId || (snap.rateLimits as any).limit_id || 'codex', snap.rateLimits]);
  for (const [key, value] of Object.entries(snap.rateLimitsByLimitId || {})) {
    if (value) candidates.push([key, value]);
  }
                                                                                   
                                                                               
                                                
  const DAY_MINS = 24 * 60;
  type Acc = { usedPct: number; resetAt: number | null; status: string | null; mins: number | null };
  const fiveHour: Acc[] = [];
  const weekly: Acc[] = [];
  const seen = new Set<string>();
  for (const [key, rl] of candidates) {
    for (const which of ['primary', 'secondary'] as const) {
      const w = rl?.[which];
      const used = numField(w, 'usedPercent', 'used_percent');
      if (used == null) continue;
      const id = `${key}:${which}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const mins = windowMins(w);
      const acc: Acc = {
        usedPct: Math.max(0, Math.min(1, used / 100)),
        resetAt: resetAtFromWindow(w),
        status: rl?.rateLimitReachedType || rl?.rate_limit_reached_type || null,
        mins,
      };
                                                                            
                                                                      
      const isWeekly = mins != null ? mins > DAY_MINS : which === 'secondary';
      (isWeekly ? weekly : fiveHour).push(acc);
    }
  }
  const out: UsageWindowInfo[] = [];
                                                                                
  const pick = (arr: Acc[]): Acc | null =>
    arr.length ? arr.reduce((a, b) => (b.usedPct > a.usedPct ? b : a)) : null;
  const fh = pick(fiveHour);
  const wk = pick(weekly);
  if (fh) out.push({ key: 'codex-5h', label: '5-hour', limit: null, remaining: null, usedPct: fh.usedPct, resetAt: fh.resetAt, status: fh.status });
  if (wk) out.push({ key: 'codex-weekly', label: 'Weekly', limit: null, remaining: null, usedPct: wk.usedPct, resetAt: wk.resetAt, status: wk.status });
  return out;
}

export function openAIResetCreditsAvailable(snap: OpenAIUsageSnapshot | null): number {
  const raw = Number(snap?.rateLimitResetCredits?.availableCount);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export function compactUsageNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

export function relUntil(ts: number): string {
  const s = Math.max(0, Math.round((ts - Date.now()) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 48) return rm ? `${h}h ${rm}m` : `${h}h`;
  return `${Math.round(h / 24)}d`;
}

export function relSince(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}
