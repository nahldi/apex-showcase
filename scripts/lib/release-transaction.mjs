import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJsonSync, isPathInside } from './atomic-release.mjs';
import { toCdtTimestamp } from './authority-record.mjs';
import { digestOutputTree } from './publish-receipt.mjs';

export const RELEASE_TRANSACTION_SCHEMA = 'release_transaction_v1';
export const RELEASE_LOCK_SCHEMA = 'release_lock_v1';
export const RELEASE_TRANSACTION_CRASH_STEPS = Object.freeze([
  'prepared',
  'versioned',
  'tree_committed',
  'building',
  'built',
  'smoked',
  'closed_out',
  'pointer_swapped',
  'pointer_promoted',
  'ledger_projected',
  'complete',
]);

const JOURNAL_NAME = '.publish-journal.json';
const LOCK_NAME = '.publish.lock';
const MAX_CONTROL_BYTES = 256 * 1024;
const MAX_EVENTS = 24;
const MAX_STALE_LOCK_RECEIPTS = 16;
const MAX_ROLLBACK_RECEIPTS = 32;
const LOCK_STALE_AFTER_MS = 2 * 60 * 60 * 1000;
const TRANSACTION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const DIGEST_RE = /^[0-9a-f]{64}$/i;
const ALLOWED_TRANSITIONS = new Map([
  ['prepared', new Set(['versioned', 'rolling_back'])],
  ['versioned', new Set(['tree_committed', 'rolling_back'])],
  ['tree_committed', new Set(['building', 'rolling_back'])],
  ['building', new Set(['built', 'rolling_back'])],
  ['built', new Set(['smoked', 'rolling_back'])],
  ['smoked', new Set(['closed_out', 'rolling_back'])],
  ['closed_out', new Set(['pointer_promoted', 'rolling_back'])],
  ['pointer_promoted', new Set(['ledger_projected'])],
  ['ledger_projected', new Set(['complete'])],
  ['complete', new Set()],
  ['rolling_back', new Set(['rolled_back'])],
  ['rolled_back', new Set()],
]);

export class ReleaseTransactionError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'ReleaseTransactionError';
    this.exitCode = exitCode;
  }
}

class InjectedTransactionCrash extends ReleaseTransactionError {
  constructor(step) {
    super(`injected transaction crash after ${step}`, 86);
    this.name = 'InjectedTransactionCrash';
  }
}

function cdtTimestamp(date = new Date()) {
  return toCdtTimestamp(date);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function fileDigest(filePath) {
  return sha256(fs.readFileSync(filePath));
}

function readBoundedJson(filePath, label) {
  let stat;
  try { stat = fs.lstatSync(filePath); }
  catch (error) {
    throw new ReleaseTransactionError(`${label} is unreadable: ${error?.message || error}`, 76);
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_CONTROL_BYTES) {
    throw new ReleaseTransactionError(`${label} has an unsafe type or size`, 76);
  }
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch (error) { throw new ReleaseTransactionError(`${label} is invalid JSON: ${error?.message || error}`, 76); }
}

function ensureReleaseRoot(releaseRoot) {
  const resolved = path.resolve(releaseRoot);
  fs.mkdirSync(resolved, { recursive: true });
  const stat = fs.lstatSync(resolved);
  const real = fs.realpathSync.native(resolved);
  const samePath = process.platform === 'win32'
    ? real.toLowerCase() === resolved.toLowerCase()
    : real === resolved;
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath) {
    throw new ReleaseTransactionError(`release root is not a real directory: ${resolved}`, 76);
  }
  return resolved;
}

export function releaseTransactionPaths(releaseRoot) {
  const resolvedRoot = ensureReleaseRoot(releaseRoot);
  return {
    releaseRoot: resolvedRoot,
    lockPath: path.join(resolvedRoot, LOCK_NAME),
    journalPath: path.join(resolvedRoot, JOURNAL_NAME),
    prodManifest: path.join(resolvedRoot, 'prod', 'latest-prod.json'),
    transactionsRoot: path.join(resolvedRoot, 'staged', 'transactions'),
    recoveryRoot: path.join(resolvedRoot, 'staged', 'recovery'),
  };
}

function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}

function writeExclusiveJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let descriptor;
  try {
    descriptor = fs.openSync(filePath, 'wx', 0o600);
    fs.writeFileSync(descriptor, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
  } catch (error) {
    if (descriptor !== undefined) {
      try { fs.closeSync(descriptor); } catch {}
    }
    throw error;
  }
}

function validateLockOwner(value) {
  if (!value || value.schemaVersion !== RELEASE_LOCK_SCHEMA
      || !Number.isSafeInteger(value.ownerPid) || value.ownerPid <= 0
      || !Number.isSafeInteger(value.epoch) || value.epoch <= 0
      || typeof value.ownerToken !== 'string' || !/^[0-9a-f]{32}$/i.test(value.ownerToken)
      || !Number.isFinite(Date.parse(value.acquiredAt))
      || (value.heartbeatAt != null && !Number.isFinite(Date.parse(value.heartbeatAt)))) {
    throw new ReleaseTransactionError('release lock has unknown residue; preserve it and inspect manually', 74);
  }
  return value;
}

