import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowUpFromLine, Coins, Database, DollarSign, Layers, RefreshCw } from 'lucide-react';
import { Modal } from './Modal';
import { useSessions, sessionsListEqual } from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';
import { aggregateLocalCosts, formatNotionalUsd, measuredTokenCount } from '../lib/cost';
import {
  compactUsageNumber,
  openAIResetCreditsAvailable,
  parseAnthropicRateLimitWindows,
  parseMoonshotRateLimitWindows,
  parseOpenAIRateLimitWindows,
  parseXaiRateLimitWindows,
  relSince,
  type UsageSnapshot,
  type UsageWindowInfo,
} from '../lib/usageWindows';
import { formatHitEta } from '../lib/usageForecast';
import { Button } from './ui';
import { BAR_TRACK, CARD_EDGE, barFillStyle, fmtCountdown } from './chat/glass';
import { ArcMeter, MicroTag, toneVarForPct } from './chat/ember';
import type { MoonshotUsageSnapshot, OpenAIUsageSnapshot, TokenUsageStats, TokenUsageTotals, XaiUsageSnapshot } from '../types';
import { resolveClaudeRateLimitResponse } from '../lib/claudeRateLimitRefresh';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                          
type ForecastResult = Awaited<ReturnType<typeof window.api.usage.forecast>>;
type WindowForecastEntry = ForecastResult['windows'][number]['forecast'];

                                                                         
                                                                        
                                              
function forecastLine(f: WindowForecastEntry): string {
  if (f.usedPct >= 100) return f.label;
  if (f.hitAtMs != null) return `expected to hit ~${formatHitEta(f.hitAtMs, Date.now())}`;
  if (f.confidence === 'none' && f.burnPctPerHour === 0 && f.label.startsWith('not enough')) return f.label;
  return 'steady';
}

