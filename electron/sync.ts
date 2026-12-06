import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { writeAllSync } from './durableFs.js';

const FORMAT = 'apex-encrypted-sync-v1';
const TRANSACTION_FORMAT = 'apex-sync-import-transaction-v1';

export const ENCRYPTED_SYNC_EXCLUDE = [
  'tokens.bin',
  'accounts.bin',
  'openai-accounts.bin',
  'codex-auth-recovery.json',
  'github-accounts.bin',
  'dxt-connector-secrets.bin',
  'Local State',
  'identities.bin',
  'totp.bin',
  'Cookies',
  'Network',
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'Service Worker',
  'Session Storage',
  'Local Storage',
  'skills',
  'plugins',
  'updates',
  'exports',
  '*.cred',
  '*.key',
  '*.pem',
];

const ROOT_FILES = ['store.json', 'settings.json', 'mcp.json', 'projects.json', 'agent-memory.json', 'episodes.jsonl', 'fable-fallbacks.jsonl', 'personas.json'];
                                                                                
                                                                                 
                                                                                 
                                                                                   
                                                                            
const ROOT_DIRS = ['memory', 'files', 'blobs', 'sessions'];
const SENSITIVE_SETTING_KEY_RE = /(^apiKey$|api[_-]?key|token|secret|password|credential|oauth|access[_-]?key|refresh[_-]?token)/i;

type SyncFile = { rel: string; data: string; mtimeMs?: number };
type SyncPayload = {
  format: typeof FORMAT;
  createdAt: string;
  files: SyncFile[];
};
type SyncEnvelope = {
  format: typeof FORMAT;
  version: 1;
  createdAt: string;
  kdf: { name: 'scrypt'; salt: string; keyLength: 32; N: number; r: number; p: number };
  cipher: { name: 'aes-256-gcm'; iv: string; tag: string };
  payload: string;
};

type PreparedSyncFile = {
  rel: string;
  out: string;
  data: Buffer;
  hash: string;
  mtimeMs?: number;
  staged?: string;
};

type LiveSnapshot = {
  file: PreparedSyncFile;
  existed: boolean;
  backup?: string;
  hash?: string;
  mode?: number;
  atimeMs?: number;
  mtimeMs?: number;
};

type SyncTransactionSnapshot = {
  rel: string;
  existed: boolean;
  newHash: string;
  hash?: string;
  mode?: number;
  atimeMs?: number;
  mtimeMs?: number;
};

type SyncTransactionManifest = {
  format: typeof TRANSACTION_FORMAT;
  userDataRoot: string;
  pid: number;
  phase: 'preparing' | 'applying' | 'rolling-back' | 'committed' | 'rolled-back';
  snapshots: SyncTransactionSnapshot[];
  applied: string[];
  inFlight?: string;
  createdDirs: string[];
};

function assertPassphrase(passphrase: string) {
  if (!passphrase || passphrase.length < 8) throw new Error('Sync passphrase must be at least 8 characters.');
}

function relPath(root: string, full: string): string {
  return path.relative(root, full).replace(/\\/g, '/');
}

function excluded(rel: string): boolean {
  const parts = rel.split('/');
  const name = parts[parts.length - 1] || rel;
  return ENCRYPTED_SYNC_EXCLUDE.some((rule) => {
    if (rule.startsWith('*.')) return name.toLowerCase().endsWith(rule.slice(1).toLowerCase());
    return parts.some((p) => p.toLowerCase() === rule.toLowerCase());
  });
}

function scrubSettings(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrubSettings);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_SETTING_KEY_RE.test(key)) continue;
    out[key] = scrubSettings(child);
  }
  return out;
}

function readSyncFile(userDataDir: string, full: string): SyncFile {
  const rel = relPath(userDataDir, full);
  let data = fs.readFileSync(full);
  if (rel === 'settings.json') {
    try {
      const parsed = JSON.parse(data.toString('utf8'));
      data = Buffer.from(JSON.stringify(scrubSettings(parsed), null, 2), 'utf8');
    } catch {
      data = Buffer.from('{}\n', 'utf8');
    }
  }
  return { rel, data: data.toString('base64'), mtimeMs: fs.statSync(full).mtimeMs };
}

