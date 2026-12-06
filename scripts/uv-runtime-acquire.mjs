import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHA256_RE = /^[a-f0-9]{64}$/;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultLockPath = path.join(root, 'scripts', 'uv-runtime-lock.json');

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function pathInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function removeInvalidCacheDirectory(cacheRoot, runtimeDir) {
  if (!pathInside(cacheRoot, runtimeDir)) throw new Error('uv runtime cache target escapes its cache root');
  let stat;
  try {
    stat = fs.lstatSync(runtimeDir);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('invalid uv runtime cache target is not a plain directory');
  }
  fs.rmSync(runtimeDir, { recursive: true, force: false });
}

export function loadUvRuntimeLock(lockPath = defaultLockPath) {
  const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (parsed.schemaVersion !== 'apex_uv_runtime_lock_v1' || !/^\d+\.\d+\.\d+$/.test(String(parsed.version || ''))) {
    throw new Error('uv runtime lock schema or version is invalid');
  }
  return parsed;
}

export function verifyUvArchiveBytes(bytes, target, lock = loadUvRuntimeLock()) {
  const entry = lock.targets?.[target];
  if (!entry || !SHA256_RE.test(String(entry.sha256 || ''))) throw new Error(`uv runtime target ${target} is unavailable`);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > Number(entry.maxArchiveBytes || 0)) {
    throw new Error('uv runtime archive exceeds its bounded size');
  }
  if (sha256(bytes) !== entry.sha256) throw new Error('uv runtime archive digest mismatch');
  return entry;
}

export function verifyUvRuntimeDirectory(runtimeDir, target, lock = loadUvRuntimeLock()) {
  const entry = lock.targets?.[target];
  if (!entry) throw new Error(`uv runtime target ${target} is unavailable`);
  const expectedNames = Object.keys(entry.files || {}).sort();
  const actualEntries = fs.readdirSync(runtimeDir, { withFileTypes: true });
  const actualNames = actualEntries.map((row) => row.name).sort();
  if (
    JSON.stringify(actualNames) !== JSON.stringify(expectedNames)
    || actualEntries.some((row) => !row.isFile() || row.isSymbolicLink())
  ) {
    throw new Error('uv runtime directory contains an unexpected or non-file entry');
  }
  const result = {};
  for (const [name, expected] of Object.entries(entry.files || {})) {
    const file = path.resolve(runtimeDir, name);
    const relative = path.relative(path.resolve(runtimeDir), file);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('uv runtime file escapes target directory');
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== expected.bytes) throw new Error(`uv runtime ${name} shape mismatch`);
    const digest = sha256(fs.readFileSync(file));
    if (digest !== expected.sha256) throw new Error(`uv runtime ${name} digest mismatch`);
    result[name] = { file, sha256: digest };
  }
  if (!result['uv.exe'] || !result['uvx.exe']) throw new Error('uv runtime target lacks uv.exe or uvx.exe');
  return result;
}

export async function acquireVerifiedUvRuntime(options) {
  const lock = options.lock || loadUvRuntimeLock(options.lockPath);
  const entry = lock.targets?.[options.target];
  if (!entry) throw new Error(`uv runtime target ${options.target} is unavailable`);
  const cacheRoot = path.resolve(options.cacheDir);
  const finalDir = path.join(cacheRoot, `${lock.version}-${entry.sha256}`);
  try {
    const files = verifyUvRuntimeDirectory(finalDir, options.target, lock);
    return { runtimeDir: finalDir, files, cacheHit: true };
  } catch {
    removeInvalidCacheDirectory(cacheRoot, finalDir);
  }
  if (typeof options.fetchBytes !== 'function' || typeof options.extractArchive !== 'function') {
    throw new Error('uv runtime acquisition requires injected download and archive extraction functions');
  }
  const bytes = await options.fetchBytes(entry.url, Number(entry.maxArchiveBytes));
  verifyUvArchiveBytes(bytes, options.target, lock);
  fs.mkdirSync(cacheRoot, { recursive: true });
  const stage = path.join(cacheRoot, `.uv-stage-${process.pid}-${Date.now()}`);
  fs.mkdirSync(stage, { recursive: false });
  try {
    await options.extractArchive(bytes, stage);
    verifyUvRuntimeDirectory(stage, options.target, lock);
    fs.renameSync(stage, finalDir);
                                                                             
                                                                                 
                                                                             
                                                                              
                                                                              
                                                                              
                                               
    const files = verifyUvRuntimeDirectory(finalDir, options.target, lock);
    return { runtimeDir: finalDir, files, cacheHit: false };
  } catch (error) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}
