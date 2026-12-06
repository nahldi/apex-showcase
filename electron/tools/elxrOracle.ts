                                                             
  
                                                                                 
                                                                                
                                                                                
                                                 
  
                                                                                 
                                                                            
                                                                            
                                                                                   
                                                                              
  
                                                  
                                                                                 
                                                                               
                  
                                                                                
                                                                              
                                                                                  
                                                                                 
                                                                           
                                           
                                                                               
                                                                               
                                                                             
                                                              
                                  

import crypto from 'node:crypto';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import { URL } from 'node:url';

import {
  elxrLoadDb,
  elxrWithDb,
  elxrNewRow,
  elxrAppendEvent,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

                                                                               
                                                        
const MAX_BODY_BYTES = 2 * 1024 * 1024;

                                                               
const REQUEST_TIMEOUT_MS = 15_000;

                                                                                  
const MAX_REDIRECTS = 5;

                                                                       
const USER_AGENT = 'ELXR-PayabilityOracle/1.0 (+bounty-scope-watcher; pure-node)';

                                                                              
                          
const MAX_SIGNAL_ITEMS = 200;

                                                                               
                                                                          
const PREVIEW_CHARS = 600;

// ----------------------------------------------------------------------------
//             
// ----------------------------------------------------------------------------

interface OracleResult {
  ok: boolean;
  [field: string]: unknown;
}

// ----------------------------------------------------------------------------
//           
// ----------------------------------------------------------------------------

   
                                                                               
                                                                         
                                                                            
                                                 
  
                                                                               
                                                                               
                                                                           
   
function parseIPv4Loose(host: string): number[] | null {
  const s = host.trim();
  if (s === '') return null;
                                                                              
  if (!/^[0-9a-fA-FxX.]+$/.test(s)) return null;

  const parsePart = (p: string): number | null => {
    if (p === '') return null;
    let n: number;
    if (/^0[xX][0-9a-fA-F]+$/.test(p)) n = parseInt(p, 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^[0-9]+$/.test(p)) n = parseInt(p, 10);
    else return null;
    return Number.isFinite(n) ? n : null;
  };

  const parts = s.split('.');
  if (parts.length > 4) return null;

  const nums: number[] = [];
  for (const p of parts) {
    const v = parsePart(p);
    if (v === null) return null;
    nums.push(v);
  }

                                                                                  
                                                                          
  let value: number;
  if (nums.length === 1) {
    value = nums[0] >>> 0;
  } else if (nums.length === 2) {
    if (nums[0] > 0xff || nums[1] > 0xffffff) return null;
    value = ((nums[0] << 24) | nums[1]) >>> 0;
  } else if (nums.length === 3) {
    if (nums[0] > 0xff || nums[1] > 0xff || nums[2] > 0xffff) return null;
    value = ((nums[0] << 24) | (nums[1] << 16) | nums[2]) >>> 0;
  } else {
    if (nums.some((n) => n > 0xff)) return null;
    value = ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
  }
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

                                                                                
                                                    
function isPrivateIPv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0) return true;                         
  if (a === 127) return true;                        
  if (a === 10) return true;                      
  if (a === 172 && b >= 16 && b <= 31) return true;                         
  if (a === 192 && b === 168) return true;                          
  if (a === 169 && b === 254) return true;                                                              
  if (a === 100 && b >= 64 && b <= 127) return true;                       
  if (a === 192 && b === 0) return true;                                                  
  if (a === 198 && (b === 18 || b === 19)) return true;                              
  if (a === 198 && b === 51) return true;                              
  if (a === 203 && b === 0) return true;                             
  if (a >= 224) return true;                                                                  
  return false;
}

                                                                                
function expandIPv6(input: string): number[] | null {
  let s = input.trim();
                                                                      
  const pct = s.indexOf('%');
  if (pct >= 0) s = s.slice(0, pct);
  if (s === '') return null;

                                                                           
  let v4Tail: number[] | null = null;
  const lastColon = s.lastIndexOf(':');
  const tail = lastColon >= 0 ? s.slice(lastColon + 1) : '';
  if (tail.includes('.')) {
    v4Tail = parseIPv4Loose(tail);
    if (!v4Tail) return null;
    s = s.slice(0, lastColon + 1) + ((v4Tail[0] << 8) | v4Tail[1]).toString(16) + ':' + ((v4Tail[2] << 8) | v4Tail[3]).toString(16);
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;

  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const gs = part.split(':');
    const out: number[] = [];
    for (const g of gs) {
      if (g === '' || g.length > 4 || !/^[0-9a-fA-F]+$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  if (halves.length === 2) {
    const head = toGroups(halves[0]);
    const back = toGroups(halves[1]);
    if (!head || !back) return null;
    const fill = 8 - head.length - back.length;
    if (fill < 0) return null;
    return [...head, ...new Array(fill).fill(0), ...back];
  }
  const groups = toGroups(s);
  if (!groups || groups.length !== 8) return null;
  return groups;
}

                                                                             
                                                                            
function isPrivateIPv6(groups: number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

                                         
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0) {
    if (g7 === 0 || g7 === 1) return true;
  }

                                                                                 
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff || g5 === 0) {
      const a = (g6 >> 8) & 0xff, b = g6 & 0xff, c = (g7 >> 8) & 0xff, d = g7 & 0xff;
                                                               
      if (!(a === 0 && b === 0 && c === 0 && d === 0)) return isPrivateIPv4([a, b, c, d]);
    }
  }

                                          
  if (g0 === 0xfe80 || (g0 & 0xffc0) === 0xfe80) return true;                        
  if ((g0 & 0xfe00) === 0xfc00) return true;                         
  if ((g0 & 0xff00) === 0xff00) return true;                      

  return false;
}

   
                                                                            
                                                                               
                                            
  
                                                                             
                                                                                 
                                                                             
                                                                                
                                                                                 
                                                                 
   