function collectFiles(userDataDir: string): SyncFile[] {
  const root = path.resolve(userDataDir);
  const files: SyncFile[] = [];
  for (const file of ROOT_FILES) {
    const full = path.join(root, file);
    if (fs.existsSync(full) && fs.statSync(full).isFile() && !excluded(file)) {
      files.push(readSyncFile(root, full));
    }
  }
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const rel = relPath(root, full);
      if (excluded(rel)) continue;
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) files.push(readSyncFile(root, full));
    }
  };
  for (const dir of ROOT_DIRS) {
    const full = path.join(root, dir);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory() && !excluded(dir)) walk(full);
  }
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

function deriveKey(passphrase: string, salt: Buffer, kdf?: SyncEnvelope['kdf']): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, {
    N: kdf?.N || 32768,
    r: kdf?.r || 8,
    p: kdf?.p || 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function encryptPayload(payload: SyncPayload, passphrase: string): SyncEnvelope {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const kdf: SyncEnvelope['kdf'] = { name: 'scrypt', salt: salt.toString('base64'), keyLength: 32, N: 32768, r: 8, p: 1 };
  const key = deriveKey(passphrase, salt, kdf);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')), cipher.final()]);
  return {
    format: FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    kdf,
    cipher: { name: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') },
    payload: encrypted.toString('base64'),
  };
}

function decryptEnvelope(envelope: SyncEnvelope, passphrase: string): SyncPayload {
  if (envelope.format !== FORMAT || envelope.version !== 1) throw new Error('Unsupported encrypted sync archive.');
  if (envelope.kdf?.name !== 'scrypt' || envelope.cipher?.name !== 'aes-256-gcm') throw new Error('Unsupported encrypted sync parameters.');
  const key = deriveKey(passphrase, Buffer.from(envelope.kdf.salt, 'base64'), envelope.kdf);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.cipher.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.cipher.tag, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(envelope.payload, 'base64')), decipher.final()]);
  const payload = JSON.parse(decrypted.toString('utf8')) as SyncPayload;
  if (payload.format !== FORMAT || !Array.isArray(payload.files)) throw new Error('Invalid encrypted sync payload.');
  return payload;
}

function safeOutputPath(userDataDir: string, rel: string): string {
  const root = path.resolve(userDataDir);
  const normalized = rel.replace(/\\/g, '/');
  const parts = normalized.split('/');
  const invalidPortableSegment = parts.some((part) => {
    const deviceStem = part.split('.')[0].toUpperCase();
    return !part || part === '.' || part === '..' ||
      /[<>:"|?*\u0000-\u001f]/.test(part) || /[ .]$/.test(part) ||
      /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(deviceStem);
  });
  if (!normalized || normalized.startsWith('/') || invalidPortableSegment) {
    throw new Error(`Unsafe sync path: ${rel}`);
  }
  if (excluded(normalized)) throw new Error(`Refusing to import excluded sync path: ${rel}`);
  const top = parts[0].toLowerCase();
  const allowedRootFile = parts.length === 1 && ROOT_FILES.some((file) => file.toLowerCase() === top);
  const allowedRootDir = parts.length > 1 && ROOT_DIRS.some((dir) => dir.toLowerCase() === top);
  if (!allowedRootFile && !allowedRootDir) throw new Error(`Unsupported sync path: ${rel}`);
  const out = path.resolve(root, normalized);
  if (out === root || !out.startsWith(root + path.sep)) throw new Error(`Unsafe sync path: ${rel}`);
  return out;
}

function isMissing(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT');
}

function canonicalPathKey(file: string): string {
                                                                            
                                                                            
                                                 
  return path.resolve(file).toLowerCase();
}

function decodeArchiveData(data: unknown, rel: string): Buffer {
  if (typeof data !== 'string' || data.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
    throw new Error(`Invalid base64 data for sync path: ${rel}`);
  }
  const decoded = Buffer.from(data, 'base64');
  if (decoded.toString('base64') !== data) throw new Error(`Invalid base64 data for sync path: ${rel}`);
  return decoded;
}

function prepareArchiveFiles(userDataDir: string, payload: SyncPayload): PreparedSyncFile[] {
  const prepared: PreparedSyncFile[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < payload.files.length; i++) {
    const candidate = payload.files[i] as unknown;
    if (!candidate || typeof candidate !== 'object') throw new Error(`Invalid sync file entry at index ${i}`);
    const file = candidate as Partial<SyncFile>;
    if (typeof file.rel !== 'string') throw new Error(`Invalid sync file path at index ${i}`);
    const normalizedRel = file.rel.replace(/\\/g, '/');
    const out = safeOutputPath(userDataDir, normalizedRel);
    const key = canonicalPathKey(out);
    if (seen.has(key)) throw new Error(`Duplicate sync path: ${file.rel}`);
    seen.add(key);
    if (file.mtimeMs !== undefined && (typeof file.mtimeMs !== 'number' || !Number.isFinite(file.mtimeMs) || file.mtimeMs < 0)) {
      throw new Error(`Invalid mtime for sync path: ${file.rel}`);
    }
    const data = decodeArchiveData(file.data, file.rel);
    prepared.push({
      rel: normalizedRel,
      out,
      data,
      hash: crypto.createHash('sha256').update(data).digest('hex'),
      mtimeMs: file.mtimeMs,
    });
  }

  const sorted = prepared.map((file) => canonicalPathKey(file.out)).sort();
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].startsWith(sorted[i - 1] + path.sep)) {
      throw new Error('Sync archive contains a file and descendant path collision.');
    }
  }
  return prepared;
}

