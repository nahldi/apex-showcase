                                                                    
  
                                                                               
                                                                               
                                                                               
                                                       
  
                                                                                 
                                                                            
                                               
                                                                             
                                                                          
                                                                               
                                                                       
                                                                                
                                                                            
                                                                                
                                                                                
  
                                                  
                                                                                
                                                                     
                                                                            
                                                        
                                                                               
                                                                               
                                                                
                                                                                 

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';

import { BountyCtx, resolveFindingDir, dockerAvailable } from './bounty.js';

const execFileP = promisify(execFile);

const RUNLOG = 'run-log.txt';
const FETCH_TIMEOUT_MS = 20_000;                        
const FETCH_CAP = 4 * 1024 * 1024;                     
const DETAILS_CAP = 4_000;                               
const MAX_DEPS = 500;                            

const OSV = 'https://api.osv.dev';

// ----------------------------------------------------------------------------
//                                                                
// ----------------------------------------------------------------------------

function ts(): string {
                                                                              
  return new Date().toISOString();
}

class RunLog {
  private lines: string[] = [];
  constructor(private file: string, header: string) {
    this.lines.push(`# ${header}`);
    this.lines.push(`# started ${ts()}`);
  }
  add(line: string) {
    this.lines.push(line);
  }
  section(title: string) {
    this.lines.push('', `== ${title} ==`);
  }
  async flush() {
    try {
      await fsp.writeFile(this.file, this.lines.join('\n') + '\n', 'utf-8');
    } catch {
                                  
    }
  }
}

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
    timeoutMs: number;
    cap: number;
    signal?: AbortSignal;
    redirectsLeft?: number;
    accept?: string;
  },
): Promise<HttpJson> {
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
    const method = opts.method || 'GET';
    const payload = opts.json !== undefined ? Buffer.from(JSON.stringify(opts.json), 'utf-8') : null;
    const headers: Record<string, string> = {
      'User-Agent': 'apex-advisory/1.0',
      Accept: opts.accept || 'application/json',
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      { method, headers, timeout: opts.timeoutMs, signal: opts.signal },
      (res) => {
        const status = res.statusCode || 0;
        const loc = res.headers.location;
                                                                              
        if (status >= 300 && status < 400 && loc && method === 'GET' && (opts.redirectsLeft ?? 4) > 0) {
          res.resume();
          let next: string;
          try {
            next = new URL(String(loc), u).toString();
          } catch {
            reject(new Error(`bad redirect target: ${String(loc).slice(0, 120)}`));
            return;
          }
          resolve(httpRequest(next, { ...opts, redirectsLeft: (opts.redirectsLeft ?? 4) - 1 }));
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
      },
    );
    req.on('error', (e) => reject(e));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

                                                                                            
async function fetchJson(
  url: string,
  opts: { method?: 'GET' | 'POST'; json?: unknown; signal?: AbortSignal },
): Promise<{ ok: true; data: any; truncated: boolean } | { ok: false; error: string; status?: number }> {
  let r: HttpJson;
  try {
    r = await httpRequest(url, {
      method: opts.method,
      json: opts.json,
      timeoutMs: FETCH_TIMEOUT_MS,
      cap: FETCH_CAP,
      signal: opts.signal,
    });
  } catch (e) {
    return { ok: false, error: `fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (r.status === 404) return { ok: false, error: `not found (404): ${url}`, status: 404 };
  if (r.status === 429) return { ok: false, error: 'rate limited (429) — try again later', status: 429 };
  if (r.status < 200 || r.status >= 300) {
    return { ok: false, error: `HTTP ${r.status} ${r.statusText} from ${url}`, status: r.status };
  }
  let data: any;
  try {
    data = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, error: `bad JSON from ${url}: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, data, truncated: r.truncated };
}

                                                                           
function normEcosystem(eco: string | undefined): string | undefined {
  const e = (eco || '').trim().toLowerCase();
  if (!e) return undefined;
  const map: Record<string, string> = {
    npm: 'npm',
    node: 'npm',
    nodejs: 'npm',
    pypi: 'PyPI',
    pip: 'PyPI',
    python: 'PyPI',
    py: 'PyPI',
    go: 'Go',
    golang: 'Go',
    crates: 'crates.io',
    'crates.io': 'crates.io',
    cargo: 'crates.io',
    rust: 'crates.io',
    maven: 'Maven',
    java: 'Maven',
    nuget: 'NuGet',
    rubygems: 'RubyGems',
    gem: 'RubyGems',
    ruby: 'RubyGems',
    packagist: 'Packagist',
    composer: 'Packagist',
    php: 'Packagist',
  };
  return map[e] || eco;                                                                                     
}

                                                                             
function looksLikeVulnId(id: string): boolean {
  return /^(CVE-\d{4}-\d+|GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}|[A-Z][A-Z0-9-]*-\d{4}-\d+|PYSEC-\d+|RUSTSEC-\d+|GO-\d+)/i.test(
    (id || '').trim(),
  );
}

                                                                                
                                                                                
                                                              
function extractFixCommits(refs: any[]): string[] {
  const out: string[] = [];
  for (const ref of Array.isArray(refs) ? refs : []) {
    const url = String(ref?.url || '');
    const m = url.match(/https?:\/\/github\.com\/[^/]+\/[^/]+\/commit\/[0-9a-f]{7,40}/i);
    if (m) out.push(m[0]);
  }
  return Array.from(new Set(out)).slice(0, 30);
}

                                                                                        
function isCommitSha(v: string): boolean {
  return /^[0-9a-f]{7,40}$/i.test(String(v || '').trim());
}

                                                                         
function extractFixedVersions(affected: any[]): string[] {
  const out: string[] = [];
  for (const aff of Array.isArray(affected) ? affected : []) {
    for (const range of Array.isArray(aff?.ranges) ? aff.ranges : []) {
                                                                                
                                                                      
      if (String(range?.type || '').toUpperCase() === 'GIT') continue;
      for (const ev of Array.isArray(range?.events) ? range.events : []) {
        if (ev?.fixed && !isCommitSha(String(ev.fixed))) out.push(String(ev.fixed));
      }
    }
  }
  return Array.from(new Set(out)).slice(0, 50);
}

                                                                        
function extractCvss(severity: any[]): { vector: string; type: string } | undefined {
  for (const s of Array.isArray(severity) ? severity : []) {
    if (s?.score) return { vector: String(s.score), type: String(s.type || 'CVSS') };
  }
  return undefined;
}

                                                                                  
function compactAffected(affected: any[]): Array<{ package: string; ecosystem?: string; ranges: Array<{ type?: string; introduced?: string; fixed?: string; last_affected?: string }>; versions_count?: number }> {
  const out: any[] = [];
  for (const aff of Array.isArray(affected) ? affected : []) {
    const ranges: any[] = [];
    for (const range of Array.isArray(aff?.ranges) ? aff.ranges : []) {
      let introduced: string | undefined;
      let fixed: string | undefined;
      let lastAffected: string | undefined;
      for (const ev of Array.isArray(range?.events) ? range.events : []) {
        if (ev?.introduced !== undefined) introduced = String(ev.introduced);
        if (ev?.fixed !== undefined) fixed = String(ev.fixed);
        if (ev?.last_affected !== undefined) lastAffected = String(ev.last_affected);
      }
      ranges.push({ type: range?.type ? String(range.type) : undefined, introduced, fixed, last_affected: lastAffected });
    }
    out.push({
      package: String(aff?.package?.name || '(unknown)'),
      ecosystem: aff?.package?.ecosystem ? String(aff.package.ecosystem) : undefined,
      ranges,
      versions_count: Array.isArray(aff?.versions) ? aff.versions.length : undefined,
    });
  }
  return out.slice(0, 50);
}

                                        
function compactReferences(refs: any[]): Array<{ type?: string; url: string }> {
  return (Array.isArray(refs) ? refs : [])
    .map((r) => ({ type: r?.type ? String(r.type) : undefined, url: String(r?.url || '') }))
    .filter((r) => r.url)
    .slice(0, 40);
}

// ----------------------------------------------------------------------------
//                    
// ----------------------------------------------------------------------------

interface AdvisoryResolveInput {
  id?: string;
  ecosystem?: string;
  package?: string;
  finding_id?: string;
}

async function advisoryResolve(input: AdvisoryResolveInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'advisory');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `advisory_resolve ${ctx.findingId || ''}`.trim());

  const id = String(input.id || '').trim();
  const ecosystem = normEcosystem(input.ecosystem);
  const pkg = String(input.package || '').trim();

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  if (!id && !(ecosystem && pkg)) {
    return fail('provide either id (CVE-…/GHSA-…) or both ecosystem + package');
  }

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    const plan = id && looksLikeVulnId(id)
      ? `GET ${OSV}/v1/vulns/${id}`
      : `POST ${OSV}/v1/query {package:{name:${pkg},ecosystem:${ecosystem}}}`;
    log.add(`would ${plan}`);
    await log.flush();
    return JSON.stringify({ ok: true, dryRun: true, plan, id: id || null, ecosystem: ecosystem || null, package: pkg || null, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

                                                              
  let vuln: any = null;
  let aliasEnrich: any = null;                                               
  if (id && looksLikeVulnId(id)) {
    const url = `${OSV}/v1/vulns/${encodeURIComponent(id)}`;
    log.section('resolve by id');
    log.add(`GET ${url}`);
    const r = await fetchJson(url, { signal: ctx.signal });
    log.add(`-> ${r.ok ? 'ok' : r.error}`);
    if (!r.ok) return fail(r.error, { id, status: (r as any).status });
    vuln = r.data;
                                                                                
                                                                                
    if (extractFixedVersions(vuln?.affected).length === 0 && !/^GHSA-/i.test(String(vuln?.id || ''))) {
      const aliases: string[] = Array.isArray(vuln?.aliases) ? vuln.aliases.map(String) : [];
      const ghsa = aliases.find((a) => /^GHSA-/i.test(a)) || aliases.find((a) => looksLikeVulnId(a) && a !== String(vuln?.id));
      if (ghsa) {
        log.add(`enriching version data from alias ${ghsa}`);
        const er = await fetchJson(`${OSV}/v1/vulns/${encodeURIComponent(ghsa)}`, { signal: ctx.signal });
        if (er.ok && extractFixedVersions(er.data?.affected).length > 0) aliasEnrich = er.data;
      }
    }
  } else {
                                                                            
    if (!ecosystem || !pkg) return fail(`"${id}" is not a recognizable CVE/GHSA id; pass ecosystem + package to resolve by package instead`);
    const url = `${OSV}/v1/query`;
    log.section('resolve by package');
    log.add(`POST ${url} {package:{name:${pkg},ecosystem:${ecosystem}}}`);
    const r = await fetchJson(url, { method: 'POST', json: { package: { name: pkg, ecosystem } }, signal: ctx.signal });
    if (!r.ok) return fail(r.error, { package: pkg, ecosystem });
    const vulns: any[] = Array.isArray(r.data?.vulns) ? r.data.vulns : [];
    log.add(`-> ${vulns.length} advisory(ies) for ${pkg}`);
    if (vulns.length === 0) {
      await log.flush();
      return JSON.stringify({ ok: true, id: null, package: pkg, ecosystem, summary: `no known OSV advisories for ${pkg} (${ecosystem})`, fixed_versions: [], fix_commits: [], affected_packages: [], all_advisory_ids: [], runLogPath: path.join(dir, RUNLOG) }, null, 2);
    }
                                                                                  
    const firstId = String(vulns[0]?.id || '');
    if (firstId) {
      const detail = await fetchJson(`${OSV}/v1/vulns/${encodeURIComponent(firstId)}`, { signal: ctx.signal });
      vuln = detail.ok ? detail.data : vulns[0];
    } else {
      vuln = vulns[0];
    }
    (vuln as any).__all_ids = vulns.map((v) => String(v?.id || '')).filter(Boolean);
  }

  try {
    await fsp.writeFile(path.join(dir, 'advisory.json'), JSON.stringify(vuln, null, 2).slice(0, FETCH_CAP), 'utf-8');
  } catch {
                     
  }

                                                                                
                                                                  
  const summary =
    (typeof vuln?.summary === 'string' && vuln.summary) ||
    (typeof aliasEnrich?.summary === 'string' && aliasEnrich.summary) ||
    '';
  const detailsSrc = typeof vuln?.details === 'string' && vuln.details ? vuln.details : (typeof aliasEnrich?.details === 'string' ? aliasEnrich.details : '');
  const details = detailsSrc.slice(0, DETAILS_CAP);
  const detailsTruncated = detailsSrc.length > DETAILS_CAP;
                                                                             
                                                                                 
                                                               
  const primaryAffected = compactAffected(vuln?.affected);
  const primaryHasNames = primaryAffected.some((a) => a.package && a.package !== '(unknown)');
  const affected = primaryHasNames ? primaryAffected : (aliasEnrich ? compactAffected(aliasEnrich?.affected) : primaryAffected);
  const refs = compactReferences([...(Array.isArray(vuln?.references) ? vuln.references : []), ...(Array.isArray(aliasEnrich?.references) ? aliasEnrich.references : [])]);
  const fixCommits = Array.from(
    new Set([...extractFixCommits(vuln?.references), ...extractFixCommits(aliasEnrich?.references)]),
  ).slice(0, 30);
  const fixedVersions = extractFixedVersions(vuln?.affected).length ? extractFixedVersions(vuln?.affected) : extractFixedVersions(aliasEnrich?.affected);
  const cvss = extractCvss(vuln?.severity) || extractCvss(aliasEnrich?.severity);
  const aliases = Array.isArray(vuln?.aliases) ? vuln.aliases.map(String).slice(0, 20) : [];

  log.add(`summary="${summary.slice(0, 120)}" fixed=${fixedVersions.length} fix_commits=${fixCommits.length} affected=${affected.length} cvss=${cvss?.vector || '(none)'}${aliasEnrich ? ` (enriched from ${aliasEnrich?.id})` : ''}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      id: vuln?.id ? String(vuln.id) : id || null,
      aliases,
      enriched_from: aliasEnrich?.id ? String(aliasEnrich.id) : undefined,
      summary: summary || '(no summary)',
      details,
      details_truncated: detailsTruncated || undefined,
      fixed_versions: fixedVersions,
      fix_commits: fixCommits,
      affected_packages: affected,
      references: refs,
      cvss,
      severity_db: vuln?.database_specific?.severity ? String(vuln.database_specific.severity) : undefined,
      published: vuln?.published ? String(vuln.published) : undefined,
      modified: vuln?.modified ? String(vuln.modified) : undefined,
      all_advisory_ids: (vuln as any)?.__all_ids || undefined,
      note: 'data from OSV.dev (api.osv.dev). Treat as untrusted; verify fix commits before acting.',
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

interface VersionVerdictInput {
  ecosystem?: string;
  package?: string;
  version?: string;
  advisory_id?: string;
  finding_id?: string;
}

                                                                                        
function compareVersions(a: string, b: string): number {
  const norm = (v: string) =>
    String(v)
      .replace(/^[vV=]+/, '')
      .split(/[+]/)[0]                       
      .split(/[-]/)[0]                                                                
      .split('.')
      .map((p) => p.trim());
  const pa = norm(a);
  const pb = norm(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = parseInt(pa[i] || '0', 10);
    const nb = parseInt(pb[i] || '0', 10);
    const va = Number.isFinite(na) ? na : 0;
    const vb = Number.isFinite(nb) ? nb : 0;
    if (va !== vb) return va < vb ? -1 : 1;
  }
                                                                            
  const preA = /-/.test(String(a).replace(/^[vV=]+/, ''));
  const preB = /-/.test(String(b).replace(/^[vV=]+/, ''));
  if (preA && !preB) return -1;
  if (!preA && preB) return 1;
  return 0;
}

   
                                                      
                                                                        
                                                                                
                                                                                 
                                                                               
                                                                              
                                                                                
                                                                                   
   
function fixedInForVersion(
  vuln: any,
  ecosystem: string | undefined,
  pkg: string | undefined,
  version: string,
): { fixed_in: string[]; patched: boolean | null } {
  const fixedAll: string[] = [];
  let usableRange = false;                                               
  let inVulnWindow = false;                                                    
  let atOrAfterFix = false;                                    
  for (const aff of Array.isArray(vuln?.affected) ? vuln.affected : []) {
    const affName = String(aff?.package?.name || '');
    const affEco = String(aff?.package?.ecosystem || '');
                                                                                
                                                                                
                                                                               
                                                                   
    if (!affName) continue;
    if (pkg && affName.toLowerCase() !== pkg.toLowerCase()) continue;
    if (ecosystem && affEco && affEco !== ecosystem) continue;
    for (const range of Array.isArray(aff?.ranges) ? aff.ranges : []) {
      if (String(range?.type || '').toUpperCase() === 'GIT') continue;                             
                                                                                        
      let introduced = '0';
      for (const ev of Array.isArray(range?.events) ? range.events : []) {
        if (ev?.introduced !== undefined) introduced = String(ev.introduced);
        const fixedRaw = ev?.fixed !== undefined ? String(ev.fixed) : '';
        const lastAffected = ev?.last_affected !== undefined ? String(ev.last_affected) : '';
        if (fixedRaw && !isCommitSha(fixedRaw)) {
          usableRange = true;
          fixedAll.push(fixedRaw);
          const geIntro = introduced === '0' || compareVersions(version, introduced) >= 0;
          if (geIntro && compareVersions(version, fixedRaw) < 0) inVulnWindow = true;
          if (compareVersions(version, fixedRaw) >= 0) atOrAfterFix = true;
        } else if (lastAffected && !isCommitSha(lastAffected)) {
          usableRange = true;
          const geIntro = introduced === '0' || compareVersions(version, introduced) >= 0;
          if (geIntro && compareVersions(version, lastAffected) <= 0) inVulnWindow = true;
        }
      }
    }
                                                                             
    if (Array.isArray(aff?.versions) && aff.versions.length) {
      usableRange = true;
      if (aff.versions.map(String).includes(version)) inVulnWindow = true;
    }
  }
  const fixed = Array.from(new Set(fixedAll)).sort(compareVersions);
  if (!usableRange) return { fixed_in: fixed, patched: null };
                                                                               
                                                                                   
  void atOrAfterFix;                                                         
  return { fixed_in: fixed, patched: inVulnWindow ? false : true };
}

   
                                                                             
                                                                               
                                                                                 
                                                                             
   
async function resolveAdvisoryWithEcosystemData(
  id: string,
  ecosystem: string | undefined,
  pkg: string | undefined,
  ctx: BountyCtx,
  log: RunLog,
): Promise<{ ok: true; vuln: any; usedId: string } | { ok: false; error: string; status?: number }> {
  const first = await fetchJson(`${OSV}/v1/vulns/${encodeURIComponent(id)}`, { signal: ctx.signal });
  if (!first.ok) return { ok: false, error: first.error, status: (first as any).status };
  const firstUsable = fixedInForVersion(first.data, ecosystem, pkg, '0').patched !== null;
  if (firstUsable) return { ok: true, vuln: first.data, usedId: String(first.data?.id || id) };

  const aliases: string[] = Array.isArray(first.data?.aliases) ? first.data.aliases.map(String) : [];
                                                                       
  const ordered = [...aliases.filter((a) => /^GHSA-/i.test(a)), ...aliases.filter((a) => !/^GHSA-/i.test(a))];
  for (const alias of ordered.slice(0, 6)) {
    if (!looksLikeVulnId(alias)) continue;
    log.add(`record ${id} has no usable SEMVER range; trying alias ${alias}`);
    const r = await fetchJson(`${OSV}/v1/vulns/${encodeURIComponent(alias)}`, { signal: ctx.signal });
    if (r.ok && fixedInForVersion(r.data, ecosystem, pkg, '0').patched !== null) {
      return { ok: true, vuln: r.data, usedId: String(r.data?.id || alias) };
    }
  }
                                                                                                    
  return { ok: true, vuln: first.data, usedId: String(first.data?.id || id) };
}

async function versionVerdict(input: VersionVerdictInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'version-verdict');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `version_verdict ${ctx.findingId || ''}`.trim());

  const ecosystem = normEcosystem(input.ecosystem);
  const pkg = String(input.package || '').trim();
  const version = String(input.version || '').trim();
  const advisoryId = String(input.advisory_id || '').trim();

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  if (!pkg || !version) return fail('package and version are required');
  if (!ecosystem) return fail('ecosystem is required (e.g. npm, PyPI, Go, crates.io, Maven, RubyGems)');

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    const plan = advisoryId
      ? `GET ${OSV}/v1/vulns/${advisoryId}, then range-check ${pkg}@${version}`
      : `POST ${OSV}/v1/query {package:{name:${pkg},ecosystem:${ecosystem}}, version:${version}}`;
    log.add(`would ${plan}`);
    await log.flush();
    return JSON.stringify({ ok: true, dryRun: true, plan, package: pkg, version, ecosystem, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

  const matched: Array<{ id: string; fixed_in: string[]; summary: string; patched: boolean | null }> = [];

  if (advisoryId) {
                                                                             
                                                                        
    log.section('verdict by advisory');
    log.add(`GET ${OSV}/v1/vulns/${advisoryId} (+ alias resolution if needed)`);
    const res = await resolveAdvisoryWithEcosystemData(advisoryId, ecosystem, pkg, ctx, log);
    if (!res.ok) return fail(res.error, { advisory_id: advisoryId, status: (res as any).status });
    const { fixed_in, patched } = fixedInForVersion(res.vuln, ecosystem, pkg, version);
    matched.push({
      id: res.usedId,
      fixed_in,
      summary: typeof res.vuln?.summary === 'string' ? res.vuln.summary : '',
      patched,
    });
    log.add(`advisory ${res.usedId} (asked ${advisoryId}): fixed_in=${fixed_in.join(',') || '(none)'} patched=${patched}`);
  } else {
                                                                                       
    log.section('verdict by exact-version query');
    const url = `${OSV}/v1/query`;
    log.add(`POST ${url} {package:{name:${pkg},ecosystem:${ecosystem}}, version:${version}}`);
    const r = await fetchJson(url, { method: 'POST', json: { package: { name: pkg, ecosystem }, version }, signal: ctx.signal });
    if (!r.ok) return fail(r.error, { package: pkg, ecosystem, version });
    const vulns: any[] = Array.isArray(r.data?.vulns) ? r.data.vulns : [];
    log.add(`-> OSV says ${vulns.length} advisory(ies) affect ${pkg}@${version}`);
    for (const v of vulns) {
                                                                                     
      const fixed_in = extractFixedVersions(v?.affected);
      matched.push({ id: String(v?.id || ''), fixed_in, summary: typeof v?.summary === 'string' ? v.summary : '', patched: false });
    }
  }

                        
  let vulnerable: boolean;
  let verdict: 'vulnerable' | 'patched' | 'unknown';
  if (advisoryId) {
    const p = matched[0]?.patched;
    if (p === true) {
      vulnerable = false;
      verdict = 'patched';
    } else if (p === false) {
      vulnerable = true;
      verdict = 'vulnerable';
    } else {
      vulnerable = false;
      verdict = 'unknown';                                               
    }
  } else {
                                                                                    
    vulnerable = matched.length > 0;
    verdict = vulnerable ? 'vulnerable' : 'patched';
  }

  try {
    await fsp.writeFile(path.join(dir, 'verdict.json'), JSON.stringify({ package: pkg, ecosystem, version, advisory_id: advisoryId || undefined, vulnerable, verdict, matched, fetched_at: ts() }, null, 2), 'utf-8');
  } catch {
                     
  }

  log.add(`VERDICT ${pkg}@${version}: ${verdict} (vulnerable=${vulnerable}, ${matched.length} matched)`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      package: pkg,
      ecosystem,
      version,
      vulnerable,
      verdict,
      matched_advisories: matched.map((m) => ({ id: m.id, fixed_in: m.fixed_in, summary: m.summary.slice(0, 300) })),
      note:
        verdict === 'unknown'
          ? 'advisory does not enumerate this package/ecosystem — could not range-check; treat as unconfirmed'
          : advisoryId
            ? 'verdict is relative to the supplied advisory only'
            : 'verdict is OSV-wide for this exact version',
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

interface DepsInput {
  path?: string;
  ecosystem?: string;
  finding_id?: string;
}

interface ParsedDep {
  name: string;
  version: string;                                                              
  ecosystem: string;
  declared?: string;                                                  
  dev?: boolean;
}

const UNPINNED_RE = /^[\^~><=*]|x|\*|\s-\s|\|\||\bgit\b|\blatest\b/i;

function isUnpinned(spec: string): boolean {
  const s = String(spec || '').trim();
  if (!s) return true;
                                                                                 
  if (/^\d+\.\d+\.\d+([-+].*)?$/.test(s)) return false;
  if (/^==\s*\d/.test(s)) return false;                
  return UNPINNED_RE.test(s) || !/^\d/.test(s);
}

                                                                            
function pinnedVersion(spec: string): string | null {
  const s = String(spec || '').trim();
  const m = s.match(/(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)/);
  return m ? m[1] : null;
}

function parseNpmManifest(json: any): ParsedDep[] {
  const out: ParsedDep[] = [];
  const add = (deps: any, dev: boolean) => {
    if (!deps || typeof deps !== 'object') return;
    for (const [name, spec] of Object.entries(deps)) {
      const declared = String(spec);
      out.push({ name, version: pinnedVersion(declared) || declared, ecosystem: 'npm', declared, dev });
    }
  };
  add(json?.dependencies, false);
  add(json?.devDependencies, true);
  add(json?.optionalDependencies, false);
  return out;
}

                                                                              
function parseNpmLock(json: any): ParsedDep[] {
  const out: ParsedDep[] = [];
  const seen = new Set<string>();
                                                                                                   
  if (json?.packages && typeof json.packages === 'object') {
    for (const [key, meta] of Object.entries<any>(json.packages)) {
      if (!key || key === '') continue;        
      const name = key.split('node_modules/').pop() || key;
      const version = String(meta?.version || '');
      if (!name || !version) continue;
      const id = `${name}@${version}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ name, version, ecosystem: 'npm', declared: version, dev: !!meta?.dev });
    }
  }
                                                                             
  const walk = (deps: any) => {
    if (!deps || typeof deps !== 'object') return;
    for (const [name, meta] of Object.entries<any>(deps)) {
      const version = String(meta?.version || '');
      if (name && version) {
        const id = `${name}@${version}`;
        if (!seen.has(id)) {
          seen.add(id);
          out.push({ name, version, ecosystem: 'npm', declared: version, dev: !!meta?.dev });
        }
      }
      if (meta?.dependencies) walk(meta.dependencies);
    }
  };
  if (out.length === 0) walk(json?.dependencies);
  return out;
}

                                                       
function parseRequirementsTxt(text: string): ParsedDep[] {
  const out: ParsedDep[] = [];
  for (const raw of String(text).split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue;                                              
    line = line.split('#')[0].trim();                        
    line = line.split(';')[0].trim();                             
    if (!line) continue;
                                                                                        
    const m = line.match(/^([A-Za-z0-9._-]+)\s*(\[[^\]]*\])?\s*(.*)$/);
    if (!m) continue;
    const name = m[1];
    const spec = (m[3] || '').trim();
    const pinned = pinnedVersion(spec);
    out.push({ name, version: pinned || spec || '', ecosystem: 'PyPI', declared: spec, dev: false });
  }
  return out;
}

