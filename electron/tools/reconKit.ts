                                                                               
                                                                               
                                                                                 
  
              
                                                                                  
                                                                                 
                                                                                  
                                                                             
                                                                                
                                                                                  
                                                                         
                                                                                  
                                                                                
  
                                                  
                                                                                 
                                                                           
                                                                           
                                                            
                                                                              
                                                                 
                                                                               
                                                                               
                                                    
                                                                                
                                        

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';

import { BountyCtx, resolveFindingDir, dockerAvailable } from './bounty.js';
import { consumeScopeRequests, isUrlInScope } from './scope.js';

const RUNLOG = 'run-log.txt';
const PROBE_BODY_CAP = 64 * 1024;                                             
const CLOUD_BODY_CAP = 256 * 1024;                                    
const PROBE_TIMEOUT = 12_000;                                           
const PROBE_CONCURRENCY = 5;                                                     
const HARD_REQUEST_CAP = 150;                                                

// ----------------------------------------------------------------------------
//                                                                        
// ----------------------------------------------------------------------------

function ts(): string {
                                                                              
  return new Date().toISOString();
}

function reserveScopeBudget(ctx: BountyCtx, count: number, label: string): string | null {
  const budget = consumeScopeRequests(ctx.workspaceDir, count, label);
  return budget.ok ? null : budget.reason;
}

class RunLog {
  private lines: string[] = [];
  constructor(private file: string, header: string) {
    this.lines.push(`# ${header}`);
    this.lines.push(`# started ${ts()}`);
  }
  add(line: string): void {
    this.lines.push(line);
  }
  section(title: string): void {
    this.lines.push('', `== ${title} ==`);
  }
  async flush(): Promise<void> {
    try {
      await fsp.writeFile(this.file, this.lines.join('\n') + '\n', 'utf-8');
    } catch {
                                  
    }
  }
}

                                                                          
                                                                  
function isPrivateHost(host: string): boolean {
  let h = (host || '').trim().toLowerCase();
  if (!h) return true;
  h = h.replace(/^\[|\]$/g, '');                       
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '::1' || h === '::' || h === '0.0.0.0') return true;
  if (/^f[cd][0-9a-f]*:/.test(h)) return true;                     
  if (/^fe[89ab][0-9a-f]*:/.test(h)) return true;                             
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) h = mapped[1];
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10) return true;              
    if (a === 127) return true;            
    if (a === 0) return true;             
    if (a === 169 && b === 254) return true;                                               
    if (a === 172 && b >= 16 && b <= 31) return true;                 
    if (a === 192 && b === 168) return true;                  
    if (a === 100 && b >= 64 && b <= 127) return true;                       
    if (a >= 224) return true;                        
  }
  return false;
}

interface HttpResult {
  status: number;
  statusText: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
  truncated: boolean;
  timingMs: number;
  finalUrl: string;
}

                                                                               
                                                                              
                                                               
function passiveRequest(
  url: string,
  opts: { method?: 'GET' | 'HEAD'; timeoutMs: number; bodyCap: number; signal?: AbortSignal },
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      reject(new Error(`invalid url: ${url.slice(0, 120)}`));
      return;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      reject(new Error(`refused non-http(s) url: ${u.protocol}`));
      return;
    }
    const mod = u.protocol === 'https:' ? https : http;
    const started = Date.now();
    const req = mod.request(
      u,
      {
        method: opts.method || 'GET',
        headers: {
          'User-Agent': 'apex-recon/1.0 (passive discovery probe)',
          Accept: '*/*',
        },
        timeout: opts.timeoutMs,
        signal: opts.signal,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let len = 0;
        let truncated = false;
        res.on('data', (c: Buffer) => {
          if (len >= opts.bodyCap) {
            truncated = true;
            res.destroy();
            return;
          }
          const take = c.subarray(0, opts.bodyCap - len);
          chunks.push(take);
          len += take.length;
          if (take.length < c.length) truncated = true;
        });
        const finalize = () => {
          resolve({
            status: res.statusCode || 0,
            statusText: res.statusMessage || '',
            headers: res.headers,
            body: Buffer.concat(chunks),
            truncated,
            timingMs: Date.now() - started,
            finalUrl: url,
          });
        };
        res.on('end', finalize);
        res.on('close', finalize);
        res.on('error', (e) => reject(e));
      },
    );
    req.on('error', (e) => reject(e));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

                                                                                
function fetchText(
  url: string,
  opts: { timeoutMs: number; cap: number; signal?: AbortSignal; redirectsLeft?: number; accept?: string },
): Promise<{ status: number; statusText: string; headers: Record<string, string | string[] | undefined>; body: Buffer; truncated: boolean; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      reject(new Error(`invalid url: ${url.slice(0, 120)}`));
      return;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      reject(new Error(`refused non-http(s) url: ${u.protocol}`));
      return;
    }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      {
        method: 'GET',
        headers: { 'User-Agent': 'apex-recon/1.0', Accept: opts.accept || '*/*' },
        timeout: opts.timeoutMs,
        signal: opts.signal,
      },
      (res) => {
        const status = res.statusCode || 0;
        const loc = res.headers.location;
        if (status >= 300 && status < 400 && loc && (opts.redirectsLeft ?? 4) > 0) {
          res.resume();
          let next: string;
          try {
            next = new URL(String(loc), u).toString();
          } catch {
            reject(new Error(`bad redirect target: ${String(loc).slice(0, 120)}`));
            return;
          }
          resolve(fetchText(next, { ...opts, redirectsLeft: (opts.redirectsLeft ?? 4) - 1 }));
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
          resolve({
            status,
            statusText: res.statusMessage || '',
            headers: res.headers,
            body: Buffer.concat(chunks),
            truncated,
            finalUrl: u.toString(),
          });
        res.on('end', finalize);
        res.on('close', finalize);
        res.on('error', (e) => reject(e));
      },
    );
    req.on('error', (e) => reject(e));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

function headerStr(h: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = h[key];
  if (v == null) return undefined;
  return Array.isArray(v) ? v.join(', ') : String(v);
}

function extractTitle(body: Buffer, contentType: string | undefined): string | undefined {
  if (contentType && !/html/i.test(contentType)) return undefined;
                                                                                
  const text = body.toString('latin1', 0, Math.min(body.length, PROBE_BODY_CAP));
  const m = text.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i);
  if (!m) return undefined;
  return m[1].replace(/\s+/g, ' ').trim().slice(0, 200) || undefined;
}

                                                                              
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers: Promise<void>[] = [];
  const n = Math.max(1, Math.min(limit, items.length));
  for (let w = 0; w < n; w++) {
    workers.push(
      (async () => {
        for (;;) {
          const i = next++;
          if (i >= items.length) return;
          out[i] = await fn(items[i], i);
        }
      })(),
    );
  }
  await Promise.all(workers);
  return out;
}

                                                         
function hostOnly(s: string): string {
  let h = (s || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  h = h.replace(/:\d+$/, '');
  return h;
}

// ----------------------------------------------------------------------------
//                                                                           
// ----------------------------------------------------------------------------

export interface ReconInput {
  domain: string;
  max_subdomains?: number;
  probe?: boolean;
  nuclei?: boolean;
  finding_id?: string;
  allow_out_of_scope?: boolean;
  allow_private?: boolean;
}

interface LiveHost {
  host: string;
  url: string;
  status: number;
  server?: string;
  title?: string;
  scheme: string;
  redirect_to?: string;
  error?: string;
}

                                                                           
                                                                              
                                                                     
function parseCrtsh(body: Buffer, domain: string): string[] {
  const dom = domain.toLowerCase();
  const set = new Set<string>();
  let rows: unknown;
  try {
    rows = JSON.parse(body.toString('utf-8'));
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const nv = (row as Record<string, unknown>).name_value;
    const cn = (row as Record<string, unknown>).common_name;
    const candidates: string[] = [];
    if (typeof nv === 'string') candidates.push(...nv.split(/\n+/));
    if (typeof cn === 'string') candidates.push(cn);
    for (let name of candidates) {
      name = name.trim().toLowerCase().replace(/^\*\.+/, '').replace(/\.$/, '');
      if (!name) continue;
                                                                            
      if (name === dom || name.endsWith('.' + dom)) {
                                                           
        if (/^[a-z0-9._-]+$/.test(name)) set.add(name);
      }
    }
  }
  return Array.from(set).sort();
}

                                                                                
                                                                                   
                                                                         
async function runNuclei(
  liveUrls: string[],
  dir: string,
  log: RunLog,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const docker = await dockerAvailable();
  if (!docker.ok) {
    log.add(`nuclei: docker unavailable (${docker.error})`);
    return { ran: false, requires_image: 'projectdiscovery/nuclei', reason: `docker unavailable: ${docker.error}` };
  }
  const image = 'projectdiscovery/nuclei:latest';
                                                                                  
                                                                                 
  const present = await new Promise<boolean>((resolve) => {
    const p = spawn('docker', ['image', 'inspect', image], { windowsHide: true });
    let ok = true;
    p.on('error', () => resolve(false));
    p.on('close', (code) => resolve(ok && code === 0));
    p.stderr?.on('data', () => {
      ok = ok;                                                       
    });
  });
  if (!present) {
    log.add(`nuclei: image ${image} not present locally — returning requires_image note (not auto-pulling)`);
    return {
      ran: false,
      requires_image: image,
      hint: `docker pull ${image}`,
      reason: 'nuclei image absent locally; pull it explicitly to enable this pass',
    };
  }

                                                                               
                                                                                
  const targetList = liveUrls.join('\n') + '\n';
  const container = `apex-nuclei-${crypto.randomBytes(8).toString('hex')}`;
  const args = [
    'run', '--rm', '--name', container, '-i', '--network', 'bridge',
    '--memory=2048m', '--cpus=2', '--pids-limit=512',
    '--', image, '-silent', '-jsonl', '-duc', '-rate-limit', '50',
  ];
  log.section('nuclei');
  log.add(`docker ${args.join(' ')} (${liveUrls.length} targets on stdin)`);

  const result = await new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let done = false;
    const child = spawn('docker', args, { windowsHide: true });
    const stopContainer = () => {
      try { spawn('docker', ['rm', '-f', container], { windowsHide: true }).on('error', () => {}); } catch {}
    };
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout: out.slice(0, 200_000), stderr: err.slice(0, 40_000), timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stopContainer();
      try {
        child.kill('SIGKILL');
      } catch {
                    
      }
      finish(null);
    }, 300_000);
    const onAbort = () => {
      timedOut = true;
      stopContainer();
      try { child.kill('SIGKILL'); } catch {              }
      finish(null);
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    child.stdout?.on('data', (d) => { if (out.length < 400_000) out += String(d); });
    child.stderr?.on('data', (d) => { if (err.length < 80_000) err += String(d); });
    child.on('error', (e) => { err += `\n[spawn error] ${e.message}`; finish(null); });
    child.on('close', (code) => { if (timedOut) stopContainer(); finish(code); });
    try {
      child.stdin?.write(targetList);
      child.stdin?.end();
    } catch {
                  
    }
  });

  const findings: Array<Record<string, unknown>> = [];
  for (const line of result.stdout.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const j = JSON.parse(t) as Record<string, unknown>;
      const info = (j.info as Record<string, unknown>) || {};
      findings.push({
        template_id: j['template-id'] ?? j.templateID,
        name: info.name,
        severity: info.severity,
        matched_at: j['matched-at'] ?? j.matched,
        type: j.type,
      });
      if (findings.length >= 200) break;
    } catch {
                                                
    }
  }
  try {
    await fsp.writeFile(path.join(dir, 'nuclei.jsonl'), result.stdout.slice(0, 2_000_000), 'utf-8');
  } catch {
                     
  }
  log.add(`nuclei exit=${result.code}${result.timedOut ? ' (TIMED OUT)' : ''} findings=${findings.length}`);
  return {
    ran: true,
    exit_code: result.code,
    timed_out: result.timedOut,
    findings,
    findings_count: findings.length,
    jsonl: path.join(dir, 'nuclei.jsonl'),
  };
}