function hashFile(file: string): string {
  const fd = fs.openSync(file, 'r');
  try {
    const hash = crypto.createHash('sha256');
    const chunk = Buffer.allocUnsafe(64 * 1024);
    while (true) {
      const count = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (count === 0) break;
      hash.update(chunk.subarray(0, count));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function writeNewDurableFile(file: string, data: Buffer, mode = 0o600): void {
  let fd: number | null = null;
  let failure: unknown;
  let failed = false;
  try {
    fd = fs.openSync(file, 'wx', mode);
    writeAllSync(fd, data, 0);
    fs.fsyncSync(fd);
  } catch (error) {
    failure = error;
    failed = true;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); }
      catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
  }
  if (failed) {
    try { fs.unlinkSync(file); } catch {}
    throw failure;
  }
}

function copyNewDurableFile(source: string, target: string, mode = 0o600): void {
  let sourceFd: number | null = null;
  let targetFd: number | null = null;
  let failure: unknown;
  let failed = false;
  try {
    sourceFd = fs.openSync(source, 'r');
    targetFd = fs.openSync(target, 'wx', mode);
    const chunk = Buffer.allocUnsafe(64 * 1024);
    while (true) {
      const count = fs.readSync(sourceFd, chunk, 0, chunk.length, null);
      if (count === 0) break;
      writeAllSync(targetFd, chunk.subarray(0, count), null);
    }
    fs.fsyncSync(targetFd);
  } catch (error) {
    failure = error;
    failed = true;
  } finally {
    if (sourceFd !== null) {
      try { fs.closeSync(sourceFd); }
      catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
    if (targetFd !== null) {
      try { fs.closeSync(targetFd); }
      catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
  }
  if (failed) {
    try { fs.unlinkSync(target); } catch {}
    throw failure;
  }
}

function validateLiveTarget(userDataDir: string, target: string): void {
  const root = path.resolve(userDataDir);
  const relative = path.relative(root, target);
  const parts = relative.split(path.sep);
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor = path.join(cursor, part);
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Unsafe live sync parent: ${cursor}`);
    } catch (error) {
      if (isMissing(error)) break;
      throw error;
    }
  }
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`Unsafe live sync target: ${target}`);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

function ensureLiveParents(userDataDir: string, target: string, createdDirs: string[]): void {
  const root = path.resolve(userDataDir);
  const parts = path.relative(root, path.dirname(target)).split(path.sep).filter(Boolean);
  let cursor = root;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Unsafe live sync parent: ${cursor}`);
    } catch (error) {
      if (!isMissing(error)) throw error;
      fs.mkdirSync(cursor);
      createdDirs.push(cursor);
    }
  }
}

function applyMetadata(file: string, mode?: number, atimeMs?: number, mtimeMs?: number): void {
  if (mode !== undefined) fs.chmodSync(file, mode);
  if (mtimeMs !== undefined) {
    const mtime = new Date(mtimeMs);
    const atime = new Date(atimeMs ?? mtimeMs);
    fs.utimesSync(file, atime, mtime);
  }
}