export function acquireReleaseLock(options) {
  const paths = releaseTransactionPaths(options.releaseRoot);
  let takeover = null;
  let priorEpoch = 0;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const owner = {
      schemaVersion: RELEASE_LOCK_SCHEMA,
      ownerPid: process.pid,
      ownerToken: crypto.randomBytes(16).toString('hex'),
      epoch: Math.max(Date.now(), priorEpoch + 1),
      acquiredAt: cdtTimestamp(),
      acquiredAtCdt: cdtTimestamp(),
      phase: String(options.phase || 'preflight').slice(0, 80),
      transactionId: options.transactionId || null,
    };
    try {
      writeExclusiveJson(paths.lockPath, owner);
      return { ...paths, owner, takeover, released: false };
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }

    const existing = validateLockOwner(readBoundedJson(paths.lockPath, 'release lock'));
    priorEpoch = existing.epoch;
    const lastOwnerActivity = existing.heartbeatAt || existing.acquiredAt;
    const ageMs = Math.max(0, Date.now() - Date.parse(lastOwnerActivity));
    const ownerAlive = processIsAlive(existing.ownerPid);
    if (ownerAlive) {
      const leaseState = ageMs >= LOCK_STALE_AFTER_MS
        ? 'stale heartbeat; live owner requires inspection'
        : 'active';
      throw new ReleaseTransactionError(
        `release lock busy: owner pid=${existing.ownerPid}, phase=${existing.phase || 'unknown'}, ageMs=${ageMs}, state=${leaseState}; second publisher refused without waiting`,
        73,
      );
    }
    const staleReceipts = fs.readdirSync(paths.releaseRoot)
      .filter((name) => name.startsWith(`${LOCK_NAME}.stale-`) && name.endsWith('.json'));
    if (staleReceipts.length >= MAX_STALE_LOCK_RECEIPTS) {
      throw new ReleaseTransactionError(
        `stale release lock receipt cap ${MAX_STALE_LOCK_RECEIPTS} reached; preserve and reconcile before publishing`,
        74,
      );
    }
    const stalePath = `${paths.lockPath}.stale-${Date.now()}-${existing.ownerToken.slice(0, 8)}.json`;
    try {
      fs.renameSync(paths.lockPath, stalePath);
      takeover = {
        priorOwnerPid: existing.ownerPid,
        priorEpoch: existing.epoch,
        ageMs,
        staleReason: 'owner-pid-dead',
        stalePath,
      };
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'EEXIST') continue;
      throw new ReleaseTransactionError(`stale release lock could not be quarantined: ${error?.message || error}`, 74);
    }
  }
  throw new ReleaseTransactionError('release lock acquisition did not converge', 73);
}

export function updateReleaseLock(lease, phase, transactionId = lease.owner.transactionId) {
  if (!lease || lease.released) return;
  const current = validateLockOwner(readBoundedJson(lease.lockPath, 'release lock'));
  if (current.ownerToken !== lease.owner.ownerToken) {
    throw new ReleaseTransactionError('release lock ownership changed while publishing', 74);
  }
  lease.owner = {
    ...current,
    phase: String(phase || 'unknown').slice(0, 80),
    transactionId: transactionId || null,
    heartbeatAt: cdtTimestamp(),
    heartbeatAtCdt: cdtTimestamp(),
  };
  atomicWriteJsonSync(lease.lockPath, lease.owner, {
    beforeRename: () => {
      const latest = validateLockOwner(readBoundedJson(lease.lockPath, 'release lock'));
      if (latest.ownerToken !== lease.owner.ownerToken) {
        throw new ReleaseTransactionError('release lock ownership changed before heartbeat replace', 74);
      }
    },
  });
}