export function isPrivateHost(hostname: string): boolean {
  if (typeof hostname !== 'string') return true;
  let host = hostname.trim().toLowerCase();
  if (host === '') return true;

                                                                                  
                                                     
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);

                            
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === 'localhost.localdomain') return true;
                                                         
  if (/\.(?:local|internal|intranet|corp|home|lan|localdomain)$/.test(host)) return true;

                  
  if (net.isIPv6(host) || host.includes(':')) {
    const groups = expandIPv6(host);
    if (!groups) return true;                                    
    return isPrivateIPv6(groups);
  }

                                                                       
                                                                                 
                                                                              
  const v4 = parseIPv4Loose(host);
  if (v4) return isPrivateIPv4(v4);

                                                                             
                                                                           
  if (!host.includes('.')) return true;

                                                                                  
                  
  const labels = host.replace(/\.$/, '').split('.');
  if (labels.some((l) => l === '')) return true;                                      

                                                                            
                                                                      
  return false;
}

// ----------------------------------------------------------------------------
//                                                                  
// ----------------------------------------------------------------------------

interface FetchOk {
  ok: true;
  status: number;
  finalUrl: string;
  body: string;
  truncated: boolean;
  redirects: string[];
}
interface FetchErr {
  ok: false;
  error: string;
  status?: number;
}
type FetchResult = FetchOk | FetchErr;

                                                                                
                                                       
function validateFetchUrl(raw: string): { url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: `invalid URL: ${String(raw).slice(0, 200)}` };
  }
  const scheme = url.protocol.toLowerCase();
  if (scheme !== 'http:' && scheme !== 'https:') {
    return { error: `refused non-http(s) scheme '${url.protocol}'` };
  }
  if (isPrivateHost(url.hostname)) {
    return { error: `refused private/non-public host '${url.hostname}' (SSRF guard)` };
  }
  return { url };
}

                                                                               
                                                                       
