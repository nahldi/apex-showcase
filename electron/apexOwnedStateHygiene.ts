import fs from 'node:fs';
import path from 'node:path';

const HOUR_MS = 60 * 60 * 1000;
const MAX_ROOT_ENTRIES = 4_096;
const MAX_ROOT_SCAN_ENTRIES = 100_000;
const MAX_TREE_ENTRIES = 10_000;
const MAX_TREE_DEPTH = 32;
const MAX_CRASH_DUMPS = 5;
const MAX_CRASH_DUMP_BYTES = 256 * 1024 * 1024;
export const APEX_TRANSIENT_MANIFEST_SUFFIX = '.apex-owned-transient.json';
const APEX_TRANSIENT_SCHEMA = 'apex-owned-transient-root/v1';

interface TempPolicy { prefix: string; staleAfterMs: number; legacy?: boolean }
const TEMP_POLICIES: ReadonlyArray<TempPolicy> = [
  { prefix: 'cab-dxt-preview-', staleAfterMs: HOUR_MS },
  { prefix: 'cab-plugin-update-', staleAfterMs: HOUR_MS },
  { prefix: 'cab-codex-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'cab-pr-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'cab-stage-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'cab-apply-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'cab-merge-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'cab-restore-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-embed-shot-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-embed-ud-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-embed-helper-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-gif-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-vframes-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-vsrc-', staleAfterMs: 6 * HOUR_MS },
                                                                          
                                                                               
  { prefix: 'apex-smoke-selftest-', staleAfterMs: 6 * HOUR_MS, legacy: true },
  { prefix: 'apex-smoke-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-devshot-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-export-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-split-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-x-', staleAfterMs: 6 * HOUR_MS },
  { prefix: 'apex-sweepsmoke-', staleAfterMs: 6 * HOUR_MS },
                                                                             
                                                                    
  { prefix: 'apex-context-effect-crash-', staleAfterMs: HOUR_MS },
  { prefix: 'apex-context-effect-intent-', staleAfterMs: HOUR_MS },
  { prefix: 'apex-context-effects-', staleAfterMs: HOUR_MS, legacy: true },
  { prefix: 'apex-context-fabric-', staleAfterMs: HOUR_MS, legacy: true },
                                                                               
                                                                          
  { prefix: 'apex-context-intelligence-module-', staleAfterMs: HOUR_MS, legacy: true },
  { prefix: 'apex-context-intent-retry-', staleAfterMs: HOUR_MS },
  { prefix: 'apex-context-model-matrix-', staleAfterMs: HOUR_MS, legacy: true },
  { prefix: 'apex-context-receipt-tool-', staleAfterMs: HOUR_MS, legacy: true },
  { prefix: 'apex-context-sidecar-pack-', staleAfterMs: HOUR_MS, legacy: true },
  { prefix: 'apex-context-unavailable-', staleAfterMs: HOUR_MS },
                                                                       
                                                                       
  { prefix: 'apex-mobile-optic-', staleAfterMs: 6 * HOUR_MS, legacy: true },
  { prefix: 'dltest-', staleAfterMs: 6 * HOUR_MS },
];

export interface ApexOwnedStateCleanupInput {
  tempRoot: string;
  userDataRoot: string;
  crashReportsRoot: string;
  executableRoot: string;
  now?: number;
  isProcessAlive?: (pid: number) => boolean;
}

export interface ApexOwnedStateCleanupResult {
  removedEntries: number;
  removedBytes: number;
  scannedEntries: number;
  skippedUnsafe: number;
  failures: number;
}

interface CleanupState extends ApexOwnedStateCleanupResult {
  treeEntriesRemaining: number;
  isProcessAlive: (pid: number) => boolean;
}

interface ApexTransientOwnershipManifest {
  schema: typeof APEX_TRANSIENT_SCHEMA;
  basename: string;
  ownerPid: number;
  createdAtMs: number;
  kind: 'directory' | 'file';
  cleanupOnly?: true;
}

function transientManifestPath(candidate: string): string {
  const basename = path.basename(candidate);
  return path.join(path.dirname(candidate), `.${basename}${APEX_TRANSIENT_MANIFEST_SUFFIX}`);
}

function transientBasenameFromManifestName(name: string): string | null {
  if (!name.startsWith('.') || !name.endsWith(APEX_TRANSIENT_MANIFEST_SUFFIX)) return null;
  const basename = name.slice(1, -APEX_TRANSIENT_MANIFEST_SUFFIX.length);
  return basename && path.basename(basename) === basename && policyFor(basename) ? basename : null;
}

function normalized(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function containedBy(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

function realPathMatches(candidate: string): boolean {
  try {
    return normalized(fs.realpathSync.native(candidate)) === normalized(candidate);
  } catch {
    return false;
  }
}

function safeRoot(root: string): boolean {
  try {
    const stat = fs.lstatSync(root);
    return stat.isDirectory() && !stat.isSymbolicLink() && realPathMatches(root);
  } catch {
    return false;
  }
}

function policyFor(name: string): TempPolicy | undefined {
  return TEMP_POLICIES.find((item) => name.startsWith(item.prefix))
    || (/^apex-[A-Za-z0-9._-]+-ud$/.test(name) ? { prefix: 'apex-', staleAfterMs: 6 * HOUR_MS } : undefined);
}

export function writeApexTransientOwnershipManifest(
  root: string,
  opts: { ownerPid?: number; createdAtMs?: number; kind?: 'directory' | 'file'; cleanupOnly?: boolean } = {},
): void {
  const candidate = path.resolve(root);
  const basename = path.basename(candidate);
  if (!policyFor(basename)) throw new Error(`unsupported Apex transient root: ${basename || '(empty)'}`);
  let kind = opts.kind;
  try {
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink() || !realPathMatches(candidate)) throw new Error('unsafe transient entry');
    const actualKind = stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : null;
    if (!actualKind || (kind && kind !== actualKind)) throw new Error('transient entry kind mismatch');
    kind = actualKind;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT' || kind !== 'file' || !safeRoot(path.dirname(candidate))) throw error;
  }
  if (!kind) throw new Error(`unsupported Apex transient entry: ${basename || '(empty)'}`);
  const ownerPid = Number.isInteger(opts.ownerPid) && Number(opts.ownerPid) > 0 ? Number(opts.ownerPid) : process.pid;
  const createdAtMs = Number.isFinite(opts.createdAtMs) ? Number(opts.createdAtMs) : Date.now();
  const manifest: ApexTransientOwnershipManifest = {
    schema: APEX_TRANSIENT_SCHEMA,
    basename,
    ownerPid,
    createdAtMs,
    kind,
    ...(opts.cleanupOnly === true ? { cleanupOnly: true as const } : {}),
  };
  const target = transientManifestPath(candidate);
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(manifest), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try { fs.renameSync(temp, target); }
  catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
}

function readApexTransientOwnershipManifest(candidate: string, expectedBasename: string): ApexTransientOwnershipManifest | null {
  const file = transientManifestPath(candidate);
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4_096 || !realPathMatches(file)) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<ApexTransientOwnershipManifest>;
    if (value.schema !== APEX_TRANSIENT_SCHEMA || value.basename !== expectedBasename) return null;
    if (!Number.isInteger(value.ownerPid) || Number(value.ownerPid) <= 0 || !Number.isFinite(value.createdAtMs)) return null;
    const kind = value.kind === 'file' ? 'file' : value.kind === 'directory' || value.kind == null ? 'directory' : null;
    if (value.cleanupOnly !== undefined && value.cleanupOnly !== true) return null;
    return kind ? { ...(value as ApexTransientOwnershipManifest), kind } : null;
  } catch {
    return null;
  }
}

function processAppearsAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try { process.kill(pid, 0); return true; }
  catch (error) {
    return (error as NodeJS.ErrnoException)?.code !== 'ESRCH';
  }
}

function readBoundedNames(root: string, state: CleanupState, include: (name: string) => boolean): string[] {
  const names: string[] = [];
  let scanned = 0;
  let dir: fs.Dir | undefined;
  try {
    dir = fs.opendirSync(root);
    for (;;) {
      const entry = dir.readSync();
      if (!entry) break;
      scanned += 1;
      state.scannedEntries += 1;
      if (scanned > MAX_ROOT_SCAN_ENTRIES) {
        state.skippedUnsafe += 1;
        break;
      }
      if (!include(entry.name)) continue;
      if (names.length >= MAX_ROOT_ENTRIES) {
        state.skippedUnsafe += 1;
        break;
      }
      names.push(entry.name);
    }
  } catch {
    state.failures += 1;
  } finally {
    try { dir?.closeSync(); } catch {}
  }
  return names;
}

function safeSingleSegment(root: string, name: string): string | null {
  if (!name || path.basename(name) !== name || name === '.' || name === '..') return null;
  const candidate = path.resolve(root, name);
  return containedBy(root, candidate) ? candidate : null;
}

function removeOwnedTreePass(root: string, name: string, state: CleanupState): void {
  const candidate = safeSingleSegment(root, name);
  if (!candidate || state.treeEntriesRemaining <= 0) {
    state.skippedUnsafe += 1;
    return;
  }
  const pending: Array<{ file: string; depth: number; visited: boolean }> = [{ file: candidate, depth: 0, visited: false }];
  while (pending.length && state.treeEntriesRemaining > 0) {
    const current = pending.pop()!;
    state.treeEntriesRemaining -= 1;
    state.scannedEntries += 1;
    if (current.depth > MAX_TREE_DEPTH) {
      state.skippedUnsafe += 1;
      continue;
    }
    let stat: fs.Stats;
    try { stat = fs.lstatSync(current.file); }
    catch { continue; }
    if (stat.isSymbolicLink() || !realPathMatches(current.file)) {
      state.skippedUnsafe += 1;
      continue;
    }
    if (stat.isFile()) {
      try {
        fs.rmSync(current.file, { force: false });
        state.removedEntries += 1;
        state.removedBytes += Math.max(0, stat.size);
      } catch { state.failures += 1; }
      continue;
    }
    if (!stat.isDirectory()) {
      state.skippedUnsafe += 1;
      continue;
    }
    if (!current.visited) {
      pending.push({ ...current, visited: true });
      let dir: fs.Dir | undefined;
      try {
        dir = fs.opendirSync(current.file);
        for (;;) {
          const entry = dir.readSync();
          if (!entry) break;
          const child = safeSingleSegment(current.file, entry.name);
          if (!child) { state.skippedUnsafe += 1; continue; }
          if (pending.length >= state.treeEntriesRemaining) break;
          pending.push({ file: child, depth: current.depth + 1, visited: false });
        }
      } catch { state.failures += 1; }
      finally { try { dir?.closeSync(); } catch {} }
      continue;
    }
    try {
      if (fs.readdirSync(current.file).length === 0) {
        fs.rmdirSync(current.file);
        state.removedEntries += 1;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOTEMPTY') state.failures += 1;
    }
  }
}

function removeProvenFile(root: string, name: string, state: CleanupState): boolean {
  const candidate = safeSingleSegment(root, name);
  if (!candidate) {
    state.skippedUnsafe += 1;
    return false;
  }
  try {
    const stat = fs.lstatSync(candidate);
    if (!stat.isFile() || stat.isSymbolicLink() || !realPathMatches(candidate)) {
      state.skippedUnsafe += 1;
      return false;
    }
    const size = Math.max(0, stat.size);
    fs.rmSync(candidate, { force: false });
    state.removedEntries += 1;
    state.removedBytes += size;
    return true;
  } catch {
    state.failures += 1;
    return false;
  }
}

function cleanupTempRoot(root: string, now: number, state: CleanupState): void {
  if (!safeRoot(root)) return;
  for (const name of readBoundedNames(root, state, (entry) => !!policyFor(entry) || !!transientBasenameFromManifestName(entry))) {
    const sidecarBasename = transientBasenameFromManifestName(name);
    if (sidecarBasename) {
      const target = safeSingleSegment(root, sidecarBasename);
      if (target && !fs.existsSync(target)) removeProvenFile(root, name, state);
      continue;
    }
    const policy = policyFor(name);
    if (!policy) continue;
    const candidate = safeSingleSegment(root, name);
    if (!candidate) continue;
    try {
      const stat = fs.lstatSync(candidate);
      if (stat.isSymbolicLink() || !realPathMatches(candidate)) {
        state.skippedUnsafe += 1;
        continue;
      }
      const manifest = readApexTransientOwnershipManifest(candidate, name);
      if (manifest) {
        const alive = manifest.cleanupOnly !== true && state.isProcessAlive(manifest.ownerPid);
        if (alive) continue;
        if (manifest.kind === 'file') {
          if (!stat.isFile()) { state.skippedUnsafe += 1; continue; }
          if (removeProvenFile(root, name, state)) removeProvenFile(root, path.basename(transientManifestPath(candidate)), state);
        } else {
          if (!stat.isDirectory()) { state.skippedUnsafe += 1; continue; }
          removeOwnedTreePass(root, name, state);
          if (!fs.existsSync(candidate)) removeProvenFile(root, path.basename(transientManifestPath(candidate)), state);
        }
        continue;
      }
      const exactLegacy = policy.legacy === true && (
        /^apex-mobile-optic-\d{13}(?:-[A-Za-z0-9._-]+)?$/.test(name)
        || /^apex-smoke-selftest-\d{13}$/.test(name)
        || /^apex-context-effects-[A-Za-z0-9]{6}$/.test(name)
        || /^apex-context-fabric-[A-Za-z0-9]{6}$/.test(name)
        || /^apex-context-intelligence-module-[A-Za-z0-9]{6}$/.test(name)
        || /^apex-context-model-matrix-[A-Za-z0-9]{6}$/.test(name)
        || /^apex-context-receipt-tool-[A-Za-z0-9]{6}$/.test(name)
        || /^apex-context-sidecar-pack-[A-Za-z0-9]{6}$/.test(name)
      );
      if (!exactLegacy || !stat.isDirectory() || now - stat.mtimeMs <= policy.staleAfterMs) continue;
      const sidecar = transientManifestPath(candidate);
      if (fs.existsSync(sidecar)) {
        state.skippedUnsafe += 1;
        continue;
      }
      try {
                                                                             
                                                                                
                                                                             
        writeApexTransientOwnershipManifest(candidate, {
          ownerPid: process.pid,
          createdAtMs: now,
          kind: 'directory',
          cleanupOnly: true,
        });
      } catch {
        state.failures += 1;
        continue;
      }
    } catch {
      state.failures += 1;
      continue;
    }
    removeOwnedTreePass(root, name, state);
  }
}

function cleanupAtomicWriteTemps(root: string, now: number, state: CleanupState): void {
  if (!safeRoot(root)) return;
  const atomicName = (name: string) => /^\.[^\\/]+\.\d+\.\d+\.tmp$/.test(name);
  for (const name of readBoundedNames(root, state, atomicName)) {
    const candidate = safeSingleSegment(root, name);
    if (!candidate) continue;
    try {
      const stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.isSymbolicLink() || !realPathMatches(candidate)) {
        state.skippedUnsafe += 1;
        continue;
      }
      if (now - stat.mtimeMs <= 6 * HOUR_MS) continue;
    } catch {
      state.failures += 1;
      continue;
    }
    removeProvenFile(root, name, state);
  }
}