async function recon(input: ReconInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'recon');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `recon ${ctx.findingId || ''}`.trim());

  const domain = hostOnly(String(input.domain || ''));
  const maxSubdomains = Math.min(2000, Math.max(1, Number(input.max_subdomains) || 100));
  const probe = input.probe !== false;                
  const wantNuclei = input.nuclei === true;

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`REFUSED/ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, domain, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
    return fail(`invalid domain: ${String(input.domain || '').slice(0, 120)}`);
  }

                                                       
  const apexVerdict = isUrlInScope(ctx.workspaceDir, `https://${domain}`);
  log.add(`ROE(apex ${domain}): configured=${apexVerdict.configured} inScope=${apexVerdict.inScope} (${apexVerdict.reason})`);
  if (apexVerdict.configured && !apexVerdict.inScope && !input.allow_out_of_scope) {
    return fail(`refused by ROE scope: ${apexVerdict.reason}. Pass allow_out_of_scope:true only if the program authorizes ${domain}.`, { scope: apexVerdict });
  }

  const crtUrl = `https://crt.sh/?q=%25.${encodeURIComponent(domain)}&output=json`;

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(`would GET ${crtUrl} → parse cert name_value → unique subdomains (cap ${maxSubdomains})`);
    log.add(`probe=${probe} (≤${PROBE_CONCURRENCY} concurrent, hard cap ${HARD_REQUEST_CAP} requests), nuclei=${wantNuclei}`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        dryRun: true,
        domain,
        plan: {
          crtsh_url: crtUrl,
          max_subdomains: maxSubdomains,
          probe,
          probe_concurrency: PROBE_CONCURRENCY,
          hard_request_cap: HARD_REQUEST_CAP,
          nuclei: wantNuclei,
          roe: apexVerdict,
        },
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

                                               
  log.section('crt.sh enumeration');
  log.add(`GET ${crtUrl}`);
  let subdomains: string[] = [];
  let crtshError: string | undefined;
  try {
    const r = await fetchText(crtUrl, { timeoutMs: 30_000, cap: 16 * 1024 * 1024, signal: ctx.signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ' (response truncated!)' : ''} bytes=${r.body.length}`);
    if (r.status !== 200) {
      crtshError = `crt.sh returned ${r.status}${r.status === 429 || r.status === 503 ? ' (rate-limited — crt.sh throttles aggressively; retry later)' : ''}`;
      log.add(crtshError);
    } else {
      subdomains = parseCrtsh(r.body, domain);
      log.add(`parsed ${subdomains.length} unique subdomain(s)`);
    }
  } catch (e) {
    crtshError = `crt.sh fetch failed: ${e instanceof Error ? e.message : String(e)}`;
    log.add(crtshError);
  }

                                                   
  if (!subdomains.includes(domain)) subdomains.unshift(domain);

  const totalFound = subdomains.length;
  const subTruncated = totalFound > maxSubdomains;
  if (subTruncated) {
    subdomains = subdomains.slice(0, maxSubdomains);
    log.add(`truncated subdomain list to ${maxSubdomains} (found ${totalFound})`);
  }

                                                             
  const liveHosts: LiveHost[] = [];
  let requestsMade = 0;
  let probeStoppedAtCap = false;

  if (probe && subdomains.length > 0) {
    log.section('liveness probe');
                                                                              
                                                                                 
                                                                                
    const budget = Math.min(HARD_REQUEST_CAP, subdomains.length);
    if (subdomains.length > budget) {
      probeStoppedAtCap = true;
      log.add(`probe budget ${budget} < ${subdomains.length} subdomains — will stop at cap`);
    }
    const toProbe = subdomains.slice(0, budget);

    const results = await mapLimit(toProbe, PROBE_CONCURRENCY, async (host): Promise<LiveHost | null> => {
      if (ctx.signal?.aborted) return null;
                                                                                 
                                                      
      if (isPrivateHost(host) && !input.allow_private) {
        return { host, url: `https://${host}`, status: 0, scheme: 'https', error: 'private/loopback/metadata host blocked (allow_private to override)' };
      }
      const hv = isUrlInScope(ctx.workspaceDir, `https://${host}`);
      if (hv.configured && !hv.inScope && !input.allow_out_of_scope) {
        return { host, url: `https://${host}`, status: 0, scheme: 'https', error: `out-of-scope (${hv.reason})` };
      }
                                           
      for (const scheme of ['https', 'http'] as const) {
        const url = `${scheme}://${host}/`;
        try {
          {
            const budgetError = reserveScopeBudget(ctx, 1, `recon ${scheme} HEAD ${host}`);
            if (budgetError) return { host, url, status: 0, scheme, error: budgetError };
          }
          requestsMade++;
                                                                                    
          let res: HttpResult;
          try {
            res = await passiveRequest(url, { method: 'HEAD', timeoutMs: PROBE_TIMEOUT, bodyCap: PROBE_BODY_CAP, signal: ctx.signal });
            if (res.status === 405 || res.status === 501) {
              {
                const budgetError = reserveScopeBudget(ctx, 1, `recon ${scheme} GET ${host}`);
                if (budgetError) return { host, url, status: 0, scheme, error: budgetError };
              }
              requestsMade++;
              res = await passiveRequest(url, { method: 'GET', timeoutMs: PROBE_TIMEOUT, bodyCap: PROBE_BODY_CAP, signal: ctx.signal });
            }
          } catch {
                                                                                    
            {
              const budgetError = reserveScopeBudget(ctx, 1, `recon ${scheme} GET ${host}`);
              if (budgetError) return { host, url, status: 0, scheme, error: budgetError };
            }
            requestsMade++;
            res = await passiveRequest(url, { method: 'GET', timeoutMs: PROBE_TIMEOUT, bodyCap: PROBE_BODY_CAP, signal: ctx.signal });
          }
          const loc = res.headers.location;
          let redirectTo: string | undefined;
          if (res.status >= 300 && res.status < 400 && loc) {
            try {
              redirectTo = new URL(String(loc), url).toString();
            } catch {
              redirectTo = undefined;
            }
          }
          return {
            host,
            url,
            status: res.status,
            server: headerStr(res.headers, 'server'),
            title: extractTitle(res.body, headerStr(res.headers, 'content-type')),
            scheme,
            redirect_to: redirectTo,
          };
        } catch (e) {
                                                                                    
          if (scheme === 'http') {
            return { host, url, status: 0, scheme, error: e instanceof Error ? e.message : String(e) };
          }
        }
      }
      return { host, url: `https://${host}/`, status: 0, scheme: 'https', error: 'no response' };
    });

    for (const r of results) {
      if (!r) continue;
      liveHosts.push(r);
      log.add(`${r.url} -> ${r.status || 'ERR'}${r.server ? ` [${r.server}]` : ''}${r.title ? ` "${r.title}"` : ''}${r.redirect_to ? ` -> ${r.redirect_to}` : ''}${r.error ? ` (${r.error})` : ''}`);
    }
    if (requestsMade >= HARD_REQUEST_CAP) {
      probeStoppedAtCap = true;
      log.add(`HARD REQUEST CAP ${HARD_REQUEST_CAP} reached — stopped probing`);
    }
  }

                              
  let nuclei: Record<string, unknown> | undefined;
  if (wantNuclei) {
    const liveUrls = liveHosts.filter((h) => h.status >= 200 && h.status < 600 && !h.error).map((h) => h.url);
    if (liveUrls.length === 0) {
      nuclei = { ran: false, reason: 'no live hosts to scan' };
      log.add('nuclei: no live hosts to scan');
    } else {
      const budgetError = reserveScopeBudget(ctx, liveUrls.length, 'recon nuclei');
      if (budgetError) {
        nuclei = { ran: false, error: budgetError };
        log.add(`nuclei: ${budgetError}`);
      } else {
        try {
          nuclei = await runNuclei(liveUrls, dir, log, ctx.signal);
        } catch (e) {
          nuclei = { ran: false, error: e instanceof Error ? e.message : String(e) };
        }
      }
    }
  }

                                 
  const live = liveHosts.filter((h) => h.status >= 200 && h.status < 400);
  try {
    await fsp.writeFile(
      path.join(dir, 'recon.json'),
      JSON.stringify({ domain, subdomains, live_hosts: liveHosts, fetched_at: ts() }, null, 2),
      'utf-8',
    );
  } catch {
                     
  }
  log.add(`done: subdomains=${subdomains.length} live(2xx/3xx)=${live.length} requests_made=${requestsMade}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: !crtshError || subdomains.length > 1,
      domain,
      subdomains,
      subdomains_found: totalFound,
      live_hosts: liveHosts.map((h) => ({ host: h.host, url: h.url, status: h.status, server: h.server, title: h.title, scheme: h.scheme, redirect_to: h.redirect_to, error: h.error })),
      live_count: live.length,
      requests_made: requestsMade,
      truncated: subTruncated || probeStoppedAtCap,
      truncation_reason: subTruncated
        ? `subdomain list capped at ${maxSubdomains} of ${totalFound}`
        : probeStoppedAtCap
          ? `probe stopped at hard cap ${HARD_REQUEST_CAP} requests`
          : undefined,
      crtsh_error: crtshError,
      nuclei,
      roe: { configured: apexVerdict.configured, in_scope: apexVerdict.inScope, reason: apexVerdict.reason },
      note: 'subdomains are from Certificate Transparency (crt.sh) — passive; probe is one light HEAD/GET per host, no payloads. crt.sh rate-limits; a 429/503/empty result means retry later.',
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    },
    null,
    2,
  );
}

// ----------------------------------------------------------------------------
//                                                                         
// ----------------------------------------------------------------------------

export interface CloudAuditInput {
  targets?: string[];
  domain?: string;
  finding_id?: string;
  allow_out_of_scope?: boolean;
  allow_private?: boolean;
}

type BucketProvider = 's3' | 'gcs' | 'azure';
type BucketState = 'public' | 'private' | 'none' | 'error' | 'skipped';

interface BucketFinding {
  bucket: string;
  provider: BucketProvider;
  url: string;
  state: BucketState;
  status?: number;
  evidence?: string;
  heuristic?: boolean;
  error?: string;
}

                                                                 
interface CloudEndpoint {
  provider: BucketProvider;
  url: string;
  host: string;
}

function s3Endpoint(bucket: string): CloudEndpoint {
  return { provider: 's3', url: `https://${bucket}.s3.amazonaws.com/`, host: `${bucket}.s3.amazonaws.com` };
}
function gcsEndpoint(bucket: string): CloudEndpoint {
  return { provider: 'gcs', url: `https://storage.googleapis.com/${encodeURIComponent(bucket)}`, host: 'storage.googleapis.com' };
}
function azureEndpoint(bucket: string): CloudEndpoint {
  return { provider: 'azure', url: `https://${bucket}.blob.core.windows.net/${encodeURIComponent(bucket)}?restype=container&comp=list`, host: `${bucket}.blob.core.windows.net` };
}

                                                                               
                                                                         
