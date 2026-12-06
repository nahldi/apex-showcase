import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWriteJsonSync } from './lib/atomic-release.mjs';
import { captureProcessIdentity, sameProcessIdentity } from './lib/owned-process.mjs';

const POINTER_NAME = 'current-dev.json';
const DEV_OUTPUT_NAME = 'Apex Dev-win32-x64';
const DEV_EXE_NAME = 'Apex Dev.exe';

function isSubpath(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
}

function devReleaseRoot(projectRoot) {
  return path.resolve(projectRoot, 'release', 'dev');
}

export function writeDevArtifactPointer(projectRoot, artifactDir, metadata = {}, options = {}) {
  const fsOps = options.fsOps || fs;
  const releaseRoot = devReleaseRoot(projectRoot);
  const artifactPath = path.resolve(artifactDir);
  const executablePath = path.join(artifactPath, DEV_EXE_NAME);
  if (!isSubpath(releaseRoot, artifactPath) || path.basename(artifactPath) !== DEV_OUTPUT_NAME) {
    throw new Error(`Refusing Dev artifact outside the release/dev boundary: ${artifactPath}`);
  }
  if (!fsOps.existsSync(executablePath) || !fsOps.statSync(executablePath).isFile()) {
    throw new Error(`Dev artifact executable is missing: ${executablePath}`);
  }

  fsOps.mkdirSync(releaseRoot, { recursive: true });
  const pointerPath = path.join(releaseRoot, POINTER_NAME);
  const payload = {
    schemaVersion: 1,
    artifactPath,
    executablePath,
    activatedAt: new Date().toISOString(),
    ...(metadata.buildId ? { buildId: metadata.buildId } : {}),
    ...(metadata.sourceCommit ? { sourceCommit: metadata.sourceCommit } : {}),
    ...(metadata.sourceBinding ? { sourceBinding: metadata.sourceBinding } : {}),
  };
  atomicWriteJsonSync(pointerPath, payload, { fsOps });
  return { pointerPath, ...payload };
}

export function resolveDevArtifact(projectRoot, options = {}) {
  const fsOps = options.fsOps || fs;
  const releaseRoot = devReleaseRoot(projectRoot);
  const pointerPath = path.join(releaseRoot, POINTER_NAME);
  let pointerError = null;

  if (fsOps.existsSync(pointerPath)) {
    try {
      const pointer = JSON.parse(fsOps.readFileSync(pointerPath, 'utf8'));
      const artifactPath = path.resolve(pointer.artifactPath || '');
      const executablePath = path.resolve(pointer.executablePath || path.join(artifactPath, DEV_EXE_NAME));
      if (pointer.schemaVersion !== 1) throw new Error('unsupported schemaVersion');
      if (!isSubpath(releaseRoot, artifactPath) || path.basename(artifactPath) !== DEV_OUTPUT_NAME) {
        throw new Error('artifactPath escapes release/dev or has the wrong output name');
      }
      if (executablePath !== path.join(artifactPath, DEV_EXE_NAME)) {
        throw new Error('executablePath does not match the Dev artifact');
      }
      if (!fsOps.existsSync(executablePath) || !fsOps.statSync(executablePath).isFile()) {
        throw new Error('pointed executable does not exist');
      }
      return { source: 'pointer', pointerPath, artifactPath, executablePath, pointer };
    } catch (error) {
      pointerError = error instanceof Error ? error.message : String(error);
      if (options.strictPointer) throw new Error(`Invalid Dev artifact pointer ${pointerPath}: ${pointerError}`);
    }
  }

  const artifactPath = path.join(releaseRoot, DEV_OUTPUT_NAME);
  const executablePath = path.join(artifactPath, DEV_EXE_NAME);
  if (fsOps.existsSync(executablePath) && fsOps.statSync(executablePath).isFile()) {
    return { source: 'canonical', pointerPath, artifactPath, executablePath, pointerError };
  }
  throw new Error(
    `No runnable Dev artifact. Pointer: ${pointerPath}${pointerError ? ` (${pointerError})` : ''}; canonical: ${executablePath}`,
  );
}

export function acquirePackageSingleFlight(outputRoot, channel, options = {}) {
  const fsOps = options.fsOps || fs;
  const getIdentity = options.captureProcessIdentity || captureProcessIdentity;
  const lockRoot = path.resolve(outputRoot);
  fsOps.mkdirSync(lockRoot, { recursive: true });
  const lockPath = path.join(lockRoot, `.package-${channel}.lock`);
  const token = options.token || `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const owner = options.ownerIdentity || getIdentity(process.pid);
  if (!owner?.ownerStart) {
    throw new Error('Cannot acquire package lock without a verifiable PID/start-time identity');
  }
  const payload = { token, pid: process.pid, channel, ownerStart: owner.ownerStart, executable: owner.executable || '' };
  let descriptor;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      descriptor = fsOps.openSync(lockPath, 'wx');
      fsOps.writeFileSync(descriptor, JSON.stringify(payload) + '\n');
      if (typeof fsOps.fsyncSync === 'function') fsOps.fsyncSync(descriptor);
      break;
    } catch (error) {
      if (descriptor !== undefined) {
        try { fsOps.closeSync(descriptor); } catch {}
        descriptor = undefined;
        try { fsOps.unlinkSync(lockPath); } catch {}
        throw error;
      }
      if (!(error instanceof Error) || error.code !== 'EEXIST' || attempt > 0) throw error;

      let holder = null;
      try { holder = JSON.parse(fsOps.readFileSync(lockPath, 'utf8')); } catch {}
      if (!holder) {
        let ageMs = 0;
        try { ageMs = Date.now() - fsOps.statSync(lockPath).mtimeMs; } catch {}
        if (ageMs < 30_000) {
          throw new Error(`Package lock is new but incomplete; refusing unsafe recovery: ${lockPath}`);
        }
      } else {
        const live = getIdentity(holder.pid);
        if (sameProcessIdentity(holder, live)) {
          throw new Error(`Package already active for ${channel}; lock=${lockPath}; holder=${JSON.stringify(holder)}`);
        }
      }

      const stalePath = `${lockPath}.stale-${token}`;
      try {
        fsOps.renameSync(lockPath, stalePath);
        fsOps.rmSync(stalePath, { force: true });
      } catch (recoveryError) {
        throw new Error(`Stale package lock recovery failed for ${lockPath}: ${recoveryError?.message || recoveryError}`);
      }
    }
  }

  if (descriptor === undefined) throw new Error(`Package lock acquisition failed: ${lockPath}`);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try { fsOps.closeSync(descriptor); } finally {
      try {
        const current = JSON.parse(fsOps.readFileSync(lockPath, 'utf8'));
        if (current.token === token) fsOps.unlinkSync(lockPath);
      } catch {}
    }
  };
}
