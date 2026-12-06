import { parseAnthropicRateLimitWindows, type UsageSnapshot } from '../src/lib/usageWindows';

export const ACCOUNT_USAGE_TTL_MS = 5 * 60_000;
export const ACCOUNT_USAGE_MAX_CONCURRENCY = 2;
const ACCOUNT_USAGE_BASE_BACKOFF_MS = 30_000;
const ACCOUNT_USAGE_MAX_BACKOFF_MS = 5 * 60_000;

export type ClaudeAccountUsageError =
  | 'needs-reauth'
  | 'offline'
  | 'unavailable'
  | 'retry-later'
  | 'cancelled';

export interface ClaudeAccountUsageWindow {
  key: 'unified-5h' | 'unified-7d';
  label: string;
  usedPct: number;
  headroomPct: number;
  resetAt: number | null;
  status: string | null;
  exhausted: boolean;
}

export interface ClaudeAccountUsageResult {
  id: string;
  email?: string;
  label?: string;
  plan?: string;
  active: boolean;
  windows: ClaudeAccountUsageWindow[];
  fetchedAt: number | null;
  stale: boolean;
  retryAt: number | null;
  error?: ClaudeAccountUsageError;
}

export interface ClaudeAccountUsageTarget {
  id: string;
  email?: string;
  label?: string;
  plan?: string;
  active: boolean;
  probe: (signal: AbortSignal) => Promise<NonNullable<UsageSnapshot>>;
}

export class AccountUsageProbeError extends Error {
  readonly code: ClaudeAccountUsageError;

  constructor(code: ClaudeAccountUsageError) {
    super(code);
    this.name = 'AccountUsageProbeError';
    this.code = code;
  }
}

type UsageBackoff = { failures: number; retryAt: number };

const accountUsageCache = new Map<string, ClaudeAccountUsageResult>();
const accountUsageInflight = new Map<string, Promise<ClaudeAccountUsageResult>>();
const accountUsageBackoff = new Map<string, UsageBackoff>();
const accountUsageControllers = new Map<string, AbortController>();
const accountUsageEpoch = new Map<string, number>();
const accountUsageWaiters: Array<() => void> = [];
let activeAccountUsageProbes = 0;
let accountUsageStopping = false;

function safeIdentity(
  target: ClaudeAccountUsageTarget,
): Pick<ClaudeAccountUsageResult, 'id' | 'email' | 'label' | 'plan' | 'active'> {
  return {
    id: target.id,
    email: target.email,
    label: target.label,
    plan: target.plan,
    active: target.active,
  };
}

function withCurrentIdentity(
  result: ClaudeAccountUsageResult,
  target: ClaudeAccountUsageTarget,
): ClaudeAccountUsageResult {
  return { ...result, ...safeIdentity(target) };
}

function backoffDelay(failures: number): number {
  return Math.min(
    ACCOUNT_USAGE_MAX_BACKOFF_MS,
    ACCOUNT_USAGE_BASE_BACKOFF_MS * 2 ** Math.max(0, failures - 1),
  );
}

async function runWithAccountUsageSlot<T>(work: () => Promise<T>): Promise<T> {
  while (!accountUsageStopping && activeAccountUsageProbes >= ACCOUNT_USAGE_MAX_CONCURRENCY) {
    await new Promise<void>((resolve) => accountUsageWaiters.push(resolve));
  }
  if (accountUsageStopping) throw new AccountUsageProbeError('cancelled');
  activeAccountUsageProbes += 1;
  try {
    return await work();
  } finally {
    activeAccountUsageProbes = Math.max(0, activeAccountUsageProbes - 1);
    accountUsageWaiters.shift()?.();
  }
}

function normalizeWindow(snapshot: NonNullable<UsageSnapshot>): ClaudeAccountUsageWindow[] {
  return parseAnthropicRateLimitWindows(snapshot)
    .filter((window): window is typeof window & { key: 'unified-5h' | 'unified-7d' } =>
      window.key === 'unified-5h' || window.key === 'unified-7d')
    .map((window) => {
      const usedPct = Math.round(Math.min(1, Math.max(0, window.usedPct)) * 100);
      const status = window.status?.toLowerCase() || null;
      return {
        key: window.key,
        label: window.key === 'unified-5h' ? '5-hour' : '7-day',
        usedPct,
        headroomPct: Math.max(0, 100 - usedPct),
        resetAt: window.resetAt,
        status: window.status,
        exhausted: usedPct >= 100 || status === 'rejected' || status === 'exhausted',
      };
    });
}

export function normalizeAccountUsageError(error: unknown): ClaudeAccountUsageError {
  if (error instanceof AccountUsageProbeError) return error.code;
  if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (/abort|cancel/.test(message)) return 'cancelled';
  if (/network|fetch|offline|enotfound|econn|timed?out/.test(message)) return 'offline';
  return 'unavailable';
}

