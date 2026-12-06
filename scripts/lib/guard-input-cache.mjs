                                                
  
                                                                              
                                                                                
                                                                               
                                                                                
  
                                                                             
                                      
                 
                                                             
                                                                                
                                 
                                              
                                                                 
                                                                                
                                                                             
                                                              
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const GUARD_CACHE_SCHEMA = 'guard_input_cache_v1';

                                                                        
export const UNCACHEABLE_GUARD_PATTERNS = Object.freeze([
  /packaged/i,
  /stress/i,
  /smoke/i,
  /self-test/i,
  /^check:incident-closeout$/,
  /^check:publish-provenance$/,
  /^check:release-/,
  /^check:version-compliance$/,
  /^check:memory-headers-fresh$/,
  /^check:apex-dev-public-readiness$/,
  /^check:low-impact/,
  /^check:app-doctor/,
]);

export function guardIsCacheable(id, wallClockSensitive = []) {
  if (wallClockSensitive.includes(id)) return false;
  return !UNCACHEABLE_GUARD_PATTERNS.some((pattern) => pattern.test(id));
}

                                                                         
export function createDigestCache(root) {
  const memo = new Map();
  return (relative) => {
    if (memo.has(relative)) return memo.get(relative);
    let digest = 'missing';
    try {
      const absolute = path.join(root, relative);
      const stat = fs.statSync(absolute);
      digest = stat.isDirectory()
        ? 'dir'
        : crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    } catch { digest = 'missing'; }
    memo.set(relative, digest);
    return digest;
  };
}

                                                                              
                                                                     
export function createListingCache(root) {
  const memo = new Map();
  return (relative) => {
    if (memo.has(relative)) return memo.get(relative);
    let digest = 'missing';
    try {
      const entries = fs.readdirSync(path.join(root, relative)).sort();
      digest = crypto.createHash('sha256').update(entries.join('\0')).digest('hex');
    } catch { digest = 'missing'; }
    memo.set(relative, digest);
    return digest;
  };
}

                                                                           
                                                                                
                                                                             
                                                                 
export function createExternalCache() {
  const memo = new Map();
  return (absolute) => {
    if (memo.has(absolute)) return memo.get(absolute);
    let digest = 'missing';
    try {
      const stat = fs.statSync(absolute);
      if (stat.isDirectory()) digest = 'dir';
      else if (stat.size > 1_000_000) digest = `large:${stat.size}:${Math.round(stat.mtimeMs)}`;
      else digest = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    } catch { digest = 'missing'; }
    memo.set(absolute, digest);
    return digest;
  };
}

export function readTraceDirectory(traceDir) {
  const files = new Set();
  const dirs = new Set();
  const externals = new Set();
  const reasons = new Set();
  let sawNodeModules = false;
  let traces = 0;
  let entries = [];
  try { entries = fs.readdirSync(traceDir); } catch { return null; }
  for (const entry of entries) {
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(path.join(traceDir, entry), 'utf8')); } catch { continue; }
    traces += 1;
    for (const file of parsed.files || []) files.add(file);
    for (const dir of parsed.dirs || []) dirs.add(dir);
    for (const external of parsed.externals || []) externals.add(external);
    for (const reason of parsed.reasons || []) reasons.add(reason);
    if (parsed.sawNodeModules) sawNodeModules = true;
  }
  if (!traces) return null;
  return { files: [...files].sort(), dirs: [...dirs].sort(), externals: [...externals].sort(), reasons: [...reasons], sawNodeModules };
}

export function fingerprintFromTrace(trace, context) {
  if (!trace || trace.reasons.length > 0 || trace.files.length === 0) return null;
  return Object.freeze({
    schema: GUARD_CACHE_SCHEMA,
    invocation: context.invocation,
    nodeVersion: context.nodeVersion,
    policyDigest: context.policyDigest,
    lockfile: trace.sawNodeModules ? context.digestOf('package-lock.json') : null,
    files: trace.files.map((file) => [file, context.digestOf(file)]),
    dirs: trace.dirs.map((dir) => [dir, context.listingOf(dir)]),
    externals: (trace.externals || []).map((external) => [external, context.externalOf(external)]),
  });
}

                                                                           
export function fingerprintMatches(entry, context) {
  if (!entry || entry.schema !== GUARD_CACHE_SCHEMA) return false;
  if (entry.invocation !== context.invocation) return false;
  if (entry.nodeVersion !== context.nodeVersion) return false;
  if (entry.policyDigest !== context.policyDigest) return false;
  if (entry.lockfile !== null && entry.lockfile !== context.digestOf('package-lock.json')) return false;
  if (!Array.isArray(entry.files) || entry.files.length === 0) return false;
  for (const [file, digest] of entry.files) {
    if (context.digestOf(file) !== digest) return false;
  }
  for (const [dir, digest] of entry.dirs || []) {
    if (context.listingOf(dir) !== digest) return false;
  }
  for (const [external, digest] of entry.externals || []) {
    if (context.externalOf(external) !== digest) return false;
  }
  return true;
}

export function loadCache(cachePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (parsed?.schema !== GUARD_CACHE_SCHEMA || !parsed.guards || typeof parsed.guards !== 'object') return { schema: GUARD_CACHE_SCHEMA, guards: {} };
    return parsed;
  } catch {
    return { schema: GUARD_CACHE_SCHEMA, guards: {} };
  }
}

export function saveCache(cachePath, cache) {
  const temporary = `${cachePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(cache)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.rmSync(cachePath, { force: true });
    fs.renameSync(temporary, cachePath);
  } finally {
    try { fs.rmSync(temporary, { force: true }); } catch {}
  }
}
