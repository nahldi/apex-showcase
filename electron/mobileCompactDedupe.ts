export interface MobileCompactRequestKey {
  clientId: string;
  id: string;
  sessionId: string;
}

export interface MobileCompactResult {
  ok: boolean;
  error?: string;
}

interface MobileCompactEntry {
  createdAt: number;
  settledAt: number | null;
  promise: Promise<MobileCompactResult>;
}

function boundedPositiveInteger(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

function requestKey(request: MobileCompactRequestKey): string {
  const clientId = String(request.clientId || '').trim();
  const id = String(request.id || '').trim();
  const sessionId = String(request.sessionId || '').trim();
  if (!clientId || !id || !sessionId) return '';
  return `${clientId}\u0000${id}\u0000${sessionId}`;
}

function safeResult(value: unknown): MobileCompactResult {
  const result = value as MobileCompactResult | null;
  if (result?.ok === true) return { ok: true };
  const error = typeof result?.error === 'string' && result.error.trim()
    ? result.error.trim().slice(0, 500)
    : 'Desktop compaction failed to start.';
  return { ok: false, error };
}

export function createMobileCompactRequestCache(options: {
  maxEntries?: number;
  ttlMs?: number;
  now?: () => number;
} = {}) {
  const maxEntries = boundedPositiveInteger(options.maxEntries, 128, 512);
  const ttlMs = boundedPositiveInteger(options.ttlMs, 10 * 60_000, 60 * 60_000);
  const now = options.now || Date.now;
  const entries = new Map<string, MobileCompactEntry>();

  const prune = () => {
    const cutoff = now() - ttlMs;
    for (const [key, entry] of entries) {
      if (entry.settledAt != null && entry.settledAt < cutoff) entries.delete(key);
    }
    while (entries.size >= maxEntries) {
      const settled = [...entries].find(([, entry]) => entry.settledAt != null);
      if (!settled) break;
      entries.delete(settled[0]);
    }
  };

  const execute = (
    request: MobileCompactRequestKey,
    action: () => Promise<MobileCompactResult> | MobileCompactResult,
  ): Promise<MobileCompactResult> => {
    const key = requestKey(request);
    if (!key) return Promise.resolve().then(action).then(safeResult, () => safeResult(null));
    prune();
    const prior = entries.get(key);
    if (prior) return prior.promise;
    if (entries.size >= maxEntries) {
      return Promise.resolve({ ok: false, error: 'Desktop compaction queue is busy. Try again shortly.' });
    }
    const entry: MobileCompactEntry = {
      createdAt: now(),
      settledAt: null,
      promise: Promise.resolve({ ok: false }),
    };
    entry.promise = Promise.resolve()
      .then(action)
      .then(safeResult, () => safeResult(null))
      .then((result) => {
        entry.settledAt = now();
        return result;
      });
    entries.set(key, entry);
    return entry.promise;
  };

  return Object.freeze({ execute, size: () => entries.size });
}
