                                                        
  
                                                                              
                                                                            
                                                                               
                                                                              
                    
  
                                                                               
                                                                                
                                                                         
                                                                             
                                                                              
                                                                                  
                                                       
                                                                               
                                                                                 
  
                                                  
                                                                                 
                                                                   
                                                                                 
                                                                       
                                                                             
                                                                              
                                                                 
                                                                             
                                                                              
                                                                               
                                  
                                                                               
                     
  
                                                      
                                                                     
                                                           

import https from 'node:https';
import { URL } from 'node:url';

import {
  elxrLoadDb,
  elxrWithDb,
  elxrNewRow,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ---------------------------------------------------------------------------
//          
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 15_000;                                           
const FETCH_CAP = 4 * 1024 * 1024;                              
const SUMMARY_CAP = 2_000;                                                   
const ID_CAP = 256;                                            
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;                                              
const REDIRECTS = 3;                                        

                                                                           
                                                
const ALLOWED_HOSTS: ReadonlySet<string> = new Set(['api.github.com', 'api.osv.dev']);

const GH_ADVISORIES = 'https://api.github.com/advisories';
const OSV_QUERY = 'https://api.osv.dev/v1/query';

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

function nowIso(): string {
                                                                             
  return new Date().toISOString();
}

                                                                                   
function str(v: unknown, cap = ID_CAP): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  return s.length > cap ? s.slice(0, cap) : s;
}

function clampLimit(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(v)));
}

                                                                             
interface Advisory {
  advisory_id: string;
  source: 'ghsa' | 'osv';
  package: string;
  ecosystem: string;
  severity: string;
  summary: string;
  published: string;
}

// ---------------------------------------------------------------------------
                                                                             
                                                                               
                                                                              
//                   
// ---------------------------------------------------------------------------

interface HttpJson {
  status: number;
  statusText: string;
  body: Buffer;
  truncated: boolean;
}

function httpRequest(
  url: string,
  opts: {
    method?: 'GET' | 'POST';
    json?: unknown;
    headers?: Record<string, string>;
    timeoutMs: number;
    cap: number;
    redirectsLeft?: number;
  },
): Promise<HttpJson> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      reject(new Error(`invalid url: ${String(url).slice(0, 120)}`));
      return;
    }
                                                                             
                                                                             
                                        
    if (u.protocol !== 'https:') {
      reject(new Error(`refused non-https url: ${u.protocol}`));
      return;
    }
    if (!ALLOWED_HOSTS.has(u.hostname)) {
      reject(new Error(`refused host not on allowlist: ${u.hostname}`));
      return;
    }

    const method = opts.method || 'GET';
    const payload = opts.json !== undefined ? Buffer.from(JSON.stringify(opts.json), 'utf-8') : null;
    const headers: Record<string, string> = {
      'User-Agent': 'apex-firehose/1.0',
      Accept: 'application/json',
      ...(opts.headers || {}),
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }

    const req = https.request(u, { method, headers, timeout: opts.timeoutMs }, (res) => {
      const status = res.statusCode || 0;
      const loc = res.headers.location;
                                                                                
                                                                         
      if (status >= 300 && status < 400 && loc && method === 'GET' && (opts.redirectsLeft ?? REDIRECTS) > 0) {
        res.resume();
        let next: string;
        try {
          next = new URL(String(loc), u).toString();
        } catch {
          reject(new Error(`bad redirect target: ${String(loc).slice(0, 120)}`));
          return;
        }
        resolve(httpRequest(next, { ...opts, redirectsLeft: (opts.redirectsLeft ?? REDIRECTS) - 1 }));
        return;
      }
      const chunks: Buffer[] = [];
      let len = 0;
      let truncated = false;
      res.on('data', (c: Buffer) => {
        if (len >= opts.cap) {
          truncated = true;
          res.destroy();
          return;
        }
        const take = c.subarray(0, opts.cap - len);
        chunks.push(take);
        len += take.length;
        if (take.length < c.length) truncated = true;
      });
      const finalize = () =>
        resolve({ status, statusText: res.statusMessage || '', body: Buffer.concat(chunks), truncated });
      res.on('end', finalize);
      res.on('close', finalize);
      res.on('error', (e) => reject(e));
    });
    req.on('error', (e) => reject(e));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

