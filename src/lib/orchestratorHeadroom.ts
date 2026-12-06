import type { UsageWindowInfo } from './usageWindows';
import type { OrchestratorProvider, ProviderHeadroom } from '../types';

export const ORCHESTRATOR_PROVIDERS = ['claude', 'openai', 'xai', 'moonshot'] as const;

type TokenTotal = { total?: number };
type HeadroomWindow = Pick<UsageWindowInfo, 'key' | 'limit' | 'remaining' | 'usedPct' | 'resetAt' | 'status'>;

export interface OrchestratorHeadroomInput {
  usageByProvider?: Record<string, TokenTotal | undefined>;
  rateLimitWindows?: Partial<Record<OrchestratorProvider, readonly HeadroomWindow[]>>;
  runningWorkers?: Partial<Record<OrchestratorProvider, number>>;
  workerSlotTotals?: Partial<Record<OrchestratorProvider, number>>;
  nowMs?: number;
}

const DEFAULT_WORKER_SLOTS: Record<OrchestratorProvider, number> = {
  claude: 2,
  openai: 2,
  xai: 4,
  moonshot: 2,
};

function finiteNonNegative(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function windowSeverity(status: string | null): 0 | 1 | 2 {
  const value = String(status || '').trim().toLowerCase();
  if (!value || value === 'allowed' || value === 'ok' || value === 'active') return 0;
  if (value === 'allowed_warning' || value.includes('warning')) return 1;
  if (/reject|block|exhaust|denied|rate.?limit/.test(value)) return 2;
  return 1;
}

function usableWindow(window: HeadroomWindow, nowMs: number): boolean {
  return window.resetAt == null || window.resetAt > nowMs;
}

   
                                                                              
                                                                                
                                                                                
   
export function buildOrchestratorHeadroom(input: OrchestratorHeadroomInput): ProviderHeadroom[] {
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();

  return ORCHESTRATOR_PROVIDERS.map((provider) => {
    const workerSlotsTotal = Math.max(0, Math.floor(finiteNonNegative(input.workerSlotTotals?.[provider] ?? DEFAULT_WORKER_SLOTS[provider])));
    const workersRunning = Math.max(0, Math.floor(finiteNonNegative(input.runningWorkers?.[provider])));
    const workerSlotsFree = Math.max(0, workerSlotsTotal - workersRunning);
    const activeWindows = [...(input.rateLimitWindows?.[provider] || [])]
      .filter((window) => usableWindow(window, nowMs));
    const constrainedWindow = activeWindows
      .slice()
      .sort((a, b) =>
        windowSeverity(b.status) - windowSeverity(a.status)
        || finiteNonNegative(b.usedPct) - finiteNonNegative(a.usedPct))[0];
    const absoluteWindow = activeWindows
      .filter((window) => /token/i.test(window.key)
        && finiteNonNegative(window.limit) > 0
        && Number.isFinite(Number(window.remaining)))
      .sort((a, b) => finiteNonNegative(b.usedPct) - finiteNonNegative(a.usedPct))[0];

    const absoluteLimit = absoluteWindow ? finiteNonNegative(absoluteWindow.limit) : 0;
    const absoluteRemaining = absoluteWindow ? Math.min(absoluteLimit, finiteNonNegative(absoluteWindow.remaining)) : 0;
    const ledgerTokens = finiteNonNegative(input.usageByProvider?.[provider]?.total);
    const tokensUsed = absoluteWindow ? Math.max(0, absoluteLimit - absoluteRemaining) : ledgerTokens;
    const tokenLimit = absoluteWindow ? absoluteLimit : null;

    const workerExhausted = workerSlotsFree === 0;
    const workerLimited = workerSlotsFree > 0 && workerSlotsFree <= 1 && workerSlotsFree < workerSlotsTotal;
    const rateExhausted = activeWindows.some((window) => windowSeverity(window.status) === 2 || finiteNonNegative(window.usedPct) >= 1);
    const rateLimited = activeWindows.some((window) => windowSeverity(window.status) === 1 || finiteNonNegative(window.usedPct) >= 0.8);
    const status: ProviderHeadroom['status'] = workerExhausted || rateExhausted
      ? 'exhausted'
      : workerLimited || rateLimited
        ? 'limited'
        : 'ok';

    return {
      provider,
      tokensUsed,
      tokenLimit,
      rateLimitResetMs: constrainedWindow?.resetAt ?? null,
      workerSlotsTotal,
      workerSlotsFree,
      status,
    };
  });
}