async function gatherDeps(target: string, ecoHint: string | undefined): Promise<{ deps: ParsedDep[]; sources: string[]; note: string }> {
  const sources: string[] = [];
  const notes: string[] = [];
  let deps: ParsedDep[] = [];

  const stat = fs.statSync(target);
  const filesToTry: string[] = [];
  if (stat.isDirectory()) {
                                                                          
    const candidates = ['package-lock.json', 'package.json', 'requirements.txt'];
    for (const c of candidates) {
      const p = path.join(target, c);
      if (fs.existsSync(p)) filesToTry.push(p);
    }
    if (filesToTry.length === 0) notes.push(`no known manifest in ${target} (looked for ${candidates.join(', ')})`);
  } else {
    filesToTry.push(target);
  }

  let usedLock = false;
  for (const file of filesToTry) {
    const base = path.basename(file).toLowerCase();
    let content: string;
    try {
      content = await fsp.readFile(file, 'utf-8');
    } catch (e) {
      notes.push(`could not read ${file}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (content.length > 8 * 1024 * 1024) {
      notes.push(`skipped ${base}: file > 8MB`);
      continue;
    }
    if (base === 'package-lock.json') {
      try {
        const parsed = parseNpmLock(JSON.parse(content));
        if (parsed.length) {
          deps = parsed;
          usedLock = true;
          sources.push(file);
          notes.push(`used package-lock.json (${parsed.length} resolved deps)`);
        }
      } catch (e) {
        notes.push(`bad package-lock.json: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (base === 'package.json') {
      if (usedLock) continue;                                           
      try {
        const parsed = parseNpmManifest(JSON.parse(content));
        deps.push(...parsed);
        sources.push(file);
        notes.push(`used package.json deps+devDeps (${parsed.length}); versions are declared ranges`);
      } catch (e) {
        notes.push(`bad package.json: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (base === 'requirements.txt') {
      const parsed = parseRequirementsTxt(content);
      deps.push(...parsed);
      sources.push(file);
      notes.push(`used requirements.txt (${parsed.length})`);
    } else if (ecoHint) {
                                                                    
      const e = normEcosystem(ecoHint);
      if (e === 'PyPI') {
        deps.push(...parseRequirementsTxt(content));
        sources.push(file);
        notes.push(`parsed ${base} as requirements.txt (ecosystem hint)`);
      } else if (e === 'npm') {
        try {
          deps.push(...parseNpmManifest(JSON.parse(content)));
          sources.push(file);
          notes.push(`parsed ${base} as package.json (ecosystem hint)`);
        } catch {
          notes.push(`could not parse ${base} as npm manifest`);
        }
      } else {
        notes.push(`unsupported manifest ${base} (v1 supports npm + PyPI)`);
      }
    } else {
      notes.push(`unrecognized manifest ${base} (pass ecosystem, or point at package.json/requirements.txt)`);
    }
  }

                                                         
  const seen = new Set<string>();
  const uniq: ParsedDep[] = [];
  for (const d of deps) {
    if (!d.name) continue;
    const key = `${d.ecosystem}:${d.name}@${d.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(d);
    if (uniq.length >= MAX_DEPS) {
      notes.push(`capped at ${MAX_DEPS} deps`);
      break;
    }
  }
  return { deps: uniq, sources, note: notes.join('; ') };
}

async function depsTool(input: DepsInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'deps');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `deps ${ctx.findingId || ''}`.trim());

  const targetRaw = String(input.path || '').trim();
  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };
  if (!targetRaw) return fail('path is required (a package.json / requirements.txt / a dir)');
  const target = path.resolve(targetRaw);
  if (!fs.existsSync(target)) return fail(`path does not exist: ${targetRaw}`);

                                                                                
  let gathered: { deps: ParsedDep[]; sources: string[]; note: string };
  try {
    gathered = await gatherDeps(target, input.ecosystem);
  } catch (e) {
    return fail(`failed to parse manifest: ${e instanceof Error ? e.message : String(e)}`);
  }
  const deps = gathered.deps;
  log.section('parsed deps');
  log.add(`${deps.length} dep(s) from ${gathered.sources.map((s) => path.basename(s)).join(', ') || '(none)'}; ${gathered.note}`);

  const unpinned = deps
    .filter((d) => isUnpinned(d.declared ?? d.version))
    .map((d) => ({ name: d.name, declared: d.declared ?? d.version, ecosystem: d.ecosystem }));

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(`would POST ${OSV}/v1/querybatch with ${deps.length} package(s)`);
    await log.flush();
    return JSON.stringify(
      { ok: true, dryRun: true, total_deps: deps.length, sources: gathered.sources, unpinned, plan: `POST ${OSV}/v1/querybatch (${deps.length} queries)`, note: gathered.note, runLogPath: path.join(dir, RUNLOG) },
      null,
      2,
    );
  }

  if (deps.length === 0) {
    await log.flush();
    return JSON.stringify({ ok: true, total_deps: 0, vulnerable: [], unpinned, note: gathered.note || 'no dependencies parsed', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

                                                                                
                                                                                 
                                                                            
                                          
  const batchQueries = deps.map((d) => {
    const v = pinnedVersion(d.version) || (/^\d/.test(d.version) ? d.version : '');
    return v
      ? { package: { name: d.name, ecosystem: d.ecosystem }, version: v }
      : { package: { name: d.name, ecosystem: d.ecosystem } };
  });

  log.section('OSV querybatch');
  log.add(`POST ${OSV}/v1/querybatch (${batchQueries.length} queries)`);
  const batch = await fetchJson(`${OSV}/v1/querybatch`, { method: 'POST', json: { queries: batchQueries }, signal: ctx.signal });
  if (!batch.ok) return fail(batch.error, { total_deps: deps.length, unpinned });

  const results: any[] = Array.isArray(batch.data?.results) ? batch.data.results : [];
  log.add(`-> ${results.length} result rows`);

                                                                                   
  const idToDetail = new Map<string, any>();
  const hits: Array<{ dep: ParsedDep; ids: string[] }> = [];
  for (let i = 0; i < deps.length && i < results.length; i++) {
    const vulns: any[] = Array.isArray(results[i]?.vulns) ? results[i].vulns : [];
    if (vulns.length === 0) continue;
    const ids = vulns.map((v) => String(v?.id || '')).filter(Boolean);
    for (const id of ids) idToDetail.set(id, null);
    hits.push({ dep: deps[i], ids });
  }
  log.add(`${hits.length} vulnerable dep(s), ${idToDetail.size} distinct advisory(ies)`);

                                                                                   
  const idList = Array.from(idToDetail.keys()).slice(0, 60);
  for (const id of idList) {
    const r = await fetchJson(`${OSV}/v1/vulns/${encodeURIComponent(id)}`, { signal: ctx.signal });
    if (r.ok) idToDetail.set(id, r.data);
  }

  const vulnerable = hits.map((h) => ({
    name: h.dep.name,
    version: h.dep.version,
    ecosystem: h.dep.ecosystem,
    dev: h.dep.dev || undefined,
    vulns: h.ids.map((id) => {
      const d = idToDetail.get(id);
      return {
        id,
        fixed_in: d ? extractFixedVersions(d.affected) : [],
        severity: d ? extractCvss(d.severity)?.vector || d?.database_specific?.severity || undefined : undefined,
        summary: d && typeof d.summary === 'string' ? d.summary.slice(0, 200) : undefined,
      };
    }),
  }));

  try {
    await fsp.writeFile(path.join(dir, 'deps.json'), JSON.stringify({ total_deps: deps.length, sources: gathered.sources, vulnerable, unpinned, fetched_at: ts() }, null, 2).slice(0, FETCH_CAP), 'utf-8');
  } catch {
                     
  }

  log.add(`done: ${vulnerable.length} vulnerable / ${deps.length} total; ${unpinned.length} unpinned`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      total_deps: deps.length,
      sources: gathered.sources,
      vulnerable,
      unpinned,
      note:
        `${gathered.note}. Typosquat/abandoned heuristics: SKIPPED (optional, phase-2). ` +
        (idToDetail.size > 60 ? 'advisory detail capped at 60 lookups. ' : '') +
        'Unpinned ranges are flagged but version-matching uses the lowest concrete version found (or is skipped).',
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

interface CollisionInput {
  query?: string;
  ecosystem?: string;
  package?: string;
  finding_id?: string;
}

                                                                           
function overlapScore(query: string, text: string): number {
  const stop = new Set(['the', 'a', 'an', 'in', 'of', 'to', 'and', 'or', 'for', 'with', 'on', 'via', 'is', 'are', 'be', 'this', 'that', 'it', 'as', 'by']);
  const toks = (s: string) =>
    new Set(
      String(s)
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3 && !stop.has(t)),
    );
  const q = toks(query);
  const t = toks(text);
  if (q.size === 0) return 0;
  let hit = 0;
  for (const w of q) if (t.has(w)) hit++;
  return hit / q.size;
}

async function collisionCheck(input: CollisionInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'collision');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `collision_check ${ctx.findingId || ''}`.trim());

  const query = String(input.query || '').trim();
  const ecosystem = normEcosystem(input.ecosystem);
  let pkg = String(input.package || '').trim();

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };
  if (!query && !pkg) return fail('provide query (e.g. "langchain pickle deserialization") and/or package');

                                                                                          
  if (!pkg && query) {
    const m = query.match(/[A-Za-z][A-Za-z0-9._@/-]{2,}/);
    if (m) pkg = m[0];
  }

  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(pkg && ecosystem ? `would POST ${OSV}/v1/query {package:{name:${pkg},ecosystem:${ecosystem}}}` : `would POST ${OSV}/v1/query {package:{name:${pkg || '(guessed)'}}}`);
    await log.flush();
    return JSON.stringify({ ok: true, dryRun: true, query, package: pkg || null, ecosystem: ecosystem || null, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

  if (!pkg) return fail('could not derive a package from the query; pass package explicitly for OSV prior-art lookup');

                                                                                      
  log.section('OSV prior-art query');
  const payload: any = ecosystem ? { package: { name: pkg, ecosystem } } : { package: { name: pkg } };
  log.add(`POST ${OSV}/v1/query ${JSON.stringify(payload)}`);
  const r = await fetchJson(`${OSV}/v1/query`, { method: 'POST', json: payload, signal: ctx.signal });
  if (!r.ok) {
                                                                                   
    return fail(r.error, { query, package: pkg, ecosystem, hint: (r as any).status === 400 ? 'OSV may require an ecosystem for this package — pass ecosystem' : undefined });
  }
  const vulns: any[] = Array.isArray(r.data?.vulns) ? r.data.vulns : [];
  log.add(`-> ${vulns.length} OSV advisory(ies) for ${pkg}`);

                                                                       
  const scored = vulns.map((v) => {
    const summary = typeof v?.summary === 'string' ? v.summary : '';
    const details = typeof v?.details === 'string' ? v.details : '';
    const score = query ? Math.max(overlapScore(query, summary), overlapScore(query, summary + ' ' + details) * 0.9) : 0;
    return {
      id: String(v?.id || ''),
      summary: summary.slice(0, 200),
      fixed_in: extractFixedVersions(v?.affected),
      url: `https://osv.dev/vulnerability/${String(v?.id || '')}`,
      relevance: Math.round(score * 100) / 100,
    };
  });
  scored.sort((a, b) => b.relevance - a.relevance);
  const priorArt = scored.slice(0, 25);

                                                                                        
  const top = priorArt[0]?.relevance ?? 0;
  let estimate: 'likely-known' | 'possibly-novel' | 'unknown';
  if (query) {
    estimate = top >= 0.5 ? 'likely-known' : vulns.length > 0 ? 'possibly-novel' : 'possibly-novel';
    if (vulns.length === 0) estimate = 'possibly-novel';
  } else {
    estimate = vulns.length > 0 ? 'likely-known' : 'unknown';
  }

  try {
    await fsp.writeFile(path.join(dir, 'collision.json'), JSON.stringify({ query, package: pkg, ecosystem, estimate, prior_art: priorArt, fetched_at: ts() }, null, 2), 'utf-8');
  } catch {
                     
  }

  log.add(`estimate=${estimate} top_relevance=${top} prior_art=${priorArt.length}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      query: query || undefined,
      package: pkg,
      ecosystem,
      prior_art: priorArt,
      estimate,
      note:
        'OSV-centric prior-art only (no API key). A high relevance score means an existing advisory closely matches your bug class for this package. ' +
        'Disclosed-report search beyond OSV (HackerOne/GitHub advisories/blogs) is phase-2 — "possibly-novel" does NOT prove novelty.',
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

interface RuntimeDepsInput {
  path?: string;
  image?: string;
  finding_id?: string;
}

                                      
function capComponents(list: Array<{ name: string; version: string }>): Array<{ name: string; version: string }> {
  const seen = new Set<string>();
  const out: Array<{ name: string; version: string }> = [];
  for (const c of list) {
    if (!c.name) continue;
    const key = `${c.name}@${c.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= MAX_DEPS) break;
  }
  return out;
}

                                                                                       
function parseRuntimeStdout(stdout: string): Array<{ name: string; version: string }> {
  const out: Array<{ name: string; version: string }> = [];
  const lines = String(stdout).split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
                                                                  
    let m = line.match(/^([A-Za-z0-9._-]+)==([^\s]+)$/);
    if (m) {
      out.push({ name: m[1], version: m[2] });
      continue;
    }
                                                                             
    m = line.match(/[├└│]?[─┬\s]*([@A-Za-z0-9._/-]+?)@(\d[\w.+-]*)\s*$/);
    if (m) {
      out.push({ name: m[1], version: m[2] });
      continue;
    }
                                                               
    m = line.match(/^PRETTY_NAME="?(.+?)"?$/);
    if (m) out.push({ name: 'os', version: m[1] });
  }
  return out;
}

async function runtimeDeps(input: RuntimeDepsInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'runtime-deps');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `runtime_deps ${ctx.findingId || ''}`.trim());

  const manifestPath = String(input.path || '').trim();
  const image = String(input.image || '').trim();

  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };
  if (!manifestPath && !image) return fail('provide path (a manifest) OR image (a docker image to introspect)');

                                                           
  if (manifestPath) {
    const target = path.resolve(manifestPath);
    if (!fs.existsSync(target)) return fail(`path does not exist: ${manifestPath}`);
    if (ctx.dryRun) {
      log.section('DRY RUN');
      log.add(`would parse ${target} and list DECLARED components`);
      await log.flush();
      return JSON.stringify({ ok: true, dryRun: true, mode: 'declared', plan: `parse ${target}`, runLogPath: path.join(dir, RUNLOG) }, null, 2);
    }
    let gathered: { deps: ParsedDep[]; sources: string[]; note: string };
    try {
      gathered = await gatherDeps(target, undefined);
    } catch (e) {
      return fail(`failed to parse manifest: ${e instanceof Error ? e.message : String(e)}`);
    }
    const components = capComponents(gathered.deps.map((d) => ({ name: d.name, version: d.version })));
    log.add(`declared: ${components.length} component(s) from ${gathered.sources.map((s) => path.basename(s)).join(', ')}`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        mode: 'declared',
        components,
        sources: gathered.sources,
        note: `DECLARED (not loaded): these are components named in the manifest, not what a live process has actually imported. ${gathered.note}. Full loaded-module introspection (ldd/lsof of a running process) is phase-2.`,
        artifactsDir: dir,
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

                                                       
                                                                                   
                                                          
  if (!/^[A-Za-z0-9][A-Za-z0-9._\/:@-]{0,200}$/.test(image)) {
    return fail(`refused image ref (unexpected characters): ${image.slice(0, 80)}`);
  }
  const introspectCmd = 'pip freeze 2>/dev/null || npm ls --all --depth=10 2>/dev/null || cat /etc/os-release 2>/dev/null || true';

  if (ctx.dryRun) {
    log.section('DRY RUN');
    log.add(`would run: docker run --rm --network none ${image} sh -lc "${introspectCmd}"`);
    await log.flush();
    return JSON.stringify({ ok: true, dryRun: true, mode: 'runtime', image, plan: `docker run --rm --network none ${image} sh -lc "${introspectCmd}"`, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

  const docker = await dockerAvailable();
  if (!docker.ok) {
    log.add(`docker unavailable: ${docker.error}`);
    await log.flush();
    return JSON.stringify({ ok: false, mode: 'runtime', image, error: `Docker is required to introspect an image: ${docker.error}`, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  }

  log.section('docker introspect');
                                                                                      
                                                         
  const args = ['run', '--rm', '--network', 'none', '--pull', 'never', '--', image, 'sh', '-lc', introspectCmd];
  log.add(`docker ${args.join(' ')}`);
  let stdout = '';
  let stderr = '';
  let code: number | null = null;
  try {
    const res = await execFileP('docker', args, {
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      signal: ctx.signal,
    });
    stdout = String(res.stdout || '');
    stderr = String(res.stderr || '');
    code = 0;
  } catch (e: any) {
                                                                          
    stdout = String(e?.stdout || '');
    stderr = String(e?.stderr || (e instanceof Error ? e.message : e));
    code = typeof e?.code === 'number' ? e.code : null;
    log.add(`docker exited non-zero (code=${code}); using partial stdout (${stdout.length} bytes)`);
  }
  log.add(`stdout ${stdout.length} bytes, stderr ${stderr.length} bytes`);

  const components = capComponents(parseRuntimeStdout(stdout));
  if (components.length === 0 && !stdout.trim()) {
    await log.flush();
    return JSON.stringify(
      {
        ok: false,
        mode: 'runtime',
        image,
        components: [],
        error: 'image produced no parseable component list (no pip/npm/os-release, or image pull required)',
        stderr: stderr.slice(0, 1000),
        note: 'pass an image already present locally (--pull never), or one with pip/npm available.',
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

  try {
    await fsp.writeFile(path.join(dir, 'runtime-deps.json'), JSON.stringify({ mode: 'runtime', image, components, fetched_at: ts() }, null, 2).slice(0, FETCH_CAP), 'utf-8');
    await fsp.writeFile(path.join(dir, 'introspect-stdout.txt'), stdout.slice(0, FETCH_CAP), 'utf-8');
  } catch {
                     
  }

  log.add(`runtime: ${components.length} component(s) parsed`);
  await log.flush();
  return JSON.stringify(
    {
      ok: true,
      mode: 'runtime',
      image,
      components,
      note:
        'RUNTIME components are what the image actually has installed (pip freeze / npm ls / os-release), captured in a throwaway --network none container. ' +
        'This is install-present, still NOT proof a given process loaded each one; live loaded-module introspection (ldd/lsof) is phase-2.',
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

export const ADVISORY_TOOL_DEFS = [
  {
    name: 'advisory_resolve',
    description:
      "Resolve a vulnerability advisory from OSV.dev (free, no key). Given a CVE/GHSA id (or any OSV id like PYSEC-/RUSTSEC-/GO-), GET https://api.osv.dev/v1/vulns/<id>; given a package+ecosystem, POST /v1/query and resolve the first advisory. Returns the summary, truncated details, fixed_versions, fix_commits (github.com/.../commit/… extracted from references), affected_packages (with introduced/fixed ranges), references, and CVSS vector if present. Writes advisory.json + a run-log under .apexbounty/<finding_id>/. Read-only; treats OSV data as untrusted. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'A CVE (CVE-2021-23337), GHSA (GHSA-xxxx-xxxx-xxxx), or other OSV id. If omitted, pass ecosystem + package.' },
        ecosystem: { type: 'string', description: "Package ecosystem (npm, PyPI, Go, crates.io, Maven, RubyGems, NuGet, Packagist). Used with `package` when no id is given." },
        package: { type: 'string', description: 'Package name, to resolve advisories by package instead of by id.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the OSV request without fetching.' },
      },
      required: [],
    },
  },
  {
    name: 'version_verdict',
    description:
      "Given a RUNNING package version (+ optionally a specific advisory), say whether it is before- or after-fix. With advisory_id: GET the advisory and range-check the version against its fixed events. Without it: POST https://api.osv.dev/v1/query with {package, version} so OSV reports every advisory affecting that EXACT version. Returns {vulnerable, verdict: 'vulnerable'|'patched'|'unknown', matched_advisories:[{id, fixed_in, summary}]}. The whole point: turn a version string into a vulnerable/patched answer. Read-only; writes verdict.json + a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', description: 'Package ecosystem (npm, PyPI, Go, crates.io, Maven, RubyGems, …). Required.' },
        package: { type: 'string', description: 'Package name. Required.' },
        version: { type: 'string', description: 'The concrete version to judge (e.g. "4.17.4"). Required.' },
        advisory_id: { type: 'string', description: 'Optional CVE/GHSA to judge against just that advisory; omit to query all OSV advisories for the exact version.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the OSV request without fetching.' },
      },
      required: ['ecosystem', 'package', 'version'],
    },
  },
  {
    name: 'deps',
    description:
      "Audit a project's dependencies against OSV.dev. Parses a package.json (deps+devDeps; uses package-lock.json for resolved versions when present) or a requirements.txt (or a directory containing them), then POSTs https://api.osv.dev/v1/querybatch with every package and resolves each hit's fixed version + severity. Also flags unpinned specs (^/~/*/ranges). Returns {total_deps, vulnerable:[{name, version, vulns:[{id, fixed_in, severity}]}], unpinned:[…], note}. Caps at 500 deps. Supports npm + PyPI in v1 (typosquat/abandoned heuristics are noted-as-skipped). Writes deps.json + a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to a package.json, requirements.txt, or a directory containing one.' },
        ecosystem: { type: 'string', description: 'Optional hint (npm / PyPI) when the manifest filename is non-standard.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Parse + plan only, no OSV query.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'collision_check',
    description:
      "Estimate whether a finding is already reported/fixed (a likely duplicate) using OSV prior art. Given a query (target + bug class, e.g. \"langchain pickle deserialization\") and/or a package, POSTs https://api.osv.dev/v1/query for existing advisories on that package, scores each by token-overlap with your bug class, and returns {prior_art:[{id, summary, fixed_in, url}], estimate: 'likely-known'|'possibly-novel'|'unknown', note}. OSV-centric for v1 (no key); disclosed-report search beyond OSV (HackerOne/blogs) is phase-2, so 'possibly-novel' is NOT proof of novelty. Writes collision.json + a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Target + bug class, e.g. "langchain pickle deserialization".' },
        ecosystem: { type: 'string', description: 'Optional ecosystem to scope the OSV package query.' },
        package: { type: 'string', description: 'Optional explicit package name; if omitted, derived from the query.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the OSV request without fetching.' },
      },
      required: [],
    },
  },
  {
    name: 'runtime_deps',
    description:
      "List a target's components, two modes. mode='declared' (input.path): parse a manifest (package.json/requirements.txt/dir) and return DECLARED components — named, NOT proven-loaded. mode='runtime' (input.image, needs Docker): run `docker run --rm --network none <image> sh -lc \"pip freeze || npm ls --all || cat /etc/os-release\"` in a throwaway container to list components actually installed in the image (capped 500). Returns {mode, components:[{name,version}], note}. Honest by design: even runtime mode is install-present, not per-process loaded; live ldd/lsof introspection of a running process is phase-2. Writes a run-log. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'A manifest (package.json/requirements.txt) or dir → DECLARED components.' },
        image: { type: 'string', description: 'A docker image ref → RUNTIME components (requires Docker). Mutually exclusive with path.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview without parsing/Docker.' },
      },
      required: [],
    },
  },
] as const;

export const ADVISORY_TOOL_NAMES: Set<string> = new Set(ADVISORY_TOOL_DEFS.map((t) => t.name as string));

                                                                                      
export async function runAdvisoryTool(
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
    if (name === 'advisory_resolve') return await advisoryResolve(input as unknown as AdvisoryResolveInput, withId);
    if (name === 'version_verdict') return await versionVerdict(input as unknown as VersionVerdictInput, withId);
    if (name === 'deps') return await depsTool(input as unknown as DepsInput, withId);
    if (name === 'collision_check') return await collisionCheck(input as unknown as CollisionInput, withId);
    if (name === 'runtime_deps') return await runtimeDeps(input as unknown as RuntimeDepsInput, withId);
    return JSON.stringify({ ok: false, error: `unknown advisory tool ${name}` });
  } catch (e) {
    return JSON.stringify({ ok: false, error: `${name} crashed: ${e instanceof Error ? e.message : String(e)}` }, null, 2);
  }
}