async function loadOneAccountUsage(
  target: ClaudeAccountUsageTarget,
  force: boolean,
): Promise<ClaudeAccountUsageResult> {
  const now = Date.now();
  const cached = accountUsageCache.get(target.id);
  const backoff = accountUsageBackoff.get(target.id);
  if (!force && backoff && backoff.retryAt > now) {
    if (cached) {
      return withCurrentIdentity({
        ...cached,
        stale: true,
        retryAt: backoff.retryAt,
        error: 'retry-later',
      }, target);
    }
    return {
      ...safeIdentity(target),
      windows: [],
      fetchedAt: null,
      stale: false,
      retryAt: backoff.retryAt,
      error: 'retry-later',
    };
  }

  if (!force && cached?.fetchedAt && now - cached.fetchedAt < ACCOUNT_USAGE_TTL_MS) {
    return withCurrentIdentity({ ...cached, stale: false, error: undefined }, target);
  }

  const existing = accountUsageInflight.get(target.id);
  if (existing) return existing.then((result) => withCurrentIdentity(result, target));

  const epoch = accountUsageEpoch.get(target.id) || 0;
  let task!: Promise<ClaudeAccountUsageResult>;
  task = runWithAccountUsageSlot(async () => {
                                                                             
                                                                               
                                                                                  
    if ((accountUsageEpoch.get(target.id) || 0) !== epoch) {
      return {
        ...safeIdentity(target),
        windows: [],
        fetchedAt: null,
        stale: false,
        retryAt: null,
        error: 'cancelled' as const,
      };
    }
    const controller = new AbortController();
    accountUsageControllers.set(target.id, controller);
    try {
      const snapshot = await target.probe(controller.signal);
      const windows = normalizeWindow(snapshot);
      if (!windows.length) throw new AccountUsageProbeError('unavailable');
      const result: ClaudeAccountUsageResult = {
        ...safeIdentity(target),
        windows,
        fetchedAt: snapshot.at || Date.now(),
        stale: false,
        retryAt: null,
      };
      if ((accountUsageEpoch.get(target.id) || 0) === epoch) {
        accountUsageCache.set(target.id, result);
        accountUsageBackoff.delete(target.id);
      }
      return result;
    } catch (error) {
      const normalized = normalizeAccountUsageError(error);
      const prior = accountUsageBackoff.get(target.id);
      const failures = (prior?.failures || 0) + 1;
      const retryAt = Date.now() + backoffDelay(failures);
      if (normalized !== 'cancelled' && (accountUsageEpoch.get(target.id) || 0) === epoch) {
        accountUsageBackoff.set(target.id, { failures, retryAt });
      }
      if (cached) {
        return withCurrentIdentity({
          ...cached,
          stale: true,
          retryAt: normalized === 'cancelled' ? null : retryAt,
          error: normalized,
        }, target);
      }
      return {
        ...safeIdentity(target),
        windows: [],
        fetchedAt: null,
        stale: false,
        retryAt: normalized === 'cancelled' ? null : retryAt,
        error: normalized,
      };
    } finally {
      if (accountUsageControllers.get(target.id) === controller) {
        accountUsageControllers.delete(target.id);
      }
    }
  }).finally(() => {
    if (accountUsageInflight.get(target.id) === task) accountUsageInflight.delete(target.id);
  });
  accountUsageInflight.set(target.id, task);
  return task;
}

export async function readClaudeAccountUsage(
  targets: ClaudeAccountUsageTarget[],
  force = false,
): Promise<ClaudeAccountUsageResult[]> {
  const settled = await Promise.allSettled(
    targets.map((target) => loadOneAccountUsage(target, force)),
  );
  return settled.map((entry, index) => {
    if (entry.status === 'fulfilled') return entry.value;
    const target = targets[index];
    const cached = accountUsageCache.get(target.id);
    if (cached) {
      return withCurrentIdentity({
        ...cached,
        stale: true,
        retryAt: accountUsageBackoff.get(target.id)?.retryAt ?? null,
        error: normalizeAccountUsageError(entry.reason),
      }, target);
    }
    return {
      ...safeIdentity(target),
      windows: [],
      fetchedAt: null,
      stale: false,
      retryAt: null,
      error: normalizeAccountUsageError(entry.reason),
    };
  });
}

export function invalidateAccountUsage(id: string): void {
  accountUsageEpoch.set(id, (accountUsageEpoch.get(id) || 0) + 1);
  accountUsageCache.delete(id);
  accountUsageBackoff.delete(id);
  accountUsageControllers.get(id)?.abort();
  accountUsageControllers.delete(id);
  accountUsageInflight.delete(id);
}

export function pruneAccountUsage(savedIds: ReadonlySet<string>): void {
  for (const id of new Set([
    ...accountUsageCache.keys(),
    ...accountUsageBackoff.keys(),
    ...accountUsageInflight.keys(),
  ])) {
    if (!savedIds.has(id)) invalidateAccountUsage(id);
  }
}

export function invalidateAllAccountUsage(): void {
  const ids = new Set([
    ...accountUsageCache.keys(),
    ...accountUsageBackoff.keys(),
    ...accountUsageInflight.keys(),
  ]);
  for (const id of ids) invalidateAccountUsage(id);
}

export function abortAccountUsageProbes(): void {
  accountUsageStopping = true;
  for (const controller of accountUsageControllers.values()) controller.abort();
  accountUsageControllers.clear();
  accountUsageInflight.clear();
  while (accountUsageWaiters.length) accountUsageWaiters.shift()?.();
}
