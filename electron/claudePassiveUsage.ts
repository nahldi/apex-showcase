import { ACCOUNT_USAGE_TTL_MS } from './usageWindows.js';

export const CLAUDE_API_KEY_USAGE_ID = 'claude-api-key';

export interface ClaudePassiveUsageSnapshot {
  headers: Record<string, string | null>;
  at: number;
}

export interface ClaudePassiveUsageState {
  active: ClaudePassiveUsageSnapshot | null;
  byIdentity: Map<string, ClaudePassiveUsageSnapshot>;
}

export function createClaudePassiveUsageState(): ClaudePassiveUsageState {
  return { active: null, byIdentity: new Map() };
}

export function resetClaudePassiveUsageState(state: ClaudePassiveUsageState): void {
  state.active = null;
  state.byIdentity.clear();
}

export function readFreshClaudePassiveUsageSnapshot(
  state: ClaudePassiveUsageState,
  now = Date.now(),
): ClaudePassiveUsageSnapshot | null {
  const snapshot = state.active;
  if (!snapshot) return null;
  const capturedAt = Number(snapshot.at);
  if (!Number.isFinite(capturedAt) || capturedAt > now || now - capturedAt >= ACCOUNT_USAGE_TTL_MS) return null;
  return { headers: { ...snapshot.headers }, at: capturedAt };
}