type FetchResult =
  | { ok: true; data: unknown; truncated: boolean }
  | { ok: false; error: string; status?: number };

                                                                              
                                                                               
async function fetchJson(
  url: string,
  opts: { method?: 'GET' | 'POST'; json?: unknown; headers?: Record<string, string> } = {},
): Promise<FetchResult> {
  let r: HttpJson;
  try {
    r = await httpRequest(url, {
      method: opts.method,
      json: opts.json,
      headers: opts.headers,
      timeoutMs: FETCH_TIMEOUT_MS,
      cap: FETCH_CAP,
    });
  } catch (e) {
    return { ok: false, error: `fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (r.status < 200 || r.status >= 300) {
    return { ok: false, error: `HTTP ${r.status} ${r.statusText} from ${url}`, status: r.status };
  }
  let data: unknown;
  try {
    data = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, error: `bad JSON from ${url}: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, data, truncated: r.truncated };
}

                                                                                 
function githubAuthHeaders(): Record<string, string> {
  const tok = (process.env.GITHUB_TOKEN || '').trim();
  const h: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (tok) h.Authorization = `Bearer ${tok}`;
  return h;
}

// ---------------------------------------------------------------------------
                                 
                                                                      
                                                         
//                                                                     
// ---------------------------------------------------------------------------

                                                       
function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

                                                                               
function normGhsaItem(raw: unknown): Advisory | null {
  const o = asObj(raw);
  const advisory_id = str(o.ghsa_id) || str(o.cve_id);
  if (!advisory_id) return null;

                                                                        
  let pkg = '';
  let eco = '';
  const vulns = Array.isArray(o.vulnerabilities) ? o.vulnerabilities : [];
  for (const v of vulns) {
    const p = asObj(asObj(v).package);
    const name = str(p.name);
    if (name) {
      pkg = name;
      eco = str(p.ecosystem);
      break;
    }
  }

  return {
    advisory_id,
    source: 'ghsa',
    package: pkg,
    ecosystem: eco,
    severity: str(o.severity),
    summary: str(o.summary, SUMMARY_CAP),
    published: str(o.published_at) || str(o.updated_at),
  };
}

async function fetchGhsa(ecosystem: string, limit: number): Promise<{ ok: true; advisories: Advisory[]; truncated: boolean } | { ok: false; error: string; status?: number }> {
  const u = new URL(GH_ADVISORIES);
  u.searchParams.set('per_page', String(clampLimit(limit)));
  u.searchParams.set('sort', 'published');
  if (ecosystem) u.searchParams.set('ecosystem', ecosystem);

  const res = await fetchJson(u.toString(), { method: 'GET', headers: githubAuthHeaders() });
  if (!res.ok) return res;
  if (!Array.isArray(res.data)) {
    return { ok: false, error: 'unexpected GHSA response shape (expected a JSON array)' };
  }
  const advisories: Advisory[] = [];
  for (const item of res.data) {
    const a = normGhsaItem(item);
    if (a) advisories.push(a);
  }
  return { ok: true, advisories, truncated: res.truncated };
}

// ---------------------------------------------------------------------------
                  
                                                                             
                                                                               
                                                                             
//                                        
// ---------------------------------------------------------------------------

                                                            
function normOsvVuln(raw: unknown, fallbackEco = '', fallbackPkg = ''): Advisory | null {
  const o = asObj(raw);
  const advisory_id = str(o.id);
  if (!advisory_id) return null;

                                                                              
                                                                              
  let pkg = fallbackPkg;
  let eco = fallbackEco;
  const affected = Array.isArray(o.affected) ? o.affected : [];
  for (const a of affected) {
    const p = asObj(asObj(a).package);
    const name = str(p.name);
    if (name) {
      pkg = name;
      eco = str(p.ecosystem) || eco;
      break;
    }
  }
  const dbSpecific = asObj(o.database_specific);
  const severity = str(dbSpecific.severity);

  return {
    advisory_id,
    source: 'osv',
    package: pkg,
    ecosystem: eco,
    severity,
    summary: str(o.summary, SUMMARY_CAP) || str(o.details, SUMMARY_CAP),
    published: str(o.published) || str(o.modified),
  };
}

async function fetchOsv(
  ecosystem: string,
  pkg: string,
  limit: number,
): Promise<{ ok: true; advisories: Advisory[]; truncated: boolean } | { ok: false; error: string; status?: number }> {
  if (!pkg) {
                                                                               
    return { ok: false, error: "OSV pull needs a package: pass {ecosystem, package}. OSV has no firehose endpoint : use source='ghsa' for a fresh feed, or 'to_leads' with an injected advisories array." };
  }
  const body = { package: ecosystem ? { ecosystem, name: pkg } : { name: pkg } };
  const res = await fetchJson(OSV_QUERY, { method: 'POST', json: body });
  if (!res.ok) return res;
  const vulns = Array.isArray(asObj(res.data).vulns) ? (asObj(res.data).vulns as unknown[]) : [];
  const advisories: Advisory[] = [];
  for (const v of vulns.slice(0, clampLimit(limit))) {
    const a = normOsvVuln(v, ecosystem, pkg);
    if (a) advisories.push(a);
  }
  return { ok: true, advisories, truncated: res.truncated };
}

// ---------------------------------------------------------------------------
                                                                
                                                                              
//                                                                      
// ---------------------------------------------------------------------------

const SEEN_KIND = 'firehose_seen';

                                                               
function seenIdsFromDb(db: Db): Set<string> {
  const s = new Set<string>();
  for (const e of db.events) {
    if (e.kind === SEEN_KIND) {
      const id = str(e.advisory_id);
      if (id) s.add(id);
    }
  }
  return s;
}

                                                                    
function leadIdsFromDb(db: Db): Set<string> {
  const s = new Set<string>();
  for (const r of db.leads) {
    if (r.kind === 'advisory_lead') {
      const id = str(r.advisory_id);
      if (id) s.add(id);
    }
  }
  return s;
}

// ---------------------------------------------------------------------------
//            
// ---------------------------------------------------------------------------

interface FirehoseResult {
  ok: boolean;
  action: string;
  [k: string]: unknown;
}

interface FirehoseInput {
  action?: 'pull' | 'to_leads' | 'seen';
  source?: 'ghsa' | 'osv' | 'all';
  ecosystem?: string;
  package?: string;
  limit?: number;
                                                                           
  advisories?: unknown;
}

                                                                               
function normInjected(raw: unknown): Advisory | null {
  const o = asObj(raw);
  const advisory_id = str(o.advisory_id) || str(o.id) || str(o.ghsa_id);
  if (!advisory_id) return null;
  const src = str(o.source).toLowerCase();
  return {
    advisory_id,
    source: src === 'osv' ? 'osv' : 'ghsa',
    package: str(o.package),
    ecosystem: str(o.ecosystem),
    severity: str(o.severity),
    summary: str(o.summary, SUMMARY_CAP),
    published: str(o.published),
  };
}

   
                                                                               
                                                                                
                                                                           
   
async function gatherAdvisories(
  input: FirehoseInput,
): Promise<{ advisories: Advisory[]; sources: Record<string, unknown>; networkUsed: boolean }> {
                                                                  
  if (Array.isArray(input.advisories)) {
    const advisories: Advisory[] = [];
    for (const raw of input.advisories) {
      const a = normInjected(raw);
      if (a) advisories.push(a);
    }
    return { advisories, sources: { injected: { ok: true, count: advisories.length } }, networkUsed: false };
  }

  const source = (input.source || 'ghsa').toLowerCase();
  const ecosystem = str(input.ecosystem);
  const pkg = str(input.package);
  const limit = clampLimit(input.limit);
  const out: Advisory[] = [];
  const sources: Record<string, unknown> = {};

                                                                                
                                    
  if (source === 'ghsa' || source === 'all') {
    try {
      const r = await fetchGhsa(ecosystem, limit);
      if (r.ok) {
        out.push(...r.advisories);
        sources.ghsa = { ok: true, count: r.advisories.length, truncated: r.truncated };
      } else {
        sources.ghsa = { ok: false, status: r.status, error: r.error };
      }
    } catch (e) {
      sources.ghsa = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (source === 'osv' || source === 'all') {
    try {
      const r = await fetchOsv(ecosystem, pkg, limit);
      if (r.ok) {
        out.push(...r.advisories);
        sources.osv = { ok: true, count: r.advisories.length, truncated: r.truncated };
      } else {
        sources.osv = { ok: false, status: r.status, error: r.error };
      }
    } catch (e) {
      sources.osv = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (source !== 'ghsa' && source !== 'osv' && source !== 'all') {
    sources.error = `unknown source '${source}' (expected ghsa|osv|all)`;
  }

                                                                           
  const seenInBatch = new Set<string>();
  const deduped: Advisory[] = [];
  for (const a of out) {
    if (seenInBatch.has(a.advisory_id)) continue;
    seenInBatch.add(a.advisory_id);
    deduped.push(a);
  }
  return { advisories: deduped, sources, networkUsed: true };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

                                                                                 
async function actionPull(input: FirehoseInput, ctx: ElxrCtx): Promise<FirehoseResult> {
  const { advisories, sources, networkUsed } = await gatherAdvisories(input);

                                                                                
                                                                                
  const sourceVals = Object.values(sources);
  const anySourceOk = sourceVals.some((v) => asObj(v).ok === true);
  if (networkUsed && advisories.length === 0 && !anySourceOk) {
    const firstErr = sourceVals.find((v) => asObj(v).ok === false) as Record<string, unknown> | undefined;
    return {
      ok: false,
      action: 'pull',
      status: firstErr ? firstErr.status : undefined,
      error: firstErr ? String(firstErr.error) : 'all sources failed',
      sources,
    };
  }

                                                                                  
                                                                                  
                                                                              
                                                                     
  const t = nowIso();
  let appended = 0;
  const enriched: Array<Advisory & { seen: boolean }> = [];
  await elxrWithDb(ctx, (db) => {
    const seen = seenIdsFromDb(db);
    enriched.length = 0;
    appended = 0;
    for (const a of advisories) {
      const wasSeen = seen.has(a.advisory_id);
      if (!wasSeen) {
        db.events.push(
          elxrNewRow({
            kind: SEEN_KIND,
            ts: t,
            advisory_id: a.advisory_id,
            source: a.source,
          }),
        );
        seen.add(a.advisory_id);
        appended += 1;
      }
      enriched.push({ ...a, seen: wasSeen });
    }
  });

  return {
    ok: true,
    action: 'pull',
    fetched: advisories.length,
    new_count: appended,
    sources,
    advisories: enriched,
  };
}

                                                                                   
async function actionToLeads(input: FirehoseInput, ctx: ElxrCtx): Promise<FirehoseResult> {
  const { advisories, sources, networkUsed } = await gatherAdvisories(input);

  const sourceVals = Object.values(sources);
  const anySourceOk = sourceVals.some((v) => asObj(v).ok === true);
  if (networkUsed && advisories.length === 0 && !anySourceOk) {
    const firstErr = sourceVals.find((v) => asObj(v).ok === false) as Record<string, unknown> | undefined;
    return {
      ok: false,
      action: 'to_leads',
      status: firstErr ? firstErr.status : undefined,
      error: firstErr ? String(firstErr.error) : 'all sources failed',
      sources,
    };
  }

                                                                                
                                                                              
                                                                                
                
  const leadIds: string[] = [];
  let skippedExisting = 0;
  const t = nowIso();

  await elxrWithDb(ctx, (db) => {
    leadIds.length = 0;
    skippedExisting = 0;
    const existingLeads = leadIdsFromDb(db);
    const existingSeen = seenIdsFromDb(db);
    for (const a of advisories) {
                                                                          
      if (existingLeads.has(a.advisory_id)) {
        skippedExisting += 1;
        continue;
      }
      const row = elxrNewRow({
        kind: 'advisory_lead',
        source: a.source,
        advisory_id: a.advisory_id,
        package: a.package,
        ecosystem: a.ecosystem,
        summary: a.summary,
        severity: a.severity,
        published: a.published,
        status: 'new',
      });
      db.leads.push(row);
      existingLeads.add(a.advisory_id);
      leadIds.push(row.id);

                                                                             
                                                                
      if (!existingSeen.has(a.advisory_id)) {
        db.events.push(
          elxrNewRow({ kind: SEEN_KIND, ts: t, advisory_id: a.advisory_id, source: a.source }),
        );
        existingSeen.add(a.advisory_id);
      }
    }
  });

  return {
    ok: true,
    action: 'to_leads',
    fetched: advisories.length,
    inserted: leadIds.length,
    lead_ids: leadIds,
    skipped_existing: skippedExisting,
    sources,
  };
}

                                                                     
async function actionSeen(input: FirehoseInput, ctx: ElxrCtx): Promise<FirehoseResult> {
  const limit = (() => {
    const v = Number(input.limit);
    if (!Number.isFinite(v)) return 50;
    return Math.min(1000, Math.max(1, Math.floor(v)));
  })();

  const db = await elxrLoadDb(ctx);
  const rows = db.events
    .filter((e: Row) => e.kind === SEEN_KIND && str(e.advisory_id))
    .slice()
                                                                      
    .sort((a, b) => String(b.ts ?? b.created ?? '').localeCompare(String(a.ts ?? a.created ?? '')));

  const page = rows.slice(0, limit).map((e) => ({
    advisory_id: str(e.advisory_id),
    source: str(e.source),
    seen_at: String(e.ts ?? e.created ?? ''),
  }));

  return {
    ok: true,
    action: 'seen',
    total: rows.length,
    count: page.length,
    limit,
    seen: page,
  };
}

// ---------------------------------------------------------------------------
//                           
// ---------------------------------------------------------------------------

export const ELXRFIREHOSE_TOOL_DEFS = [
  {
    name: 'elxr_firehose',
    description:
      "ELXR fresh-patch / advisory firehose : the top lead generator for the bounty pipeline. Pulls newly published security advisories from public no-auth APIs (GitHub Advisories REST, OSV.dev), dedups them against a seen-ledger, and turns fresh ones into candidate leads. action='pull' {source?(ghsa|osv|all, default ghsa), ecosystem?, package?(required for osv), limit?(default 30, max 100)} fetches advisories, records genuinely-new ones in the seen-ledger, and returns {fetched, new_count, advisories:[{advisory_id,source,package,ecosystem,severity,summary,published,seen}]}. action='to_leads' {same inputs, OR an injected `advisories` array for offline use} inserts a leads row for each fresh advisory whose advisory_id is not already a lead, returning {inserted, lead_ids, skipped_existing}. action='seen' {limit?(default 50)} lists recently seen advisory ids. GitHub auth is optional via GITHUB_TOKEN env (raises the rate limit, never required). All advisory text is untrusted data: stored and compared only, never executed. A failed/blocked fetch returns ok:false with the HTTP status : advisories are never fabricated.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['pull', 'to_leads', 'seen'],
          description: "pull fetches + marks seen; to_leads converts fresh advisories into leads; seen lists the seen-ledger.",
        },
        source: {
          type: 'string',
          enum: ['ghsa', 'osv', 'all'],
          description: "Advisory source for pull/to_leads (default ghsa). OSV requires a package; it has no firehose feed.",
        },
        ecosystem: {
          type: 'string',
          description: 'Optional ecosystem filter (e.g. npm, pip, go, rust, maven).',
        },
        package: {
          type: 'string',
          description: 'Package name (required when source=osv, since OSV queries by package).',
        },
        limit: {
          type: 'number',
          description: 'Max advisories to fetch (pull/to_leads, default 30, max 100) or seen ids to list (seen, default 50).',
        },
        advisories: {
          type: 'array',
          description: 'Offline/test escape hatch for to_leads/pull: an array of already-normalized advisory objects ({advisory_id, source, package, ecosystem, severity, summary, published}). When present, no network call is made.',
          items: { type: 'object' },
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRFIREHOSE_TOOL_NAMES: Set<string> = new Set(
  ELXRFIREHOSE_TOOL_DEFS.map((t) => t.name as string),
);

                                                                               
export async function runElxrFirehoseTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: FirehoseResult;
  try {
    if (name !== 'elxr_firehose') {
      return JSON.stringify({ ok: false, error: `unknown firehose tool ${name}` }, null, 2);
    }
    const inp = input as FirehoseInput;
    const action = inp.action || 'pull';
    if (action === 'pull') result = await actionPull(inp, ctx);
    else if (action === 'to_leads') result = await actionToLeads(inp, ctx);
    else if (action === 'seen') result = await actionSeen(inp, ctx);
    else result = { ok: false, action: String(action), error: `unknown action '${String(action)}' (expected pull|to_leads|seen)` };
  } catch (e) {
    result = { ok: false, action: 'unknown', error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