function httpGetOnce(url: URL): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  truncated: boolean;
}> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const lib = isHttps ? https : http;
    const req = lib.request(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain,*/*',
          'Accept-Language': 'en',
          Connection: 'close',
        },
                                                                           
      },
      (res) => {
        const status = res.statusCode || 0;
        const chunks: Buffer[] = [];
        let total = 0;
        let truncated = false;
        res.on('data', (c: Buffer) => {
          if (truncated) return;
          total += c.length;
          if (total > MAX_BODY_BYTES) {
            const keep = c.length - (total - MAX_BODY_BYTES);
            if (keep > 0) chunks.push(c.subarray(0, keep));
            truncated = true;
            res.destroy();                                
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString('utf-8'), truncated });
        });
        res.on('close', () => {
                                                                                 
          if (truncated) resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString('utf-8'), truncated });
        });
        res.on('error', (e) => reject(e));
      },
    );

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error(`request timed out after ${REQUEST_TIMEOUT_MS}ms`));
    });
    req.on('error', (e) => reject(e));
    req.end();
  });
}

                                                                           
async function safeFetch(rawUrl: string): Promise<FetchResult> {
  const first = validateFetchUrl(rawUrl);
  if ('error' in first) return { ok: false, error: first.error };

  let current = first.url;
  const redirects: string[] = [];

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: { status: number; headers: http.IncomingHttpHeaders; body: string; truncated: boolean };
    try {
      res = await httpGetOnce(current);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }

                                                                                 
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      if (hop >= MAX_REDIRECTS) {
        return { ok: false, error: `too many redirects (> ${MAX_REDIRECTS})`, status: res.status };
      }
      let next: URL;
      try {
        next = new URL(String(res.headers.location), current);                    
      } catch {
        return { ok: false, error: `invalid redirect Location '${String(res.headers.location).slice(0, 200)}'`, status: res.status };
      }
      const scheme = next.protocol.toLowerCase();
      if (scheme !== 'http:' && scheme !== 'https:') {
        return { ok: false, error: `redirect to non-http(s) scheme '${next.protocol}' refused`, status: res.status };
      }
      if (isPrivateHost(next.hostname)) {
        return { ok: false, error: `redirect into private/non-public host '${next.hostname}' refused (SSRF guard)`, status: res.status };
      }
      redirects.push(next.toString());
      current = next;
      continue;
    }

                                                                               
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, error: `HTTP ${res.status}`, status: res.status };
    }

    return {
      ok: true,
      status: res.status,
      finalUrl: current.toString(),
      body: res.body,
      truncated: res.truncated,
      redirects,
    };
  }

  return { ok: false, error: `too many redirects (> ${MAX_REDIRECTS})` };
}

// ----------------------------------------------------------------------------
//                                    
// ----------------------------------------------------------------------------

                                                                               
                                                                                  
function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*36;/g, '$')
    .replace(/&dollar;/gi, '$')
    .replace(/&#x0*24;/gi, '$');
}

                                                                             
                                                                             
                                                             
export function stripHtml(html: string): string {
  let s = String(html);
                                                                              
                                              
  s = s.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
                        
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
                                                                                
                                            
  s = s.replace(/<\/?(p|div|li|tr|br|h[1-6]|section|article|ul|ol|table|header|footer)\b[^>]*>/gi, '\n');
                                
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s;
}

                                                                            
                                                                                
                                                  
export function normalizeText(text: string): string {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .join('\n')
    .trim();
}

                                      
export function fingerprintText(normalized: string): string {
  return crypto.createHash('sha256').update(normalized, 'utf-8').digest('hex');
}

// ----------------------------------------------------------------------------
//                                                         
// ----------------------------------------------------------------------------

export interface Signals {
                                                                                     
  payouts: string[];
                                                              
  in_scope: string[];
                                                                    
  out_of_scope: string[];
                                                                             
  safe_harbor: boolean;
                                                                                   
  heuristic: true;
}

                                                                            
                                                                                
function extractPayouts(normalized: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

                                                                                         
                                         
  const rangeRe =
    /(?:\$|USD\s?|US\$)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn|b|million|thousand)?\s?(?:-|to|through|[\u2012-\u2015])\s?(?:\$|USD\s?|US\$)?\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn|b|million|thousand)?/gi;
                                                             
  const singleRe = /(?:\$|USD\s?|US\$)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn|b|million|thousand)?\b/gi;

  const push = (raw: string) => {
                                                                                   
                                              
    const v = raw.replace(/\s+/g, ' ').replace(/[\u2012-\u2015]/g, '-').trim();
    const key = v.toLowerCase();
    if (v && !seen.has(key) && out.length < MAX_SIGNAL_ITEMS) {
      seen.add(key);
      out.push(v);
    }
  };

  let m: RegExpExecArray | null;
  rangeRe.lastIndex = 0;
                                                                                     
  const consumed: Array<[number, number]> = [];
  while ((m = rangeRe.exec(normalized)) !== null) {
    if (m[0] === '') { rangeRe.lastIndex++; continue; }
    consumed.push([m.index, m.index + m[0].length]);
    push(m[0]);
    if (out.length >= MAX_SIGNAL_ITEMS) return out;
  }
  singleRe.lastIndex = 0;
  while ((m = singleRe.exec(normalized)) !== null) {
    if (m[0] === '') { singleRe.lastIndex++; continue; }
    const start = m.index;
    const end = m.index + m[0].length;
    const inside = consumed.some(([s, e]) => start >= s && end <= e);
    if (!inside) push(m[0]);
    if (out.length >= MAX_SIGNAL_ITEMS) return out;
  }
  return out;
}

                                                                       
const IN_SCOPE_MARKER =
  /\b(in[\s-]?scope|in\s+scope|scope|targets?|assets?|eligible(?:\s+(?:targets?|assets?|domains?|programs?))?|qualifying\s+(?:vulnerabilit|bug|issue))/i;
const OUT_SCOPE_MARKER =
  /\b(out[\s-]?of[\s-]?scope|out\s+of\s+scope|exclusions?|excluded|ineligible|not\s+(?:in\s+scope|eligible|qualifying)|non[\s-]?qualifying|do\s+not\s+(?:test|report))/i;
                                                  
const SAFE_HARBOR_MARKER =
  /\b(safe[\s-]?harbou?r|rules?\s+of\s+engagement|\bROE\b|good[\s-]?faith|authoriz(?:ation|ed)\s+(?:to\s+)?test|legal\s+safe[\s-]?harbou?r|we\s+will\s+not\s+pursue|will\s+not\s+take\s+legal\s+action)/i;

                                                                              
                                                                                 
                                                    
function extractScope(normalized: string): { in_scope: string[]; out_of_scope: string[]; safe_harbor: boolean } {
  const inScope: string[] = [];
  const outScope: string[] = [];
  const seenIn = new Set<string>();
  const seenOut = new Set<string>();
  let safeHarbor = false;

  const cap = (line: string) => (line.length > 240 ? line.slice(0, 239) + '…' : line);

  for (const rawLine of normalized.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!safeHarbor && SAFE_HARBOR_MARKER.test(line)) safeHarbor = true;

    if (OUT_SCOPE_MARKER.test(line)) {
      const v = cap(line);
      const key = v.toLowerCase();
      if (!seenOut.has(key) && outScope.length < MAX_SIGNAL_ITEMS) {
        seenOut.add(key);
        outScope.push(v);
      }
      continue;                                               
    }
    if (IN_SCOPE_MARKER.test(line)) {
      const v = cap(line);
      const key = v.toLowerCase();
      if (!seenIn.has(key) && inScope.length < MAX_SIGNAL_ITEMS) {
        seenIn.add(key);
        inScope.push(v);
      }
    }
  }

  return { in_scope: inScope, out_of_scope: outScope, safe_harbor: safeHarbor };
}

                                                                     
export function extractSignals(normalized: string): Signals {
  const payouts = extractPayouts(normalized);
  const scope = extractScope(normalized);
  return {
    payouts,
    in_scope: scope.in_scope,
    out_of_scope: scope.out_of_scope,
    safe_harbor: scope.safe_harbor,
    heuristic: true,
  };
}

// ----------------------------------------------------------------------------
//            
// ----------------------------------------------------------------------------

export interface SignalDiff {
  changed: boolean;
  fingerprint_old: string | null;
  fingerprint_new: string;
  payout_changes: { added: string[]; removed: string[] };
  scope_added: string[];
  scope_removed: string[];
  safe_harbor_changed: boolean;
  safe_harbor_old: boolean | null;
  safe_harbor_new: boolean;
}

function setDiff(oldArr: string[], newArr: string[]): { added: string[]; removed: string[] } {
  const o = new Set(oldArr.map((x) => x.toLowerCase()));
  const n = new Set(newArr.map((x) => x.toLowerCase()));
  const added = newArr.filter((x) => !o.has(x.toLowerCase()));
  const removed = oldArr.filter((x) => !n.has(x.toLowerCase()));
  return { added, removed };
}

                                                                             
                                                                             
                                                                               
export function diffSignals(
  oldFingerprint: string | null,
  oldSignals: Signals | null,
  newFingerprint: string,
  newSignals: Signals,
): SignalDiff {
  const os: Signals = oldSignals ?? { payouts: [], in_scope: [], out_of_scope: [], safe_harbor: false, heuristic: true };

  const payout = setDiff(os.payouts, newSignals.payouts);

  const inDiff = setDiff(os.in_scope, newSignals.in_scope);
  const outDiff = setDiff(os.out_of_scope, newSignals.out_of_scope);
  const scope_added = [
    ...inDiff.added.map((s) => `[in-scope] ${s}`),
    ...outDiff.added.map((s) => `[out-of-scope] ${s}`),
  ];
  const scope_removed = [
    ...inDiff.removed.map((s) => `[in-scope] ${s}`),
    ...outDiff.removed.map((s) => `[out-of-scope] ${s}`),
  ];

  const safeOld = oldSignals ? os.safe_harbor : null;
  const safeChanged = oldSignals ? os.safe_harbor !== newSignals.safe_harbor : false;

  const changed =
    oldFingerprint !== null &&
    (oldFingerprint !== newFingerprint ||
      payout.added.length > 0 ||
      payout.removed.length > 0 ||
      scope_added.length > 0 ||
      scope_removed.length > 0 ||
      safeChanged);

  return {
    changed,
    fingerprint_old: oldFingerprint,
    fingerprint_new: newFingerprint,
    payout_changes: payout,
    scope_added,
    scope_removed,
    safe_harbor_changed: safeChanged,
    safe_harbor_old: safeOld,
    safe_harbor_new: newSignals.safe_harbor,
  };
}

// ----------------------------------------------------------------------------
//                                    
// ----------------------------------------------------------------------------

const SNAPSHOT_KIND = 'scope_snapshot';

                                                                                  
interface SnapshotFields {
  kind: typeof SNAPSHOT_KIND;
  program: string;
  url: string;
  fingerprint: string;
  signals: Signals;
  fetched: string;                
  status: number;
  preview: string;
  truncated: boolean;
}

function isSnapshotRow(r: Row, program?: string): boolean {
  if (!r || r.kind !== SNAPSHOT_KIND) return false;
  if (program != null && String(r.program ?? '') !== program) return false;
  return typeof r.fingerprint === 'string';
}

                                                                              
function latestSnapshot(db: Db, program: string): Row | undefined {
  const rows = db.programs.filter((r) => isSnapshotRow(r, program));
  rows.sort((a, b) =>
    String(b.fetched ?? b.created ?? '').localeCompare(String(a.fetched ?? a.created ?? '')),
  );
  return rows[0];
}

                                                                           
                                          
function rowSignals(r: Row): Signals {
  const s = (r.signals && typeof r.signals === 'object' ? r.signals : {}) as Record<string, unknown>;
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') as string[] : []);
  return {
    payouts: arr(s.payouts),
    in_scope: arr(s.in_scope),
    out_of_scope: arr(s.out_of_scope),
    safe_harbor: s.safe_harbor === true,
    heuristic: true,
  };
}

async function storeSnapshot(ctx: ElxrCtx, fields: SnapshotFields): Promise<Row> {
  const row = elxrNewRow(fields);
                                                                                 
                                                               
  await elxrWithDb(ctx, (db) => {
    db.programs.push(row);
                                                                                 
                                                                              
    const CAP = 50_000;
    if (db.programs.length > CAP) db.programs.splice(0, db.programs.length - CAP);
  });
                                                            
  try {
    await elxrAppendEvent(ctx, {
      kind: 'oracle_snapshot',
      program: fields.program,
      url: fields.url,
      fingerprint: fields.fingerprint,
      fetched: fields.fetched,
    });
  } catch {
                              
  }
  return row;
}

// ----------------------------------------------------------------------------
//        
// ----------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

function buildSnapshotFields(program: string, url: string, fetched: string, fetchRes: FetchOk): SnapshotFields {
  const text = stripHtml(fetchRes.body);
  const normalized = normalizeText(text);
  const fingerprint = fingerprintText(normalized);
  const signals = extractSignals(normalized);
  const preview = normalized.slice(0, PREVIEW_CHARS);
  return {
    kind: SNAPSHOT_KIND,
    program,
    url: fetchRes.finalUrl || url,
    fingerprint,
    signals,
    fetched,
    status: fetchRes.status,
    preview,
    truncated: fetchRes.truncated,
  };
}

async function actionSnapshot(program: string, url: string, ctx: ElxrCtx): Promise<OracleResult> {
  const res = await safeFetch(url);
  if (!res.ok) {
    return { ok: false, action: 'snapshot', program, url, error: res.error, ...(res.status != null ? { status: res.status } : {}) };
  }
  const fetched = nowIso();
  const fields = buildSnapshotFields(program, url, fetched, res);
  await storeSnapshot(ctx, fields);
  return {
    ok: true,
    action: 'snapshot',
    program,
    url: fields.url,
    fingerprint: fields.fingerprint,
    signals: fields.signals,
    fetched,
    status: fields.status,
    truncated: fields.truncated,
    redirects: res.redirects,
    note: 'signals are heuristic (best-effort regex extraction), not an authoritative scope parse.',
  };
}

async function actionDiff(program: string, url: string, ctx: ElxrCtx): Promise<OracleResult> {
                                                               
  const dbBefore = await elxrLoadDb(ctx);
  const prior = latestSnapshot(dbBefore, program);

  const res = await safeFetch(url);
  if (!res.ok) {
    return { ok: false, action: 'diff', program, url, error: res.error, ...(res.status != null ? { status: res.status } : {}) };
  }
  const fetched = nowIso();
  const fields = buildSnapshotFields(program, url, fetched, res);

                                                          
  const oldFp = prior ? String(prior.fingerprint) : null;
  const oldSignals = prior ? rowSignals(prior) : null;
  const diff = diffSignals(oldFp, oldSignals, fields.fingerprint, fields.signals);

                                                                           
  await storeSnapshot(ctx, fields);

  if (!prior) {
    return {
      ok: true,
      action: 'diff',
      program,
      url: fields.url,
      changed: false,
      note: 'first snapshot',
      fingerprint_old: null,
      fingerprint_new: fields.fingerprint,
      payout_changes: { added: [], removed: [] },
      scope_added: [],
      scope_removed: [],
      safe_harbor_new: fields.signals.safe_harbor,
      signals: fields.signals,
      fetched,
      status: fields.status,
      truncated: fields.truncated,
    };
  }

  return {
    ok: true,
    action: 'diff',
    program,
    url: fields.url,
    changed: diff.changed,
    fingerprint_old: diff.fingerprint_old,
    fingerprint_new: diff.fingerprint_new,
    payout_changes: diff.payout_changes,
    scope_added: diff.scope_added,
    scope_removed: diff.scope_removed,
    safe_harbor_changed: diff.safe_harbor_changed,
    safe_harbor_old: diff.safe_harbor_old,
    safe_harbor_new: diff.safe_harbor_new,
    prior_fetched: String(prior.fetched ?? prior.created ?? ''),
    fetched,
    status: fields.status,
    truncated: fields.truncated,
    note: 'signals + diff are heuristic; a fingerprint change with empty signal diffs means the page text changed in a way the extractor did not classify.',
  };
}

async function actionList(program: string | undefined, ctx: ElxrCtx): Promise<OracleResult> {
  const db = await elxrLoadDb(ctx);
  const rows = db.programs
    .filter((r) => isSnapshotRow(r, program))
    .sort((a, b) => String(b.fetched ?? b.created ?? '').localeCompare(String(a.fetched ?? a.created ?? '')));
  const snapshots = rows.map((r) => ({
    id: r.id,
    program: String(r.program ?? ''),
    url: String(r.url ?? ''),
    fingerprint: String(r.fingerprint ?? ''),
    fetched: String(r.fetched ?? r.created ?? ''),
    status: typeof r.status === 'number' ? r.status : null,
    safe_harbor: rowSignals(r).safe_harbor,
  }));
  return {
    ok: true,
    action: 'list',
    ...(program != null ? { program } : {}),
    count: snapshots.length,
    snapshots,
  };
}

// ----------------------------------------------------------------------------
//                                                          
// ----------------------------------------------------------------------------

export const ELXRORACLE_TOOL_DEFS = [
  {
    name: 'elxr_payability',
    description:
      "Live payability + scope + ROE oracle (ELXR E11). Snapshots a bug-bounty program's scope/policy page over an SSRF-guarded HTTPS GET, strips it to text, fingerprints it (sha256 of normalized text), and extracts HEURISTIC signals: payout amounts ($ amounts/ranges), in-scope vs out-of-scope lines, and a safe-harbor/ROE presence boolean. action='snapshot' {program,url} fetches and stores a snapshot row, returning {ok, program, fingerprint, signals, fetched}. action='diff' {program,url} fetches the current page, compares it to the most recent prior snapshot for that program, stores the new snapshot, and returns {ok, changed, fingerprint_old, fingerprint_new, payout_changes{added,removed}, scope_added[], scope_removed[]} (changed:false with note 'first snapshot' when there is no baseline). action='list' {program?} lists stored snapshots newest-first. SSRF-guarded: only http/https, private/loopback/link-local/metadata/cloud-internal hosts are refused, redirects are re-validated hop-by-hop, body capped at 2 MB, 15s timeout. Fetched HTML is treated as DATA (parsed/compared/stored, never executed). Any fetch failure returns {ok:false,error,status?}; scope is never fabricated. Signals are best-effort regex heuristics, not an authoritative scope parse.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['snapshot', 'diff', 'list'],
          description: "snapshot a page, diff it against the last snapshot, or list stored snapshots.",
        },
        program: {
          type: 'string',
          description: 'Program identifier (e.g. the bounty program slug/name). Required for snapshot and diff.',
        },
        url: {
          type: 'string',
          description: 'The scope/policy page URL (http/https only, public host). Required for snapshot and diff.',
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRORACLE_TOOL_NAMES: Set<string> = new Set(
  ELXRORACLE_TOOL_DEFS.map((t) => t.name as string),
);

                                                                              
                                                     
export async function runElxrOracleTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  try {
    if (name !== 'elxr_payability') {
      return JSON.stringify({ ok: false, error: `unknown elxr oracle tool ${name}` }, null, 2);
    }

    const action = String(input.action ?? '').trim();
    const program = input.program != null ? String(input.program).trim() : '';
    const url = input.url != null ? String(input.url).trim() : '';

    if (action === 'list') {
      const filter = input.program != null && program ? program : undefined;
      return JSON.stringify(await actionList(filter, ctx), null, 2);
    }

    if (action === 'snapshot' || action === 'diff') {
      if (!program) return JSON.stringify({ ok: false, action, error: 'program is required' }, null, 2);
      if (!url) return JSON.stringify({ ok: false, action, program, error: 'url is required' }, null, 2);
      const result = action === 'snapshot'
        ? await actionSnapshot(program, url, ctx)
        : await actionDiff(program, url, ctx);
      return JSON.stringify(result, null, 2);
    }

    return JSON.stringify(
      { ok: false, error: `unknown action '${action}'; expected snapshot | diff | list` },
      null,
      2,
    );
  } catch (e) {
    return JSON.stringify(
      { ok: false, tool: name, error: e instanceof Error ? e.message : String(e) },
      null,
      2,
    );
  }
}
