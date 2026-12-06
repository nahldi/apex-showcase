                                                                               
                                                                             
                                                                               
                                              
  
                                    
                                                                                    
                                                                                  
                                                                                 
                                                              
  
                                                                                 
                                                                            
                                                                              
  
                                                                               
                                                                                
  
                                                                              
                                                                                
                                                                               
                                                                        
  
                                                                               
                                                          
                                                                               
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, CircleDollarSign, FileText, Inbox, RefreshCw, Shield } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Skeleton, cn } from '../ui';
import { Card, MetricTile, ReportGroup, StatusDot, relAgo, usdFull } from './parts';
import type { ReportGroupKey, ReportItem } from './parts';

// ----------------------------------------------------------------------------
                                                                            
                                                                             
//                                                                       
// ----------------------------------------------------------------------------

interface PanelSnapshot {
  ok: boolean;
  error?: string;
  workspaceDir: string | null;
  dashboard: Record<string, unknown> | null;
  cost: Record<string, unknown> | null;
                                                                                 
  daemon?: Record<string, unknown> | null;
}

const AUTO_REFRESH_MS = 30_000;

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function num(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

// ----------------------------------------------------------------------------

function dispatchElxrReportOpen(
  url: string,
  target: Pick<Window, 'dispatchEvent'> = window,
): boolean {
  const normalizedUrl = url.trim();
  if (!normalizedUrl) return false;
  target.dispatchEvent(new CustomEvent('cab:appview-open-browser', { detail: { url: normalizedUrl } }));
  return true;
}

// ----------------------------------------------------------------------------

export function ElxrView({ embedded = false }: { embedded?: boolean }) {
  const [data, setData] = useState<PanelSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lastLoaded, setLastLoaded] = useState<number | null>(null);
                                                                                 
  const [openGroup, setOpenGroup] = useState<ReportGroupKey | null>(null);
  const refreshGenerationRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);

  const refresh = useCallback((): Promise<void> => {
    refreshGenerationRef.current += 1;
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }
    let task!: Promise<void>;
    task = (async () => {
      do {
        refreshQueuedRef.current = false;
        const generation = refreshGenerationRef.current;
        setLoading(true);
        try {
                                                                                     
                                                                             
          const api = (window as unknown as { api?: { elxr?: { panel?: () => Promise<unknown> } } }).api;
          if (!api?.elxr?.panel) throw new Error('ELXR bridge not available in this build.');
          const d = (await api.elxr.panel()) as PanelSnapshot;
          if (refreshGenerationRef.current !== generation) continue;
          setData(d);
          setErr(d.ok ? null : d.error || 'panel load failed');
          setLastLoaded(Date.now());
        } catch (e) {
          if (refreshGenerationRef.current === generation) setErr(e instanceof Error ? e.message : String(e));
        } finally {
          if (refreshGenerationRef.current === generation && !refreshQueuedRef.current) setLoading(false);
        }
      } while (refreshQueuedRef.current);
    })().finally(() => {
      if (refreshInFlightRef.current === task) refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = task;
    return task;
  }, []);

                                                                                 
  useEffect(() => {
    refreshGenerationRef.current += 1;
    refreshQueuedRef.current = false;
    void refresh();
    const t = setInterval(() => { void refresh(); }, AUTO_REFRESH_MS);
    return () => {
      clearInterval(t);
      refreshGenerationRef.current += 1;
      refreshQueuedRef.current = false;
    };
  }, [refresh]);

                                               
  const dash = useMemo(() => asRec(data?.dashboard), [data]);
  const desk = useMemo(() => asRec(dash.desk), [dash]);
  const money = useMemo(() => asRec(dash.money), [dash]);
  const funnel = useMemo(() => asRec(dash.funnel), [dash]);
  const counts = useMemo(() => asRec(funnel.counts) as Record<string, number>, [funnel]);

  const landed = num(money.landed_total_usd);
                                                                                    
                                                                             
  const fb = asRec(money.filed);

                                                                               
                                                                              
  const reports = useMemo<ReportItem[]>(() => {
    return asArr(dash.reports).map((raw, i): ReportItem => {
      const r = asRec(raw);
      const g = String(r.group ?? '').trim().toLowerCase();
      const group: ReportGroupKey = g === 'paid' ? 'paid' : g === 'turned_down' ? 'turned_down' : 'waiting';
      const id = r.id != null ? String(r.id) : `r${i}`;
      const url = typeof r.url === 'string' ? r.url.trim() : '';
      return {
        id,
        title: (typeof r.title === 'string' && r.title.trim()) || 'Untitled report',
        group,
        status: typeof r.status === 'string' ? r.status.trim() : '',
        channel: typeof r.channel === 'string' ? r.channel.trim() : '',
        bugClass: typeof r.bug_class === 'string' ? r.bug_class.trim() : '',
        estUsd: num(r.est_usd),
        date: typeof r.date === 'string' ? r.date.trim() : '',
        url: /^https?:\/\//i.test(url) ? url : '',
        reason: typeof r.reason === 'string' ? r.reason.trim() : '',
      };
    });
  }, [dash]);

  const reportsByGroup = useMemo(() => {
    const by: Record<ReportGroupKey, ReportItem[]> = { paid: [], waiting: [], turned_down: [] };
    for (const r of reports) by[r.group].push(r);
    return by;
  }, [reports]);

                                                                                  
                                                                            
  const fbPaid = reportsByGroup.paid.length || num(fb.paid);
  const fbWaiting = reportsByGroup.waiting.length || num(fb.waiting);
  const fbTurned = reportsByGroup.turned_down.length || num(fb.turned_down);
  const fbTotal = reports.length || num(fb.total) || num(counts.submissions);

                                                                                
                                                                             
                                                                               
  const openReport = useCallback((url: string) => {
    dispatchElxrReportOpen(url);
  }, []);

                                                                                
                                                      
  const needsYou = useMemo(
    () => asArr(desk.needs_you).map(String).map((s) => s.trim()).filter(Boolean).slice(0, 12),
    [desk],
  );

                                                   
  const deskHeadline = typeof desk.headline === 'string' ? desk.headline.trim() : '';
  const deskFocus = typeof desk.focus === 'string' ? desk.focus.trim() : '';
  const deskStatus = (typeof desk.status === 'string' ? desk.status : '').trim().toLowerCase();
  const hasDesk = !!(deskHeadline || deskFocus);
                                                                              
                                                                            
                                                                            
                                                                                  
                                                                       
                                             
  const statusInfo = ((): { tone: 'success' | 'warn' | 'muted'; label: string; textCls: string; pulse: boolean } => {
    switch (deskStatus) {
      case 'blocked':
        return { tone: 'warn', label: 'Blocked', textCls: 'text-warn', pulse: false };
      case 'review':
        return { tone: 'muted', label: 'In review', textCls: 'text-text-secondary', pulse: false };
      case 'idle':
      case 'resting':
      case '':
        return { tone: 'muted', label: 'Resting', textCls: 'text-text-muted', pulse: false };
      default:
                                                                  
        return { tone: 'success', label: 'Working', textCls: 'text-success', pulse: true };
    }
  })();

  const found = num(counts.findings);
  const filed = num(counts.submissions);
  const paid = num(counts.payouts);

  const workspacePath = data?.workspaceDir || '';
  const workspaceName = workspacePath
    ? workspacePath.split(/[\\/]/).filter(Boolean).pop() || workspacePath
    : 'ElxrSolutions';
                                                                              
                                                                                   
                                                                                    
                                                                              
                                                                              
  const deskUpdated = typeof desk.updated === 'string' ? desk.updated.trim() : '';
  const daemonLastTick = asRec(data?.daemon).last_tick;
  const dataUpdatedAt: unknown = deskUpdated || daemonLastTick || lastLoaded;
  const lastUpdatedLabel = data ? relAgo(dataUpdatedAt) : '';
  const firstLoad = !data && loading;
  const fatal = !!err && !data;

  return (
    <div className={cn('flex flex-col h-full min-h-0 bg-bg-base text-text-primary', embedded && '')}>
      {                                                        }
      <header className="shrink-0 pl-4 pr-[96px] py-3 border-b border-border-subtle bg-bg-panel shadow-e2">
        <div className="max-w-[860px] mx-auto flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg border border-accent/25 bg-accent/10 text-accent grid place-items-center shrink-0" aria-hidden="true">
            <Shield size={18} />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-[15px] font-semibold tracking-tight leading-none">ELXR</h1>
            <Badge variant="neutral" title={workspacePath || undefined}>{workspaceName}</Badge>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {lastUpdatedLabel && (
              <span className="hidden md:inline text-xs text-text-muted tabular-nums">Updated {lastUpdatedLabel}</span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={refresh}
              loading={loading}
              leftIcon={<RefreshCw size={13} />}
              aria-label="Refresh"
              title={lastUpdatedLabel ? `Updated ${lastUpdatedLabel}` : 'Refresh'}
            >
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </div>
      </header>

      {                                                             }
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
        <div className="max-w-[860px] mx-auto p-4 flex flex-col gap-4">
          {firstLoad ? (
            <LoadingSkeleton />
          ) : fatal ? (
            <ErrorState
              title="Couldn't load the ELXR panel"
              description={err || 'The panel snapshot failed to load.'}
              onRetry={refresh}
            />
          ) : (
            <>
              {                                                                }
              {err && (
                <div role="alert" className="rounded-md border border-danger/40 bg-danger/10 text-danger text-sm px-3 py-2">
                  <span className="break-words">{err}</span>
                </div>
              )}

              {                                                                   }
              <Card
                title="What I'm doing"
                icon={<Activity size={15} />}
                badge={
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                    <StatusDot tone={statusInfo.tone} pulse={statusInfo.pulse} />
                    <span className={statusInfo.textCls}>{statusInfo.label}</span>
                  </span>
                }
              >
                {hasDesk ? (
                  <div className="flex flex-col gap-1.5">
                    {deskHeadline ? (
                      <div className="text-lg font-semibold text-text-primary leading-snug break-words">{deskHeadline}</div>
                    ) : (
                      <div className="text-lg font-semibold text-text-tertiary leading-snug">Working away</div>
                    )}
                    {deskFocus && <div className="text-sm text-text-secondary leading-snug break-words">{deskFocus}</div>}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Activity size={20} />}
                    title="Nothing posted yet"
                    description="The agent will post a plain update here as soon as it has one."
                    className="py-8"
                  />
                )}
              </Card>

              {                                                          }
              <section className="rounded-lg border border-border-subtle bg-bg-elevated shadow-e2 p-4 flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <CircleDollarSign size={15} className="text-text-tertiary" aria-hidden="true" />
                  <h2 className="text-[15px] font-semibold tracking-tight text-text-primary">Money</h2>
                </div>

                {                                            }
                <MetricTile
                  icon={<CircleDollarSign size={13} className="text-success" />}
                  label="Made"
                  value={usdFull(landed)}
                  tone="cash"
                  caption="real money, in the bank"
                />

                {                                                                  
                                                                                   }
                <div className="flex flex-col gap-2.5 pt-1 border-t border-border-subtle">
                  <div className="flex items-baseline justify-between gap-3 pt-1">
                    <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary flex items-center gap-1.5">
                      <FileText size={13} className="text-text-tertiary" aria-hidden="true" />
                      Reports filed
                    </span>
                    <span className="text-[22px] leading-none font-semibold tabular-nums text-text-primary">{fbTotal}</span>
                  </div>

                  {reports.length > 0 ? (
                                                                            
                    <div className="flex flex-col gap-2">
                      <ReportGroup
                        groupKey="paid"
                        label="paid out (real cash)"
                        reports={reportsByGroup.paid}
                        open={openGroup === 'paid'}
                        onToggle={() => setOpenGroup((g) => (g === 'paid' ? null : 'paid'))}
                        onOpen={openReport}
                      />
                      <ReportGroup
                        groupKey="waiting"
                        label="waiting to hear back"
                        reports={reportsByGroup.waiting}
                        open={openGroup === 'waiting'}
                        onToggle={() => setOpenGroup((g) => (g === 'waiting' ? null : 'waiting'))}
                        onOpen={openReport}
                      />
                      <ReportGroup
                        groupKey="turned_down"
                        label="turned down"
                        reports={reportsByGroup.turned_down}
                        open={openGroup === 'turned_down'}
                        onToggle={() => setOpenGroup((g) => (g === 'turned_down' ? null : 'turned_down'))}
                        onOpen={openReport}
                      />
                    </div>
                  ) : fbTotal > 0 ? (
                                                                                      
                                                                             
                    <div className="flex flex-col gap-1 text-sm">
                      <span className="flex items-baseline gap-2"><span className="text-success font-semibold tabular-nums w-7 text-right">{fbPaid}</span><span className="text-text-secondary">paid out (real cash)</span></span>
                      <span className="flex items-baseline gap-2"><span className="text-text-primary font-semibold tabular-nums w-7 text-right">{fbWaiting}</span><span className="text-text-secondary">waiting to hear back</span></span>
                      <span className="flex items-baseline gap-2"><span className="text-text-muted font-semibold tabular-nums w-7 text-right">{fbTurned}</span><span className="text-text-secondary">turned down</span></span>
                    </div>
                  ) : (
                    <EmptyState
                      icon={<FileText size={20} />}
                      title="No reports filed yet"
                      description="Filed reports will show up here, grouped by paid, waiting, and turned down."
                      className="py-8"
                    />
                  )}
                </div>
              </section>

              {                                                                                          }
              {needsYou.length > 0 && (
                <section className="rounded-lg border border-warn/35 bg-warn/[0.07] shadow-e1 overflow-hidden">
                  <header className="flex items-center gap-2 px-4 py-3 border-b border-warn/20 bg-warn/[0.06]">
                    <span className="h-7 w-7 rounded-md bg-warn/15 text-warn grid place-items-center shrink-0" aria-hidden="true">
                      <Inbox size={15} />
                    </span>
                    <h2 className="text-[15px] font-semibold tracking-tight text-text-primary">Needs you</h2>
                  </header>
                  <div className="p-4">
                    <ul className="flex flex-col gap-2">
                      {needsYou.map((item, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-bg-elevated px-3 py-2.5"
                        >
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-warn shrink-0" aria-hidden="true" />
                          <span className="text-sm text-text-secondary leading-snug min-w-0 break-words">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}

              {                                                                     }
              <Card title="Progress" icon={<CircleDollarSign size={15} />}>
                <div className="flex items-center gap-2 text-sm">
                  <ProgressStep label="Found" value={found} />
                  <ProgressArrow />
                  <ProgressStep label="Filed" value={filed} />
                  <ProgressArrow />
                  <ProgressStep label="Paid" value={paid} accent />
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

                                                        
function ProgressStep({ label, value, accent = false }: { label: string; value: number; accent?: boolean }) {
  return (
    <div
      className={cn(
        'flex-1 min-w-0 rounded-md border px-3 py-2.5 flex flex-col gap-1',
        accent ? 'border-accent/30 bg-accent/5' : 'border-border-subtle bg-bg-elevated',
      )}
    >
      <span className={cn('text-xs font-medium uppercase tracking-wide', accent ? 'text-accent' : 'text-text-tertiary')}>{label}</span>
      <span className={cn('text-xl font-semibold tabular-nums leading-none', accent ? 'text-accent' : 'text-text-primary')}>{value}</span>
    </div>
  );
}

                                                       
function ProgressArrow() {
  return <span className="text-text-muted shrink-0 text-sm" aria-hidden="true">&rarr;</span>;
}

   
                                                                           
                                               
   
function LoadingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      {                    }
      <div className="rounded-lg border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
      {           }
      <div className="rounded-lg border border-border-subtle bg-bg-elevated shadow-e2 p-4 flex flex-col gap-4">
        <Skeleton className="h-4 w-24" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-32" />
            </div>
          ))}
        </div>
      </div>
      {              }
      <div className="rounded-lg border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-3">
        <Skeleton className="h-4 w-20" />
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default ElxrView;