export function UsageModal({ open, onClose }: Props) {
                                                                              
                                                                          
                                                                               
                                                                                
                                                                             
                                                                                  
                                                                 
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const ask = usePrompt();
  const cost = useMemo(() => aggregateLocalCosts(sessions), [sessions]);
  const [snap, setSnap] = useState<UsageSnapshot>(null);
  const [openaiSnap, setOpenaiSnap] = useState<OpenAIUsageSnapshot | null>(null);
  const [xaiSnap, setXaiSnap] = useState<XaiUsageSnapshot | null>(null);
  const [moonshotSnap, setMoonshotSnap] = useState<MoonshotUsageSnapshot | null>(null);
  const [stats, setStats] = useState<TokenUsageStats | null>(null);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [claudeError, setClaudeError] = useState<string | null>(null);
  const [usingResetCredit, setUsingResetCredit] = useState(false);
  const seededRef = useRef(false);

                                                                                
                                                                              
                                                                         
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.get().then((s) => {
      if (cancel) return;
      setSnap(s);
      if (s) setClaudeError(null);
      if (!s && !seededRef.current) {
        seededRef.current = true;
        window.api.account.rateLimits()
          .then((result) => {
            if (!cancel) setClaudeError(resolveClaudeRateLimitResponse(result).error);
          })
          .catch((error) => {
            if (!cancel) setClaudeError(error instanceof Error ? error.message : String(error));
          });
      }
    }).catch(() => {});
    const off = window.api.usage.onChanged((s) => {
      if (!cancel) {
        setSnap(s);
        if (s) setClaudeError(null);
      }
    });
    return () => {
      cancel = true;
      off();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.openai.get().then((s) => {
      if (!cancel) setOpenaiSnap(s);
    });
    const off = window.api.usage.openai.onChanged((s) => {
      if (!cancel) setOpenaiSnap(s);
    });
    return () => {
      cancel = true;
      off();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.xai.get().then((s) => {
      if (!cancel) setXaiSnap(s);
    }).catch(() => {});
    const off = window.api.usage.xai.onChanged((s) => {
      if (!cancel) setXaiSnap(s);
    });
    return () => {
      cancel = true;
      off();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.moonshot.get().then((s) => {
      if (!cancel) setMoonshotSnap(s);
    }).catch(() => {});
    const off = window.api.usage.moonshot.onChanged((s) => {
      if (!cancel) setMoonshotSnap(s);
    });
    return () => {
      cancel = true;
      off();
    };
  }, [open]);

                                                                             
                                                                               
  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.stats().then((s) => {
      if (!cancel) setStats(s);
    }).catch(() => {});
    return () => {
      cancel = true;
    };
  }, [open]);

                                                                          
                                                                         
  useEffect(() => {
    if (!open) return;
    let cancel = false;
    window.api.usage.forecast().then((f) => {
      if (!cancel) setForecast(f);
    }).catch(() => {});
    return () => {
      cancel = true;
    };
  }, [open, snap, openaiSnap, xaiSnap, moonshotSnap]);

  const windows = useMemo(() => parseAnthropicRateLimitWindows(snap), [snap]);
  const openaiWindows = useMemo(() => parseOpenAIRateLimitWindows(openaiSnap), [openaiSnap]);
  const xaiWindows = useMemo(() => parseXaiRateLimitWindows(xaiSnap), [xaiSnap]);
  const moonshotWindows = useMemo(() => parseMoonshotRateLimitWindows(moonshotSnap), [moonshotSnap]);
  const forecastByKey = useMemo(() => {
    const map = new Map<string, WindowForecastEntry>();
    if (forecast?.ok) for (const w of forecast.windows) map.set(w.key, w.forecast);
    return map;
  }, [forecast]);
  const claudePrimary = windows.find((w) => w.key.startsWith('unified')) || windows[0] || null;
  const openaiPrimary = openaiWindows[0] || null;
  const xaiPrimary = xaiWindows[0] || null;
  const moonshotPrimary = moonshotWindows[0] || null;

                                                                            
                                                                              
                                                                           
                                                                
  function consumptionFallback(providerKey: string, providerName: string): string {
    const weekProv = (stats?.week as (TokenUsageTotals & { byProvider?: Record<string, TokenUsageTotals> }) | undefined)
      ?.byProvider?.[providerKey];
    if (weekProv && weekProv.total > 0) {
      return `${compactUsageNumber(weekProv.total)} tokens used this week (local ledger). No ${providerName} limit headers captured yet.`;
    }
    const life = stats?.byProvider?.[providerKey];
    if (life && life.total > 0) {
      return `${compactUsageNumber(life.total)} tokens used all-time (local ledger). No ${providerName} limit headers captured yet.`;
    }
    return `No ${providerName} usage data yet. Rate-limit headers appear after your next ${providerName} turn.`;
  }
  const openaiResetCredits = openAIResetCreditsAvailable(openaiSnap);
  const totals = cost.total;
  const maxModelUsd = cost.byModel[0]?.totalUsd || 0;
  const maxSessionUsd = cost.bySession[0]?.totalUsd || 0;
  const anyLocalData = cost.messagesWithUsage > 0;
  const cacheDenom = totals.input + totals.cacheRead;
  const cacheHitPct = cacheDenom > 0 ? Math.round((totals.cacheRead / cacheDenom) * 100) : null;
  const codexMeasured = cost.byModel.filter((row) => isCodexModel(row.model));
  const codexUsd = codexMeasured.reduce((sum, row) => sum + row.totalUsd, 0);
  const codexMessages = codexMeasured.reduce((sum, row) => sum + row.messages, 0);

  async function refresh() {
    if (probing) return;
    setProbing(true);
    try {
      const [claudeResult] = await Promise.allSettled([window.api.account.rateLimits(), window.api.openai.rateLimits()]);
      if (claudeResult.status === 'rejected') {
        setClaudeError(claudeResult.reason instanceof Error ? claudeResult.reason.message : String(claudeResult.reason));
      } else {
        const resolved = resolveClaudeRateLimitResponse(claudeResult.value);
        setClaudeError(resolved.error);
        if (resolved.data) setSnap({ headers: resolved.data, at: Date.now() });
      }
    } finally {
      setProbing(false);
    }
  }

  async function consumeOpenAIResetCredit() {
    if (usingResetCredit || openaiResetCredits <= 0) return;
    const ok = await ask.confirm(
      `Use one Codex/OpenAI reset credit? This may reset the current provider limit window and cannot be undone.`,
      { okLabel: 'Use credit', danger: true },
    );
    if (!ok) return;
    setUsingResetCredit(true);
    try {
      const res = await window.api.openai.consumeRateLimitResetCredit();
      if (!res?.ok) {
        await ask.confirm(`Could not use reset credit: ${res?.error || 'unknown error'}`, {
          okLabel: 'OK',
          cancelLabel: 'OK',
        });
      } else if (res.data) {
        setOpenaiSnap(res.data);
      } else {
        const fresh = await window.api.openai.rateLimits();
        setOpenaiSnap(fresh);
      }
    } catch (e) {
      await ask.confirm(`Could not use reset credit: ${e instanceof Error ? e.message : String(e)}`, {
        okLabel: 'OK',
        cancelLabel: 'OK',
      });
    } finally {
      setUsingResetCredit(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Usage"
      icon={<Activity size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <MicroLabel>Provider usage</MicroLabel>
            <Button
              variant="ghost"
              size="sm"
              onClick={refresh}
              className="!h-7 !w-7 !p-0 rounded-full"
              aria-label="Refresh provider usage"
              title="Refresh provider usage"
            >
              <RefreshCw size={12} className={probing ? 'animate-spin' : ''} aria-hidden="true" />
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <ProviderUsageCard
              name="Claude"
              rgbVar="--provider-claude-rgb"
              primary={claudePrimary}
              windows={windows}
              updatedAt={snap?.at ?? null}
              emptyText="No Claude plan data yet. Send a message or refresh to read the account headers."
              errorText={claudeError || undefined}
              forecasts={forecastByKey}
              nowMs={nowMs}
            />
            <ProviderUsageCard
              name="Codex / OpenAI"
              rgbVar="--provider-openai-rgb"
              primary={openaiPrimary}
              windows={openaiWindows}
              updatedAt={openaiSnap?.at ?? null}
              emptyText={
                codexMessages > 0
                  ? `${codexMessages.toLocaleString()} local measured Codex/OpenAI turn${codexMessages === 1 ? '' : 's'}`
                  : 'Provider not connected yet. This card will fill from the OpenAI/Codex usage path.'
              }
              footer={codexMessages > 0 ? `Local estimate ${formatNotionalUsd(codexUsd)}` : undefined}
              forecasts={forecastByKey}
              nowMs={nowMs}
            />
            <ProviderUsageCard
              name="Grok"
              rgbVar="--provider-xai-rgb"
              primary={xaiPrimary}
              windows={xaiWindows}
              updatedAt={xaiSnap?.at ?? null}
              emptyText={consumptionFallback('xai', 'Grok')}
              forecasts={forecastByKey}
              nowMs={nowMs}
            />
            <ProviderUsageCard
              name="Kimi"
              rgbVar="--provider-moonshot-rgb"
              primary={moonshotPrimary}
              windows={moonshotWindows}
              updatedAt={moonshotSnap?.at ?? null}
              emptyText={consumptionFallback('moonshot', 'Kimi')}
              forecasts={forecastByKey}
              nowMs={nowMs}
            />
          </div>
        </section>

        {                                                                  }
        {openaiResetCredits > 0 && (
          <section className="flex flex-col gap-2">
            <MicroLabel>Credits</MicroLabel>
            <div className="relative overflow-hidden rounded-xl p-4" style={{ background: 'var(--glass)', ...glassCardShadow('var(--shadow-e1)') }}>
              <div className="relative flex items-center gap-3">
                <span className="h-10 w-10 shrink-0 rounded-full bg-success/15 flex items-center justify-center text-success" style={CARD_EDGE}>
                  <Coins size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-text-primary">
                    {openaiResetCredits} Codex/OpenAI reset credit{openaiResetCredits === 1 ? '' : 's'} available
                  </div>
                  <div className="text-[11px] text-text-tertiary mt-0.5">
                    Use one only when you deliberately want to reset the provider limit window.
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={consumeOpenAIResetCredit}
                  disabled={usingResetCredit}
                  loading={usingResetCredit}
                  className="rounded-full !text-success shrink-0"
                >
                  {usingResetCredit ? 'Using...' : 'Use credit'}
                </Button>
              </div>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-2.5">
          <MicroLabel>All sessions</MicroLabel>
          {!cost.complete && (
            <div role="status" className="rounded-lg bg-warn/5 px-3 py-2 text-[11px] leading-relaxed text-text-tertiary" style={{ boxShadow: 'inset 0 0 0 1px rgb(var(--warn-rgb) / 0.28)' }}>
              <span className="font-semibold text-warn">Partial totals.</span>{' '}
              {cost.unknownSessions.toLocaleString()} older session{cost.unknownSessions === 1 ? '' : 's'} predate the durable ledger, so their earlier usage is unknown and excluded.
            </div>
          )}
          {anyLocalData ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <Stat label="Notional cost estimate" value={formatNotionalUsd(totals.totalUsd)} icon={<DollarSign size={11} />} accent />
                <Stat label="Input" value={totals.input} icon={<ArrowDownToLine size={11} />} accent />
                <Stat label="Output" value={totals.output} icon={<ArrowUpFromLine size={11} />} accent />
                <Stat label="Cache read" value={totals.cacheRead} icon={<Database size={11} />} />
                <Stat label="Cache create" value={totals.cacheCreate} icon={<Layers size={11} />} />
                <Stat label="Measured turns" value={cost.messagesWithUsage} icon={<Activity size={11} />} />
              </div>
              {cacheHitPct !== null && (
                <div className="rounded-lg bg-success/5 px-3 py-2 flex items-center gap-2 text-[11px] text-text-tertiary" style={{ boxShadow: 'inset 0 0 0 1px rgb(var(--success-rgb) / 0.28)' }}>
                  <Database size={12} className="text-success shrink-0" />
                  <span>
                    <span className="text-success font-semibold tabular-nums">{cacheHitPct}%</span> of prompt tokens
                    were served from cache.
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-xl p-4 text-[12px] text-text-tertiary" style={{ background: 'var(--glass)', ...glassCardShadow('var(--shadow-e1)') }}>
              Local token and cost totals appear here after a measured assistant turn.
            </div>
          )}
        </section>

        {anyLocalData && (
          <section className="flex flex-col gap-2">
            <MicroLabel>Local cost estimate dashboard</MicroLabel>
            <div className="relative overflow-hidden rounded-xl p-4 flex flex-col gap-4" style={{ background: 'var(--glass)', ...glassCardShadow('var(--shadow-e1)') }}>
              <div className="relative flex items-start justify-between gap-3">
                <div>
                  <div className="text-[15px] font-semibold text-text-primary">Notional spend estimate</div>
                  <div className="text-[11px] text-text-tertiary mt-0.5">
                    {measuredTokenCount(totals).toLocaleString()} measured tokens across{' '}
                    {cost.sessionsWithUsage.toLocaleString()} session{cost.sessionsWithUsage === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[22px] leading-none font-mono font-semibold text-accent tabular-nums">
                    {formatNotionalUsd(totals.totalUsd)}
                  </div>
                  <div className="mt-1 text-[10px] uppercase tracking-[0.12em] text-text-muted">local estimate</div>
                </div>
              </div>

              <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-4">
                <CostList title="By model">
                  {cost.byModel.slice(0, 5).map((row) => (
                    <CostRow
                      key={row.model}
                      label={row.model}
                      detail={`${row.messages.toLocaleString()} turn${row.messages === 1 ? '' : 's'} · ${row.sessions.toLocaleString()} session${row.sessions === 1 ? '' : 's'}`}
                      usd={row.totalUsd}
                      maxUsd={maxModelUsd}
                    />
                  ))}
                </CostList>
                <CostList title="By session">
                  {cost.bySession.slice(0, 5).map((row) => (
                    <CostRow
                      key={row.id}
                      label={row.title}
                      detail={`${row.messages.toLocaleString()} turn${row.messages === 1 ? '' : 's'} · ${row.model}`}
                      usd={row.totalUsd}
                      maxUsd={maxSessionUsd}
                    />
                  ))}
                </CostList>
              </div>
            </div>
          </section>
        )}

        <p className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3">
          Provider usage comes from provider account data when available. Local token totals come from the durable per-session ledger. Notional cost is an estimate from static model prices.
        </p>
      </div>
    </Modal>
  );
}

                                                                     
function glassCardShadow(ladder: string): React.CSSProperties {
  return { boxShadow: `${ladder}, inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.06), inset 0 0 0 1px var(--cd-hairline)` };
}

function ProviderUsageCard({
  name,
  rgbVar,
  primary,
  windows,
  updatedAt,
  emptyText,
  errorText,
  footer,
  forecasts,
  nowMs,
}: {
  name: string;
                                                                         
  rgbVar: string;
  primary: UsageWindowInfo | null;
  windows: UsageWindowInfo[];
  updatedAt: number | null;
  emptyText: string;
  errorText?: string;
  footer?: string;
  forecasts?: Map<string, WindowForecastEntry>;
  nowMs: number;
}) {
  const pct = primary?.usedPct ?? 0;
                                                                           
                                                                         
  const resetLabel = primary?.resetAt ? fmtCountdown(primary.resetAt - nowMs) : '100';
  return (
    <div className="relative overflow-hidden rounded-xl p-4 flex flex-col gap-3 min-w-0" style={{ background: 'var(--glass)', ...glassCardShadow('var(--shadow-e1)') }}>
      <div className="relative flex items-center gap-3">
        {                                                                  
                                                                          
                                                                             
                             }
        <div className={primary ? 'opacity-100' : 'opacity-55'}>
          <ArcMeter
            value={pct}
            size={72}
            stroke={3}
            startLabel="0"
            endLabel={primary?.resetAt ? resetLabel : '100'}
            ariaLabel={`${name} usage`}
            ariaValueNow={Math.round(pct * 100)}
          >
            <span className="font-mono tabular-nums text-[15px] leading-none text-text-primary">
              {primary ? `${Math.round(pct * 100)}%` : '--'}
            </span>
            {primary?.resetAt && <MicroTag className="mt-0.5 text-[8px]">resets {resetLabel}</MicroTag>}
          </ArcMeter>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: `rgb(var(${rgbVar}))` }} aria-hidden="true" />
            <div className="text-[14px] font-semibold text-text-primary truncate">{name}</div>
          </div>
          <div className="text-[11px] leading-snug text-text-tertiary">
            {primary ? `${primary.label} · ${Math.round(primary.usedPct * 100)}% used` : emptyText}
          </div>
          {errorText && (
            <div role="status" className="mt-1 text-[10px] leading-snug text-danger">{errorText}</div>
          )}
        </div>
      </div>
      {windows.length > 0 && (
        <div className="relative space-y-2.5">
          {windows.slice(0, 4).map((w) => {
            const f = forecasts?.get(w.key) ?? null;
            const warn =
              !!f &&
              f.confidence !== 'none' &&
              f.willHitBeforeReset &&
              f.etaMs != null &&
              f.etaMs < 5 * 3600 * 1000;
            const winPct = Math.round(w.usedPct * 100);
            const winTone = toneVarForPct(winPct);
            return (
              <div key={w.key}>
                <div className="flex items-baseline justify-between gap-2">
                  <MicroTag className="truncate">{w.label}</MicroTag>
                  <span className="text-text-muted font-mono text-[10px] tabular-nums shrink-0">
                    {w.limit != null && w.remaining != null
                      ? `${compactUsageNumber(w.limit - w.remaining)} / ${compactUsageNumber(w.limit)}`
                      : `${winPct}%`}
                  </span>
                </div>
                {                                                             
                                                                              }
                <div className="mt-1 h-1 w-full rounded-full overflow-hidden" style={BAR_TRACK}>
                  <div className="h-full rounded-full" style={barFillStyle(winPct, winTone)} />
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[10px]">
                  <span className={warn ? 'text-danger' : 'text-text-muted'}>{f ? forecastLine(f) : ''}</span>
                  {w.resetAt ? (
                    <span className="font-mono tabular-nums text-text-tertiary shrink-0">
                      Resets in {fmtCountdown(w.resetAt - nowMs)}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {(updatedAt || footer) && (
        <div className="relative text-[10px] text-text-muted">
          {footer || null}
          {footer && updatedAt ? ' · ' : ''}
          {updatedAt ? `Updated ${relSince(updatedAt)}` : null}
        </div>
      )}
    </div>
  );
}

function isCodexModel(model: string): boolean {
  return /^(codex|openai|gpt-|o\d|chatgpt)/i.test(model);
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.16em] text-text-tertiary font-semibold">{children}</span>;
}

function Stat({
  label,
  value,
  icon,
  accent,
}: {
  label: string;
  value: number | string;
  icon?: React.ReactNode;
  accent?: boolean;
}) {
  const displayValue = typeof value === 'number' ? value.toLocaleString() : value;
  return (
    <div
      className="rounded-lg px-3 py-2.5"
      style={accent
        ? { background: 'rgb(var(--accent-rgb) / 0.08)', boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px rgb(var(--accent-rgb) / 0.22)' }
        : { background: 'var(--glass)', boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)' }}
    >
      <div
        className={`flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] font-semibold ${
          accent ? 'text-accent' : 'text-text-muted'
        }`}
      >
        {icon}
        {label}
      </div>
      <div className="text-sm font-mono font-semibold text-text-primary mt-1 tabular-nums">{displayValue}</div>
    </div>
  );
}

function CostList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-2">{title}</div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function CostRow({
  label,
  detail,
  usd,
  maxUsd,
}: {
  label: string;
  detail: string;
  usd: number;
  maxUsd: number;
}) {
  const width = maxUsd > 0 ? Math.max(4, (usd / maxUsd) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-text-secondary truncate font-mono" title={label}>
          {label}
        </span>
        <span className="text-text-primary font-mono tabular-nums shrink-0">{formatNotionalUsd(usd)}</span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={BAR_TRACK}>
          <div className="h-full rounded-full" style={barFillStyle(width, '--accent-rgb')} />
        </div>
        <span className="w-24 text-right text-[10px] text-text-muted truncate" title={detail}>
          {detail}
        </span>
      </div>
    </div>
  );
}
