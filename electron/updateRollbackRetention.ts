import { lstat, mkdir, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';

export interface RollbackTransactionPlan {
  sourceRoot: string;
  backupRoot: string;
  skipBackup: boolean;
}

export function planRollbackTransaction(input: {
  updatesRoot: string;
  sourceRoot: string;
  recovery: boolean;
}): RollbackTransactionPlan {
  const updatesRoot = path.resolve(String(input.updatesRoot || ''));
  const sourceRoot = path.resolve(String(input.sourceRoot || ''));
  const rollbackRoot = path.join(updatesRoot, 'rollback');
  const redoRoot = path.join(updatesRoot, 'rollback-redo');
  const same = (left: string, right: string) => process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
  if (!same(sourceRoot, rollbackRoot) && !same(sourceRoot, redoRoot)) {
    throw new Error('rollback source must be an exact fixed slot inside updates root');
  }
  if (input.recovery) return { sourceRoot, backupRoot: sourceRoot, skipBackup: true };
  const backupRoot = same(sourceRoot, redoRoot) ? rollbackRoot : redoRoot;
  if (sourceRoot === backupRoot) throw new Error('rollback source and backup must not alias');
  return { sourceRoot, backupRoot, skipBackup: false };
}

export interface PrepareRollbackRedoInput {
  installRoot: string;
  updatesRoot: string;
  copyDirectory(source: string, destination: string): Promise<void>;
  verifyInstall(root: string): Promise<boolean>;
  removeDirectory?(root: string): Promise<void>;
  renamePath?(source: string, destination: string): Promise<void>;
}

export interface PrepareRollbackRedoReceipt {
  ok: boolean;
  slot: string;
  reason?: 'copy_failed' | 'verification_failed' | 'promote_failed' | 'unsafe_root';
  detail?: string;
}

export interface PrepareVerifiedRollbackSlotInput {
  installRoot: string;
  updatesRoot: string;
  backupRoot: string;
  copyDirectory(source: string, destination: string): Promise<void>;
  verifyInstall(root: string): Promise<boolean>;
  removeDirectory?(root: string): Promise<void>;
  renamePath?(source: string, destination: string): Promise<void>;
}

async function isPlainDirectory(root: string): Promise<boolean> {
  const info = await lstat(root).catch(() => null);
  if (!info?.isDirectory() || info.isSymbolicLink()) return false;
  return path.resolve(await realpath(root).catch(() => '')) === path.resolve(root);
}

function samePath(left: string, right: string): boolean {
  return process.platform === 'win32'
    ? path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase()
    : path.resolve(left) === path.resolve(right);
}

function pathsOverlap(left: string, right: string): boolean {
  const contains = (parent: string, child: string) => {
    const relative = path.relative(path.resolve(parent), path.resolve(child));
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  };
  return contains(left, right) || contains(right, left);
}

export async function prepareVerifiedRollbackSlot(
  input: PrepareVerifiedRollbackSlotInput,
): Promise<PrepareRollbackRedoReceipt> {
  const updatesRoot = path.resolve(input.updatesRoot);
  const installRoot = path.resolve(input.installRoot);
  const backupRoot = path.resolve(input.backupRoot);
  const rollbackRoot = path.join(updatesRoot, 'rollback');
  const redoRoot = path.join(updatesRoot, 'rollback-redo');
  if (!samePath(backupRoot, rollbackRoot) && !samePath(backupRoot, redoRoot)) {
    return { ok: false, slot: backupRoot, reason: 'unsafe_root' };
  }
  const next = `${backupRoot}.new`;
  const previous = `${backupRoot}.previous`;
  if ([updatesRoot, backupRoot, next, previous].some((candidate) => pathsOverlap(installRoot, candidate))) {
    return { ok: false, slot: backupRoot, reason: 'unsafe_root', detail: 'install and rollback roots must be disjoint' };
  }
  await mkdir(updatesRoot, { recursive: true });
  if (!await isPlainDirectory(updatesRoot) || !await isPlainDirectory(installRoot)) {
    return { ok: false, slot: backupRoot, reason: 'unsafe_root' };
  }
  const removeDirectory = input.removeDirectory
    ?? ((root: string) => rm(root, { recursive: true, force: true }));
  const renamePath = input.renamePath ?? rename;
  const errorDetail = (operation: string, error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    return `${operation}: ${detail}`;
  };
  for (const candidate of [backupRoot, next, previous]) {
    const exists = await lstat(candidate).catch(() => null);
    if (exists && (!exists.isDirectory() || exists.isSymbolicLink()
      || path.resolve(await realpath(candidate).catch(() => '')) !== path.resolve(candidate))) {
      return { ok: false, slot: backupRoot, reason: 'unsafe_root' };
    }
  }
  if (!await isPlainDirectory(backupRoot) && await isPlainDirectory(previous)) {
    if (await input.verifyInstall(previous).catch(() => false)) {
      try {
        await renamePath(previous, backupRoot);
      } catch (error) {
        return { ok: false, slot: backupRoot, reason: 'promote_failed', detail: errorDetail('restore_previous', error) };
      }
    }
  }
  try {
    await removeDirectory(next);
  } catch (error) {
    return { ok: false, slot: backupRoot, reason: 'promote_failed', detail: errorDetail('retire_next', error) };
  }
  try {
    await input.copyDirectory(installRoot, next);
  } catch (error) {
    await removeDirectory(next).catch(() => undefined);
    return { ok: false, slot: backupRoot, reason: 'copy_failed', detail: errorDetail('copy_live_install', error) };
  }
  if (!await isPlainDirectory(next) || !await input.verifyInstall(next).catch(() => false)) {
    await removeDirectory(next).catch(() => undefined);
    return { ok: false, slot: backupRoot, reason: 'verification_failed' };
  }
  let movedPrevious = false;
  let promotedNext = false;
  let promotionOperation = 'retire_previous';
  try {
    await removeDirectory(previous);
    if (await isPlainDirectory(backupRoot)) {
      promotionOperation = 'move_active_to_previous';
      await renamePath(backupRoot, previous);
      movedPrevious = true;
    }
    promotionOperation = 'promote_next';
    await renamePath(next, backupRoot);
    promotedNext = true;
    promotionOperation = 'verify_promoted';
    if (!await isPlainDirectory(backupRoot) || !await input.verifyInstall(backupRoot)) {
      throw new Error('promoted rollback slot failed verification');
    }
    let cleanupDetail: string | undefined;
    try {
      await removeDirectory(previous);
    } catch (error) {
      cleanupDetail = errorDetail('retire_previous_after_promote', error);
    }
    return { ok: true, slot: backupRoot, ...(cleanupDetail ? { detail: cleanupDetail } : {}) };
  } catch (error) {
    const recoveryDetails: string[] = [];
    try {
      await removeDirectory(next);
    } catch (cleanupError) {
      recoveryDetails.push(errorDetail('retire_failed_next', cleanupError));
    }
    if (promotedNext) {
      try {
        await removeDirectory(backupRoot);
      } catch (cleanupError) {
        recoveryDetails.push(errorDetail('retire_failed_promoted', cleanupError));
      }
    }
    if (movedPrevious && !await isPlainDirectory(backupRoot)) {
      try {
        await renamePath(previous, backupRoot);
      } catch (restoreError) {
        recoveryDetails.push(errorDetail('restore_previous', restoreError));
      }
    }
    const detail = [errorDetail(promotionOperation, error), ...recoveryDetails].join('; ');
    return { ok: false, slot: backupRoot, reason: 'promote_failed', detail };
  }
}

export async function prepareRollbackRedo(input: PrepareRollbackRedoInput): Promise<PrepareRollbackRedoReceipt> {
  return prepareVerifiedRollbackSlot({
    ...input,
    backupRoot: path.join(path.resolve(input.updatesRoot), 'rollback-redo'),
  });
}
