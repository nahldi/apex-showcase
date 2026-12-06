                                                                          
                                                            
import { useMemo } from 'react';
import { Activity, Calendar, Clock, DollarSign, MessageSquare, Sparkles, TrendingUp, Bot, Zap, Layers } from 'lucide-react';
import { Modal } from './Modal';
import { useSessions } from '../stores/sessions';
import { aggregateLocalCosts, formatNotionalUsd, measuredTokenCount } from '../lib/cost';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                          
function compact(n: number): string {
  return n >= 10_000 ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : n.toLocaleString();
}

export function ProfileDashboardModal({ open, onClose }: Props) {
  const { sessions } = useSessions();

  const stats = useMemo(() => {
    if (!sessions.length) return null;
    const cost = aggregateLocalCosts(sessions);
    const messageCount = cost.messagesWithUsage;
    const totalTokens = measuredTokenCount(cost.total);
    const modelCounts = Object.fromEntries(
      cost.byModel.map((row) => [row.model, row.messages]),
    ) as Record<string, number>;
    const effortCounts = { ...cost.byEffort };
    const hourCounts = cost.byHour.slice();
    const dates = new Map(cost.byDay.map((day) => [day.day, day.messages]));
    const days = new Set(dates.keys());
    const favoriteModel = Object.entries(modelCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const favoriteEffort = Object.entries(effortCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const peakHour = hourCounts.indexOf(Math.max(...hourCounts));
    const sortedDays = Array.from(days).sort();
    let currentStreak = 0;
    let longestStreak = 0;
    let runStreak = 0;
    let prevDay: number | null = null;
    for (const d of sortedDays) {
      const ts = new Date(d).getTime();
      if (prevDay === null || (ts - prevDay) / 86_400_000 === 1) {
        runStreak++;
      } else if ((ts - prevDay) / 86_400_000 > 1) {
        runStreak = 1;
      }
      longestStreak = Math.max(longestStreak, runStreak);
      prevDay = ts;
    }
    if (sortedDays.length > 0) {
      const today = Date.now();
      let runEnd = today;
      currentStreak = 0;
      for (let i = sortedDays.length - 1; i >= 0; i--) {
        const ts = new Date(sortedDays[i]).getTime();
        const gap = Math.round((runEnd - ts) / 86_400_000);
        if (i === sortedDays.length - 1 && gap <= 1) {
          currentStreak = 1;
          runEnd = ts;
        } else if (gap === 1) {
          currentStreak++;
          runEnd = ts;
        } else break;
      }
    }
    return {
      sessionCount: sessions.length,
      messageCount,
      totalTokens,
      activeDays: days.size,
      currentStreak,
      longestStreak,
      peakHour,
      favoriteModel,
      favoriteEffort,
      hourCounts,
      modelCounts,
      effortCounts,
      dates,
      cost,
    };
  }, [sessions]);

  if (!stats) {
    return (
      <Modal open={open} onClose={onClose} title="Profile & Usage" icon={<Activity size={15} className="text-accent" />}>
        <div className="flex flex-col items-center gap-2 py-10 text-center animate-fade-in">
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Activity size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No sessions yet</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            Start chatting and your activity, streaks, and model mix show up here.
          </p>
        </div>
      </Modal>
    );
  }

  const hasMessages = stats.messageCount > 0;

  const recentDays = Array.from({ length: 90 }, (_, i) => {
    const d = new Date(Date.now() - (89 - i) * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    return { key, count: stats.dates.get(key) || 0 };
  });
  const maxDay = Math.max(...recentDays.map((d) => d.count), 1);
  const last90Total = recentDays.reduce((a, d) => a + d.count, 0);
  const costByDay = new Map(stats.cost.byDay.map((d) => [d.day, d.totalUsd]));
  const recentCostDays = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    return { key, usd: costByDay.get(key) || 0 };
  });
  const maxCostDay = Math.max(...recentCostDays.map((d) => d.usd), 0);
  const last30Cost = recentCostDays.reduce((a, d) => a + d.usd, 0);
  const hasCost = stats.cost.total.messages > 0;
                                                                        
                                                                            
                                     
  const leadingPad = new Date(recentDays[0].key).getUTCDay();
  const heatCells: ({ key: string; count: number } | null)[] = [
    ...Array.from({ length: leadingPad }, () => null),
    ...recentDays,
  ];

  function intensity(c: number): string {
    if (c === 0) return 'bg-bg-input';
    const ratio = c / maxDay;
    if (ratio < 0.25) return 'bg-accent/25';
    if (ratio < 0.5) return 'bg-accent/50';
    if (ratio < 0.75) return 'bg-accent/75';
    return 'bg-accent';
  }

  const peakCount = Math.max(...stats.hourCounts);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Profile & Usage"
      icon={<Activity size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-5">
        {                          }
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Sessions" value={stats.sessionCount.toLocaleString()} icon={<Layers size={12} />} />
          <Stat
            label="Measured turns"
            value={compact(stats.messageCount)}
            hint={`${stats.messageCount.toLocaleString()} measured turns`}
            icon={<MessageSquare size={12} />}
          />
          <Stat
            label="Total tokens"
            value={compact(stats.totalTokens)}
            hint={`${stats.totalTokens.toLocaleString()} tokens`}
            icon={<TrendingUp size={12} />}
          />
          <Stat
            label="Notional cost estimate"
            value={formatNotionalUsd(stats.cost.total.totalUsd)}
            hint="Local estimate from the durable usage ledger"
            icon={<DollarSign size={12} />}
            accent={hasCost}
          />
          <Stat label="Active days" value={stats.activeDays.toString()} icon={<Calendar size={12} />} />
          <Stat label="Current streak" value={`${stats.currentStreak}d`} icon={<Sparkles size={12} />} accent={stats.currentStreak > 0} />
          <Stat label="Longest streak" value={`${stats.longestStreak}d`} icon={<Sparkles size={12} />} />
          <Stat label="Peak hour" value={hasMessages ? `${stats.peakHour}:00` : '-'} icon={<Clock size={12} />} />
          <Stat
            label="Favorite model"
            value={stats.favoriteModel?.replace(/^claude-/, '').replace(/-/g, ' ').slice(0, 18) || '-'}
            hint={stats.favoriteModel}
            icon={<Bot size={12} />}
            accent
          />
          <Stat label="Favorite effort" value={stats.favoriteEffort || '-'} icon={<Zap size={12} />} />
        </div>

        {!stats.cost.complete && (
          <div role="status" className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-[11px] leading-relaxed text-text-tertiary">
            <span className="font-semibold text-warn">Partial totals.</span>{' '}
            {stats.cost.unknownSessions.toLocaleString()} older session{stats.cost.unknownSessions === 1 ? '' : 's'} predate the durable ledger, so their earlier usage is unknown and excluded.
          </div>
        )}

        {hasCost && (
          <section className="rounded-xl border border-border-subtle bg-bg-panel p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <MicroLabel>Notional cost estimate trend</MicroLabel>
              <span className="text-[11px] text-text-tertiary tabular-nums">
                {formatNotionalUsd(last30Cost)} last 30d
              </span>
            </div>
            <div className="flex items-end gap-[3px] h-16">
              {recentCostDays.map((d) => {
                const h = maxCostDay > 0 ? (d.usd / maxCostDay) * 100 : 0;
                return (
                  <div key={d.key} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                    <div
                      className={`w-full rounded-sm transition-colors ${d.usd > 0 ? 'bg-accent' : 'bg-bg-input'}`}
                      style={{ height: `${Math.max(h, d.usd > 0 ? 6 : 4)}%` }}
                      title={`${d.key}: ${formatNotionalUsd(d.usd)}`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between mt-2.5 text-[10px] text-text-muted">
              <span>30 days</span>
              <span>
                all time <span className="text-text-secondary font-mono">{formatNotionalUsd(stats.cost.total.totalUsd)}</span>
              </span>
            </div>
          </section>
        )}

        {                              }
        <section className="rounded-xl border border-border-subtle bg-bg-panel p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <MicroLabel>Last 90 days</MicroLabel>
            <span className="text-[11px] text-text-tertiary tabular-nums">
              {last90Total.toLocaleString()} measured turns
            </span>
          </div>
          <div className="grid grid-rows-7 grid-flow-col gap-1 w-max" aria-label="Daily activity heatmap">
            {heatCells.map((d, i) =>
              d ? (
                <div
                  key={d.key}
                  title={`${d.key}: ${d.count} measured turn${d.count === 1 ? '' : 's'}`}
                  className={`h-3.5 w-3.5 rounded ${intensity(d.count)} transition-colors`}
                />
              ) : (
                <div key={`pad-${i}`} className="h-3.5 w-3.5" aria-hidden="true" />
              ),
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-2.5 text-[10px] text-text-muted">
            <span>Less</span>
            <span className="h-2.5 w-2.5 rounded bg-bg-input" />
            <span className="h-2.5 w-2.5 rounded bg-accent/25" />
            <span className="h-2.5 w-2.5 rounded bg-accent/50" />
            <span className="h-2.5 w-2.5 rounded bg-accent/75" />
            <span className="h-2.5 w-2.5 rounded bg-accent" />
            <span>More</span>
          </div>
        </section>

        {                                }
        <section className="rounded-xl border border-border-subtle bg-bg-panel p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <MicroLabel>Activity by hour</MicroLabel>
            {hasMessages && (
              <span className="text-[11px] text-text-tertiary">
                busiest around <span className="text-text-secondary font-medium tabular-nums">{stats.peakHour}:00</span>
              </span>
            )}
          </div>
          <div className="flex items-end gap-[3px] h-16">
            {stats.hourCounts.map((c, i) => {
              const h = peakCount > 0 ? (c / peakCount) * 100 : 0;
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <div
                    className={`w-full rounded-sm transition-colors ${
                      i === stats.peakHour && hasMessages ? 'bg-accent' : c > 0 ? 'bg-accent/35' : 'bg-bg-input'
                    }`}
                    style={{ height: `${Math.max(h, 4)}%` }}
                    title={`${i}:00, ${c} measured turn${c === 1 ? '' : 's'}`}
                  />
                  {i % 6 === 0 && <span className="text-[9px] text-text-muted font-mono leading-none">{i}</span>}
                </div>
              );
            })}
          </div>
        </section>

        {                           }
        <section className="rounded-xl border border-border-subtle bg-bg-panel p-3.5">
          <div className="mb-2.5">
            <MicroLabel>Models used</MicroLabel>
          </div>
          <div className="space-y-2">
            {Object.entries(stats.modelCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([m, c]) => {
                const pct = (c / Math.max(stats.messageCount, 1)) * 100;
                return (
                  <div key={m} className="flex items-center gap-2.5 text-xs">
                    <Bot size={11} className="text-accent shrink-0" />
                    <span className="text-text-secondary truncate w-40 font-mono text-[11px]" title={m}>
                      {m}
                    </span>
                    <div
                      className="flex-1 h-2 bg-bg-input rounded-full overflow-hidden"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(pct)}
                      aria-label={`${m}: ${c} measured turns`}
                    >
                      <div className="h-full bg-accent rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-text-tertiary font-mono tabular-nums w-10 text-right">{c}</span>
                  </div>
                );
              })}
          </div>
        </section>

        {hasCost && (
          <section className="rounded-xl border border-border-subtle bg-bg-panel p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <MicroLabel>Notional cost estimate by model</MicroLabel>
              <span className="text-[11px] text-text-tertiary">
                {stats.cost.messagesWithUsage.toLocaleString()} measured turn
                {stats.cost.messagesWithUsage === 1 ? '' : 's'}
              </span>
            </div>
            <div className="space-y-2">
              {stats.cost.byModel.slice(0, 6).map((row) => {
                const pct = stats.cost.total.totalUsd > 0 ? (row.totalUsd / stats.cost.total.totalUsd) * 100 : 0;
                return (
                  <div key={row.model} className="flex items-center gap-2.5 text-xs">
                    <DollarSign size={11} className="text-accent shrink-0" />
                    <span className="text-text-secondary truncate w-40 font-mono text-[11px]" title={row.model}>
                      {row.model}
                    </span>
                    <div
                      className="flex-1 h-2 bg-bg-input rounded-full overflow-hidden"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(pct)}
                      aria-label={`${row.model}: ${formatNotionalUsd(row.totalUsd)}`}
                    >
                      <div className="h-full bg-accent rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-text-tertiary font-mono tabular-nums w-16 text-right">
                      {formatNotionalUsd(row.totalUsd)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

function Stat({
  label,
  value,
  icon,
  hint,
  accent,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className="rounded-xl bg-bg-panel border border-border-subtle p-3 hover:border-border transition-colors"
      title={hint}
    >
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-text-tertiary font-semibold">
        <span className={accent ? 'text-accent' : 'text-text-muted'}>{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className="text-base font-semibold text-text-primary mt-1 truncate tabular-nums">{value}</div>
    </div>
  );
}