function renameWithRetry(source: string, target: string): void {
  const retryable = new Set(['EACCES', 'EPERM', 'EBUSY']);
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(source, target);
      return;
    } catch (error) {
      lastError = error;
      const code = error && typeof error === 'object' && 'code' in error
        ? (error as NodeJS.ErrnoException).code
        : undefined;
      if (!code || !retryable.has(code) || attempt === 4) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * (2 ** attempt));
    }
  }
  throw lastError;
}

function transactionPrefix(userDataDir: string): string {
  const root = path.resolve(userDataDir);
  return `.${path.basename(root) || 'apex'}.sync-import-`;
}

function persistTransactionManifest(transactionRoot: string, manifest: SyncTransactionManifest): void {
  const target = path.join(transactionRoot, 'manifest.json');
  const tmp = path.join(transactionRoot, `manifest-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  let renamed = false;
  try {
    writeNewDurableFile(tmp, Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));
    renameWithRetry(tmp, target);
    renamed = true;
  } finally {
    if (!renamed) {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
                                                                                
                                                                                
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? (error as NodeJS.ErrnoException).code
      : undefined;
    return code === 'EPERM';
  }
}

function safeCreatedDirectory(userDataDir: string, rel: string): string {
  const root = path.resolve(userDataDir);
  const normalized = rel.replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (!normalized || normalized.startsWith('/') || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Unsafe sync transaction directory: ${rel}`);
  }
  if (!ROOT_DIRS.some((dir) => dir.toLowerCase() === parts[0].toLowerCase())) {
    throw new Error(`Unsafe sync transaction directory: ${rel}`);
  }
  const out = path.resolve(root, normalized);
  if (!out.startsWith(root + path.sep)) throw new Error(`Unsafe sync transaction directory: ${rel}`);
  return out;
}