export function releaseReleaseLock(lease) {
  if (!lease || lease.released) return false;
  lease.released = true;
  try {
    const current = validateLockOwner(readBoundedJson(lease.lockPath, 'release lock'));
    if (current.ownerToken !== lease.owner.ownerToken) return false;
    fs.unlinkSync(lease.lockPath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return true;
    return false;
  }
}

export function pointerSnapshot(manifestPath) {
  if (!fs.existsSync(manifestPath)) return { exists: false, digest: null, version: null, transactionId: null, sourceCommit: null };
  const stat = fs.lstatSync(manifestPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_CONTROL_BYTES) {
    throw new ReleaseTransactionError('release pointer has an unsafe type or size', 76);
  }
  const bytes = fs.readFileSync(manifestPath);
  let manifest;
  try { manifest = JSON.parse(bytes.toString('utf8')); }
  catch (error) { throw new ReleaseTransactionError(`release pointer is invalid JSON: ${error?.message || error}`, 76); }
  return {
    exists: true,
    digest: sha256(bytes),
    version: typeof manifest.version === 'string' ? manifest.version : null,
    transactionId: typeof manifest.transactionId === 'string' ? manifest.transactionId : null,
    sourceCommit: typeof manifest.sourceCommit === 'string' ? manifest.sourceCommit : null,
  };
}

function samePointer(left, right) {
  return Boolean(left?.exists) === Boolean(right?.exists)
    && (left?.digest || null) === (right?.digest || null);
}

function eventDigest(event) {
  return sha256(JSON.stringify({
    sequence: event.sequence,
    state: event.state,
    atCdt: event.atCdt,
    priorStateDigest: event.priorStateDigest,
    details: event.details || {},
  }));
}

function resolveJournalPaths(journal, releaseRoot) {
  const base = path.resolve(releaseRoot);
  const transactionsRoot = path.join(base, 'staged', 'transactions');
  const stagingOut = path.resolve(base, String(journal.stagingRelative || ''));
  const transactionManifest = path.resolve(base, String(journal.transactionManifestRelative || ''));
  const prodManifest = path.resolve(base, String(journal.prodManifestRelative || ''));
  if (!isPathInside(transactionsRoot, stagingOut)
      || path.dirname(stagingOut) !== path.resolve(transactionsRoot)
      || transactionManifest !== path.join(stagingOut, 'transaction-manifest.json')
      || prodManifest !== path.join(base, 'prod', 'latest-prod.json')) {
    throw new ReleaseTransactionError('invalid release transaction journal path boundary', 76);
  }
  return { releaseRoot: base, transactionsRoot, stagingOut, transactionManifest, prodManifest };
}

export function validateReleaseJournal(journal, releaseRoot) {
  const expectedOldPointer = journal?.expectedOldPointer;
  const expectedPointerValid = expectedOldPointer
    && typeof expectedOldPointer.exists === 'boolean'
    && (expectedOldPointer.exists
      ? DIGEST_RE.test(String(expectedOldPointer.digest || ''))
      : expectedOldPointer.digest == null);
  if (!journal || journal.schemaVersion !== RELEASE_TRANSACTION_SCHEMA
      || !TRANSACTION_ID_RE.test(String(journal.transactionId || ''))
      || !VERSION_RE.test(String(journal.version || ''))
      || !/^[0-9a-f]{40}$/i.test(String(journal.sourceCommit || ''))
      || !expectedPointerValid
      || !Array.isArray(journal.events) || journal.events.length < 1 || journal.events.length > MAX_EVENTS) {
    throw new ReleaseTransactionError('invalid release transaction journal; unknown transaction residue was preserved', 76);
  }
  resolveJournalPaths(journal, releaseRoot);
  let prior = null;
  let priorState = null;
  for (let index = 0; index < journal.events.length; index += 1) {
    const event = journal.events[index];
    if (event.sequence !== index + 1 || event.priorStateDigest !== prior || !ALLOWED_TRANSITIONS.has(event.state)) {
      throw new ReleaseTransactionError('invalid release transaction journal event sequence', 76);
    }
    if (priorState && !ALLOWED_TRANSITIONS.get(priorState)?.has(event.state)) {
      throw new ReleaseTransactionError(`invalid release transaction transition ${priorState} -> ${event.state}`, 76);
    }
    if (!DIGEST_RE.test(String(event.stateDigest || '')) || eventDigest(event) !== event.stateDigest) {
      throw new ReleaseTransactionError('invalid release transaction journal digest chain', 76);
    }
    prior = event.stateDigest;
    priorState = event.state;
  }
  return journal;
}

export function readActiveReleaseJournal(releaseRoot) {
  const { journalPath } = releaseTransactionPaths(releaseRoot);
  if (!fs.existsSync(journalPath)) return null;
  return validateReleaseJournal(readBoundedJson(journalPath, 'release transaction journal'), path.resolve(releaseRoot));
}

function relativeInside(releaseRoot, targetPath) {
  const resolvedRoot = path.resolve(releaseRoot);
  const resolvedTarget = path.resolve(targetPath);
  if (!isPathInside(resolvedRoot, resolvedTarget)) {
    throw new ReleaseTransactionError(`release transaction path escapes release root: ${resolvedTarget}`, 76);
  }
  return path.relative(resolvedRoot, resolvedTarget).replace(/\\/g, '/');
}

function assertRealArtifactBoundary(stagingOut, artifactPath) {
  const stagingStat = fs.lstatSync(stagingOut);
  const artifactStat = fs.lstatSync(artifactPath);
  if (!stagingStat.isDirectory() || stagingStat.isSymbolicLink()
      || !artifactStat.isDirectory() || artifactStat.isSymbolicLink()) {
    throw new ReleaseTransactionError('transaction staging or artifact is linked or not a directory', 76);
  }
  const realStaging = fs.realpathSync.native(stagingOut);
  const realArtifact = fs.realpathSync.native(artifactPath);
  if (!isPathInside(realStaging, realArtifact)) {
    throw new ReleaseTransactionError('transaction artifact real path escapes its staging directory', 76);
  }
}

export function beginReleaseTransaction(options) {
  const paths = releaseTransactionPaths(options.releaseRoot);
  if (fs.existsSync(paths.journalPath)) {
    throw new ReleaseTransactionError(`active release transaction journal already exists: ${paths.journalPath}`, 76);
  }
  if (!TRANSACTION_ID_RE.test(String(options.transactionId || '')) || !VERSION_RE.test(String(options.version || ''))
      || !/^[0-9a-f]{40}$/i.test(String(options.sourceCommit || ''))) {
    throw new ReleaseTransactionError('release transaction identity is malformed', 76);
  }
  const stagingOut = path.resolve(options.stagingOut);
  const transactionManifest = path.resolve(options.transactionManifest);
  const prodManifest = path.resolve(options.prodManifest || paths.prodManifest);
  const candidate = {
    schemaVersion: RELEASE_TRANSACTION_SCHEMA,
    transactionId: options.transactionId,
    version: options.version,
    sourceCommit: options.sourceCommit,
    ownerLease: {
      pid: options.lease?.owner?.ownerPid || process.pid,
      epoch: options.lease?.owner?.epoch || Date.now(),
    },
    createdAtCdt: cdtTimestamp(),
    stagingRelative: relativeInside(paths.releaseRoot, stagingOut),
    transactionManifestRelative: relativeInside(paths.releaseRoot, transactionManifest),
    prodManifestRelative: relativeInside(paths.releaseRoot, prodManifest),
    expectedOldPointer: pointerSnapshot(prodManifest),
    guardReceipt: String(options.guardReceipt || 'ship-score:1.00').slice(0, 120),
    verificationReceipt: options.verificationReceipt && typeof options.verificationReceipt === 'object'
      ? {
          receiptId: String(options.verificationReceipt.receiptId || '').slice(0, 160),
          receiptDigest: String(options.verificationReceipt.receiptDigest || '').slice(0, 64),
          inputDigest: String(options.verificationReceipt.inputDigest || '').slice(0, 64),
          cacheHit: options.verificationReceipt.cacheHit === true,
        }
      : null,
    buildReceipt: null,
    smokeReceipt: null,
    smokeArtifactReceipt: null,
    crashContinuityReceipt: null,
    rollbackTarget: null,
    events: [],
  };
  resolveJournalPaths(candidate, paths.releaseRoot);
  const prepared = {
    sequence: 1,
    state: 'prepared',
    atCdt: cdtTimestamp(),
    priorStateDigest: null,
    details: { expectedOldPointerDigest: candidate.expectedOldPointer.digest },
  };
  prepared.stateDigest = eventDigest(prepared);
  candidate.events.push(prepared);
  atomicWriteJsonSync(paths.journalPath, candidate, {
    beforeRename: () => {
      if (fs.existsSync(paths.journalPath)) {
        throw new ReleaseTransactionError('release transaction journal appeared during prepare', 75);
      }
    },
  });
  return validateReleaseJournal(candidate, paths.releaseRoot);
}

export function appendReleaseTransactionState(releaseRoot, state, details = {}, expectedStateDigest = null) {
  const paths = releaseTransactionPaths(releaseRoot);
  if (!fs.existsSync(paths.journalPath)) throw new ReleaseTransactionError('release transaction journal is missing', 76);
  const priorBytes = fs.readFileSync(paths.journalPath);
  if (priorBytes.length < 2 || priorBytes.length > MAX_CONTROL_BYTES) {
    throw new ReleaseTransactionError('release transaction journal has an unsafe size', 76);
  }
  let journal;
  try { journal = validateReleaseJournal(JSON.parse(priorBytes.toString('utf8')), paths.releaseRoot); }
  catch (error) {
    if (error instanceof ReleaseTransactionError) throw error;
    throw new ReleaseTransactionError(`invalid release transaction journal: ${error?.message || error}`, 76);
  }
  if (!journal) throw new ReleaseTransactionError('release transaction journal is missing', 76);
  const prior = journal.events.at(-1);
  if (expectedStateDigest && prior.stateDigest !== expectedStateDigest) {
    throw new ReleaseTransactionError('release transaction compare-and-append mismatch', 75);
  }
  if (!ALLOWED_TRANSITIONS.get(prior.state)?.has(state)) {
    throw new ReleaseTransactionError(`release transaction cannot move ${prior.state} -> ${state}`, 76);
  }
  const event = {
    sequence: journal.events.length + 1,
    state,
    atCdt: cdtTimestamp(),
    priorStateDigest: prior.stateDigest,
    details,
  };
  event.stateDigest = eventDigest(event);
  journal.events.push(event);
  if (state === 'built') journal.buildReceipt = details.buildReceipt || null;
  if (state === 'smoked') {
    journal.smokeReceipt = details.smokeReceipt || null;
    journal.smokeArtifactReceipt = details.smokeArtifactReceipt || null;
    journal.crashContinuityReceipt = details.crashContinuityReceipt || null;
  }
  if (state === 'rolling_back') journal.rollbackTarget = details.rollbackTarget || journal.expectedOldPointer.digest;
  const priorFileDigest = sha256(priorBytes);
  atomicWriteJsonSync(paths.journalPath, journal, {
    beforeRename: () => {
      if (!fs.existsSync(paths.journalPath) || fileDigest(paths.journalPath) !== priorFileDigest) {
        throw new ReleaseTransactionError('release transaction compare-and-append mismatch', 75);
      }
    },
  });
  return validateReleaseJournal(journal, paths.releaseRoot);
}

function stateOf(journal) {
  return journal.events.at(-1)?.state || 'unknown';
}

function eventDetails(journal, state) {
  return [...journal.events].reverse().find((event) => event.state === state)?.details || {};
}

export function buildReleaseTransactionReceipt(journal, outcome, extraSteps = []) {
  const steps = [...new Set([...journal.events.map((event) => event.state), ...extraSteps])];
  return {
    schemaVersion: RELEASE_TRANSACTION_SCHEMA,
    transactionId: journal.transactionId,
    version: journal.version,
    sourceCommit: journal.sourceCommit,
    steps,
    guardReceipt: journal.guardReceipt,
    verificationReceipt: journal.verificationReceipt || null,
    buildReceipt: journal.buildReceipt || null,
    smokeReceipt: journal.smokeReceipt,
    smokeArtifactReceipt: journal.smokeArtifactReceipt || null,
    crashContinuityReceipt: journal.crashContinuityReceipt || null,
    digests: {
      expectedOldPointer: journal.expectedOldPointer.digest,
      artifactManifest: eventDetails(journal, 'built').artifactManifestDigest || null,
      closeoutArtifact: eventDetails(journal, 'closed_out').closeoutArtifactDigest || null,
      newPointer: eventDetails(journal, 'pointer_promoted').newPointerDigest || null,
    },
    outcome,
    recordedAtCdt: cdtTimestamp(),
  };
}

function updateTransactionManifestReceipt(releaseRoot, journal, outcome, extraSteps = []) {
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  manifest.releaseTransaction = buildReleaseTransactionReceipt(journal, outcome, extraSteps);
  atomicWriteJsonSync(resolved.transactionManifest, manifest);
  return { manifest, digest: fileDigest(resolved.transactionManifest), receipt: manifest.releaseTransaction };
}

export function markReleaseTransactionBuilding(releaseRoot) {
  return appendReleaseTransactionState(releaseRoot, 'building');
}

export function markReleaseTransactionVersioned(releaseRoot) {
  const journal = readActiveReleaseJournal(releaseRoot);
  return appendReleaseTransactionState(releaseRoot, 'versioned', { version: journal.version });
}

export function markReleaseTransactionTreeCommitted(releaseRoot) {
  const journal = readActiveReleaseJournal(releaseRoot);
  return appendReleaseTransactionState(releaseRoot, 'tree_committed', { sourceCommit: journal.sourceCommit });
}

export function markReleaseTransactionBuilt(releaseRoot, buildReceipt = {}) {
  const journal = readActiveReleaseJournal(releaseRoot);
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  if (manifest.version !== journal.version || manifest.sourceCommit !== journal.sourceCommit) {
    throw new ReleaseTransactionError('transaction manifest provenance does not match the journal', 76);
  }
  const artifactPath = path.resolve(String(manifest.artifactPath || ''));
  if (!isPathInside(resolved.stagingOut, artifactPath) || !fs.existsSync(artifactPath)) {
    throw new ReleaseTransactionError('transaction artifact is missing or escapes its staging directory', 76);
  }
  assertRealArtifactBoundary(resolved.stagingOut, artifactPath);
  const artifactDigest = digestOutputTree(artifactPath);
  if (buildReceipt?.artifactDigest && buildReceipt.artifactDigest !== artifactDigest) {
    throw new ReleaseTransactionError('build receipt artifact digest does not match the packaged artifact', 76);
  }
  return appendReleaseTransactionState(releaseRoot, 'built', {
    artifactManifestDigest: fileDigest(resolved.transactionManifest),
    artifactDigest,
    buildReceipt: {
      receiptId: String(buildReceipt?.receiptId || '').slice(0, 160),
      receiptDigest: String(buildReceipt?.receiptDigest || '').slice(0, 64),
      inputDigest: String(buildReceipt?.inputDigest || '').slice(0, 64),
      outputDigest: String(buildReceipt?.outputDigest || '').slice(0, 64),
      cacheHit: buildReceipt?.cacheHit === true,
      packageExecutionCount: Number(buildReceipt?.packageExecutionCount) === 1 ? 1 : 0,
      artifactDigest,
    },
  });
}

export function markReleaseTransactionSmoked(releaseRoot, smokeReceipt = 'boot-smoke:passed') {
  const journal = readActiveReleaseJournal(releaseRoot);
  const artifactDigest = eventDetails(journal, 'built').artifactDigest;
  if (!artifactDigest) throw new ReleaseTransactionError('built artifact digest is missing before smoke', 76);
  const normalized = smokeReceipt && typeof smokeReceipt === 'object'
    ? {
        status: String(smokeReceipt.status || '').slice(0, 40),
        artifactDigest: String(smokeReceipt.artifactDigest || ''),
        detail: String(smokeReceipt.detail || '').slice(0, 120),
        crashContinuityReceipt: smokeReceipt.crashContinuityReceipt && typeof smokeReceipt.crashContinuityReceipt === 'object'
          ? {
              schemaVersion: String(smokeReceipt.crashContinuityReceipt.schemaVersion || '').slice(0, 80),
              status: String(smokeReceipt.crashContinuityReceipt.status || '').slice(0, 40),
              artifactDigest: String(smokeReceipt.crashContinuityReceipt.artifactDigest || ''),
              manifestArtifactSha256: String(smokeReceipt.crashContinuityReceipt.manifestArtifactSha256 || ''),
              receiptDigest: String(smokeReceipt.crashContinuityReceipt.receiptDigest || ''),
              relativePath: String(smokeReceipt.crashContinuityReceipt.relativePath || '').slice(0, 240),
            }
          : null,
      }
    : { status: 'passed', artifactDigest, detail: String(smokeReceipt).slice(0, 120), crashContinuityReceipt: null };
  if (normalized.status !== 'passed' || normalized.artifactDigest !== artifactDigest) {
    throw new ReleaseTransactionError('smoke receipt is not bound to the exact built artifact digest', 76);
  }
  const continuity = normalized.crashContinuityReceipt;
  if (!continuity
    || continuity.schemaVersion !== 'crash_restart_continuity_v1'
    || continuity.status !== 'passed'
    || continuity.artifactDigest !== artifactDigest
    || !/^[0-9a-f]{64}$/i.test(continuity.manifestArtifactSha256)
    || !/^[0-9a-f]{64}$/i.test(continuity.receiptDigest)
    || !continuity.relativePath) {
    throw new ReleaseTransactionError('crash continuity receipt is missing or not bound to the exact built artifact', 76);
  }
  return appendReleaseTransactionState(releaseRoot, 'smoked', {
    smokeReceipt: normalized.detail || 'packaged-boot-smoke:passed',
    smokeArtifactReceipt: normalized,
    crashContinuityReceipt: continuity,
  });
}

export function preserveValidatedBuiltArtifact(releaseRoot) {
  const journal = readActiveReleaseJournal(releaseRoot);
  if (stateOf(journal) !== 'built') throw new ReleaseTransactionError('only a built transaction can preserve its artifact', 76);
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const built = eventDetails(journal, 'built');
  if (!built.artifactManifestDigest || fileDigest(resolved.transactionManifest) !== built.artifactManifestDigest) {
    throw new ReleaseTransactionError('built transaction manifest digest changed; residue preserved', 76);
  }
  const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  if (manifest.version !== journal.version || manifest.sourceCommit !== journal.sourceCommit) {
    throw new ReleaseTransactionError('built transaction provenance changed; residue preserved', 76);
  }
  const artifactPath = path.resolve(String(manifest.artifactPath || ''));
  if (!isPathInside(resolved.stagingOut, artifactPath) || !fs.existsSync(artifactPath)) {
    throw new ReleaseTransactionError('built transaction artifact is missing or escaped; residue preserved', 76);
  }
  assertRealArtifactBoundary(resolved.stagingOut, artifactPath);
  const artifactDigest = digestOutputTree(artifactPath);
  if (!built.artifactDigest || artifactDigest !== built.artifactDigest) {
    throw new ReleaseTransactionError('built transaction artifact digest changed; residue preserved', 76);
  }
  return { journal, artifactPath, artifactDigest, receipt: buildReleaseTransactionReceipt(journal, 'validated_built_artifact_preserved') };
}

function revalidateBuiltArtifactDigest(releaseRoot, journal, phase) {
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  const artifactPath = path.resolve(String(manifest.artifactPath || ''));
  if (!isPathInside(resolved.stagingOut, artifactPath) || !fs.existsSync(artifactPath)) {
    throw new ReleaseTransactionError(`${phase} artifact is missing or outside its transaction; residue preserved`, 76);
  }
  assertRealArtifactBoundary(resolved.stagingOut, artifactPath);
  const expected = String(eventDetails(journal, 'built').artifactDigest || '');
  const actual = digestOutputTree(artifactPath);
  if (!expected || actual !== expected) {
    throw new ReleaseTransactionError(`${phase} artifact digest changed; residue preserved`, 76);
  }
  return { artifactPath, artifactDigest: actual };
}

export function closeOutStagedReleaseTransaction(releaseRoot) {
  let journal = readActiveReleaseJournal(releaseRoot);
  if (stateOf(journal) !== 'smoked') throw new ReleaseTransactionError('only a smoked transaction can close out', 76);
  const receipt = buildReleaseTransactionReceipt(journal, 'ready-to-promote', ['closed_out']);
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const builtDigest = eventDetails(journal, 'built').artifactManifestDigest;
  if (!builtDigest || fileDigest(resolved.transactionManifest) !== builtDigest) {
    throw new ReleaseTransactionError('staged transaction manifest changed after build verification; residue preserved', 76);
  }
  const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  revalidateBuiltArtifactDigest(releaseRoot, journal, 'post-smoke staged');
  manifest.releaseTransaction = receipt;
  atomicWriteJsonSync(resolved.transactionManifest, manifest);
  journal = appendReleaseTransactionState(releaseRoot, 'closed_out', {
    closeoutReceiptDigest: sha256(JSON.stringify(receipt)),
    closeoutArtifactDigest: fileDigest(resolved.transactionManifest),
  });
  return journal;
}

export function promoteReleaseTransaction(releaseRoot, options = {}) {
  let journal = readActiveReleaseJournal(releaseRoot);
  if (stateOf(journal) !== 'closed_out') throw new ReleaseTransactionError('only a closed-out transaction can promote its pointer', 76);
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const closeoutDigest = eventDetails(journal, 'closed_out').closeoutArtifactDigest;
  if (!closeoutDigest || fileDigest(resolved.transactionManifest) !== closeoutDigest) {
    throw new ReleaseTransactionError('closed-out transaction manifest changed before pointer promotion; residue preserved', 76);
  }
  const builtManifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
  const artifactPath = path.resolve(String(builtManifest.artifactPath || ''));
  if (!isPathInside(resolved.stagingOut, artifactPath) || !fs.existsSync(artifactPath)) {
    throw new ReleaseTransactionError('closed-out artifact is missing or outside its transaction', 76);
  }
  assertRealArtifactBoundary(resolved.stagingOut, artifactPath);
  const liveManifest = {
    ...builtManifest,
    manifestVersion: 2,
    transactionId: journal.transactionId,
    artifactPath,
    publishedAt: cdtTimestamp(),
    publishedAtCdt: cdtTimestamp(),
    releaseTransaction: buildReleaseTransactionReceipt(journal, 'published', ['pointer_promoted']),
  };
  atomicWriteJsonSync(resolved.prodManifest, liveManifest, {
    beforeRename: () => {
      options.beforeCompare?.();
      if (fileDigest(resolved.transactionManifest) !== closeoutDigest) {
        throw new ReleaseTransactionError('closed-out transaction manifest changed during pointer promotion; residue preserved', 76);
      }
      revalidateBuiltArtifactDigest(releaseRoot, journal, 'closed-out');
      const current = pointerSnapshot(resolved.prodManifest);
      if (!samePointer(current, journal.expectedOldPointer)) {
        throw new ReleaseTransactionError(
          `release pointer compare-and-swap mismatch: expected=${journal.expectedOldPointer.digest || 'missing'}, current=${current.digest || 'missing'}`,
          75,
        );
      }
    },
  });
  const newPointerDigest = fileDigest(resolved.prodManifest);
  options.afterRename?.({ newPointerDigest, liveManifest });
  journal = appendReleaseTransactionState(releaseRoot, 'pointer_promoted', { newPointerDigest });
  updateTransactionManifestReceipt(releaseRoot, journal, 'published');
  return { journal, liveManifest: JSON.parse(fs.readFileSync(resolved.prodManifest, 'utf8')), newPointerDigest };
}

export function markReleaseTransactionLedgerProjected(releaseRoot, ledgerReceipt = 'ledger-projected') {
  let journal = appendReleaseTransactionState(releaseRoot, 'ledger_projected', {
    ledgerReceipt: String(ledgerReceipt).slice(0, 160),
  });
  updateTransactionManifestReceipt(releaseRoot, journal, 'published');
  journal = readActiveReleaseJournal(releaseRoot);
  return journal;
}

function archiveActiveJournal(releaseRoot, journal, rolledBack = false) {
  const paths = releaseTransactionPaths(releaseRoot);
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const archivePath = rolledBack
    ? path.join(paths.recoveryRoot, `${journal.transactionId}.release-transaction.json`)
    : path.join(resolved.stagingOut, 'release-transaction.json');
  if (rolledBack) {
    const rollbackReceipts = fs.existsSync(paths.recoveryRoot)
      ? fs.readdirSync(paths.recoveryRoot).filter((name) => name.endsWith('.release-transaction.json'))
      : [];
    if (!fs.existsSync(archivePath) && rollbackReceipts.length >= MAX_ROLLBACK_RECEIPTS) {
      throw new ReleaseTransactionError(
        `rollback receipt cap ${MAX_ROLLBACK_RECEIPTS} reached; preserve and reconcile before continuing`,
        76,
      );
    }
  }
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  if (fs.existsSync(archivePath)) {
    const archived = readBoundedJson(archivePath, 'archived release transaction');
    if (sha256(JSON.stringify(archived)) !== sha256(JSON.stringify(journal))) {
      throw new ReleaseTransactionError(`release transaction archive conflict: ${archivePath}`, 76);
    }
    fs.unlinkSync(paths.journalPath);
  } else {
    fs.renameSync(paths.journalPath, archivePath);
  }
  return archivePath;
}

export function completeReleaseTransaction(releaseRoot, options = {}) {
  let journal = readActiveReleaseJournal(releaseRoot);
  const state = stateOf(journal);
  if (state === 'ledger_projected') journal = appendReleaseTransactionState(releaseRoot, 'complete');
  else if (state !== 'complete') throw new ReleaseTransactionError(`cannot complete transaction from ${state}`, 76);
  options.beforeArchive?.(journal);
  updateTransactionManifestReceipt(releaseRoot, journal, 'complete');
  const archivePath = archiveActiveJournal(releaseRoot, journal, false);
  return { journal, archivePath, receipt: buildReleaseTransactionReceipt(journal, 'complete') };
}

function assertPointerStillExpected(journal, resolved) {
  const current = pointerSnapshot(resolved.prodManifest);
  if (!samePointer(current, journal.expectedOldPointer)) {
    throw new ReleaseTransactionError(
      `partial transaction cannot roll back because the pointer changed: expected=${journal.expectedOldPointer.digest || 'missing'}, current=${current.digest || 'missing'}`,
      76,
    );
  }
}

export function rollBackPartialReleaseTransaction(releaseRoot, reason = 'partial staging', options = {}) {
  let journal = readActiveReleaseJournal(releaseRoot);
  const state = stateOf(journal);
  if (!['prepared', 'versioned', 'tree_committed', 'building', 'built', 'smoked', 'closed_out', 'rolling_back', 'rolled_back'].includes(state)) {
    throw new ReleaseTransactionError(`transaction state ${state} is not a partial-stage rollback`, 76);
  }
  const resolved = resolveJournalPaths(journal, releaseRoot);
  if (!options.allowPointerMismatch) assertPointerStillExpected(journal, resolved);
  if (state !== 'rolling_back' && state !== 'rolled_back') {
    journal = appendReleaseTransactionState(releaseRoot, 'rolling_back', {
      reason: String(reason).slice(0, 160),
      rollbackTarget: journal.expectedOldPointer.digest,
      pointerMismatchPreserved: Boolean(options.allowPointerMismatch),
    });
  }
  const stagingStat = (() => {
    try { return fs.lstatSync(resolved.stagingOut); } catch { return null; }
  })();
  if (stagingStat) {
    if (!stagingStat.isDirectory() || stagingStat.isSymbolicLink()) {
      throw new ReleaseTransactionError('partial staging path is linked or not a directory; residue preserved', 76);
    }
    fs.rmSync(resolved.stagingOut, { recursive: true, force: true });
  }
  journal = readActiveReleaseJournal(releaseRoot);
  if (stateOf(journal) !== 'rolled_back') journal = appendReleaseTransactionState(releaseRoot, 'rolled_back');
  const archivePath = archiveActiveJournal(releaseRoot, journal, true);
  return { journal, archivePath, receipt: buildReleaseTransactionReceipt(journal, 'rolled_back') };
}

export function recoverReleaseTransaction(releaseRoot, options = {}) {
  let journal = readActiveReleaseJournal(releaseRoot);
  if (!journal) return { action: 'none', receipt: null };
  let state = stateOf(journal);
  if (state === 'built') {
    options.beforeRollForward?.(journal, state);
    const preserved = preserveValidatedBuiltArtifact(releaseRoot);
    return { action: 'validated_built_artifact_preserved', ...preserved };
  }
  if (['prepared', 'versioned', 'tree_committed', 'building', 'rolling_back', 'rolled_back'].includes(state)) {
    const allowPointerMismatch = Boolean(eventDetails(journal, 'rolling_back').pointerMismatchPreserved);
    const rolledBack = rollBackPartialReleaseTransaction(
      releaseRoot,
      `recovery from ${state}`,
      { allowPointerMismatch },
    );
    return { action: 'rolled_back', ...rolledBack };
  }
  if (state === 'smoked' || state === 'closed_out') {
    options.beforeRollForward?.(journal, state);
  }
  if (state === 'smoked') {
    journal = closeOutStagedReleaseTransaction(releaseRoot);
    state = stateOf(journal);
  }
  if (state === 'closed_out') {
    const resolved = resolveJournalPaths(journal, releaseRoot);
    const current = pointerSnapshot(resolved.prodManifest);
    const liveManifest = current.exists ? readBoundedJson(resolved.prodManifest, 'release pointer') : null;
    const transactionManifest = fs.existsSync(resolved.transactionManifest)
      ? readBoundedJson(resolved.transactionManifest, 'transaction manifest')
      : null;
    const alreadyPromoted = current.exists
      && current.transactionId === journal.transactionId
      && current.version === journal.version
      && current.sourceCommit === journal.sourceCommit
      && liveManifest?.releaseTransaction?.transactionId === journal.transactionId
      && liveManifest?.releaseTransaction?.outcome === 'published'
      && liveManifest?.releaseTransaction?.digests?.closeoutArtifact === eventDetails(journal, 'closed_out').closeoutArtifactDigest
      && fileDigest(resolved.transactionManifest) === eventDetails(journal, 'closed_out').closeoutArtifactDigest
      && path.resolve(String(liveManifest?.artifactPath || '')) === path.resolve(String(transactionManifest?.artifactPath || ''));
    if (alreadyPromoted) {
      journal = appendReleaseTransactionState(releaseRoot, 'pointer_promoted', { newPointerDigest: current.digest });
      updateTransactionManifestReceipt(releaseRoot, journal, 'published');
    } else {
      const promoted = promoteReleaseTransaction(releaseRoot);
      journal = promoted.journal;
    }
    state = stateOf(journal);
  }
  if (state === 'pointer_promoted') {
    const resolved = resolveJournalPaths(journal, releaseRoot);
    const expectedNew = eventDetails(journal, 'pointer_promoted').newPointerDigest;
    const current = pointerSnapshot(resolved.prodManifest);
    if (!current.exists || current.digest !== expectedNew) {
      throw new ReleaseTransactionError('promoted transaction pointer no longer matches its journal; unknown transaction residue preserved', 76);
    }
    return { action: 'pointer_promoted', journal, receipt: buildReleaseTransactionReceipt(journal, 'published') };
  }
  if (state === 'ledger_projected') {
    const completed = completeReleaseTransaction(releaseRoot);
    return { action: 'complete', ...completed };
  }
  if (state === 'complete') {
    const completed = completeReleaseTransaction(releaseRoot);
    return { action: 'complete', ...completed };
  }
  throw new ReleaseTransactionError(`unknown release transaction state ${state}; residue preserved`, 76);
}

function fixtureIdentity() {
  return `fixture-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function writeFixtureArtifact(releaseRoot, journal) {
  const resolved = resolveJournalPaths(journal, releaseRoot);
  const artifactPath = path.join(resolved.stagingOut, 'Apex-win32-x64');
  fs.mkdirSync(artifactPath, { recursive: true });
  fs.writeFileSync(path.join(artifactPath, 'Apex.exe'), 'fixture artifact\n');
  atomicWriteJsonSync(resolved.transactionManifest, {
    manifestVersion: 1,
    channel: 'prod',
    version: journal.version,
    buildId: `${journal.transactionId}-build`,
    sourceCommit: journal.sourceCommit,
    publishedAt: cdtTimestamp(),
    releaseNotes: '# Apex v1.0.1\n\n## Changes\n\nFixture transaction.\n\n## Security\n\nFixture.',
    artifactKind: 'directory',
    artifactSha256: sha256('fixture artifact\n'),
    artifactSize: Buffer.byteLength('fixture artifact\n'),
    artifactFileCount: 1,
    artifactPath,
  });
}

function crashAfter(expected, actual) {
  if (expected === actual) throw new InjectedTransactionCrash(actual);
}

function fixtureSmokeReceipt(releaseRoot, artifactDigestOverride = '') {
  const artifactDigest = artifactDigestOverride || eventDetails(readActiveReleaseJournal(releaseRoot), 'built').artifactDigest;
  return {
    status: 'passed',
    artifactDigest,
    detail: 'fixture-smoke:passed',
    crashContinuityReceipt: {
      schemaVersion: 'crash_restart_continuity_v1',
      status: 'passed',
      artifactDigest,
      manifestArtifactSha256: sha256(`fixture-manifest:${artifactDigest}`),
      receiptDigest: sha256(`fixture-continuity:${artifactDigest}`),
      relativePath: 'fixture/crash-restart-continuity.json',
    },
  };
}

async function runFixturePublish(releaseRoot, lease, crashStep, beforeCompare) {
  const paths = releaseTransactionPaths(releaseRoot);
  const transactionId = fixtureIdentity();
  const stagingOut = path.join(paths.transactionsRoot, transactionId);
  beginReleaseTransaction({
    releaseRoot,
    transactionId,
    version: '1.0.1',
    sourceCommit: 'a'.repeat(40),
    stagingOut,
    transactionManifest: path.join(stagingOut, 'transaction-manifest.json'),
    prodManifest: paths.prodManifest,
    lease,
    guardReceipt: 'fixture-guard:pass',
  });
  updateReleaseLock(lease, 'prepared', transactionId);
  crashAfter(crashStep, 'prepared');
  markReleaseTransactionVersioned(releaseRoot);
  crashAfter(crashStep, 'versioned');
  markReleaseTransactionTreeCommitted(releaseRoot);
  crashAfter(crashStep, 'tree_committed');
  markReleaseTransactionBuilding(releaseRoot);
  updateReleaseLock(lease, 'building', transactionId);
  crashAfter(crashStep, 'building');
  writeFixtureArtifact(releaseRoot, readActiveReleaseJournal(releaseRoot));
  markReleaseTransactionBuilt(releaseRoot);
  crashAfter(crashStep, 'built');
  markReleaseTransactionSmoked(releaseRoot, fixtureSmokeReceipt(releaseRoot));
  crashAfter(crashStep, 'smoked');
  closeOutStagedReleaseTransaction(releaseRoot);
  crashAfter(crashStep, 'closed_out');
  promoteReleaseTransaction(releaseRoot, {
    beforeCompare,
    afterRename: () => crashAfter(crashStep, 'pointer_swapped'),
  });
  crashAfter(crashStep, 'pointer_promoted');
  markReleaseTransactionLedgerProjected(releaseRoot, 'fixture-ledger:projected');
  crashAfter(crashStep, 'ledger_projected');
  return completeReleaseTransaction(releaseRoot, {
    beforeArchive: () => crashAfter(crashStep, 'complete'),
  });
}

export async function runReleaseTransactionFixtureCli(options) {
  const releaseRoot = ensureReleaseRoot(options.releaseRoot);
  let lease;
  try {
    lease = acquireReleaseLock({ releaseRoot, phase: `fixture:${options.action}` });
    if (lease.takeover) {
      console.log(`RECOVERY RECEIPT stale lock takeover: prior owner pid=${lease.takeover.priorOwnerPid}, epoch=${lease.takeover.priorEpoch}`);
    }
    if (options.action === 'try-lock') return 0;
    if (options.action === 'hold-lock') {
      const holdMs = Math.max(1, Math.min(15_000, Number(options.holdMs) || 10_000));
      console.log(`fixture lock held by owner pid=${process.pid}`);
      await new Promise((resolve) => setTimeout(resolve, holdMs));
      return 0;
    }
    if (options.action === 'publish') {
      await runFixturePublish(releaseRoot, lease, options.crashAfter);
      return 0;
    }
    if (options.action === 'cas-mismatch') {
      await runFixturePublish(releaseRoot, lease, null, () => {
        const manifestPath = releaseTransactionPaths(releaseRoot).prodManifest;
        atomicWriteJsonSync(manifestPath, {
          manifestVersion: 2,
          channel: 'prod',
          version: '9.9.9',
          transactionId: 'competing-writer',
          artifactPath: path.join(releaseRoot, 'competing-artifact'),
        });
      });
      return 0;
    }
    if (options.action === 'artifact-tamper-before-promote') {
      await runFixturePublish(releaseRoot, lease, null, () => {
        const journal = readActiveReleaseJournal(releaseRoot);
        const resolved = resolveJournalPaths(journal, releaseRoot);
        const manifest = readBoundedJson(resolved.transactionManifest, 'transaction manifest');
        fs.writeFileSync(path.join(path.resolve(manifest.artifactPath), 'Apex.exe'), 'fixture artifact mutated after smoke\n');
      });
      return 0;
    }
    if (options.action === 'recover') {
      const recovery = recoverReleaseTransaction(releaseRoot);
      if (recovery.action === 'validated_built_artifact_preserved') {
        markReleaseTransactionSmoked(releaseRoot, fixtureSmokeReceipt(releaseRoot, recovery.artifactDigest));
        closeOutStagedReleaseTransaction(releaseRoot);
        promoteReleaseTransaction(releaseRoot);
        markReleaseTransactionLedgerProjected(releaseRoot, 'fixture-recovery-ledger:projected');
        completeReleaseTransaction(releaseRoot);
      }
      if (recovery.action === 'pointer_promoted') {
        markReleaseTransactionLedgerProjected(releaseRoot, 'fixture-recovery-ledger:projected');
        completeReleaseTransaction(releaseRoot);
      }
      console.log(`RECOVERY RECEIPT action=${recovery.action} transaction=${recovery.journal?.transactionId || 'none'} outcome=${recovery.receipt?.outcome || 'none'}`);
      return 0;
    }
    throw new ReleaseTransactionError(`unknown transaction fixture action: ${options.action}`, 64);
  } catch (error) {
    console.error(error?.message || error);
    return error?.exitCode || 1;
  } finally {
    releaseReleaseLock(lease);
  }
}