function classifyBucket(provider: BucketProvider, status: number, body: Buffer): { state: BucketState; evidence: string } {
  const text = body.toString('latin1', 0, Math.min(body.length, 4096));
  if (provider === 's3' || provider === 'azure') {
    if (status === 200 && /<ListBucketResult|<EnumerationResults/i.test(text)) {
      return { state: 'public', evidence: `${status} + listing XML present (publicly listable)` };
    }
    if (status === 200) return { state: 'public', evidence: `${status} (readable; no listing XML — object access or website endpoint)` };
    if (status === 403) return { state: 'private', evidence: '403 AccessDenied (bucket/container exists, not public)' };
    if (status === 404) return { state: 'none', evidence: '404 (no such bucket/container)' };
    if (status === 400) return { state: 'private', evidence: '400 (exists; bad request form) — treat as exists-private' };
    return { state: 'error', evidence: `unexpected status ${status}` };
  }
                                         
  if (status === 200 && /<ListBucketResult/i.test(text)) return { state: 'public', evidence: '200 + ListBucketResult (publicly listable)' };
  if (status === 200) return { state: 'public', evidence: '200 (readable)' };
  if (status === 401 || status === 403) return { state: 'private', evidence: `${status} (bucket exists, not public)` };
  if (status === 404) return { state: 'none', evidence: '404 (no such bucket)' };
  return { state: 'error', evidence: `unexpected status ${status}` };
}

                                                                             
                                                              
function bucketCandidatesFromDomain(domain: string): string[] {
  const d = hostOnly(domain);
  const parts = d.split('.');
  const base = parts.length >= 2 ? parts[parts.length - 2] : d;                                   
  const dashed = d.replace(/\./g, '-');               
  const set = new Set<string>([
    d,                                         
    dashed,               
    base,           
    `${base}-assets`,
    `${base}-static`,
    `${base}-media`,
    `${base}-backup`,
    `${base}-backups`,
    `${base}-dev`,
    `${base}-prod`,
    `${base}-uploads`,
    `${base}-public`,
    `${base}-data`,
    `assets-${base}`,
    `static-${base}`,
  ]);
                                                                             
  return Array.from(set).filter((b) => /^[a-z0-9.-]{3,63}$/.test(b));
}

                                                                              
function endpointsForTarget(target: string): CloudEndpoint[] {
  const t = target.trim();
  if (!t) return [];
                                                                            
  let host = '';
  let urlPath = '';
  try {
    if (/^[a-z]+:\/\//i.test(t)) {
      const u = new URL(t);
      host = u.hostname.toLowerCase();
      urlPath = u.pathname.replace(/^\/+/, '');
    }
  } catch {
                                                          
  }
  if (host) {
    let m = host.match(/^(.+)\.s3[.-][a-z0-9-]*\.?amazonaws\.com$/);
    if (m) return [s3Endpoint(m[1])];
    if (host === 's3.amazonaws.com' && urlPath) return [s3Endpoint(urlPath.split('/')[0])];
    m = host.match(/^(.+)\.blob\.core\.windows\.net$/);
    if (m) return [azureEndpoint(m[1])];
    if (host === 'storage.googleapis.com' && urlPath) return [gcsEndpoint(urlPath.split('/')[0])];
                                                                          
    return [];
  }
                                                    
  const name = t.toLowerCase();
  if (!/^[a-z0-9.-]{3,63}$/.test(name)) return [];
  return [s3Endpoint(name), gcsEndpoint(name), azureEndpoint(name)];
}