function missingLiveParents(userDataDir: string, target: string): string[] {
  const root = path.resolve(userDataDir);
  const parts = path.relative(root, path.dirname(target)).split(path.sep).filter(Boolean);
  const missing: string[] = [];
  let cursor = root;
  let foundMissing = false;
  for (const part of parts) {
    cursor = path.join(cursor, part);
    if (!foundMissing) {
      try {
        const stat = fs.lstatSync(cursor);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Unsafe live sync parent: ${cursor}`);
        continue;
      } catch (error) {
        if (!isMissing(error)) throw error;
        foundMissing = true;
      }
    }
    missing.push(path.relative(root, cursor).replace(/\\/g, '/'));
  }
  return missing;
}

function serializeSnapshot(snapshot: LiveSnapshot): SyncTransactionSnapshot {
  return {
    rel: snapshot.file.rel,
    existed: snapshot.existed,
    newHash: snapshot.file.hash,
    hash: snapshot.hash,
    mode: snapshot.mode,
    atimeMs: snapshot.atimeMs,
    mtimeMs: snapshot.mtimeMs,
  };
}

                                                                                   
export function recoverPendingEncryptedSyncImports(userDataDir: string): number {
  const root = path.resolve(userDataDir);
  const parent = path.dirname(root);
  const prefix = transactionPrefix(root);
  let names: string[];
  try { names = fs.readdirSync(parent); }
  catch { return 0; }
  let recovered = 0;
  for (const name of names.filter((entry) => entry.startsWith(prefix)).sort()) {
    const transactionRoot = path.join(parent, name);
    const info = fs.lstatSync(transactionRoot);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`Unsafe sync transaction path: ${transactionRoot}`);
    const manifestPath = path.join(transactionRoot, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SyncTransactionManifest;
    if (manifest.format !== TRANSACTION_FORMAT || typeof manifest.userDataRoot !== 'string' || canonicalPathKey(manifest.userDataRoot) !== canonicalPathKey(root)) {
      throw new Error(`Invalid sync transaction manifest: ${transactionRoot}`);
    }
    if (manifest.phase === 'committed') {
      if (!Array.isArray(manifest.snapshots)) throw new Error(`Invalid sync transaction manifest: ${transactionRoot}`);
      for (const snapshot of manifest.snapshots) {
        if (!snapshot || typeof snapshot.rel !== 'string' || typeof snapshot.newHash !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot.newHash)) {
          throw new Error(`Invalid committed sync transaction: ${transactionRoot}`);
        }
        const out = safeOutputPath(root, snapshot.rel);
        if (hashFile(out) !== snapshot.newHash) throw new Error(`Committed sync transaction verification failed: ${snapshot.rel}`);
      }
      fs.rmSync(transactionRoot, { recursive: true, force: true });
      recovered++;
      continue;
    }
    if (manifest.phase === 'rolled-back') {
      fs.rmSync(transactionRoot, { recursive: true, force: true });
      recovered++;
      continue;
    }
    if (isProcessAlive(manifest.pid)) throw new Error(`Another encrypted sync import is active: ${transactionRoot}`);
    if (manifest.phase === 'preparing') {
      fs.rmSync(transactionRoot, { recursive: true, force: true });
      recovered++;
      continue;
    }
    if (manifest.phase !== 'applying' && manifest.phase !== 'rolling-back') {
      throw new Error(`Invalid sync transaction phase: ${transactionRoot}`);
    }
    if (!Array.isArray(manifest.snapshots) || !Array.isArray(manifest.applied) || !Array.isArray(manifest.createdDirs)) {
      throw new Error(`Invalid sync transaction manifest: ${transactionRoot}`);
    }

    const snapshotByRel = new Map<string, SyncTransactionSnapshot>();
    for (const snapshot of manifest.snapshots) {
      if (!snapshot || typeof snapshot.rel !== 'string' || typeof snapshot.existed !== 'boolean') {
        throw new Error(`Invalid sync transaction snapshot: ${transactionRoot}`);
      }
      const out = safeOutputPath(root, snapshot.rel);
      const key = canonicalPathKey(out);
      if (snapshotByRel.has(key)) throw new Error(`Duplicate sync transaction snapshot: ${snapshot.rel}`);
      snapshotByRel.set(key, snapshot);
    }
    const restoreRels = [...manifest.applied];
    if (manifest.inFlight) restoreRels.push(manifest.inFlight);
    const restore: Array<{ snapshot: SyncTransactionSnapshot; out: string; backup?: string; action: 'none' | 'restore' | 'remove' }> = [];
    const restoreSeen = new Set<string>();
    for (const rel of restoreRels) {
      if (typeof rel !== 'string') throw new Error(`Invalid sync transaction apply list: ${transactionRoot}`);
      const out = safeOutputPath(root, rel);
      const key = canonicalPathKey(out);
      if (restoreSeen.has(key)) continue;
      restoreSeen.add(key);
      const snapshot = snapshotByRel.get(key);
      if (!snapshot) throw new Error(`Missing sync transaction snapshot: ${rel}`);
      if (typeof snapshot.newHash !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot.newHash)) {
        throw new Error(`Invalid sync transaction new hash: ${rel}`);
      }
      validateLiveTarget(root, out);
      const currentHash = fs.existsSync(out) ? hashFile(out) : undefined;
      if (snapshot.existed) {
        if (typeof snapshot.hash !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot.hash)) {
          throw new Error(`Invalid sync transaction backup hash: ${rel}`);
        }
        if (currentHash === snapshot.hash) {
          restore.push({ snapshot, out, action: 'none' });
          continue;
        }
        if (currentHash !== undefined && currentHash !== snapshot.newHash) {
          throw new Error(`Sync recovery conflict at ${rel}`);
        }
        const backup = safeOutputPath(path.join(transactionRoot, 'backup'), rel);
        if (hashFile(backup) !== snapshot.hash) throw new Error(`Invalid sync transaction backup: ${rel}`);
        restore.push({ snapshot, out, backup, action: 'restore' });
      } else {
        if (currentHash === undefined) restore.push({ snapshot, out, action: 'none' });
        else if (currentHash === snapshot.newHash) restore.push({ snapshot, out, action: 'remove' });
        else throw new Error(`Sync recovery conflict at ${rel}`);
      }
    }
    const recoveryCreatedDirs = manifest.createdDirs.map((rel) => safeCreatedDirectory(root, rel));

    for (const item of restore.reverse()) {
      if (item.action === 'restore') {
        if (!item.backup || !item.snapshot.hash) throw new Error(`Missing sync recovery backup: ${item.snapshot.rel}`);
        ensureLiveParents(root, item.out, []);
        renameWithRetry(item.backup, item.out);
        if (hashFile(item.out) !== item.snapshot.hash) throw new Error(`Sync recovery verification failed: ${item.snapshot.rel}`);
      } else if (item.action === 'remove') {
        fs.unlinkSync(item.out);
      }
    }
    for (const dir of recoveryCreatedDirs.sort((a, b) => b.length - a.length)) {
      try { fs.rmdirSync(dir); } catch {}
    }
    manifest.phase = 'rolled-back';
    manifest.inFlight = undefined;
    persistTransactionManifest(transactionRoot, manifest);
    fs.rmSync(transactionRoot, { recursive: true, force: true });
    recovered++;
  }
  return recovered;
}

export function createEncryptedSyncArchive(userDataDir: string, destPath: string, passphrase: string): { files: number; bytes: number; path: string } {
  assertPassphrase(passphrase);
  recoverPendingEncryptedSyncImports(userDataDir);
  const payload: SyncPayload = { format: FORMAT, createdAt: new Date().toISOString(), files: collectFiles(userDataDir) };
  const envelope = encryptPayload(payload, passphrase);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, JSON.stringify(envelope, null, 2));
  return { files: payload.files.length, bytes: fs.statSync(destPath).size, path: destPath };
}

export function importEncryptedSyncArchive(userDataDir: string, sourcePath: string, passphrase: string): { files: number; path: string; createdAt?: string } {
  assertPassphrase(passphrase);
  const root = path.resolve(userDataDir);
  const rootStat = fs.statSync(root);
  if (!rootStat.isDirectory()) throw new Error('Sync destination must be an existing directory.');
  recoverPendingEncryptedSyncImports(root);
  const envelope = JSON.parse(fs.readFileSync(sourcePath, 'utf8')) as SyncEnvelope;
  const payload = decryptEnvelope(envelope, passphrase);

                                                                                   
  const prepared = prepareArchiveFiles(root, payload);
  for (const file of prepared) validateLiveTarget(root, file.out);

  const transactionRoot = fs.mkdtempSync(path.join(path.dirname(root), transactionPrefix(root)));
  if (fs.statSync(transactionRoot).dev !== rootStat.dev) {
    try { fs.rmSync(transactionRoot, { recursive: true, force: true }); } catch {}
    throw new Error('Sync transaction must be staged on the same filesystem as userData.');
  }
  const stageRoot = path.join(transactionRoot, 'stage');
  const backupRoot = path.join(transactionRoot, 'backup');
  const snapshots: LiveSnapshot[] = [];
  const applied: LiveSnapshot[] = [];
  const createdDirs: string[] = [];
  let transactionComplete = false;
  const manifest: SyncTransactionManifest = {
    format: TRANSACTION_FORMAT,
    userDataRoot: root,
    pid: process.pid,
    phase: 'preparing',
    snapshots: [],
    applied: [],
    createdDirs: [],
  };
  try {
    persistTransactionManifest(transactionRoot, manifest);
    fs.mkdirSync(stageRoot);
    fs.mkdirSync(backupRoot);

                                                                               
                                                                
    for (const file of prepared) {
      const staged = safeOutputPath(stageRoot, file.rel);
      fs.mkdirSync(path.dirname(staged), { recursive: true });
      writeNewDurableFile(staged, file.data);
      if (hashFile(staged) !== file.hash) throw new Error(`Staged sync file verification failed: ${file.rel}`);
      file.staged = staged;
    }

                                                                       
    for (const file of prepared) {
      validateLiveTarget(root, file.out);
      try {
        const stat = fs.lstatSync(file.out);
        const liveHash = hashFile(file.out);
        const backup = safeOutputPath(backupRoot, file.rel);
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        copyNewDurableFile(file.out, backup, stat.mode & 0o777);
        if (hashFile(backup) !== liveHash || hashFile(file.out) !== liveHash) {
          throw new Error(`Live sync file changed during snapshot: ${file.rel}`);
        }
        applyMetadata(backup, stat.mode & 0o777, stat.atimeMs, stat.mtimeMs);
        snapshots.push({
          file,
          existed: true,
          backup,
          hash: liveHash,
          mode: stat.mode & 0o777,
          atimeMs: stat.atimeMs,
          mtimeMs: stat.mtimeMs,
        });
      } catch (error) {
        if (!isMissing(error)) throw error;
        snapshots.push({ file, existed: false });
      }
    }

    manifest.phase = 'applying';
    manifest.snapshots = snapshots.map(serializeSnapshot);
    manifest.createdDirs = [...new Set(prepared.flatMap((file) => missingLiveParents(root, file.out)))];
    persistTransactionManifest(transactionRoot, manifest);

                                                                              
                                                                            
    for (const snapshot of snapshots) {
      if (snapshot.existed) {
        if (!snapshot.hash || hashFile(snapshot.file.out) !== snapshot.hash) {
          throw new Error(`Live sync file changed before apply: ${snapshot.file.rel}`);
        }
      } else if (fs.existsSync(snapshot.file.out)) {
        throw new Error(`Live sync file appeared before apply: ${snapshot.file.rel}`);
      }
    }

    for (const snapshot of snapshots) {
      const file = snapshot.file;
      if (!file.staged) throw new Error(`Missing staged sync file: ${file.rel}`);
      if (snapshot.existed) {
        if (!snapshot.hash || hashFile(file.out) !== snapshot.hash) {
          throw new Error(`Live sync file changed during apply: ${file.rel}`);
        }
      } else if (fs.existsSync(file.out)) {
        throw new Error(`Live sync file appeared during apply: ${file.rel}`);
      }
      ensureLiveParents(root, file.out, createdDirs);
      applyMetadata(file.staged, snapshot.mode, file.mtimeMs, file.mtimeMs);
      if (hashFile(file.staged) !== file.hash) throw new Error(`Staged sync file changed before apply: ${file.rel}`);
      manifest.inFlight = file.rel;
      persistTransactionManifest(transactionRoot, manifest);
      renameWithRetry(file.staged, file.out);
      applied.push(snapshot);
      if (hashFile(file.out) !== file.hash) throw new Error(`Applied sync file verification failed: ${file.rel}`);
      manifest.applied.push(file.rel);
      manifest.inFlight = undefined;
      persistTransactionManifest(transactionRoot, manifest);
    }
    manifest.phase = 'committed';
    persistTransactionManifest(transactionRoot, manifest);
    transactionComplete = true;
  } catch (applyError) {
    const rollbackErrors: string[] = [];
    manifest.phase = 'rolling-back';
    try { persistTransactionManifest(transactionRoot, manifest); } catch {}
    for (const snapshot of [...applied].reverse()) {
      try {
        if (snapshot.existed) {
          if (!snapshot.backup || !snapshot.hash) throw new Error(`Missing rollback snapshot: ${snapshot.file.rel}`);
          const currentHash = fs.existsSync(snapshot.file.out) ? hashFile(snapshot.file.out) : undefined;
          if (currentHash !== snapshot.hash) {
            if (currentHash !== undefined && currentHash !== snapshot.file.hash) throw new Error(`Rollback conflict: ${snapshot.file.rel}`);
            if (hashFile(snapshot.backup) !== snapshot.hash) throw new Error(`Invalid rollback snapshot: ${snapshot.file.rel}`);
            renameWithRetry(snapshot.backup, snapshot.file.out);
            if (hashFile(snapshot.file.out) !== snapshot.hash) throw new Error(`Rollback verification failed: ${snapshot.file.rel}`);
          }
        } else {
          try {
            const currentHash = hashFile(snapshot.file.out);
            if (currentHash !== snapshot.file.hash) throw new Error(`Rollback conflict: ${snapshot.file.rel}`);
            fs.unlinkSync(snapshot.file.out);
          } catch (error) {
            if (!isMissing(error)) throw error;
          }
        }
      } catch (error) {
        rollbackErrors.push(`${snapshot.file.rel}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const dir of [...createdDirs].reverse()) {
      try { fs.rmdirSync(dir); } catch {}
    }
    if (rollbackErrors.length) {
      throw new Error(
        `Encrypted sync import failed and rollback was incomplete. Recovery snapshot retained at ${transactionRoot}. ` +
        `Import error: ${applyError instanceof Error ? applyError.message : String(applyError)}. ` +
        `Rollback errors: ${rollbackErrors.join('; ')}`,
      );
    }
    manifest.phase = 'rolled-back';
    manifest.inFlight = undefined;
    try { persistTransactionManifest(transactionRoot, manifest); } catch {}
    transactionComplete = true;
    throw applyError;
  } finally {
    if (transactionComplete) {
      try { fs.rmSync(transactionRoot, { recursive: true, force: true }); }
      catch (error) {
        try { console.warn(`[sync] transaction cleanup retained ${transactionRoot}:`, error); } catch {}
      }
    }
  }
  return { files: prepared.length, path: sourcePath, createdAt: payload.createdAt };
}
