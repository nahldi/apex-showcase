                                                          
  
                                                                                  
                                                                                 
                                                             
                                                                                 
                                                                                 
                                                                                    
                                                                                 
                                                                                   
                                                                                    
  
                                                  
                                                                              
                                                                              
                                                                            
                                                      
                                                                          
                                                           
                                                                               
                                                                                 
                                                         
                                                                                
                     

import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

import { BountyCtx, resolveFindingDir, sha256 } from './bounty.js';
import { consumeScopeRequests, isUrlInScope } from './scope.js';

const RUNLOG = 'run-log.txt';
const BODY_CAP = 64 * 1024;                                                 
const DL_CAP = 30 * 1024 * 1024;                                        
const URL_DL_CAP = 50 * 1024 * 1024;                                                        
const META_CAP = 8 * 1024 * 1024;                          
const RAW_CAP = 8 * 1024 * 1024;                                         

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

   
                                                                                 
                                                                                 
                                                                                
   
function passiveGet(
  url: string,
  opts: { timeoutMs: number; bodyCap: number; signal?: AbortSignal },
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      reject(new Error(`invalid url: ${url.slice(0, 120)}`));
      return;
    }
    const mod = u.protocol === 'https:' ? https : http;
    const started = Date.now();
    const req = mod.request(
      u,
      {
        method: 'GET',
                                                                 
        headers: {
          'User-Agent': 'apex-recon/1.0 (passive liveness probe)',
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

                                                                             
function fetchBuffer(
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
                                                               
        if (status >= 300 && status < 400 && loc && (opts.redirectsLeft ?? 5) > 0) {
          res.resume();
          let next: string;
          try {
            next = new URL(String(loc), u).toString();
          } catch {
            reject(new Error(`bad redirect target: ${String(loc).slice(0, 120)}`));
            return;
          }
          resolve(
            fetchBuffer(next, {
              ...opts,
              redirectsLeft: (opts.redirectsLeft ?? 5) - 1,
            }),
          );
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

                                                                                   
function pickHeaders(h: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  const want = ['server', 'x-powered-by', 'via', 'x-aspnet-version', 'x-aspnetmvc-version', 'content-type', 'content-length', 'x-generator', 'x-runtime'];
  for (const k of want) {
    const v = h[k];
    if (v != null) out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
                                                                                    
  const sc = h['set-cookie'];
  if (sc != null) {
    const arr = Array.isArray(sc) ? sc : [String(sc)];
    const names = arr.map((c) => String(c).split('=')[0].trim()).filter(Boolean);
    if (names.length) out['set-cookie-names'] = names.join(', ');
  }
  return out;
}

function extractTitle(body: Buffer, contentType: string | undefined): string | undefined {
  if (contentType && !/html/i.test(contentType)) return undefined;
                                                                                 
                                                                        
  const text = body.toString('latin1', 0, Math.min(body.length, BODY_CAP));
  const m = text.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i);
  if (!m) return undefined;
  return m[1].replace(/\s+/g, ' ').trim().slice(0, 200) || undefined;
}

// ----------------------------------------------------------------------------
//                                                                 
// ----------------------------------------------------------------------------

   
                                                                                 
                                                                           
                                                                               
                                                                               
                                                                     
  
                                                                          
                                                                               
                                                                                 
                                                                               
                                            
   
function zipExtractFile(zip: Buffer, wantName: string): { name: string; content: Buffer } | null {
  const want = wantName.replace(/^\.?\//, '').replace(/\\/g, '/');
                                                                               
                                                    
  const EOCD_SIG = 0x06054b50;
  let eocd = -1;
  const minEocd = 22;
  const scanFrom = Math.max(0, zip.length - (minEocd + 0xffff));
  for (let i = zip.length - minEocd; i >= scanFrom; i--) {
    if (zip.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = zip.readUInt16LE(eocd + 10);
  let cdOff = zip.readUInt32LE(eocd + 16);
  const CEN_SIG = 0x02014b50;
  const LOC_SIG = 0x04034b50;
  for (let n = 0; n < total; n++) {
    if (cdOff + 46 > zip.length || zip.readUInt32LE(cdOff) !== CEN_SIG) break;
    const method = zip.readUInt16LE(cdOff + 10);
    const compSize = zip.readUInt32LE(cdOff + 20);
    const nameLen = zip.readUInt16LE(cdOff + 28);
    const extraLen = zip.readUInt16LE(cdOff + 30);
    const commentLen = zip.readUInt16LE(cdOff + 32);
    const localOff = zip.readUInt32LE(cdOff + 42);
    const name = zip.toString('utf-8', cdOff + 46, cdOff + 46 + nameLen);
    const norm = name.replace(/^\.?\//, '').replace(/\\/g, '/');
    cdOff += 46 + nameLen + extraLen + commentLen;
    if (norm.endsWith('/')) continue;                   
    if (!(norm === want || norm.endsWith('/' + want) || norm.endsWith(want))) continue;
                                                                                
                                             
    if (localOff + 30 > zip.length || zip.readUInt32LE(localOff) !== LOC_SIG) return null;
    const lNameLen = zip.readUInt16LE(localOff + 26);
    const lExtraLen = zip.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zip.length) return null;
    const comp = zip.subarray(dataStart, dataEnd);
    try {
      if (method === 0) return { name: norm, content: comp };          
      if (method === 8) return { name: norm, content: zlib.inflateRawSync(comp, { maxOutputLength: 200 * 1024 * 1024 }) };
      return null;                                                
    } catch {
      return null;
    }
  }
  return null;
}

// ----------------------------------------------------------------------------
//                                                                          
// ----------------------------------------------------------------------------

interface LineDiff {
  changed: boolean;
  similarity_pct: number;
  added_lines: number;
  removed_lines: number;
  hunk_preview: string;
}

   
                                                                            
                                                                                 
                                                                               
                                                                           
                                                                          
   
function lineDiff(sourceText: string, shippedText: string): LineDiff {
                                                                                      
  const norm = (s: string) => s.replace(/\r\n?/g, '\n').split('\n');
  const a = norm(sourceText);                            
  const b = norm(shippedText);                        
                                                                                       
  if (a.length && a[a.length - 1] === '') a.pop();
  if (b.length && b[b.length - 1] === '') b.pop();

  const countMap = (arr: string[]) => {
    const m = new Map<string, number>();
    for (const l of arr) m.set(l, (m.get(l) || 0) + 1);
    return m;
  };
  const ca = countMap(a);
  const cb = countMap(b);
  let common = 0;
  for (const [line, n] of ca) common += Math.min(n, cb.get(line) || 0);
  const maxLines = Math.max(a.length, b.length, 1);
  const similarity = Math.round((common / maxLines) * 1000) / 10;               

                                                                                
  const removed: string[] = [];
  for (const [line, n] of ca) {
    const extra = n - (cb.get(line) || 0);
    for (let i = 0; i < extra; i++) removed.push(line);
  }
  const added: string[] = [];
  for (const [line, n] of cb) {
    const extra = n - (ca.get(line) || 0);
    for (let i = 0; i < extra; i++) added.push(line);
  }
  const previewLines: string[] = [];
  for (const l of removed.slice(0, 8)) previewLines.push('- ' + l.slice(0, 200));
  for (const l of added.slice(0, 8)) previewLines.push('+ ' + l.slice(0, 200));
  return {
    changed: added.length > 0 || removed.length > 0,
    similarity_pct: similarity,
    added_lines: added.length,
    removed_lines: removed.length,
    hunk_preview: previewLines.join('\n').slice(0, 4000),
  };
}

                                                                            
                                                                           
async function fetchGithubRaw(
  sourceRepo: string,
  sourceRef: string,
  file: string,
  signal?: AbortSignal,
): Promise<{ ok: true; text: string; url: string } | { ok: false; error: string; url: string }> {
  const repo = sourceRepo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  const m = repo.match(/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/);
  const ref = sourceRef.trim();
  const relFile = file.trim().replace(/^\.?\//, '');
  const url = m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${encodeURIComponent(ref)}/${relFile.split('/').map(encodeURIComponent).join('/')}` : '';
  if (!m) return { ok: false, error: `invalid source_repo "${sourceRepo.slice(0, 120)}" (want owner/repo)`, url };
  if (!ref) return { ok: false, error: 'source_ref is empty', url };
  if (!relFile) return { ok: false, error: 'file is empty', url };
  try {
    const r = await fetchBuffer(url, { timeoutMs: 20_000, cap: RAW_CAP, signal, accept: 'text/plain, */*' });
    if (r.status !== 200) return { ok: false, error: `GitHub raw returned ${r.status}`, url };
    if (r.truncated) return { ok: false, error: `source file exceeds ${RAW_CAP} byte cap`, url };
    return { ok: true, text: r.body.toString('utf-8'), url };
  } catch (e) {
    return { ok: false, error: `GitHub raw fetch failed: ${e instanceof Error ? e.message : String(e)}`, url };
  }
}

// ----------------------------------------------------------------------------
//                                                                               
// ----------------------------------------------------------------------------

interface ResolvedArtifact {
  version: string;
  url: string;
  filename: string;
  declared: Record<string, string | undefined>;                                               
  packagetype?: string;                             
}

                                                                                         
async function resolveNpm(
  name: string,
  versionInput: string | undefined,
  signal: AbortSignal | undefined,
  log: RunLog,
): Promise<{ ok: true; art: ResolvedArtifact } | { ok: false; error: string; note?: string }> {
  const encoded = name.startsWith('@') ? '@' + encodeURIComponent(name.slice(1)) : encodeURIComponent(name);
  const metaUrl = `https://registry.npmjs.org/${encoded}`;
  log.add(`GET ${metaUrl}`);
  let meta: any;
  try {
    const r = await fetchBuffer(metaUrl, { timeoutMs: 20_000, cap: META_CAP, signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ' (metadata truncated!)' : ''}`);
    if (r.status !== 200) return { ok: false, error: `npm registry returned ${r.status} for ${name}` };
    meta = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, error: `npm metadata fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  let version = versionInput ? String(versionInput).trim() : '';
  if (version && version.toLowerCase() === 'latest') version = '';
  if (!version) version = meta?.['dist-tags']?.latest || '';
  const vmeta = version ? meta?.versions?.[version] : undefined;
  if (!version || !vmeta) {
    const available = meta?.versions ? Object.keys(meta.versions).slice(-10) : [];
    return { ok: false, error: `version "${versionInput || 'latest'}" not found`, note: `recent versions: ${available.join(', ')}` };
  }
  const dist = vmeta.dist || {};
  const tarball = String(dist.tarball || '');
  if (!tarball) return { ok: false, error: 'no dist.tarball in version metadata' };
  return {
    ok: true,
    art: {
      version,
      url: tarball,
      filename: tarball.split('/').pop() || `${slugSafe(name)}-${version}.tgz`,
      declared: {
        integrity: dist.integrity ? String(dist.integrity) : undefined,                       
        shasum: dist.shasum ? String(dist.shasum) : undefined,                     
      },
    },
  };
}

                                                                                  
async function resolvePypi(
  name: string,
  versionInput: string | undefined,
  signal: AbortSignal | undefined,
  log: RunLog,
): Promise<{ ok: true; art: ResolvedArtifact; all: ResolvedArtifact[] } | { ok: false; error: string }> {
  const version = versionInput ? String(versionInput).trim() : '';
  const metaUrl = version && version.toLowerCase() !== 'latest'
    ? `https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`
    : `https://pypi.org/pypi/${encodeURIComponent(name)}/json`;
  log.add(`GET ${metaUrl}`);
  let meta: any;
  try {
    const r = await fetchBuffer(metaUrl, { timeoutMs: 20_000, cap: META_CAP, signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ' (metadata truncated!)' : ''}`);
    if (r.status !== 200) return { ok: false, error: `pypi returned ${r.status} for ${name}${version ? `@${version}` : ''}` };
    meta = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, error: `pypi metadata fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  const resolvedVersion = meta?.info?.version || version || '';
  const urls: any[] = Array.isArray(meta?.urls) ? meta.urls : [];
  if (urls.length === 0) return { ok: false, error: 'no distribution files listed for this version' };
  const all: ResolvedArtifact[] = urls.map((u) => ({
    version: resolvedVersion,
    url: String(u.url || ''),
    filename: String(u.filename || ''),
    packagetype: String(u.packagetype || ''),
    declared: { sha256: u?.digests?.sha256 ? String(u.digests.sha256) : undefined, md5: u?.digests?.md5 ? String(u.digests.md5) : undefined },
  }));
  const chosen = all.find((a) => a.packagetype === 'bdist_wheel') || all.find((a) => a.packagetype === 'sdist') || all[0];
  return { ok: true, art: chosen, all };
}

                                                                                     
function slugSafe(s: string): string {
  return (s || 'artifact').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'artifact';
}

   
                                                                                 
                                                                                
                                                                                 
                                                                                
                                                                                
                                                                               
                                                                                   
   
async function pythonZipExtract(zipBytes: Buffer, dir: string, wantName: string): Promise<{ name: string; content: Buffer } | null> {
  const tmp = path.join(dir, `.wheel-${crypto.randomBytes(4).toString('hex')}.zip`);
  try {
    await fsp.writeFile(tmp, zipBytes);
  } catch {
    return null;
  }
                                                                                 
                                           
  const script =
    'import sys,zipfile,base64\n' +
    'zp,want=sys.argv[1],sys.argv[2].replace("\\\\","/").lstrip("./")\n' +
    'try:\n' +
    ' z=zipfile.ZipFile(zp)\n' +
    'except Exception as e:\n' +
    ' sys.stderr.write(str(e)); sys.exit(3)\n' +
    'hit=None\n' +
    'for n in z.namelist():\n' +
    ' nn=n.replace("\\\\","/")\n' +
    ' if nn==want or nn.endswith("/"+want) or nn.endswith(want):\n' +
    '  hit=n; break\n' +
    'if hit is None: sys.exit(4)\n' +
    'sys.stdout.write(hit+"\\n")\n' +
    'sys.stdout.write(base64.b64encode(z.read(hit)).decode())\n';
  const tryOne = (exe: string): Promise<{ name: string; content: Buffer } | null> =>
    new Promise((resolve) => {
      let out = '';
      let done = false;
      const fin = (v: { name: string; content: Buffer } | null) => { if (!done) { done = true; resolve(v); } };
      let child;
      try {
        child = spawn(exe, ['-c', script, tmp, wantName], { windowsHide: true });
      } catch {
        fin(null);
        return;
      }
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {              } fin(null); }, 20_000);
      child.stdout?.on('data', (d) => { if (out.length < 220 * 1024 * 1024) out += String(d); });
      child.on('error', () => { clearTimeout(timer); fin(null); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) { fin(null); return; }
        const nl = out.indexOf('\n');
        if (nl < 0) { fin(null); return; }
        const name = out.slice(0, nl);
        try {
          resolve({ name, content: Buffer.from(out.slice(nl + 1), 'base64') });
        } catch {
          resolve(null);
        }
      });
    });
  try {
                                                                               
    return (await tryOne('python3')) || (await tryOne('python'));
  } finally {
    try { await fsp.rm(tmp, { force: true }); } catch {              }
  }
}

                                                                                  
                                                                               
                                                                        
async function extractFromPypiDist(
  distBuf: Buffer,
  filename: string,
  wantFile: string,
  dir: string,
  log: RunLog,
): Promise<{ found: { name: string; content: Buffer } | null; usedFallback: boolean; note?: string }> {
  const fn = filename.toLowerCase();
  const want = wantFile.replace(/^\.?\//, '');
  if (fn.endsWith('.whl') || fn.endsWith('.zip') || fn.endsWith('.egg')) {
    let found = zipExtractFile(distBuf, want);
    if (found) return { found, usedFallback: false };
                                                                                    
    log.add('zip reader missed; attempting python stdlib fallback');
    found = await pythonZipExtract(distBuf, dir, want);
    if (found) return { found, usedFallback: true, note: 'extracted via host python zipfile fallback (in-process reader missed)' };
    return { found: null, usedFallback: false, note: 'not found in wheel (and python fallback unavailable/miss)' };
  }
  if (fn.endsWith('.tar.gz') || fn.endsWith('.tgz')) {
    try {
      const tar = zlib.gunzipSync(distBuf, { maxOutputLength: 200 * 1024 * 1024 });
                                                                                        
      const found = tarExtractFile(tar, want);
      return { found, usedFallback: false };
    } catch (e) {
      return { found: null, usedFallback: false, note: `sdist gunzip/extract error: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  return { found: null, usedFallback: false, note: `unsupported pypi artifact type for extraction: ${filename}` };
}

// ----------------------------------------------------------------------------
//                   
// ----------------------------------------------------------------------------

export interface ReachabilityInput {
  url: string;
  signature?: string;
  max_requests?: number;
  timeout_ms?: number;
  allow_out_of_scope?: boolean;
  allow_private?: boolean;
  finding_id?: string;
}

interface ProbeAttempt {
  url: string;
  status: number;
  statusText: string;
  timing_ms: number;
  redirect_to?: string;
  error?: string;
}

async function reachabilityProbe(input: ReachabilityInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'reachability');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `reachability_probe ${ctx.findingId || ''}`.trim());

  const url = String(input.url || '').trim();
  const signature = input.signature != null ? String(input.signature) : undefined;
  const maxRequests = Math.min(5, Math.max(1, Number(input.max_requests) || 3));
  const timeoutMs = Math.min(60_000, Math.max(1_000, Number(input.timeout_ms) || 15_000));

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
    return fail(`refused: only http(s) urls are probed (got ${parsed.protocol})`);
  }

                                           
  const verdict = isUrlInScope(ctx.workspaceDir, url);
  log.add(`ROE: configured=${verdict.configured} inScope=${verdict.inScope} (${verdict.reason})`);
  if (verdict.configured && !verdict.inScope && !input.allow_out_of_scope) {
    return fail(`refused by ROE scope: ${verdict.reason}. Pass allow_out_of_scope:true to override (only if the program authorizes it).`, {
      scope: verdict,
    });
  }

                                        
  if (isPrivateHost(parsed.hostname) && !input.allow_private) {
    return fail(`refused: ${parsed.hostname} is a private/loopback/metadata host. Pass allow_private:true to probe internal hosts on purpose.`);
  }

                      
  if (ctx.dryRun) {
    log.section('DRY RUN (no network)');
    log.add(`would GET ${url} (passive, no payload)`);
    log.add(`budget=${maxRequests} request(s), timeout=${timeoutMs}ms${signature ? `, signature="${signature.slice(0, 80)}"` : ''}`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        dryRun: true,
        url,
        plan: {
          method: 'GET',
          passive: true,
          max_requests: maxRequests,
          timeout_ms: timeoutMs,
          signature: signature ?? null,
          roe: verdict,
        },
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

                                                                            
  log.section('probe');
  const attempts: ProbeAttempt[] = [];
  let current = url;
  let final: HttpResult | null = null;
  let lastError: string | undefined;

  for (let i = 0; i < maxRequests; i++) {
                                                                         
                                                                         
    let hop: URL;
    try {
      hop = new URL(current);
    } catch {
      lastError = `invalid redirect url: ${current.slice(0, 120)}`;
      break;
    }
    if (hop.protocol !== 'http:' && hop.protocol !== 'https:') {
      lastError = `redirect to non-http(s): ${hop.protocol}`;
      break;
    }
    if (isPrivateHost(hop.hostname) && !input.allow_private) {
      lastError = `redirect to private host ${hop.hostname} blocked`;
      log.add(lastError);
      break;
    }
    const hopVerdict = isUrlInScope(ctx.workspaceDir, current);
    if (hopVerdict.configured && !hopVerdict.inScope && !input.allow_out_of_scope) {
      lastError = `redirect to out-of-scope host ${hop.hostname} blocked`;
      log.add(lastError);
      break;
    }
    const budget = consumeScopeRequests(ctx.workspaceDir, 1, 'reachability_probe');
    if (!budget.ok) {
      lastError = budget.reason;
      log.add(lastError);
      break;
    }

    let res: HttpResult;
    try {
      res = await passiveGet(current, { timeoutMs, bodyCap: BODY_CAP, signal: ctx.signal });
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      attempts.push({ url: current, status: 0, statusText: '', timing_ms: 0, error: lastError });
      log.add(`GET ${current} -> ERROR ${lastError}`);
      break;
    }

    const loc = res.headers.location;
    const isRedirect = res.status >= 300 && res.status < 400 && loc;
    let redirectTo: string | undefined;
    if (isRedirect) {
      try {
        redirectTo = new URL(String(loc), current).toString();
      } catch {
        redirectTo = undefined;
      }
    }
    attempts.push({ url: current, status: res.status, statusText: res.statusText, timing_ms: res.timingMs, redirect_to: redirectTo });
    log.add(`GET ${current} -> ${res.status} ${res.statusText} (${res.timingMs}ms)${redirectTo ? ` -> ${redirectTo}` : ''}`);

                                                                               
    final = res;
    if (isRedirect && redirectTo && i < maxRequests - 1) {
      current = redirectTo;
      continue;
    }
    break;
  }

  if (!final) {
    return fail(lastError || 'no response (all attempts failed)', { requests_made: attempts.length, attempts });
  }

  const headers = pickHeaders(final.headers);
  const contentType = headers['content-type'];
  const title = extractTitle(final.body, contentType);

                                                                                 
                                                                       
  let signatureFound: boolean | undefined;
  let signatureWhere: string | undefined;
  if (signature) {
    const headerBlob = Object.entries(final.headers)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
      .join('\n');
    const bodyText = final.body.toString('latin1', 0, Math.min(final.body.length, BODY_CAP));
    if (headerBlob.includes(signature)) {
      signatureFound = true;
      signatureWhere = 'headers';
    } else if (bodyText.includes(signature)) {
      signatureFound = true;
      signatureWhere = 'body';
    } else {
      signatureFound = false;
    }
    log.add(`signature "${signature.slice(0, 80)}" found=${signatureFound}${signatureWhere ? ` in ${signatureWhere}` : ''}`);
  }

  log.add(`final status=${final.status} title=${title ? JSON.stringify(title) : '(none)'} body_bytes=${final.body.length}${final.truncated ? '+ (truncated)' : ''}`);
  await log.flush();

  const result = {
    ok: true,
    url,
    final_url: attempts.length ? attempts[attempts.length - 1].url : url,
    reachable: final.status > 0,
    status: final.status,
    status_text: final.statusText,
    headers,
    timing_ms: final.timingMs,
    title,
    signature: signature ?? undefined,
    signature_found: signatureFound,
    signature_where: signatureWhere,
    body_bytes: final.body.length,
    body_truncated: final.truncated,
    requests_made: attempts.length,
    attempts,
    roe: { configured: verdict.configured, in_scope: verdict.inScope, reason: verdict.reason },
    note: 'passive GET only — no payload was sent',
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
  };
  return JSON.stringify(result, null, 2);
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export interface FingerprintInput {
  ecosystem: 'npm' | 'pypi';
  name: string;
  version?: string;
  file?: string;
  symbol?: string;
                                                                                 
                                                                                
                                                                                
  source_repo?: string;                
  source_ref?: string;                             
  finding_id?: string;
}

                                                                       
                                                                                  
                                                                                   
function tarExtractFile(tar: Buffer, wantName: string): { name: string; content: Buffer } | null {
  const want = wantName.replace(/^\.?\//, '').replace(/\\/g, '/');
  let off = 0;
  let pendingLongName: string | null = null;
  const readStr = (start: number, len: number): string => {
    let end = start;
    const limit = start + len;
    while (end < limit && tar[end] !== 0) end++;
    return tar.toString('utf-8', start, end);
  };
  const readOctal = (start: number, len: number): number => {
    const s = readStr(start, len).trim();
    if (!s) return 0;
    const n = parseInt(s, 8);
    return Number.isFinite(n) ? n : 0;
  };
  while (off + 512 <= tar.length) {
                                                      
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (tar[off + i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    let name = readStr(off, 100);
    const size = readOctal(off + 124, 12);
    const typeFlag = String.fromCharCode(tar[off + 156] || 0);
                                                                  
    const prefix = readStr(off + 345, 155);
    if (prefix && typeFlag !== 'L' && typeFlag !== 'K') name = prefix + '/' + name;
    if (pendingLongName) {
      name = pendingLongName;
      pendingLongName = null;
    }

    const dataStart = off + 512;
    const padded = Math.ceil(size / 512) * 512;

                                                                                 
                                   
    if (typeFlag === 'L' || typeFlag === 'K') {
      const longName = tar.toString('utf-8', dataStart, dataStart + size).replace(/\0+$/, '');
      if (typeFlag === 'L') pendingLongName = longName;
      off = dataStart + padded;
      continue;
    }

    const norm = name.replace(/^\.?\//, '').replace(/\\/g, '/');
                                                                      
    const isFile = typeFlag === '0' || typeFlag === '\u0000' || typeFlag === '';
    if (isFile && (norm === want || norm.endsWith('/' + want) || norm.endsWith(want))) {
      if (dataStart + size > tar.length) return null;
      return { name: norm, content: tar.subarray(dataStart, dataStart + size) };
    }
    off = dataStart + padded;
  }
  return null;
}

interface FpResult {
  ok: boolean;
  ecosystem: string;
  name: string;
  version?: string;
  artifact_url?: string;
  declared_integrity?: Record<string, string | undefined>;
  computed_sha256?: string;
  integrity_match?: boolean | string;
  file_present?: boolean | string;
  symbol_present?: boolean | string;
  source_diff?: LineDiff & { source_url?: string; shipped_entry?: string } | { error: string };
  artifacts?: Array<Record<string, unknown>>;
  error?: string;
  note?: string;
  artifactsDir?: string;
  runLogPath?: string;
}

                                                                              
                                                                              
                                                                                 
                                                                              
async function computeSourceDiff(
  input: FingerprintInput,
  shipped: { name: string; content: Buffer } | null,
  signal: AbortSignal | undefined,
  log: RunLog,
): Promise<FpResult['source_diff'] | undefined> {
  if (!input.source_repo || !input.source_ref) return undefined;
  if (!input.file) return { error: 'source_diff needs `file` (the path to compare) alongside source_repo + source_ref' };
  log.section('source diff (shipped vs source)');
  if (!shipped) {
    log.add('cannot diff: file was not extracted from the shipped artifact');
    return { error: 'shipped file not extracted (see file_present) — nothing to diff against source' };
  }
  const raw = await fetchGithubRaw(input.source_repo, input.source_ref, input.file, signal);
  log.add(`source: ${raw.url} -> ${raw.ok ? 'ok' : raw.error}`);
  if (!raw.ok) return { error: raw.error, source_url: raw.url } as { error: string };
  const diff = lineDiff(raw.text, shipped.content.toString('utf-8'));
  log.add(`source_diff: changed=${diff.changed} similarity=${diff.similarity_pct}% +${diff.added_lines}/-${diff.removed_lines}`);
  return { ...diff, source_url: raw.url, shipped_entry: shipped.name };
}

async function fingerprintNpm(
  input: FingerprintInput,
  ctx: BountyCtx,
  dir: string,
  log: RunLog,
): Promise<FpResult> {
  const name = String(input.name || '').trim();
                                                        
  const encoded = name.startsWith('@') ? '@' + encodeURIComponent(name.slice(1)) : encodeURIComponent(name);
  const metaUrl = `https://registry.npmjs.org/${encoded}`;
  log.section('npm metadata');
  log.add(`GET ${metaUrl}`);

  let meta: any;
  try {
    const r = await fetchBuffer(metaUrl, { timeoutMs: 20_000, cap: META_CAP, signal: ctx.signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ' (metadata truncated!)' : ''}`);
    if (r.status !== 200) {
      return { ok: false, ecosystem: 'npm', name, error: `npm registry returned ${r.status} for ${name}` };
    }
    meta = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, ecosystem: 'npm', name, error: `npm metadata fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }

                                                               
  let version = input.version ? String(input.version).trim() : '';
  if (version && version.toLowerCase() === 'latest') version = '';
  if (!version) version = meta?.['dist-tags']?.latest || '';
  const vmeta = version ? meta?.versions?.[version] : undefined;
  if (!version || !vmeta) {
    const available = meta?.versions ? Object.keys(meta.versions).slice(-10) : [];
    return { ok: false, ecosystem: 'npm', name, version: version || undefined, error: `version "${input.version || 'latest'}" not found`, note: `recent versions: ${available.join(', ')}` };
  }

  const dist = vmeta.dist || {};
  const tarball = String(dist.tarball || '');
  const declared = {
    integrity: dist.integrity ? String(dist.integrity) : undefined,                       
    shasum: dist.shasum ? String(dist.shasum) : undefined,                     
  };
  log.add(`version=${version} tarball=${tarball}`);
  log.add(`declared integrity=${declared.integrity || '(none)'} shasum=${declared.shasum || '(none)'}`);

  if (!tarball) {
    return { ok: false, ecosystem: 'npm', name, version, error: 'no dist.tarball in version metadata' };
  }

                                   
  log.section('download tarball');
  let tgz: Buffer;
  let truncated = false;
  try {
    const r = await fetchBuffer(tarball, { timeoutMs: 60_000, cap: DL_CAP, signal: ctx.signal });
    if (r.status !== 200) {
      return { ok: false, ecosystem: 'npm', name, version, artifact_url: tarball, error: `tarball download returned ${r.status}` };
    }
    tgz = r.body;
    truncated = r.truncated;
  } catch (e) {
    return { ok: false, ecosystem: 'npm', name, version, artifact_url: tarball, error: `tarball download failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  log.add(`downloaded ${tgz.length} bytes${truncated ? ` (TRUNCATED at ${DL_CAP}, integrity will not match)` : ''}`);

  const computedSha256 = sha256(tgz);
  log.add(`computed sha256=${computedSha256}`);

                                                         
  let integrityMatch: boolean | string = 'not_checked';
  if (truncated) {
    integrityMatch = 'download_truncated';
  } else if (declared.integrity && /^sha512-/.test(declared.integrity)) {
    const want = declared.integrity.slice('sha512-'.length);
    const got = crypto.createHash('sha512').update(tgz).digest('base64');
    integrityMatch = got === want;
    log.add(`sha512 declared(base64)=${want.slice(0, 24)}… computed=${got.slice(0, 24)}… match=${integrityMatch}`);
  } else if (declared.shasum && /^[0-9a-f]{40}$/i.test(declared.shasum)) {
    const got = crypto.createHash('sha1').update(tgz).digest('hex');
    integrityMatch = got.toLowerCase() === declared.shasum.toLowerCase();
    log.add(`sha1 declared=${declared.shasum} computed=${got} match=${integrityMatch}`);
  }

                                                                                   
                                                   
  let filePresent: boolean | string | undefined;
  let symbolPresent: boolean | string | undefined;
  let extracted: { name: string; content: Buffer } | null = null;
  if (input.file) {
    const want = String(input.file).trim();
    log.section('extract file');
    log.add(`looking for "${want}" in tarball`);
    if (truncated) {
      filePresent = 'download_truncated';
      symbolPresent = 'download_truncated';
      log.add('skipped extraction: download was truncated');
    } else {
      try {
        const tar = zlib.gunzipSync(tgz, { maxOutputLength: 200 * 1024 * 1024 });
                                                                           
        extracted =
          tarExtractFile(tar, want) ||
          tarExtractFile(tar, 'package/' + want.replace(/^\.?\//, ''));
        filePresent = !!extracted;
        log.add(`file_present=${filePresent}${extracted ? ` (entry ${extracted.name}, ${extracted.content.length} bytes)` : ''}`);
        if (extracted && input.symbol) {
          const sym = String(input.symbol);
                                                                                      
          const text = extracted.content.toString('utf-8');
          symbolPresent = text.includes(sym);
          log.add(`symbol "${sym.slice(0, 80)}" present=${symbolPresent}`);
        } else if (input.symbol) {
          symbolPresent = false;                                             
        }
      } catch (e) {
        filePresent = `extract_error: ${e instanceof Error ? e.message : String(e)}`;
        log.add(`extraction error: ${filePresent}`);
      }
    }
  }

                                                                   
  const sourceDiff = truncated ? undefined : await computeSourceDiff(input, extracted, ctx.signal, log);

                                             
  const metaOut = {
    ecosystem: 'npm',
    name,
    version,
    artifact_url: tarball,
    declared_integrity: declared,
    computed_sha256: computedSha256,
    integrity_match: integrityMatch,
    downloaded_bytes: tgz.length,
    download_truncated: truncated,
    file: input.file ? String(input.file) : undefined,
    file_present: filePresent,
    symbol: input.symbol ? String(input.symbol) : undefined,
    symbol_present: symbolPresent,
    source_diff: sourceDiff,
    fetched_at: ts(),
  };
  try {
    await fsp.writeFile(path.join(dir, 'fingerprint.json'), JSON.stringify(metaOut, null, 2), 'utf-8');
  } catch {
                     
  }

  return {
    ok: integrityMatch === true || integrityMatch === 'not_checked',
    ecosystem: 'npm',
    name,
    version,
    artifact_url: tarball,
    declared_integrity: declared,
    computed_sha256: computedSha256,
    integrity_match: integrityMatch,
    file_present: filePresent,
    symbol_present: symbolPresent,
    source_diff: sourceDiff,
    note: truncated ? `download truncated at ${DL_CAP} bytes — integrity not verifiable` : undefined,
  };
}

async function fingerprintPypi(
  input: FingerprintInput,
  ctx: BountyCtx,
  dir: string,
  log: RunLog,
): Promise<FpResult> {
  const name = String(input.name || '').trim();
  const version = input.version ? String(input.version).trim() : '';
                                                                          
                                                                       
  const metaUrl = version && version.toLowerCase() !== 'latest'
    ? `https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`
    : `https://pypi.org/pypi/${encodeURIComponent(name)}/json`;
  log.section('pypi metadata');
  log.add(`GET ${metaUrl}`);

  let meta: any;
  try {
    const r = await fetchBuffer(metaUrl, { timeoutMs: 20_000, cap: META_CAP, signal: ctx.signal, accept: 'application/json' });
    log.add(`status=${r.status}${r.truncated ? ' (metadata truncated!)' : ''}`);
    if (r.status !== 200) {
      return { ok: false, ecosystem: 'pypi', name, version: version || undefined, error: `pypi returned ${r.status} for ${name}${version ? `@${version}` : ''}` };
    }
    meta = JSON.parse(r.body.toString('utf-8'));
  } catch (e) {
    return { ok: false, ecosystem: 'pypi', name, error: `pypi metadata fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }

  const resolvedVersion = meta?.info?.version || version || '';
  const urls: any[] = Array.isArray(meta?.urls) ? meta.urls : [];
  if (urls.length === 0) {
    return { ok: false, ecosystem: 'pypi', name, version: resolvedVersion || undefined, error: 'no distribution files listed for this version' };
  }

  const artifacts = urls.map((u) => ({
    filename: String(u.filename || ''),
    packagetype: String(u.packagetype || ''),                       
    url: String(u.url || ''),
    size: typeof u.size === 'number' ? u.size : undefined,
    declared_sha256: u?.digests?.sha256 ? String(u.digests.sha256) : undefined,
    declared_md5: u?.digests?.md5 ? String(u.digests.md5) : undefined,
  }));
  log.add(`version=${resolvedVersion} files=${artifacts.length}`);
  for (const a of artifacts) log.add(`  ${a.packagetype} ${a.filename} sha256=${a.declared_sha256 || '(none)'} (${a.size ?? '?'} bytes)`);

                                                                                  
                                                
  const chosen =
    artifacts.find((a) => a.packagetype === 'bdist_wheel') ||
    artifacts.find((a) => a.packagetype === 'sdist') ||
    artifacts[0];

  let computedSha256: string | undefined;
  let integrityMatch: boolean | string = 'not_checked';
  let truncated = false;
  let distBuf: Buffer | null = null;
  if (chosen && chosen.url) {
    log.section('download artifact');
    log.add(`GET ${chosen.url}`);
    try {
      const r = await fetchBuffer(chosen.url, { timeoutMs: 60_000, cap: DL_CAP, signal: ctx.signal });
      if (r.status !== 200) {
        integrityMatch = `download_status_${r.status}`;
        log.add(`download returned ${r.status}`);
      } else {
        truncated = r.truncated;
        distBuf = r.body;
        computedSha256 = sha256(r.body);
        log.add(`downloaded ${r.body.length} bytes${truncated ? ` (TRUNCATED at ${DL_CAP})` : ''}, sha256=${computedSha256}`);
        if (truncated) integrityMatch = 'download_truncated';
        else if (chosen.declared_sha256) integrityMatch = computedSha256.toLowerCase() === chosen.declared_sha256.toLowerCase();
      }
    } catch (e) {
      integrityMatch = `download_error`;
      log.add(`download failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

                                                                                  
                                                                                
  let filePresent: boolean | string | undefined;
  let symbolPresent: boolean | string | undefined;
  let extracted: { name: string; content: Buffer } | null = null;
  let extractNote: string | undefined;
  if (input.file) {
    const want = String(input.file).trim();
    log.section('extract file');
    log.add(`looking for "${want}" in ${chosen?.filename || 'artifact'}`);
    if (!distBuf || truncated) {
      filePresent = truncated ? 'download_truncated' : 'not_downloaded';
      if (input.symbol) symbolPresent = filePresent;
      log.add(`skipped extraction: ${filePresent}`);
    } else {
      const ex = await extractFromPypiDist(distBuf, chosen?.filename || '', want, dir, log);
      extracted = ex.found;
      extractNote = ex.note;
      filePresent = ex.found ? true : (ex.note || false);
      log.add(`file_present=${ex.found ? `true (entry ${ex.found.name}, ${ex.found.content.length} bytes${ex.usedFallback ? ', via python fallback' : ''})` : `false${ex.note ? ` — ${ex.note}` : ''}`}`);
      if (ex.found && input.symbol) {
        const sym = String(input.symbol);
                                                                               
        symbolPresent = ex.found.content.toString('utf-8').includes(sym);
        log.add(`symbol "${sym.slice(0, 80)}" present=${symbolPresent}`);
      } else if (input.symbol) {
        symbolPresent = false;
      }
    }
  }

                                                                   
  const sourceDiff = truncated ? undefined : await computeSourceDiff(input, extracted, ctx.signal, log);

  const metaOut = {
    ecosystem: 'pypi',
    name,
    version: resolvedVersion,
    chosen_artifact: chosen?.url,
    chosen_filename: chosen?.filename,
    artifacts,
    computed_sha256: computedSha256,
    integrity_match: integrityMatch,
    download_truncated: truncated,
    file: input.file ? String(input.file) : undefined,
    file_present: filePresent,
    symbol: input.symbol ? String(input.symbol) : undefined,
    symbol_present: symbolPresent,
    source_diff: sourceDiff,
    fetched_at: ts(),
  };
  try {
    await fsp.writeFile(path.join(dir, 'fingerprint.json'), JSON.stringify(metaOut, null, 2), 'utf-8');
  } catch {
                     
  }

  return {
    ok: integrityMatch === true || integrityMatch === 'not_checked',
    ecosystem: 'pypi',
    name,
    version: resolvedVersion,
    artifact_url: chosen?.url,
    declared_integrity: chosen ? { sha256: chosen.declared_sha256, md5: chosen.declared_md5 } : undefined,
    computed_sha256: computedSha256,
    integrity_match: integrityMatch,
    file_present: filePresent,
    symbol_present: symbolPresent,
    source_diff: sourceDiff,
    artifacts,
    note: ['integrity verified for the chosen wheel/sdist', input.file ? `file/symbol extracted from the ${chosen?.filename?.toLowerCase().endsWith('.whl') ? 'wheel (zip)' : 'distribution'}` : undefined, extractNote]
      .filter(Boolean)
      .join('; '),
  };
}

// ----------------------------------------------------------------------------
//                                                                        
// ----------------------------------------------------------------------------

export interface ArtifactFetchInput {
  ecosystem: 'npm' | 'pypi' | 'url';
  name?: string;
  version?: string;
  url?: string;
  finding_id?: string;
}

                                                                                 
async function writeArtifact(dir: string, filename: string, buf: Buffer): Promise<string> {
  const safe = slugSafe(filename) || 'artifact.bin';
  const out = path.join(dir, safe);
  await fsp.writeFile(out, buf);
  return out;
}

async function artifactFetch(input: ArtifactFetchInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'artifact');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `artifact_fetch ${ctx.findingId || ''}`.trim());

  const ecosystem = String(input.ecosystem || '').trim().toLowerCase();
  const fail = async (error: string, extra: Record<string, unknown> = {}) => {
    log.add(`REFUSED/ERROR: ${error}`);
    await log.flush();
    return JSON.stringify({ ok: false, ecosystem, error, ...extra, runLogPath: path.join(dir, RUNLOG) }, null, 2);
  };

  if (ecosystem !== 'npm' && ecosystem !== 'pypi' && ecosystem !== 'url') {
    return fail(`unsupported ecosystem "${input.ecosystem}" (expected 'npm' | 'pypi' | 'url')`);
  }

                                                                              
  if (ecosystem === 'url') {
    const url = String(input.url || '').trim();
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return fail(`invalid url: ${url.slice(0, 120)}`);
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return fail(`refused non-http(s) url: ${u.protocol}`);
                                                                                    
    if (isPrivateHost(u.hostname)) return fail(`refused: ${u.hostname} is a private/loopback/metadata host`);

    if (ctx.dryRun) {
      log.section('DRY RUN (no network)');
      log.add(`would GET ${url} (<=${URL_DL_CAP} bytes), sha256 it, and save under the finding dir.`);
      await log.flush();
      return JSON.stringify({ ok: true, dryRun: true, ecosystem, plan: { url, cap_bytes: URL_DL_CAP }, runLogPath: path.join(dir, RUNLOG) }, null, 2);
    }

    log.section('download url artifact');
    log.add(`GET ${url}`);
    let body: Buffer;
    let truncated = false;
    let finalUrl = url;
    try {
      const r = await fetchBuffer(url, { timeoutMs: 120_000, cap: URL_DL_CAP, signal: ctx.signal });
      if (r.status !== 200) return fail(`download returned ${r.status}`, { url });
      body = r.body;
      truncated = r.truncated;
      finalUrl = r.finalUrl;
    } catch (e) {
      return fail(`download failed: ${e instanceof Error ? e.message : String(e)}`, { url });
    }
    if (truncated) return fail(`artifact exceeds the ${URL_DL_CAP} byte cap (50MB) — refusing a partial download`, { url, downloaded_bytes: body.length });

    const digest = sha256(body);
    const fname = decodeURIComponent(u.pathname.split('/').pop() || '') || 'artifact.bin';
    let artifactPath: string;
    try {
      artifactPath = await writeArtifact(dir, fname, body);
    } catch (e) {
      return fail(`could not write artifact: ${e instanceof Error ? e.message : String(e)}`);
    }
    log.add(`saved ${artifactPath} (${body.length} bytes) sha256=${digest}`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        ecosystem: 'url',
        artifact_path: artifactPath,
        sha256: digest,
        declared_integrity: null,                                                   
        provenance: { registry: 'url', url: finalUrl, version: input.version ? String(input.version) : undefined },
        bytes: body.length,
        artifactsDir: dir,
        runLogPath: path.join(dir, RUNLOG),
        note: 'arbitrary URL download — no registry integrity to compare; sha256 is computed over the bytes received.',
      },
      null,
      2,
    );
  }

                                                              
  const name = String(input.name || '').trim();
  if (!name) return fail(`name is required for ecosystem '${ecosystem}'`);

  if (ctx.dryRun) {
    const metaUrl =
      ecosystem === 'npm'
        ? `https://registry.npmjs.org/${name.startsWith('@') ? '@' + encodeURIComponent(name.slice(1)) : encodeURIComponent(name)}`
        : `https://pypi.org/pypi/${encodeURIComponent(name)}/json`;
    log.section('DRY RUN (no network)');
    log.add(`would resolve ${metaUrl} @ "${input.version || 'latest'}", download the published artifact, sha256 it, and save under the finding dir.`);
    await log.flush();
    return JSON.stringify(
      { ok: true, dryRun: true, ecosystem, name, version: input.version || 'latest', plan: { metadata_url: metaUrl, will_download_artifact: true }, runLogPath: path.join(dir, RUNLOG) },
      null,
      2,
    );
  }

  log.section(`${ecosystem} resolve`);
  let art: ResolvedArtifact;
  let registry: string;
  if (ecosystem === 'npm') {
    const res = await resolveNpm(name, input.version, ctx.signal, log);
    if (!res.ok) return fail(res.error, res.note ? { note: res.note } : {});
    art = res.art;
    registry = 'registry.npmjs.org';
  } else {
    const res = await resolvePypi(name, input.version, ctx.signal, log);
    if (!res.ok) return fail(res.error);
    art = res.art;
    registry = 'pypi.org';
  }
  log.add(`resolved version=${art.version} url=${art.url}`);

  log.section('download artifact');
  log.add(`GET ${art.url}`);
  let body: Buffer;
  let truncated = false;
  try {
    const r = await fetchBuffer(art.url, { timeoutMs: 120_000, cap: DL_CAP, signal: ctx.signal });
    if (r.status !== 200) return fail(`artifact download returned ${r.status}`, { artifact_url: art.url, version: art.version });
    body = r.body;
    truncated = r.truncated;
  } catch (e) {
    return fail(`artifact download failed: ${e instanceof Error ? e.message : String(e)}`, { artifact_url: art.url });
  }
  if (truncated) return fail(`artifact exceeds the ${DL_CAP} byte cap — refusing a partial download`, { artifact_url: art.url, downloaded_bytes: body.length });

  const digest = sha256(body);
  let artifactPath: string;
  try {
    artifactPath = await writeArtifact(dir, art.filename, body);
  } catch (e) {
    return fail(`could not write artifact: ${e instanceof Error ? e.message : String(e)}`);
  }

                                                                                 
  let integrityMatch: boolean | string = 'not_checked';
  const declared = art.declared;
  if (ecosystem === 'npm') {
    if (declared.integrity && /^sha512-/.test(declared.integrity)) {
      integrityMatch = crypto.createHash('sha512').update(body).digest('base64') === declared.integrity.slice('sha512-'.length);
    } else if (declared.shasum && /^[0-9a-f]{40}$/i.test(declared.shasum)) {
      integrityMatch = crypto.createHash('sha1').update(body).digest('hex').toLowerCase() === declared.shasum.toLowerCase();
    }
  } else if (declared.sha256 && /^[0-9a-f]{64}$/i.test(declared.sha256)) {
    integrityMatch = digest.toLowerCase() === declared.sha256.toLowerCase();
  }
  log.add(`saved ${artifactPath} (${body.length} bytes) sha256=${digest} integrity_match=${integrityMatch}`);
  await log.flush();

  return JSON.stringify(
    {
      ok: true,
      ecosystem,
      artifact_path: artifactPath,
      sha256: digest,
      declared_integrity: declared,
      integrity_match: integrityMatch,
      provenance: { registry, url: art.url, version: art.version },
      filename: art.filename,
      bytes: body.length,
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    },
    null,
    2,
  );
}

async function artifactFingerprint(input: FingerprintInput, ctx: BountyCtx): Promise<string> {
  const fd = resolveFindingDir(ctx, 'fingerprint');
  if ('err' in fd) return JSON.stringify({ ok: false, error: fd.err });
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `artifact_fingerprint ${ctx.findingId || ''}`.trim());

  const ecosystem = String(input.ecosystem || '').trim().toLowerCase();
  const name = String(input.name || '').trim();

  if (!name) {
    log.add('REFUSED: name required');
    await log.flush();
    return JSON.stringify({ ok: false, error: 'name is required' });
  }
  if (ecosystem !== 'npm' && ecosystem !== 'pypi') {
    log.add(`REFUSED: unsupported ecosystem ${ecosystem}`);
    await log.flush();
    return JSON.stringify({ ok: false, error: `unsupported ecosystem "${input.ecosystem}" (v1 supports 'npm' and 'pypi')` });
  }

  if (ctx.dryRun) {
    const metaUrl =
      ecosystem === 'npm'
        ? `https://registry.npmjs.org/${name.startsWith('@') ? '@' + encodeURIComponent(name.slice(1)) : encodeURIComponent(name)}`
        : `https://pypi.org/pypi/${encodeURIComponent(name)}/json`;
    const willDiff = !!(input.source_repo && input.source_ref && input.file);
    log.section('DRY RUN (no network)');
    log.add(`would fetch ${metaUrl}, resolve version "${input.version || 'latest'}", download the published artifact, and verify integrity.`);
    if (willDiff) log.add(`would also fetch ${input.file} from github raw ${input.source_repo}@${input.source_ref} and line-diff it against the shipped file.`);
    await log.flush();
    return JSON.stringify(
      {
        ok: true,
        dryRun: true,
        ecosystem,
        name,
        version: input.version || 'latest',
        plan: {
          metadata_url: metaUrl,
          will_download_artifact: true,
          will_extract_file: !!input.file,
          will_check_symbol: !!input.symbol,
          will_source_diff: willDiff,
          source: willDiff ? { repo: input.source_repo, ref: input.source_ref, file: input.file } : undefined,
        },
        runLogPath: path.join(dir, RUNLOG),
      },
      null,
      2,
    );
  }

  let result: FpResult;
  try {
    if (ecosystem === 'npm') result = await fingerprintNpm(input, ctx, dir, log);
    else result = await fingerprintPypi(input, ctx, dir, log);
  } catch (e) {
    result = { ok: false, ecosystem, name, error: `artifact_fingerprint crashed: ${e instanceof Error ? e.message : String(e)}` };
  }

  result.artifactsDir = dir;
  result.runLogPath = path.join(dir, RUNLOG);
  log.add(`done: ok=${result.ok} integrity_match=${String(result.integrity_match)}`);
  await log.flush();
  return JSON.stringify(result, null, 2);
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export const RECON_TOOL_DEFS = [
  {
    name: 'reachability_probe',
    description:
      "PASSIVELY confirm a bounty target path is alive WITHOUT attacking it. Sends at most max_requests plain GET requests (no payloads, ever), following redirects, and reports liveness, status, key response headers (server/x-powered-by/via/x-aspnet-version/content-type, set-cookie NAMES only), response timing, the HTML <title>, and whether an optional `signature` string (e.g. a version banner) appears in the headers or first 64KB of body. Enforces the ROE scope (refuses out-of-scope hosts unless allow_out_of_scope) and blocks private/loopback/metadata hosts (unless allow_private). Use this to verify a finding's target responds and matches a fingerprint before/after deeper work — it is liveness + provenance, NOT an exploit. Writes a verbatim run-log under .apexbounty/<finding_id>/. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The http(s) URL to probe (a specific path is fine).' },
        signature: { type: 'string', description: 'Optional string to look for in the response (e.g. a version banner, header value, or marker). Reported as signature_found.' },
        max_requests: { type: 'number', description: 'Max passive GETs incl. redirect hops (default 3, cap 5).' },
        timeout_ms: { type: 'number', description: 'Per-request timeout in ms (default 15000, max 60000).' },
        allow_out_of_scope: { type: 'boolean', description: 'Override the ROE allowlist to probe an out-of-scope host (only if the program authorizes it).' },
        allow_private: { type: 'boolean', description: 'Override the private/loopback/metadata-host guard to probe an internal host on purpose.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the plan without sending any request.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'artifact_fetch',
    description:
      "Pull the vendor's SHIPPED artifact and save it to the finding dir (the standalone download step). For ecosystem 'npm'/'pypi': resolves the registry metadata for name@version (or 'latest'), downloads the published tarball/wheel|sdist (capped ~30MB), computes sha256, and (when the registry declares one) reports integrity_match. For ecosystem 'url': downloads an arbitrary http(s) release artifact (size cap 50MB; private/loopback/metadata hosts refused) and sha256's it. Returns { ok, artifact_path, sha256, declared_integrity, integrity_match?, provenance:{registry,url,version} }. Read-only network; bytes are saved as untrusted DATA (never executed). Use artifact_fingerprint when you also want file/symbol extraction or a shipped-vs-source diff. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', enum: ['npm', 'pypi', 'url'], description: "'npm' | 'pypi' (resolve via registry) or 'url' (download an arbitrary release artifact)." },
        name: { type: 'string', description: 'npm/pypi: package name (npm scoped names like @scope/pkg are supported).' },
        version: { type: 'string', description: "npm/pypi: specific version, or 'latest'/omitted. For 'url', recorded as provenance only." },
        url: { type: 'string', description: "ecosystem 'url' only: the http(s) artifact URL to download (<=50MB)." },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the plan without fetching anything.' },
      },
      required: ['ecosystem'],
    },
  },
  {
    name: 'artifact_fingerprint',
    description:
      "Prove the vendor's SHIPPED artifact matches the source you tested (\"shipped == tested\"). For an npm or pypi package, fetches the registry metadata, resolves the version (or 'latest'), downloads the published artifact (npm tarball / pypi wheel|sdist, capped ~30MB), computes its sha256, and verifies it against the registry's DECLARED integrity (npm dist.integrity sha512 or dist.shasum sha1; pypi digests.sha256). Pass `file` (a path within the package) + optional `symbol` to extract just that file from what ships and confirm the symbol is present — works for npm tarballs, pypi wheels (in-process zip reader; honest-noted python-stdlib fallback if it misses), and pypi sdists (.tar.gz). For a real shipped-vs-SOURCE verdict, also pass `source_repo` (owner/repo) + `source_ref` (commit/tag/branch): the same `file` is fetched from GitHub raw at that ref and line-diffed against the shipped file, returning source_diff:{changed, similarity_pct, added_lines, removed_lines, hunk_preview} so you can say \"the shipped sink == the source I tested (NN% match)\". Returns integrity_match + file_present/symbol_present + source_diff; writes fingerprint.json + a run-log. Read-only network; treats all fetched bytes as untrusted data. Set dry_run to preview.",
    input_schema: {
      type: 'object',
      properties: {
        ecosystem: { type: 'string', enum: ['npm', 'pypi'], description: 'Package ecosystem.' },
        name: { type: 'string', description: 'Package name (npm scoped names like @scope/pkg are supported).' },
        version: { type: 'string', description: "Specific version, or 'latest'/omitted for the latest published version." },
        file: { type: 'string', description: 'A path within the package to extract (e.g. "dist/index.js" or "src/foo/bar.py"). npm tarball, pypi wheel (zip) and sdist (.tar.gz) are all supported.' },
        symbol: { type: 'string', description: 'An identifier/string to grep for inside the extracted file. Reported as symbol_present.' },
        source_repo: { type: 'string', description: 'Optional "owner/repo" on GitHub. With source_ref + file, fetches the same file from raw.githubusercontent.com and diffs it against the shipped file.' },
        source_ref: { type: 'string', description: 'Optional commit SHA / tag / branch to fetch the source `file` at (required for source_diff).' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the plan without fetching anything.' },
      },
      required: ['ecosystem', 'name'],
    },
  },
] as const;

export const RECON_TOOL_NAMES: Set<string> = new Set(RECON_TOOL_DEFS.map((t) => t.name as string));

                                                                                  
export async function runReconTool(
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
    if (name === 'reachability_probe') return await reachabilityProbe(input as unknown as ReachabilityInput, withId);
    if (name === 'artifact_fetch') return await artifactFetch(input as unknown as ArtifactFetchInput, withId);
    if (name === 'artifact_fingerprint') return await artifactFingerprint(input as unknown as FingerprintInput, withId);
    return JSON.stringify({ ok: false, error: `unknown recon tool ${name}` });
  } catch (e) {
    return JSON.stringify({ ok: false, error: `${name} crashed: ${e instanceof Error ? e.message : String(e)}` }, null, 2);
  }
}

                                                                               
                                                                           