async function cloudAudit(input: CloudAuditInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'cloud-audit');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `cloud_audit ${ctx.findingId || ''}`.trim());

  const rawTargets = Array.isArray(input.targets) ? input.targets.map((t) => String(t)).filter(Boolean) : [];
  const domain = input.domain ? hostOnly(String(input.domain)) : '';

  const METADATA_NOTE =
    'Metadata-service exposure (e.g. 169.254.169.254 / metadata.google.internal) is NOT probed here: that endpoint only matters when reached THROUGH a target-side SSRF. Probing it from this host would hit THIS machine, not the target. To test it, route a request via a confirmed SSRF sink using reachability_probe/http_request against the vulnerable target parameter.';

                                       
  const endpoints: Array<CloudEndpoint & { bucket: string; heuristic: boolean }> = [];
  const seen = new Set<string>();
  const pushEp = (ep: CloudEndpoint, bucket: string, heuristic: boolean) => {
    const key = ep.url;
    if (seen.has(key)) return;
    seen.add(key);
    endpoints.push({ ...ep, bucket, heuristic });
  };

  for (const t of rawTargets) {
    const eps = endpointsForTarget(t);
    if (eps.length === 0) {
      log.add(`skip target "${t.slice(0, 80)}": not a bucket name or recognizable cloud-storage URL`);
      continue;
    }
                                                                   
    const bare = /^[a-z]+:\/\//i.test(t) ? t : t.toLowerCase();
    for (const ep of eps) pushEp(ep, bare, false);
  }
  let heuristicCandidates: string[] = [];
  if (domain) {
    heuristicCandidates = bucketCandidatesFromDomain(domain);
    for (const b of heuristicCandidates) {
      pushEp(s3Endpoint(b), b, true);
      pushEp(gcsEndpoint(b), b, true);
      pushEp(azureEndpoint(b), b, true);
    }
  }

                                                                                 
  const CLOUD_CAP = 90;
  const capped = endpoints.length > CLOUD_CAP;
  const work = endpoints.slice(0, CLOUD_CAP);

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`REFUSED/ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, note: METADATA_NOTE, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  if (rawTargets.length === 0 && !domain) {
    return fail('provide `targets` (bucket names or cloud-storage URLs) and/or a `domain` to derive heuristic candidates');
  }

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    for (const ep of work) log.add(`would GET ${ep.url} [${ep.provider}${ep.heuristic ? ', heuristic' : ''}]`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        dryRun: true,
        plan: { endpoints: work.map((e) => ({ provider: e.provider, url: e.url, bucket: e.bucket, heuristic: e.heuristic })), capped, hard_cap: CLOUD_CAP },
        heuristic_candidates: heuristicCandidates,
        note: METADATA_NOTE,
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

  log.section('cloud probes');
  let requestsMade = 0;
  const findings = await mapLimit(work, PROBE_CONCURRENCY, async (ep): Promise<BucketFinding> => {
    const base: BucketFinding = { bucket: ep.bucket, provider: ep.provider, url: ep.url, state: 'error', heuristic: ep.heuristic || undefined };
    if (ctx.signal?.aborted) return { ...base, state: 'skipped', error: 'aborted' };
                                                                           
    if (isPrivateHost(ep.host) && !input.allow_private) {
      return { ...base, state: 'skipped', error: 'private/loopback/metadata host blocked (allow_private to override)' };
    }
                                                                               
                                                                               
                                                                                 
               
    const v = isUrlInScope(ctx.workspaceDir, ep.url);
    if (v.configured && !v.inScope && !input.allow_out_of_scope) {
      return { ...base, state: 'skipped', error: `out-of-scope (${v.reason}); pass allow_out_of_scope if authorized` };
    }
    try {
      {
        const budgetError = reserveScopeBudget(ctx, 1, `cloud_audit ${ep.bucket}`);
        if (budgetError) return { ...base, state: 'skipped', error: budgetError };
      }
      requestsMade++;
      const r = await passiveRequest(ep.url, { method: 'GET', timeoutMs: PROBE_TIMEOUT, bodyCap: CLOUD_BODY_CAP, signal: ctx.signal });
      const cls = classifyBucket(ep.provider, r.status, r.body);
      log.add(`GET ${ep.url} -> ${r.status} => ${cls.state} (${cls.evidence})`);
      return { ...base, state: cls.state, status: r.status, evidence: cls.evidence };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log.add(`GET ${ep.url} -> ERROR ${msg}`);
      return { ...base, state: 'error', error: msg };
    }
  });

  const publicFindings = findings.filter((f) => f.state === 'public');
  const existing = findings.filter((f) => f.state === 'public' || f.state === 'private');
  try {
    await fsp.writeFile(path.join(dir, 'cloud-audit.json'), JSON.stringify({ findings, fetched_at: ts() }, null, 2), 'utf-8');
  } catch {
                     
  }
  log.add(`done: ${findings.length} probes, ${existing.length} existing, ${publicFindings.length} PUBLIC, requests_made=${requestsMade}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      findings,
      public_count: publicFindings.length,
      existing_count: existing.length,
      requests_made: requestsMade,
      truncated: capped,
      truncation_reason: capped ? `endpoint list capped at ${CLOUD_CAP}` : undefined,
      heuristic_candidates: domain ? heuristicCandidates : undefined,
      note:
        (domain ? 'Domain-derived bucket names are HEURISTIC GUESSES (high false-negative; absence is not proof). ' : '') +
        METADATA_NOTE,
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    },
    null,
    2,
  );
}

// ----------------------------------------------------------------------------
//                                                                  
// ----------------------------------------------------------------------------

export interface FindingObject {
  title?: string;
  severity?: string;
  target?: string;
  hypothesis?: string;
  cvss_vector?: string;
  summary?: string;
  steps?: string[] | string;
  evidence?: Array<string | { file?: string; note?: string; sha256?: string; kind?: string }> | string;
  request_response?: string;
  impact?: string;
  suggested_fix?: string;
}

export interface ReportBuildInput {
  finding_id?: string;
  finding?: FindingObject;
  platform?: 'hackerone' | 'bugcrowd' | 'huntr' | 'generic';
}

interface CvssResult {
  base_score: number | null;
  severity: string | null;
  vector: string | null;
  metrics?: Record<string, string>;
  error?: string;
}

                                                                                 
                                                                              
