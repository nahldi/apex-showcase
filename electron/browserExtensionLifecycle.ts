import fs from 'node:fs';
import path from 'node:path';

export interface ExtensionActivationResult {
  extension: { id: string; name?: string; version?: string };
  ready: boolean;
  reason?: string;
}

export type ExtensionActivationReceipt<T extends ExtensionActivationResult> =
  | { ok: true; loaded: T }
  | {
      ok: false;
      error: string;
      candidate?: T;
      restored?: T;
      priorRetained?: boolean;
    };

export async function activateExtensionCandidateWithRollback<T extends ExtensionActivationResult>(opts: {
  candidateDir: string;
  prior?: { id: string; dir: string };
  load: (dir: string) => Promise<T>;
  remove: (id: string) => void | Promise<void>;
  rejectCandidate?: (candidate: T) => string | null;
}): Promise<ExtensionActivationReceipt<T>> {
  if (opts.prior) {
    try {
      await opts.remove(opts.prior.id);
    } catch (error) {
      return {
        ok: false,
        error: `prior extension could not be stopped: ${error instanceof Error ? error.message : String(error)}`,
        priorRetained: true,
      };
    }
  }

  let candidate: T | undefined;
  let candidateError = '';
  try {
    candidate = await opts.load(opts.candidateDir);
    candidateError = opts.rejectCandidate?.(candidate) || '';
    if (!candidateError) return { ok: true, loaded: candidate };
  } catch (error) {
    candidateError = error instanceof Error ? error.message : String(error);
  }

  if (candidate) {
    try { await opts.remove(candidate.extension.id); } catch {}
  }

  if (!opts.prior) {
    return { ok: false, error: candidateError || 'extension activation failed', candidate };
  }

  try {
    const restored = await opts.load(opts.prior.dir);
    const rollbackSuffix = restored.ready ? '' : `; prior restore was not ready (${restored.reason || 'unknown'})`;
    return {
      ok: false,
      error: `${candidateError || 'extension activation failed'}${rollbackSuffix}`,
      candidate,
      restored,
    };
  } catch (error) {
    return {
      ok: false,
      error: `${candidateError || 'extension activation failed'}; prior restore failed: ${error instanceof Error ? error.message : String(error)}`,
      candidate,
    };
  }
}

export interface ExtensionStageCleanupReceipt {
  inspectedCandidates: number;
  removed: number;
  skippedUnsafe: number;
  exhausted: boolean;
}

export function isCrashLeftExtensionStageName(name: string): boolean {
  return /^\.stage-[a-f0-9]{24}$/.test(name);
}

interface CleanupBudget {
  remainingNodes: number;
  unsafe: boolean;
}

function removePlainTreeBounded(target: string, budget: CleanupBudget): boolean {
  if (budget.remainingNodes <= 0) return false;
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) {
    budget.unsafe = true;
    return false;
  }
  if (stat.isFile()) {
    fs.unlinkSync(target);
    budget.remainingNodes -= 1;
    return true;
  }
  if (!stat.isDirectory()) {
    budget.unsafe = true;
    return false;
  }
  for (const entry of fs.readdirSync(target).sort((a, b) => a.localeCompare(b))) {
    if (budget.remainingNodes <= 0) return false;
    removePlainTreeBounded(path.join(target, entry), budget);
    if (budget.unsafe) return false;
  }
  if (fs.readdirSync(target).length !== 0 || budget.remainingNodes <= 0) return false;
  fs.rmdirSync(target);
  budget.remainingNodes -= 1;
  return true;
}

export function cleanupCrashLeftExtensionStages(
  managedRoot: string,
  limits: { maxCandidates?: number; maxNodes?: number } = {},
): ExtensionStageCleanupReceipt {
  const maxCandidates = Math.max(0, Math.min(64, Math.floor(limits.maxCandidates ?? 16)));
  const maxNodes = Math.max(1, Math.min(20_000, Math.floor(limits.maxNodes ?? 10_000)));
  const root = path.resolve(managedRoot);
  const receipt: ExtensionStageCleanupReceipt = {
    inspectedCandidates: 0,
    removed: 0,
    skippedUnsafe: 0,
    exhausted: false,
  };
  if (!fs.existsSync(root)) return receipt;

  const candidates = fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => isCrashLeftExtensionStageName(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const budget: CleanupBudget = { remainingNodes: maxNodes, unsafe: false };
  for (const entry of candidates) {
    if (receipt.inspectedCandidates >= maxCandidates || budget.remainingNodes <= 0) {
      receipt.exhausted = true;
      break;
    }
    receipt.inspectedCandidates += 1;
    const target = path.resolve(root, entry.name);
    if (!target.startsWith(root + path.sep)) {
      receipt.skippedUnsafe += 1;
      continue;
    }
    budget.unsafe = false;
    try {
      const removed = removePlainTreeBounded(target, budget);
      if (removed) receipt.removed += 1;
      else if (budget.unsafe) receipt.skippedUnsafe += 1;
    } catch {
      receipt.skippedUnsafe += 1;
    }
  }
  if (candidates.length > receipt.inspectedCandidates || budget.remainingNodes <= 0) receipt.exhausted = true;
  return receipt;
}
