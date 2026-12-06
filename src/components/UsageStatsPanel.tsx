import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Skeleton } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { resolveClaudeRateLimitResponse } from '../lib/claudeRateLimitRefresh';
import { providerLabel } from '../lib/models';
import {
  parseAnthropicRateLimitWindows,
  parseOpenAIRateLimitWindows,
  parseXaiRateLimitWindows,
  parseMoonshotRateLimitWindows,
  relUntil,
} from '../lib/usageWindows';
import type { UsageWindowInfo } from '../lib/usageWindows';
import { formatHitEta } from '../lib/usageForecast';
import type { AIProvider, ProviderHeadroom, TokenUsageStats, TokenUsageTotals } from '../types';

const KNOWN_PROVIDERS = new Set(['claude', 'openai', 'xai', 'moonshot', 'bedrock', 'vertex']);

                                                                              
function provDisplay(p: string): string {
  if (KNOWN_PROVIDERS.has(p)) return providerLabel(p as AIProvider);
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : 'Other';
}

                                                                                    
                                                                              
                                                                            
                                                                             
                                                                              
                                                                   

                                                                                          
function forecastProvider(key: string): string {
  if (key.startsWith('claude')) return 'Claude';
  if (key.startsWith('codex') || key.startsWith('openai') || key.startsWith('gpt')) return 'ChatGPT';
  return key.split('-')[0] || 'Other';
}

                                                                                  
function fmt(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K';
  return String(Math.round(n));
}

function StatCard({ label, totals }: { label: string; totals: TokenUsageTotals }) {
  return (
    <div className="rounded-lg bg-bg-elevated p-3.5 shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
      <div className="text-[11px] font-medium text-text-tertiary uppercase tracking-wide mb-1">{label}</div>
      <div className="text-[20px] font-semibold text-text-primary tabular-nums leading-tight">{fmt(totals.total)}</div>
      <div className="text-[11px] text-text-secondary tabular-nums mt-1">
        {fmt(totals.input)} in · {fmt(totals.output)} out
      </div>
    </div>
  );
}