function cvss31Base(vectorRaw: string | undefined): CvssResult {
  if (!vectorRaw || !String(vectorRaw).trim()) return { base_score: null, severity: null, vector: null };
  const vector = String(vectorRaw).trim();
  const metrics: Record<string, string> = {};
                                           
  const body = vector.replace(/^CVSS:3\.[01]\//i, '');
  for (const part of body.split('/')) {
    const [k, v] = part.split(':');
    if (k && v) metrics[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }

                                          
  const AV: Record<string, number> = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
  const AC: Record<string, number> = { L: 0.77, H: 0.44 };
                                                
  const PR_U: Record<string, number> = { N: 0.85, L: 0.62, H: 0.27 };
  const PR_C: Record<string, number> = { N: 0.85, L: 0.68, H: 0.5 };
  const UI: Record<string, number> = { N: 0.85, R: 0.62 };
  const CIA: Record<string, number> = { H: 0.56, L: 0.22, N: 0.0 };

  const need = ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A'];
  const missing = need.filter((k) => !(k in metrics));
  if (missing.length) {
    return { base_score: null, severity: null, vector, metrics, error: `incomplete CVSS vector — missing: ${missing.join(', ')}` };
  }
  const scopeChanged = metrics.S === 'C';
  const avV = AV[metrics.AV];
  const acV = AC[metrics.AC];
  const prV = (scopeChanged ? PR_C : PR_U)[metrics.PR];
  const uiV = UI[metrics.UI];
  const cV = CIA[metrics.C];
  const iV = CIA[metrics.I];
  const aV = CIA[metrics.A];
  if ([avV, acV, prV, uiV, cV, iV, aV].some((x) => x === undefined)) {
    return { base_score: null, severity: null, vector, metrics, error: 'invalid metric value in CVSS vector' };
  }

                                
  const iss = 1 - (1 - cV) * (1 - iV) * (1 - aV);
           
  const impact = scopeChanged
    ? 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15)
    : 6.42 * iss;
                                              
  const exploitability = 8.22 * avV * acV * prV * uiV;

  let base: number;
  if (impact <= 0) {
    base = 0;
  } else if (scopeChanged) {
    base = roundUp1(Math.min(1.08 * (impact + exploitability), 10));
  } else {
    base = roundUp1(Math.min(impact + exploitability, 10));
  }

  return { base_score: base, severity: severityBand(base), vector, metrics };
}

                                                                              
                                                   
function roundUp1(x: number): number {
  const intInput = Math.round(x * 100000);
  if (intInput % 10000 === 0) return intInput / 100000;
  return (Math.floor(intInput / 10000) + 1) / 10;
}

function severityBand(score: number): string {
  if (score <= 0) return 'None';
  if (score < 4.0) return 'Low';
  if (score < 7.0) return 'Medium';
  if (score < 9.0) return 'High';
  return 'Critical';
}

function asLines(v: string[] | string | undefined): string[] {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((s) => String(s)).filter((s) => s.trim().length > 0);
  return String(v)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function evidenceLines(ev: FindingObject['evidence']): string[] {
  if (!ev) return [];
  const arr = Array.isArray(ev) ? ev : [ev];
  const out: string[] = [];
  for (const e of arr) {
    if (typeof e === 'string') {
      if (e.trim()) out.push(e.trim());
    } else if (e && typeof e === 'object') {
      const parts: string[] = [];
      if (e.kind) parts.push(`[${e.kind}]`);
      if (e.file) parts.push(e.file);
      if (e.sha256) parts.push(`sha256:${String(e.sha256).slice(0, 16)}…`);
      if (e.note) parts.push(`— ${e.note}`);
      if (parts.length) out.push(parts.join(' '));
    }
  }
  return out;
}

function mdEscape(s: string): string {
                                                                                 
  return String(s).replace(/```/g, '``​`');
}

function buildMarkdown(
  platform: NonNullable<ReportBuildInput['platform']>,
  f: FindingObject,
  cvss: CvssResult,
): string {
  const title = f.title?.trim() || 'Untitled finding';
  const sevLabel = cvss.severity || (f.severity ? String(f.severity) : 'Unrated');
  const cvssLine = cvss.base_score != null ? `**CVSS v3.1:** ${cvss.base_score} (${cvss.severity}) \`${cvss.vector}\`` : f.cvss_vector ? `**CVSS vector (unscored):** \`${f.cvss_vector}\`${cvss.error ? ` — ${cvss.error}` : ''}` : '_No CVSS vector provided._';
  const target = f.target?.trim() || '_(target not specified)_';
  const summary = (f.summary || f.hypothesis || '').trim();
  const steps = asLines(f.steps);
  const evidence = evidenceLines(f.evidence);
  const impact = (f.impact || '').trim();
  const fix = (f.suggested_fix || '').trim();

  const L: string[] = [];
  L.push(`# ${mdEscape(title)}`);
  L.push('');

                               
  if (platform === 'hackerone') {
    L.push('> Submission template: HackerOne. Fill program-specific fields (asset, weakness/CWE) in the platform UI.');
  } else if (platform === 'bugcrowd') {
    L.push('> Submission template: Bugcrowd VRT. Map the "Suggested fix" to the relevant VRT category in the platform UI.');
  } else if (platform === 'huntr') {
    L.push('> Submission template: huntr (open-source). Reference the affected package + version and the vulnerable file/function.');
  }
  L.push('');
  L.push('## Summary');
  L.push(summary ? mdEscape(summary) : '_No summary provided._');
  L.push('');
  L.push('## Severity');
  L.push(`**Rating:** ${sevLabel}`);
  L.push('');
  L.push(cvssLine);
  if (cvss.metrics && Object.keys(cvss.metrics).length) {
    L.push('');
    L.push(`Metrics: ${Object.entries(cvss.metrics).map(([k, v]) => `${k}:${v}`).join(' / ')}`);
  }
  L.push('');
  L.push('## Target');
  L.push(mdEscape(target));
  L.push('');
  L.push('## Steps to Reproduce');
  if (steps.length) {
    steps.forEach((s, i) => L.push(`${i + 1}. ${mdEscape(s)}`));
  } else {
    L.push('_No reproduction steps provided._');
  }
  if (f.request_response && String(f.request_response).trim()) {
    L.push('');
    L.push('### Request / Response');
    L.push('```http');
    L.push(mdEscape(String(f.request_response)).slice(0, 8000));
    L.push('```');
  }
  L.push('');
  L.push('## Impact');
  L.push(impact ? mdEscape(impact) : '_Describe the concrete security impact (what an attacker gains)._');
  L.push('');
  L.push('## Evidence');
  if (evidence.length) {
    for (const e of evidence) L.push(`- ${mdEscape(e)}`);
  } else {
    L.push('_Attach proof artifacts (screenshots, logs, captured request/response, hashes)._');
  }
  L.push('');
  L.push('## Suggested Fix');
  L.push(fix ? mdEscape(fix) : '_Recommend a concrete remediation (validation, access control, patch/version)._');
  L.push('');
  L.push(`---`);
  L.push(`_Generated by Apex report_build (platform: ${platform}) at ${ts()}._`);
  L.push('');
  return L.join('\n');
}

async function reportBuild(input: ReportBuildInput, ctx: BountyCtx): Promise<string> {
  const platform = (['hackerone', 'bugcrowd', 'huntr', 'generic'].includes(String(input.platform)) ? input.platform : 'generic') as NonNullable<ReportBuildInput['platform']>;

                                                                               
                                                       
  let merged: FindingObject = {};
  let manifestRead: string | undefined;
  const findingId = ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined);

                                                                                
                                                               
  const fd = resolveFindingDir({ ...ctx, findingId }, 'report');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `report_build ${findingId || ''}`.trim());

  if (findingId) {
    try {
      const raw = await fsp.readFile(path.join(dir, 'manifest.json'), 'utf-8');
      const m = JSON.parse(raw) as Record<string, unknown>;
      merged = {
        title: typeof m.title === 'string' ? m.title : undefined,
        severity: typeof m.severity === 'string' ? m.severity : undefined,
        target: typeof m.target === 'string' ? m.target : undefined,
        hypothesis: typeof m.hypothesis === 'string' ? m.hypothesis : undefined,
        summary: typeof m.summary === 'string' ? (m.summary as string) : undefined,
      };
                                                            
      if (Array.isArray(m.evidence)) {
        merged.evidence = (m.evidence as Array<Record<string, unknown>>).map((e) => ({
          kind: typeof e.kind === 'string' ? e.kind : undefined,
          file: typeof e.file === 'string' ? e.file : undefined,
          sha256: typeof e.sha256 === 'string' ? e.sha256 : undefined,
          note: typeof e.note === 'string' ? e.note : undefined,
        }));
      }
      manifestRead = path.join(dir, 'manifest.json');
      log.add(`loaded manifest ${manifestRead}`);
    } catch (e) {
      log.add(`no manifest loaded (${e instanceof Error ? e.message : String(e)})`);
    }
  }

                                                                   
  if (input.finding && typeof input.finding === 'object') {
    const f = input.finding;
    const overlay: FindingObject = {
      title: f.title ?? merged.title,
      severity: f.severity ?? merged.severity,
      target: f.target ?? merged.target,
      hypothesis: f.hypothesis ?? merged.hypothesis,
      cvss_vector: f.cvss_vector ?? merged.cvss_vector,
      summary: f.summary ?? merged.summary,
      steps: f.steps ?? merged.steps,
      evidence: f.evidence ?? merged.evidence,
      request_response: f.request_response ?? merged.request_response,
      impact: f.impact ?? merged.impact,
      suggested_fix: f.suggested_fix ?? merged.suggested_fix,
    };
    merged = overlay;
  }

  if (!merged.title && !merged.summary && !merged.hypothesis && !findingId) {
    log.add('REFUSED: nothing to report');
    await log.flush();
    return JSON.stringify({ ok: false, error: 'provide a `finding` object or a `finding_id` whose manifest exists' }, null, 2);
  }

  const cvss = cvss31Base(merged.cvss_vector);
  log.add(`platform=${platform} cvss_vector=${merged.cvss_vector || '(none)'} score=${cvss.base_score ?? 'null'} severity=${cvss.severity ?? 'null'}${cvss.error ? ` error=${cvss.error}` : ''}`);

  const markdown = buildMarkdown(platform, merged, cvss);
  const reportPath = path.join(dir, `report-${platform}.md`);
  let written = true;
  try {
    await fsp.writeFile(reportPath, markdown, 'utf-8');
    log.add(`wrote ${reportPath} (${markdown.length} bytes)`);
  } catch (e) {
    written = false;
    log.add(`report write failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      platform,
      cvss_score: cvss.base_score,
      severity: cvss.severity,
      cvss_vector: cvss.vector,
      cvss_metrics: cvss.metrics,
      cvss_error: cvss.error,
      manifest_loaded: manifestRead,
      report_path: written ? reportPath : undefined,
      report_written: written,
      markdown,
      runLogPath: path.join(dir, RUNLOG),
    },
    null,
    2,
  );
}

// ----------------------------------------------------------------------------
//                                                                              
// ----------------------------------------------------------------------------

export interface RaceInput {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  count?: number;
  finding_id?: string;
  allow_out_of_scope?: boolean;
  allow_private?: boolean;
}

interface RaceResponse {
  index: number;
  status: number;
  timing_ms: number;
  length: number;
  error?: string;
}

                                                                              
                                                                                 
                                                                                  
                                                           
interface RaceParticipant {
  index: number;
  release: () => void;
  done: Promise<RaceResponse>;
  abort: () => void;
}

function startRaceParticipant(
  index: number,
  url: URL,
  method: string,
  headers: Record<string, string>,
  bodyBuf: Buffer | null,
  timeoutMs: number,
): RaceParticipant {
  const mod = url.protocol === 'https:' ? https : http;
  const started = Date.now();
  let releaseFn: () => void = () => {};
  let req: http.ClientRequest;

  const done = new Promise<RaceResponse>((resolve) => {
    let settled = false;
    const settle = (r: RaceResponse) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };

    const hdrs: Record<string, string> = {
      'User-Agent': 'apex-recon/1.0 (race-sync)',
      Accept: '*/*',
      ...headers,
    };
    if (bodyBuf) {
                                                                         
      hdrs['Content-Length'] = String(bodyBuf.length);
      if (!Object.keys(hdrs).some((h) => h.toLowerCase() === 'content-type')) {
        hdrs['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }

    req = mod.request(
      url,
      { method, headers: hdrs, timeout: timeoutMs },
      (res) => {
        let len = 0;
        res.on('data', (c: Buffer) => {
          len += c.length;
          if (len > 2 * 1024 * 1024) res.destroy();                 
        });
        const fin = () => settle({ index, status: res.statusCode || 0, timing_ms: Date.now() - started, length: len });
        res.on('end', fin);
        res.on('close', fin);
        res.on('error', () => settle({ index, status: res.statusCode || 0, timing_ms: Date.now() - started, length: len }));
      },
    );
    req.on('error', (e) => settle({ index, status: 0, timing_ms: Date.now() - started, length: 0, error: e instanceof Error ? e.message : String(e) }));
    req.on('timeout', () => { try { req.destroy(new Error('timeout')); } catch {              } settle({ index, status: 0, timing_ms: Date.now() - started, length: 0, error: 'timeout' }); });

    if (bodyBuf && bodyBuf.length > 0) {
                                                                                 
      const head = bodyBuf.subarray(0, bodyBuf.length - 1);
      const tail = bodyBuf.subarray(bodyBuf.length - 1);
      if (head.length > 0) req.write(head);
      releaseFn = () => {
        try {
          req.end(tail);
        } catch {
                                       
        }
      };
    } else {
                                                                                
      try {
                                                                            
        req.flushHeaders();
      } catch {
                    
      }
      releaseFn = () => {
        try {
          req.end();
        } catch {
                      
        }
      };
    }
  });

  return {
    index,
    release: () => releaseFn(),
    done,
    abort: () => { try { req?.destroy(); } catch {              } },
  };
}

async function race(input: RaceInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'race');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `race ${ctx.findingId || ''}`.trim());

  const url = String(input.url || '').trim();
  const method = String(input.method || 'POST').trim().toUpperCase();
  const count = Math.min(50, Math.max(2, Number(input.count) || 20));
  const headers = input.headers && typeof input.headers === 'object' ? Object.fromEntries(Object.entries(input.headers).map(([k, v]) => [String(k), String(v)])) : {};
  const hasBody = input.body != null && String(input.body).length > 0;
  const bodyBuf = hasBody ? Buffer.from(String(input.body), 'utf-8') : null;
  const timeoutMs = 20_000;

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`REFUSED/ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, url, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail(`invalid url: ${url.slice(0, 120)}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fail(`refused: only http(s) urls (got ${parsed.protocol})`);
  }

                             
  const verdict = isUrlInScope(ctx.workspaceDir, url);
  log.add(`ROE: configured=${verdict.configured} inScope=${verdict.inScope} (${verdict.reason})`);
  if (verdict.configured && !verdict.inScope && !input.allow_out_of_scope) {
    return fail(`refused by ROE scope: ${verdict.reason}. Pass allow_out_of_scope:true only if the program authorizes it.`, { scope: verdict });
  }
                               
  if (isPrivateHost(parsed.hostname) && !input.allow_private) {
    return fail(`refused: ${parsed.hostname} is a private/loopback/metadata host. Pass allow_private:true to target an internal host on purpose.`);
  }

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(`would open ${count} ${method} request(s) to ${url}, withhold the final byte, then release simultaneously (last-byte sync).`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        dryRun: true,
        url,
        plan: { method, count, has_body: hasBody, body_bytes: bodyBuf?.length || 0, technique: 'last-byte synchronization (single-packet style)', roe: verdict },
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

  {
    const budgetError = reserveScopeBudget(ctx, count, 'race burst');
    if (budgetError) return fail(budgetError);
  }

  log.section('race');
  log.add(`open ${count} ${method} ${url} (body=${bodyBuf ? bodyBuf.length + 'B' : 'none'})`);

                                                                  
  const participants: RaceParticipant[] = [];
  for (let i = 0; i < count; i++) {
    participants.push(startRaceParticipant(i, parsed, method, headers, bodyBuf, timeoutMs));
  }

                                                                             
                                                                                
                                                
  await new Promise((r) => setTimeout(r, 250));

                                                                       
  const releaseAt = Date.now();
  for (const p of participants) p.release();
  log.add(`released final byte for ${participants.length} request(s) at +${releaseAt}`);

                                              
  const responses = await Promise.all(
    participants.map((p) =>
      Promise.race<RaceResponse>([
        p.done,
        new Promise<RaceResponse>((resolve) => setTimeout(() => { p.abort(); resolve({ index: p.index, status: 0, timing_ms: timeoutMs, length: 0, error: 'collection_timeout' }); }, timeoutMs + 5000)),
      ]),
    ),
  );
  responses.sort((a, b) => a.index - b.index);

  const statusCounts: Record<string, number> = {};
  for (const r of responses) {
    const key = r.error ? `err:${r.error}` : String(r.status);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
    log.add(`#${r.index} -> ${r.error ? `ERR ${r.error}` : r.status} (${r.timing_ms}ms, ${r.length}B)`);
  }
  const distinct = Object.keys(statusCounts);
  const ok2xx = responses.filter((r) => r.status >= 200 && r.status < 300).length;

  try {
    await fsp.writeFile(path.join(dir, 'race.json'), JSON.stringify({ url, method, count, responses, status_counts: statusCounts, fetched_at: ts() }, null, 2), 'utf-8');
  } catch {
                     
  }
  log.add(`done: distinct_statuses=${distinct.join(',')} 2xx=${ok2xx}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      url,
      method,
      count,
      responses: responses.map((r) => ({ status: r.status, timing_ms: r.timing_ms, length: r.length, error: r.error })),
      status_counts: statusCounts,
      distinct_statuses: distinct,
      successes_2xx: ok2xx,
      race_signal:
        ok2xx >= 2
          ? `${ok2xx} requests returned 2xx — if the operation is supposed to succeed only once, this is a RACE WIN (TOCTOU/limit-overrun).`
          : distinct.length > 1
            ? 'Mixed status codes across simultaneous requests — possible race window; inspect which succeeded.'
            : 'Uniform responses — no obvious race signal (server may serialize, or the endpoint is idempotent).',
      note: 'Last-byte synchronization (single-packet style): all-but-final-byte sent up front, final byte released together. Real single-packet (HTTP/2 single frame) needs a raw client; this is the HTTP/1.1 last-byte approximation. Treat all responses as untrusted data.',
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    },
    null,
    2,
  );
}

// ----------------------------------------------------------------------------
//                                                                     
// ----------------------------------------------------------------------------

export interface ScopeLintInput {
  program?: string;
  platform?: 'hackerone' | 'bugcrowd' | 'intigriti' | 'yeswehack';
  scope_text?: string;
  finding_id?: string;
}

const SCOPE_HARD_CAP = 500;                                                
const SCOPE_DATASET_CAP = 24 * 1024 * 1024;                                    

                                                                                  
                                                                                
function scopeTokenFromLine(raw: string): { value: string; web: boolean } | null {
  let s = raw.trim();
  if (!s) return null;
                                                                                
                                                                               
                                                                           
  s = s.replace(/^(?:[-+>|\s]+|\*(?=\s))+/, '').replace(/[|,;].*$/, '').trim();
                                                                               
  const m = s.match(/((?:https?:\/\/)?(?:\*\.)?[a-z0-9._-]+\.[a-z]{2,}(?::\d+)?(?:\/[^\s]*)?)/i);
  if (!m) return null;
  let tok = m[1].trim().replace(/[).,'"]+$/, '');
                                                                          
  let host = tok;
  try {
    if (/^https?:\/\//i.test(tok)) host = new URL(tok).host;
  } catch {
                        
  }
  host = host.replace(/\/.*$/, '').replace(/:\d+$/, '').toLowerCase();
  const wildcard = host.startsWith('*.');
  const bare = wildcard ? host.slice(2) : host;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(bare)) return null;
                                                                                
  return { value: host, web: true };
}

                                                                                
                                                                                  
                                           
function parseScopeText(text: string): { in_scope: string[]; out_scope: string[] } {
  const inSet = new Set<string>();
  const outSet = new Set<string>();
  let bucket: 'in' | 'out' = 'in';
  for (const line of String(text).split(/\r?\n/)) {
    const lower = line.toLowerCase();
                                              
    if (/\b(out[\s_-]?of[\s_-]?scope|not in scope|excluded|exclusions|out of bounds)\b/.test(lower) && !/((?:\*\.)?[a-z0-9._-]+\.[a-z]{2,})/i.test(line.replace(/out[\s_-]?of[\s_-]?scope/ig, ''))) {
      bucket = 'out';
      continue;
    }
    if (/\b(in[\s_-]?scope|in-scope|scope:|targets?:)\b/.test(lower) && !/((?:\*\.)?[a-z0-9._-]+\.[a-z]{2,})/i.test(line)) {
      bucket = 'in';
      continue;
    }
    const tok = scopeTokenFromLine(line);
    if (!tok) continue;
    (bucket === 'in' ? inSet : outSet).add(tok.value);
  }
  return { in_scope: Array.from(inSet).slice(0, SCOPE_HARD_CAP), out_scope: Array.from(outSet).slice(0, SCOPE_HARD_CAP) };
}

                                                                                  
function assetIdentifier(entry: unknown): { value: string; type: string } | null {
  if (typeof entry === 'string') return { value: entry, type: '' };
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as Record<string, unknown>;
                                                                                      
                                                    
  const value =
    (typeof e.asset_identifier === 'string' && e.asset_identifier) ||
    (typeof e.target === 'string' && e.target) ||
    (typeof e.endpoint === 'string' && e.endpoint) ||
    (typeof e.scope === 'string' && e.scope) ||
    (typeof e.url === 'string' && e.url) ||
    (typeof e.name === 'string' && e.name) ||
    '';
  const type = String(
    (typeof e.asset_type === 'string' && e.asset_type) ||
      (typeof e.type === 'string' && e.type) ||
      (typeof e.scope_type === 'string' && e.scope_type) ||
      '',
  );
  if (!value) return null;
  return { value: String(value), type };
}

                                                                               
                                                                                    
function isWebAsset(value: string, type: string): boolean {
  const t = type.toLowerCase();
  if (t) {
                                                 
    if (/(url|wildcard|domain|web|api|cidr|ip[\s_-]?address)/.test(t)) return true;
                                                
    if (/(android|ios|apple|google[\s_-]?play|source[\s_-]?code|executable|binary|hardware|smart[\s_-]?contract|other)/.test(t)) return false;
  }
                                                                           
  const v = value.trim().toLowerCase();
  if (/^https?:\/\//.test(v)) return true;
  if (/^(\*\.)?[a-z0-9.-]+\.[a-z]{2,}/.test(v)) return true;
  return false;
}

                                                                               
function normalizeAsset(value: string): string | null {
  let v = value.trim();
  if (!v) return null;
                                                                        
  const wildcard = v.startsWith('*.');
  try {
    if (/^https?:\/\//i.test(v)) v = new URL(v).host;
  } catch {
                     
  }
  v = v.replace(/^\*\.[\s]*/, '*.');               
                                                                                    
  let host = v.replace(/\/.*$/, '').replace(/:\d+$/, '').toLowerCase();
  if (wildcard && !host.startsWith('*.')) host = '*.' + host.replace(/^\*\.?/, '');
  const bare = host.startsWith('*.') ? host.slice(2) : host;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(bare)) return null;
  return host;
}

                                                                                 
                                                                       
function findProgram(rows: unknown[], program: string): { rec: Record<string, unknown>; matchedOn: string } | null {
  const q = program.trim().toLowerCase();
  const fields = ['handle', 'company_handle', 'code', 'slug', 'name', 'url'];
  let contains: { rec: Record<string, unknown>; matchedOn: string } | null = null;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    for (const f of fields) {
      const val = r[f];
      if (typeof val !== 'string') continue;
      const lv = val.toLowerCase();
      if (lv === q) return { rec: r, matchedOn: f };
                                                                      
      if (!contains && (lv.includes(q) || q.includes(lv)) && lv.length > 2) contains = { rec: r, matchedOn: `${f}~` };
    }
  }
  return contains;
}

                                                                                  
function extractScopeFromProgram(rec: Record<string, unknown>): { in_scope: string[]; out_scope: string[]; raw_in: number; raw_out: number } {
  const inSet = new Set<string>();
  const outSet = new Set<string>();
  let rawIn = 0;
  let rawOut = 0;

  const collect = (arr: unknown, into: Set<string>, webOnly: boolean): number => {
    if (!Array.isArray(arr)) return 0;
    let n = 0;
    for (const item of arr) {
      const a = assetIdentifier(item);
      if (!a) continue;
      n++;
      if (webOnly && !isWebAsset(a.value, a.type)) continue;
      const norm = normalizeAsset(a.value);
      if (norm) into.add(norm);
    }
    return n;
  };

  const targets = rec.targets;
  if (targets && typeof targets === 'object') {
    const t = targets as Record<string, unknown>;
    rawIn += collect(t.in_scope, inSet, true);
    rawOut += collect(t.out_of_scope ?? t.out_scope, outSet, false);
  }
                                                                                     
  if (Array.isArray(rec.scopes)) rawIn += collect(rec.scopes, inSet, true);
                                            
  if (Array.isArray((rec as Record<string, unknown>).in_scope)) rawIn += collect((rec as Record<string, unknown>).in_scope, inSet, true);
  if (Array.isArray((rec as Record<string, unknown>).out_of_scope)) rawOut += collect((rec as Record<string, unknown>).out_of_scope, outSet, false);

  return {
    in_scope: Array.from(inSet).slice(0, SCOPE_HARD_CAP),
    out_scope: Array.from(outSet).slice(0, SCOPE_HARD_CAP),
    raw_in: rawIn,
    raw_out: rawOut,
  };
}

async function scopeLint(input: ScopeLintInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'scope-lint');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `scope_lint ${ctx.findingId || ''}`.trim());

  const program = input.program ? String(input.program).trim() : '';
  const platform = input.platform ? String(input.platform).trim().toLowerCase() : '';
  const scopeText = input.scope_text ? String(input.scope_text) : '';
  const PLATFORMS = ['hackerone', 'bugcrowd', 'intigriti', 'yeswehack'];

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`REFUSED/ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

                                                             
  if (scopeText.trim()) {
    log.section('parse scope_text');
    const { in_scope, out_scope } = parseScopeText(scopeText);
    log.add(`parsed in_scope=${in_scope.length} out_scope=${out_scope.length}`);
    const out = {
      ok: in_scope.length > 0 || out_scope.length > 0,
      program: program || undefined,
      platform: platform || undefined,
      in_scope,
      out_scope,
      source: 'scope_text',
      note: 'Parsed from pasted text — pipe straight into scope_guard_set { in_scope, out_scope }. Verify against the live program page; freeform parsing can miss non-standard formatting.',
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
      error: in_scope.length === 0 && out_scope.length === 0 ? 'no web targets found in scope_text' : undefined,
    };
    try { await fsp.writeFile(path.join(dir, 'scope-lint.json'), JSON.stringify(out, null, 2), 'utf-8'); } catch {                   }
    await log.flush();
    return JSON.stringify(out, null, 2);
  }

                                                                             
  if (!program) return fail("provide `scope_text` to parse, or `program` + `platform` to fetch from the bounty-targets-data dataset");
  if (!PLATFORMS.includes(platform)) return fail(`platform must be one of ${PLATFORMS.join(', ')} (got "${input.platform || ''}")`);

  const datasetUrl = `https://raw.githubusercontent.com/arkadiyt/bounty-targets-data/main/data/${platform}_data.json`;
  const DATASET_NOTE =
    'Source = arkadiyt/bounty-targets-data (community-maintained, refreshed periodically). It MAY LAG the live program — always reconcile against the official program page before testing. Output is shaped for scope_guard_set { in_scope, out_scope }.';

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(`would GET ${datasetUrl} and find program "${program}" by handle/name.`);
    await log.flush();
    return JSON.stringify(
      { ok: true, dryRun: true, program, platform, plan: { dataset_url: datasetUrl }, source: 'bounty-targets-data', note: DATASET_NOTE, runLogPath: path.join(dir, RUNLOG) },
      null,
      2,
    );
  }

  log.section('fetch dataset');
  log.add(`GET ${datasetUrl}`);
  let rows: unknown[];
  try {
    const r = await fetchText(datasetUrl, { timeoutMs: 45_000, cap: SCOPE_DATASET_CAP, signal: ctx.signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ` (TRUNCATED at ${SCOPE_DATASET_CAP}, dataset too large to parse fully)` : ''} bytes=${r.body.length}`);
    if (r.status !== 200) return fail(`dataset fetch returned ${r.status} for ${platform}`, { dataset_url: datasetUrl, note: DATASET_NOTE });
    if (r.truncated) return fail(`dataset exceeded ${SCOPE_DATASET_CAP} byte cap — cannot parse a partial JSON array`, { dataset_url: datasetUrl, note: DATASET_NOTE });
    const parsed = JSON.parse(r.body.toString('utf-8'));
    if (!Array.isArray(parsed)) return fail('dataset did not parse to a JSON array', { dataset_url: datasetUrl, note: DATASET_NOTE });
    rows = parsed;
  } catch (e) {
    return fail(`dataset fetch/parse failed: ${e instanceof Error ? e.message : String(e)}`, { dataset_url: datasetUrl, note: DATASET_NOTE });
  }
  log.add(`dataset has ${rows.length} programs`);

  const hit = findProgram(rows, program);
  if (!hit) {
    return fail(`program "${program}" not found in the ${platform} dataset (${rows.length} programs). Check the handle/name, or paste scope_text directly.`, {
      dataset_url: datasetUrl,
      note: DATASET_NOTE,
    });
  }
  const programName = (typeof hit.rec.name === 'string' && hit.rec.name) || (typeof hit.rec.handle === 'string' && hit.rec.handle) || program;
  log.add(`matched program "${String(programName)}" on field ${hit.matchedOn}`);

  const { in_scope, out_scope, raw_in, raw_out } = extractScopeFromProgram(hit.rec);
  log.add(`extracted web in_scope=${in_scope.length}/${raw_in} out_scope=${out_scope.length}/${raw_out}`);

  const out = {
    ok: in_scope.length > 0 || out_scope.length > 0,
    program: String(programName),
    platform,
    matched_on: hit.matchedOn,
    in_scope,
    out_scope,
    source: `bounty-targets-data:${platform}`,
    source_url: datasetUrl,
    counts: { in_scope_web: in_scope.length, in_scope_total: raw_in, out_scope_total: raw_out },
    note: DATASET_NOTE + (in_scope.length === 0 ? ' No WEB/WILDCARD in-scope targets were found (the program may be mobile/source-only).' : ''),
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
    error: in_scope.length === 0 && out_scope.length === 0 ? 'matched the program but found no web scope entries' : undefined,
  };
  try { await fsp.writeFile(path.join(dir, 'scope-lint.json'), JSON.stringify(out, null, 2), 'utf-8'); } catch {                   }
  await log.flush();
  return JSON.stringify(out, null, 2);
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export const RECONKIT_TOOL_DEFS = [
  {
    name: 'recon',
    description:
      "Asset discovery for a bounty target. Enumerates subdomains from Certificate Transparency via crt.sh (no API key) — parses cert name_value fields into a unique, in-scope list (cap max_subdomains). If probe (default true), sends ONE light HEAD/GET per host (httpx-style, no payloads) to collect {host, status, server, title, scheme} with small concurrency and a hard cap of ~150 requests (stops + flags truncated if exceeded — crt.sh and targets rate-limit). Optional nuclei=true runs the projectdiscovery/nuclei Docker image against the LIVE hosts; if the image is absent it returns a requires_image note instead of failing (never auto-pulls). ROE-gated (refuses out-of-scope hosts unless allow_out_of_scope) and blocks private/loopback/metadata hosts (unless allow_private). Writes recon.json + a run-log under .apexbounty/<finding_id>/. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        domain: { type: 'string', description: 'Apex domain to enumerate (e.g. "example.com").' },
        max_subdomains: { type: 'number', description: 'Cap on subdomains kept from crt.sh (default 100, max 2000).' },
        probe: { type: 'boolean', description: 'Probe each subdomain with one light HEAD/GET for liveness (default true).' },
        nuclei: { type: 'boolean', description: 'Run projectdiscovery/nuclei (Docker) against live hosts. Default false; returns requires_image if the image is absent.' },
        allow_out_of_scope: { type: 'boolean', description: 'Override the ROE allowlist (only if the program authorizes the domain).' },
        allow_private: { type: 'boolean', description: 'Override the private/loopback/metadata-host guard.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the plan without any network request.' },
      },
      required: ['domain'],
    },
  },
  {
    name: 'cloud_audit',
    description:
      "PASSIVE cloud-storage misconfiguration check. For each candidate bucket name or cloud-storage URL it does ONE GET against the public endpoint and classifies the result: S3 (https://<bucket>.s3.amazonaws.com/), GCS (https://storage.googleapis.com/<bucket>), Azure Blob (https://<bucket>.blob.core.windows.net/<bucket>?comp=list). state='public' (200 + listing XML, i.e. world-readable), 'private' (403/401 = exists but locked), or 'none' (404). If `domain` is given, derives a few HEURISTIC candidate bucket names (the name, dashed form, common prefixes) — these are guesses, not enumeration, so absence is NOT proof. Does NOT probe the metadata service (169.254.169.254): that only matters through a target-side SSRF and probing it here would hit THIS machine — test it via reachability_probe/http_request through a confirmed SSRF sink instead. ROE-gated per request (cloud hosts are often out-of-scope, so pass allow_out_of_scope when authorized). Writes cloud-audit.json + a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        targets: { type: 'array', items: { type: 'string' }, description: 'Bucket names (bare) and/or full cloud-storage URLs to check.' },
        domain: { type: 'string', description: 'Optional apex domain — derives heuristic candidate bucket names (guesses).' },
        allow_out_of_scope: { type: 'boolean', description: 'Override the ROE allowlist to audit third-party-hosted buckets you are authorized to test.' },
        allow_private: { type: 'boolean', description: 'Override the private/loopback/metadata-host guard.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the endpoints without any network request.' },
      },
      required: [],
    },
  },
  {
    name: 'report_build',
    description:
      "Build a submission-ready vulnerability report (PURE logic — NO network). Populates fields from an explicit `finding` object and/or the finding's manifest.json (when finding_id + a workspace exist). If `cvss_vector` is given it computes the CVSS v3.1 base score (full spec formula incl. the Appendix-A roundup) and severity band; with no vector the score is null. Emits a markdown report tailored to `platform` (hackerone | bugcrowd | huntr | generic) with summary, severity+CVSS, steps to reproduce, impact, evidence list, and suggested fix. Writes it to .apexbounty/<finding_id>/report-<platform>.md and returns {ok, cvss_score, severity, report_path, markdown}.",
    input_schema: {
      type: 'object',
      properties: {
        finding_id: { type: 'string', description: 'Load fields from .apexbounty/<finding_id>/manifest.json and write the report there.' },
        finding: {
          type: 'object',
          description: 'Explicit finding fields (override the manifest).',
          properties: {
            title: { type: 'string' },
            severity: { type: 'string' },
            target: { type: 'string' },
            hypothesis: { type: 'string' },
            cvss_vector: { type: 'string', description: "CVSS v3.1 vector, e.g. 'AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' (a 'CVSS:3.1/' prefix is accepted)." },
            summary: { type: 'string' },
            steps: { type: 'array', items: { type: 'string' }, description: 'Reproduction steps (array or newline string).' },
            evidence: { type: 'array', items: {}, description: 'Evidence entries (strings or {kind,file,sha256,note}).' },
            request_response: { type: 'string', description: 'Captured HTTP request/response to embed.' },
            impact: { type: 'string' },
            suggested_fix: { type: 'string' },
          },
        },
        platform: { type: 'string', enum: ['hackerone', 'bugcrowd', 'huntr', 'generic'], description: "Report style (default 'generic')." },
      },
      required: [],
    },
  },
  {
    name: 'race',
    description:
      "Request synchronizer for race-condition testing (TOCTOU, limit-overrun, single-use bypass). Opens `count` HTTP requests (default 20, cap 50) to the same URL, sends all-but-the-final-byte of each, then releases the final byte for all of them in a tight loop so they land as close to simultaneously as possible (last-byte synchronization ≈ single-packet attack; HTTP/1.1 approximation). For bodyless methods it flushes headers then fires every .end() together. Returns per-request {status, timing_ms, length}, the distinct status set, and a race_signal hint (2+ successes on a supposedly once-only operation = race won). ROE-gated (allow_out_of_scope) + private/loopback/metadata-host blocked (allow_private). Writes race.json + a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Target http(s) URL (the endpoint whose single-use/limit you are testing).' },
        method: { type: 'string', description: "HTTP method (default 'POST')." },
        headers: { type: 'object', description: 'Extra request headers (e.g. Authorization, Cookie, Content-Type).', additionalProperties: { type: 'string' } },
        body: { type: 'string', description: 'Request body (sent with all-but-final-byte withheld for synchronization).' },
        count: { type: 'number', description: 'Number of simultaneous requests (default 20, cap 50).' },
        allow_out_of_scope: { type: 'boolean', description: 'Override the ROE allowlist (only if the program authorizes it).' },
        allow_private: { type: 'boolean', description: 'Override the private/loopback/metadata-host guard.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the plan without sending any request.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'scope_lint',
    description:
      "Ingest a bug-bounty program's scope into the app's ROE format so it can be piped straight into scope_guard_set. Two paths: (a) pass `scope_text` (pasted from the program page) and it parses domains/wildcards, splitting in-scope vs out-of-scope on section headings (no network). (b) pass `program` + `platform` (hackerone | bugcrowd | intigriti | yeswehack) and it fetches the community dataset arkadiyt/bounty-targets-data, finds the program by handle/name, and extracts the WEB/WILDCARD in-scope + out-of-scope targets. Returns { ok, program, in_scope:[], out_scope:[], source, note } — the exact { in_scope, out_scope } shape scope_guard_set consumes (hosts + *.wildcards, deduped + capped). The dataset can LAG the live program, so the note tells you to reconcile against the official page. Set dry_run to preview the dataset fetch.",
    input_schema: {
      type: 'object',
      properties: {
        program: { type: 'string', description: 'Program handle or name to look up in the dataset (path b), e.g. "shopify" or "GitLab".' },
        platform: { type: 'string', enum: ['hackerone', 'bugcrowd', 'intigriti', 'yeswehack'], description: 'Which bounty-targets-data dataset to query (path b).' },
        scope_text: { type: 'string', description: 'Pasted scope text to parse directly (path a). Takes precedence over program/platform when provided.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the dataset fetch plan without any network request (path b only).' },
      },
      required: [],
    },
  },
] as const;

export const RECONKIT_TOOL_NAMES: Set<string> = new Set(RECONKIT_TOOL_DEFS.map((t) => t.name as string));

                                                                                      
export async function runReconKitTool(
  name: string,
  input: Record<string, unknown>,
  ctx: BountyCtx,
): Promise<string> {
  const withId: BountyCtx = {
    ...ctx,
    findingId: ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined),
    dryRun: ctx.dryRun || !!input.dry_run,
  };
  try {
    if (name === 'recon') return await recon(input as unknown as ReconInput, withId);
    if (name === 'cloud_audit') return await cloudAudit(input as unknown as CloudAuditInput, withId);
    if (name === 'report_build') return await reportBuild(input as unknown as ReportBuildInput, withId);
    if (name === 'race') return await race(input as unknown as RaceInput, withId);
    if (name === 'scope_lint') return await scopeLint(input as unknown as ScopeLintInput, withId);
    return JSON.stringify({ ok: false, error: `unknown recon-kit tool ${name}` });
  } catch (e) {
    return JSON.stringify({ ok: false, error: `${name} crashed: ${e instanceof Error ? e.message : String(e)}` }, null, 2);
  }
}