function cleanupCrashReports(root: string, state: CleanupState): void {
  if (!safeRoot(root)) return;
  const dumps: Array<{ name: string; mtimeMs: number; size: number }> = [];
  for (const name of readBoundedNames(root, state, (name) => /\.dmp$/i.test(name))) {
    const candidate = safeSingleSegment(root, name);
    if (!candidate) continue;
    try {
      const stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.isSymbolicLink() || !realPathMatches(candidate)) {
        state.skippedUnsafe += 1;
        continue;
      }
      dumps.push({ name, mtimeMs: stat.mtimeMs, size: Math.max(0, stat.size) });
    } catch {
      state.failures += 1;
    }
  }
  dumps.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
  let kept = 0;
  let keptBytes = 0;
  for (const dump of dumps) {
    const overCount = kept >= MAX_CRASH_DUMPS;
    const overBytes = kept > 0 && keptBytes + dump.size > MAX_CRASH_DUMP_BYTES;
    if (overCount || overBytes) removeProvenFile(root, dump.name, state);
    else {
      kept += 1;
      keptBytes += dump.size;
    }
  }
}

function cleanupHeapSnapshots(root: string, now: number, state: CleanupState): void {
  if (!safeRoot(root)) return;
  for (const name of readBoundedNames(root, state, (name) => /\.heapsnapshot$/i.test(name))) {
    const candidate = safeSingleSegment(root, name);
    if (!candidate) continue;
    try {
      const stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.isSymbolicLink() || !realPathMatches(candidate)) {
        state.skippedUnsafe += 1;
        continue;
      }
      if (now - stat.mtimeMs <= 6 * HOUR_MS) continue;
    } catch {
      state.failures += 1;
      continue;
    }
    removeProvenFile(root, name, state);
  }
}

export function cleanupApexOwnedState(input: ApexOwnedStateCleanupInput): ApexOwnedStateCleanupResult {
  const state: CleanupState = {
    removedEntries: 0,
    removedBytes: 0,
    scannedEntries: 0,
    skippedUnsafe: 0,
    failures: 0,
    treeEntriesRemaining: MAX_TREE_ENTRIES,
    isProcessAlive: input.isProcessAlive || processAppearsAlive,
  };
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  cleanupTempRoot(input.tempRoot, now, state);
  cleanupAtomicWriteTemps(input.userDataRoot, now, state);
  cleanupCrashReports(input.crashReportsRoot, state);
  cleanupHeapSnapshots(input.userDataRoot, now, state);
  if (normalized(input.executableRoot) !== normalized(input.userDataRoot)) cleanupHeapSnapshots(input.executableRoot, now, state);
  return state;
}
