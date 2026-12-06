import { maskSecrets } from '../src/lib/secretMask.js';

export const ELXR_INBOX_ALLOWED_TOOLS: ReadonlySet<string> = new Set([
  'elxr_inbox',
  'mcp__gmail__accounts_current',
  'mcp__gmail__accounts_list',
  'mcp__gmail__get_attachment',
  'mcp__gmail__get_message',
  'mcp__gmail__get_thread',
  'mcp__gmail__list_messages',
  'mcp__gmail__preview_message',
  'mcp__gmail__search_threads',
]);

export interface ElxrInboxSyncState {
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  lastFailure: string | null;
}

export type ElxrInboxSyncEvent =
  | { type: 'attempt'; at: number }
  | { type: 'success'; at: number }
  | { type: 'failure'; at: number; error: unknown };

function finiteTime(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error('ELXR inbox sync time is invalid');
  return parsed;
}

function boundedFailure(value: unknown): string {
  const raw = String(value instanceof Error ? value.message : value ?? 'unknown inbox sync failure')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  const text = maskSecrets(raw, { scanCap: 16_000 }).masked;
  return (text || 'unknown inbox sync failure').slice(0, 500);
}

export function reduceElxrInboxSyncState(
  state: Readonly<ElxrInboxSyncState>,
  event: ElxrInboxSyncEvent,
): ElxrInboxSyncState {
  const at = finiteTime(event.at);
  if (event.type === 'attempt') return { ...state, lastAttemptAt: at };
  if (event.type === 'success') return { ...state, lastSuccessAt: at, lastFailure: null };
  return { ...state, lastFailureAt: at, lastFailure: boundedFailure(event.error) };
}

export function elxrInboxSyncDue(
  state: Readonly<ElxrInboxSyncState>,
  now: number,
  intervalMs: number,
): boolean {
  const current = finiteTime(now);
  const interval = Math.max(1, finiteTime(intervalMs));
  return state.lastSuccessAt == null || current - state.lastSuccessAt >= interval;
}

export interface ElxrInboxSyncLifecycleInput {
  initialState: Readonly<ElxrInboxSyncState>;
  now: () => number;
  persist: (state: Readonly<ElxrInboxSyncState>) => void;
  work: () => Promise<void>;
  release: () => void;
}

   
                                                                               
                                                                             
                                                                               
                                                     
   
export async function runElxrInboxSyncLifecycle(
  input: ElxrInboxSyncLifecycleInput,
): Promise<ElxrInboxSyncState> {
  let state = reduceElxrInboxSyncState(input.initialState, { type: 'attempt', at: input.now() });
  try {
    input.persist(state);
    await input.work();
    state = reduceElxrInboxSyncState(state, { type: 'success', at: input.now() });
    input.persist(state);
  } catch (error) {
    state = reduceElxrInboxSyncState(state, { type: 'failure', at: input.now(), error });
    try { input.persist(state); } catch {}
  } finally {
    input.release();
  }
  return state;
}