export function UsageStatsPanel() {
  const [stats, setStats] = useState<TokenUsageStats | null>(null);
  const [forecast, setForecast] = useState<Awaited<ReturnType<typeof window.api.usage.forecast>> | null>(null);
  const [limits, setLimits] = useState<Array<{ provider: string; windows: UsageWindowInfo[] }>>([]);
  const [headroom, setHeadroom] = useState<ProviderHeadroom[] | null>(null);
  const [error, setError] = useState(false);
  const [claudeLimitError, setClaudeLimitError] = useState<string | null>(null);
  const { confirm } = usePrompt();

  const refresh = useCallback(() => {
    window.api.usage
      .stats()
      .then((s) => {
        setStats(s);
        setError(!s);
      })
      .catch(() => setError(true));
    window.api.usage.forecast().then(setForecast).catch(() => setForecast(null));
                                                                                
                                                                                      
    const fetches: Array<[string, Promise<UsageWindowInfo[]>]> = [
      [
        'Claude',
        window.api.account
          .rateLimits()
          .then((r) => {
            const resolved = resolveClaudeRateLimitResponse(r);
            setClaudeLimitError(resolved.error);
            return parseAnthropicRateLimitWindows(resolved.data ? { headers: resolved.data, at: Date.now() } : null);
          })
          .catch((cause) => {
            setClaudeLimitError(cause instanceof Error ? cause.message : String(cause));
            return [];
          }),
      ],
      ['Codex', window.api.usage.openai.get().then((s) => parseOpenAIRateLimitWindows(s))],
      ['Grok', window.api.usage.xai.get().then((s) => parseXaiRateLimitWindows(s))],
      ['Kimi', window.api.usage.moonshot.get().then((s) => parseMoonshotRateLimitWindows(s))],
    ];
    Promise.all(fetches.map(async ([provider, p]) => ({ provider, windows: await p.catch(() => []) })))
      .then((rows) => {
        setLimits(rows.filter((r) => r.windows.length > 0));
        window.api.orchestrator.headroom().then(setHeadroom).catch(() => setHeadroom([]));
      })
      .catch(() => {
        setLimits([]);
        setHeadroom([]);
      });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const reset = useCallback(async () => {
    const ok = await confirm('Reset all local token-usage stats? This cannot be undone.', {
      okLabel: 'Reset stats',
      danger: true,
    });
    if (!ok) return;
    try {
      await window.api.usage.clear();
    } catch {
                       
    }
    refresh();
  }, [confirm, refresh]);

  const empty = !stats || stats.lifetime.total <= 0;

                                                                           
                                                    
  const days: Array<{ date: string; input: number; output: number; total: number }> = [];
  if (stats) {
    const byDate = new Map(stats.daily.map((d) => [d.date, d]));
    const now = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push(byDate.get(key) || { date: key, input: 0, output: 0, total: 0 });
    }
  }
  const maxDay = Math.max(1, ...days.map((d) => d.total));

  const providers = stats
    ? Object.entries(stats.byProvider).sort((a, b) => b[1].total - a[1].total)
    : [];

  return (
    <section className="mt-8">
      <div className="flex items-center justify-between mb-1">
        <div className="text-base font-semibold">Token usage</div>
        <button
          onClick={refresh}
          className="p-1 rounded text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition"
          aria-label="Refresh token usage"
          title="Refresh"
        >
          <RefreshCw size={11} />
        </button>
      </div>
      <div className="text-[12px] text-text-tertiary mb-4">
        Tokens recorded locally on this machine, across all agents and sub-agents. Not billing data.
      </div>

      <div className="text-[13px] font-semibold text-text-primary mb-2">Delegation headroom</div>
      {headroom == null ? (
        <div className="grid grid-cols-2 gap-2 mb-6" aria-label="Loading delegation headroom">
          {[0, 1, 2, 3].map((slot) => <Skeleton key={slot} className="h-[58px]" rounded="rounded-lg" />)}
        </div>
      ) : headroom.length === 0 ? (
        <div className="rounded-lg bg-bg-elevated px-3 py-2.5 text-[12px] text-text-secondary mb-6 shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
          Delegation headroom is unavailable.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-6">
          {headroom.map((row) => {
            const statusClass = row.status === 'exhausted'
              ? 'bg-danger/15 text-danger'
              : row.status === 'limited'
                ? 'bg-warn/15 text-warn'
                : 'bg-success/15 text-success';
            return (
              <div
                key={row.provider}
                className="rounded-lg bg-bg-elevated px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--cd-hairline)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-text-primary">{provDisplay(row.provider)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusClass}`}>
                    {row.status}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-text-secondary tabular-nums">
                  {row.workerSlotsFree} of {row.workerSlotsTotal} helpers available
                  {' · '}
                  {row.tokenLimit != null
                    ? `${fmt(row.tokensUsed)} of ${fmt(row.tokenLimit)} used`
                    : `${fmt(row.tokensUsed)} used`}
                </div>
                {row.rateLimitResetMs != null && row.rateLimitResetMs > Date.now() && (
                  <div className="mt-0.5 text-[10px] text-text-tertiary tabular-nums">
                    usage limit resets in {relUntil(row.rateLimitResetMs)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="text-[13px] text-text-secondary py-6 text-center">Couldn't load usage stats.</div>
      )}

      {!error && empty && (
        <div className="rounded-lg bg-bg-elevated py-8 text-center shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
          <div className="text-[13px] text-text-secondary">No usage recorded yet</div>
          <div className="text-[11px] text-text-tertiary mt-1">Token totals appear here after your next turn.</div>
        </div>
      )}

      {!error && !empty && stats && (
        <>
          {                       }
          <div className="mb-4">
            <div className="text-[32px] font-semibold text-text-primary tabular-nums leading-none">
              {fmt(stats.lifetime.total)}
            </div>
            <div className="text-[12px] text-text-tertiary mt-1.5">
              all-time usage · {fmt(stats.lifetime.input)} read · {fmt(stats.lifetime.output)} written
            </div>
          </div>

          {                  }
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-6">
            <StatCard label="Today" totals={stats.today} />
            <StatCard label="This week" totals={stats.week} />
            <StatCard label="This month" totals={stats.month} />
            <StatCard label="Lifetime" totals={stats.lifetime} />
          </div>

          {                                                                                       }
          {forecast?.ok && forecast.windows.length > 0 && (
            <>
              <div className="text-[13px] font-semibold text-text-primary mb-2">Limit forecast</div>
              <div className="space-y-2.5 mb-6">
                {forecast.windows.map((w) => {
                  const f = w.forecast;
                  const warn =
                    f.confidence !== 'none' &&
                    f.willHitBeforeReset &&
                    f.etaMs != null &&
                    f.etaMs < 5 * 3600 * 1000;
                  const pct = Math.max(0, Math.min(100, f.usedPct));
                                                                                  
                                                                                  
                                                           
                  const statusLabel =
                    f.usedPct >= 100
                      ? f.label
                      : f.hitAtMs != null
                        ? `expected to hit ~${formatHitEta(f.hitAtMs, Date.now())}`
                        : f.confidence === 'none' && f.burnPctPerHour === 0 && f.label.startsWith('not enough')
                          ? f.label
                          : 'steady';
                  return (
                    <div key={w.key}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[13px] text-text-secondary">
                          {forecastProvider(w.key)} · {w.label}
                        </span>
                        <span className="text-[12px] text-text-secondary tabular-nums">{Math.round(pct)}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-bg-input rounded-full overflow-hidden">
                        <div className={`h-full ${warn ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
                      </div>
                      <div className={`text-[11px] mt-1 ${warn ? 'text-danger' : 'text-text-tertiary'}`}>
                        {statusLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {                                 }
          <div className="text-[13px] font-semibold text-text-primary mb-2">Last 30 days</div>
          <div
            className="flex items-end gap-[2px] h-24 rounded-lg bg-bg-elevated p-2 shadow-[inset_0_0_0_1px_var(--cd-hairline)] mb-1.5"
            role="img"
            aria-label="Daily token usage, last 30 days"
          >
            {days.map((d) => (
              <div
                key={d.date}
                className="flex-1 flex flex-col justify-end h-full"
                title={`${d.date}: ${fmt(d.total)} tokens (${fmt(d.input)} in / ${fmt(d.output)} out)`}
              >
                <div
                  className={`w-full rounded-sm ${d.total > 0 ? 'bg-accent' : 'bg-bg-input'}`}
                  style={{ height: `${d.total > 0 ? Math.max(4, Math.round((d.total / maxDay) * 100)) : 2}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-text-tertiary tabular-nums mb-6">
            <span>{days[0]?.date}</span>
            <span>{days[days.length - 1]?.date}</span>
          </div>

          {                                       }
          {providers.length > 0 && (
            <>
              <div className="text-[13px] font-semibold text-text-primary mb-2">By provider</div>
              <div className="space-y-2 mb-6">
                {providers.map(([prov, t]) => (
                  <div key={prov}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[13px] text-text-secondary">{provDisplay(prov)}</span>
                      <span className="text-[12px] text-text-secondary tabular-nums">
                        {fmt(t.total)} · {fmt(t.input)} in / {fmt(t.output)} out
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-bg-input rounded-full overflow-hidden">
                      <div
                        className="h-full bg-accent"
                        style={{ width: `${Math.max(1, Math.round((t.total / Math.max(1, stats.lifetime.total)) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {                                                                          
                                                                                  
                                                                       }
      {!error && limits.length > 0 && (
        <>
          <div className="text-[13px] font-semibold text-text-primary mb-2">Provider limits</div>
          <div className="space-y-2.5 mb-6">
            {limits.map(({ provider, windows }) =>
              windows.map((w) => {
                const pct = Math.max(0, Math.min(100, Math.round(w.usedPct * 100)));
                const warn = pct >= 90 || (w.status != null && w.status !== 'allowed' && w.status !== 'allowed_warning');
                return (
                  <div key={`${provider}-${w.key}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[13px] text-text-secondary">
                        {provider} · {w.label}
                      </span>
                      <span className="text-[12px] text-text-secondary tabular-nums">
                        {w.limit != null && w.remaining != null ? `${fmt(w.limit - w.remaining)} / ${fmt(w.limit)} · ` : ''}
                        {pct}%
                        {w.resetAt != null && w.resetAt > Date.now() ? ` · resets in ${relUntil(w.resetAt)}` : ''}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-bg-input rounded-full overflow-hidden">
                      <div className={`h-full ${warn ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              }),
            )}
          </div>
        </>
      )}

      {claudeLimitError && (
        <div role="status" className="mb-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
          Claude usage: {claudeLimitError}
        </div>
      )}

      {!error && (
        <Button variant="danger" size="sm" onClick={reset} disabled={empty}>
          Reset stats
        </Button>
      )}
    </section>
  );
}
