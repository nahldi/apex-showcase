                                                         
  
                                                                                
                                    
                                                                              
                                                     
                                                                                
                                                                  
                                                                      
  
                                                                                
                                                                                
                                           
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Loader2, RefreshCw, ShieldCheck, Target, Wallet } from 'lucide-react';
import { vantageApi, type Portfolio, type Scoreboard } from './client';
import { fmtPct, fmtUsd, deltaTone } from './format';
import { DeltaChip } from './primitives';
import { SuggestionBubbles } from './SuggestionBubbles';
import { TradeModal } from './TradeModal';

const REFRESH_MS = 60_000;

                                                                          
function signedUsd(v: number): string {
  const sign = v < 0 ? '-' : '+';
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function VantageView({ embedded }: { embedded?: boolean }) {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [dayChange, setDayChange] = useState<{ abs: number; pct: number } | null>(null);
                                                                              
                                              
  const [phase, setPhase] = useState<'loading' | 'ok' | 'down'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [trade, setTrade] = useState<{ symbol: string; side: 'buy' | 'sell' } | null>(null);
  const [desk, setDesk] = useState<Record<string, unknown>>({});
  const pollGenerationRef = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const loadQueuedRef = useRef(false);
  const loadQueuedHardRef = useRef(false);
  const loadRequestRef = useRef(0);
  const deskInFlightRef = useRef<Promise<void> | null>(null);
  const deskQueuedRef = useRef(false);
  const deskRequestRef = useRef(0);

                                                                                 
                                                                                  
                                                     
  const loadDesk = useCallback((): Promise<void> => {
    deskRequestRef.current += 1;
    if (deskInFlightRef.current) {
      deskQueuedRef.current = true;
      return deskInFlightRef.current;
    }
    let task!: Promise<void>;
    task = (async () => {
      do {
        deskQueuedRef.current = false;
        const generation = pollGenerationRef.current;
        const request = deskRequestRef.current;
        try {
          const api = (window as unknown as { api?: { vantage?: { desk?: () => Promise<{ ok: boolean; desk?: Record<string, unknown> }> } } }).api;
          const r = await api?.vantage?.desk?.();
          if (pollGenerationRef.current === generation && deskRequestRef.current === request && r?.ok) {
            setDesk(r.desk || {});
          }
        } catch {                           }
      } while (deskQueuedRef.current);
    })().finally(() => {
      if (deskInFlightRef.current === task) deskInFlightRef.current = null;
    });
    deskInFlightRef.current = task;
    return task;
  }, []);

  const load = useCallback((soft = false): Promise<void> => {
    loadRequestRef.current += 1;
    if (loadInFlightRef.current) {
      loadQueuedRef.current = true;
      if (!soft) loadQueuedHardRef.current = true;
      return loadInFlightRef.current;
    }
    let task!: Promise<void>;
    task = (async () => {
      let nextSoft = soft;
      while (true) {
        loadQueuedRef.current = false;
        loadQueuedHardRef.current = false;
        const generation = pollGenerationRef.current;
        const request = loadRequestRef.current;
        if (nextSoft) setRefreshing(true);
        try {
          const [pf, sb, st] = await Promise.all([
            vantageApi.portfolio(),
            vantageApi.scoreboard(),
            vantageApi.stats(),
          ]);
          if (pollGenerationRef.current === generation && loadRequestRef.current === request) {
            if (!pf.ok || !pf.data) {
                                                                                       
                                                                      
              setPhase((p) => (p === 'ok' ? 'ok' : 'down'));
            } else {
              setPortfolio(pf.data);
              if (sb.ok && sb.data) setScoreboard(sb.data);

                                                                                          
                                                                       
              const points = st.ok && st.data?.benchmark?.points ? st.data.benchmark.points : [];
              if (points.length >= 2) {
                const last = points[points.length - 1].equity;
                const prev = points[points.length - 2].equity;
                if (prev > 0) setDayChange({ abs: last - prev, pct: (last / prev - 1) * 100 });
                else setDayChange(null);
              } else {
                setDayChange(null);
              }
              setPhase('ok');
            }
          }
        } catch {
                                                                                  
                                                                                   
          if (pollGenerationRef.current === generation && loadRequestRef.current === request) {
            setPhase((p) => (p === 'ok' ? 'ok' : 'down'));
          }
        } finally {
          if (
            pollGenerationRef.current === generation
            && loadRequestRef.current === request
            && !loadQueuedRef.current
          ) setRefreshing(false);
        }
        if (!loadQueuedRef.current) break;
        nextSoft = !loadQueuedHardRef.current;
      }
    })().finally(() => {
      if (loadInFlightRef.current === task) loadInFlightRef.current = null;
    });
    loadInFlightRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    pollGenerationRef.current += 1;
    loadQueuedRef.current = false;
    loadQueuedHardRef.current = false;
    deskQueuedRef.current = false;
    void load();
    void loadDesk();
    const t = setInterval(() => { void load(true); }, REFRESH_MS);
    const td = setInterval(() => { void loadDesk(); }, REFRESH_MS);
    return () => {
      clearInterval(t);
      clearInterval(td);
      pollGenerationRef.current += 1;
      loadQueuedRef.current = false;
      loadQueuedHardRef.current = false;
      deskQueuedRef.current = false;
    };
  }, [load, loadDesk]);

                                                                               
  if (phase === 'down') {
    return (
      <Shell embedded={embedded}>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center px-6">
          <Loader2 size={28} className="text-accent animate-spin" />
          <div className="space-y-1">
            <div className="text-[15px] font-semibold text-text-primary">Starting the trading engine…</div>
            <div className="text-[12px] text-text-muted max-w-sm">
              The local VANTAGE backend isn't answering yet. It may still be booting (first start can take a few
              seconds). PAPER MODE only: nothing here touches real money.
            </div>
          </div>
          <button
            onClick={() => {
              setPhase('loading');
              load();
            }}
            className="h-8 px-4 rounded-md text-[13px] font-semibold bg-accent/15 text-accent hover:bg-accent/25 ring-1 ring-accent/20 transition flex items-center gap-1.5"
          >
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      </Shell>
    );
  }

  if (phase === 'loading' && !portfolio) {
    return (
      <Shell embedded={embedded}>
        <div className="flex flex-1 items-center justify-center">
          <Loader2 size={22} className="text-text-tertiary animate-spin" />
        </div>
      </Shell>
    );
  }

  const pf = portfolio!;
  const positions = pf.positions || [];

  return (
    <Shell embedded={embedded} onRefresh={() => load(true)} refreshing={refreshing}>
      <div className="flex flex-col gap-5 px-5 py-4">
        {                                                               }
        <div className="rounded-2xl border border-border-subtle bg-gradient-to-br from-accent/10 via-bg-panel to-bg-panel p-4">
          <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted flex items-center gap-1">
                <Wallet size={11} /> Total value
              </span>
              <span className="text-3xl font-bold tabular-nums text-text-primary leading-none">{fmtUsd(pf.total_value)}</span>
              <span className="text-[10px] text-text-muted">started {fmtUsd(pf.starting_balance)}</span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted">Day change</span>
              {dayChange ? (
                <span className={`text-2xl font-bold tabular-nums leading-none ${deltaTone(dayChange.abs)}`}>
                  {signedUsd(dayChange.abs)}
                </span>
              ) : (
                <span className="text-2xl font-bold tabular-nums leading-none text-text-tertiary">--</span>
              )}
              <span className="text-[10px] text-text-muted">{dayChange ? fmtPct(dayChange.pct) : 'needs a prior day'}</span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted">Cash</span>
              <span className="text-2xl font-bold tabular-nums text-text-primary leading-none">{fmtUsd(pf.cash)}</span>
              <span className="text-[10px] text-text-muted">{fmtUsd(pf.invested)} invested</span>
            </div>

            <div className="ml-auto flex flex-col items-end gap-1.5">
              <span className="flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-[11px] font-bold text-accent">
                <ShieldCheck size={12} /> PAPER MODE
              </span>
              <span className="text-[9px] text-text-muted">NOT FINANCIAL ADVICE</span>
            </div>
          </div>
        </div>

        {                                                            }
        <VantageDeskCard desk={desk} />

        {                                                                    }
        <SuggestionBubbles onPick={(symbol) => setTrade({ symbol, side: 'buy' })} />

        {                                                          }
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-text-primary">
              <Target size={13} className="text-accent" /> Holdings
            </span>
            <span className="text-[11px] text-text-muted">{positions.length} position{positions.length === 1 ? '' : 's'}</span>
          </div>

          {positions.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-bg-panel px-4 py-6 text-center">
              <div className="text-[13px] text-text-secondary">No positions yet.</div>
              <div className="text-[11px] text-text-muted mt-0.5">
                Pick a suggestion above, or ask the trading chat for an idea. Every paper trade needs a why-note.
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-bg-panel divide-y divide-border-subtle overflow-hidden">
              {positions.map((p) => (
                <div key={p.symbol} className="flex items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-text-primary">{p.symbol}</span>
                      {p.sector && <span className="text-[10px] text-text-muted truncate">{p.sector}</span>}
                    </div>
                    <div className="text-[11px] text-text-muted tabular-nums">
                      {p.qty} @ avg {fmtUsd(p.avg_cost)}
                      {p.allocation_pct != null ? ` · ${p.allocation_pct.toFixed(0)}% of acct` : ''}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[13px] font-semibold tabular-nums text-text-primary">
                      {p.market_value != null ? fmtUsd(p.market_value) : '--'}
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      {p.last != null && <span className="text-[10px] text-text-muted tabular-nums">{fmtUsd(p.last)}</span>}
                      <DeltaChip pct={p.unrealized_pl_pct} change={p.unrealized_pl} />
                    </div>
                  </div>

                  <div className="flex shrink-0 gap-1.5">
                    <button
                      onClick={() => setTrade({ symbol: p.symbol, side: 'buy' })}
                      className="h-7 w-7 grid place-items-center rounded-md bg-success/12 text-success hover:bg-success/22 transition"
                      title={`Buy more ${p.symbol}`}
                      aria-label={`Buy ${p.symbol}`}
                    >
                      <ArrowUpRight size={14} />
                    </button>
                    <button
                      onClick={() => setTrade({ symbol: p.symbol, side: 'sell' })}
                      className="h-7 w-7 grid place-items-center rounded-md bg-danger/12 text-danger hover:bg-danger/22 transition"
                      title={`Sell ${p.symbol}`}
                      aria-label={`Sell ${p.symbol}`}
                    >
                      <ArrowDownRight size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {                                                                   }
        <AccountabilitySection scoreboard={scoreboard} />

        <p className="text-[10px] text-text-muted text-center leading-snug pb-1">
          PAPER MODE - NOT FINANCIAL ADVICE. Simulated account, free delayed data, code-enforced guardrails (25% max
          position, no leverage / shorting / options, daily-loss circuit breaker).
        </p>
      </div>

      {trade && (
        <TradeModal
          symbol={trade.symbol}
          side={trade.side}
          onClose={() => setTrade(null)}
          onDone={() => load(true)}
        />
      )}
    </Shell>
  );
}

// ---------------------------------------------------------------------------
//                                                                   
// ---------------------------------------------------------------------------
function AccountabilitySection({ scoreboard }: { scoreboard: Scoreboard | null }) {
  const horizons = scoreboard?.horizons || {};
  const order = ['1w', '1m', '3m'];
  const keys = order.filter((k) => k in horizons);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-semibold text-text-primary">AI accountability</span>
        <span className="text-[11px] text-text-muted">
          how directional calls have graded vs real prices ({scoreboard?.total_calls ?? 0} logged)
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {(keys.length ? keys : order).map((k) => {
          const h = horizons[k];
          const pct = h?.hit_rate_pct;
          return (
            <div key={k} className="rounded-xl border border-border-subtle bg-bg-panel px-3 py-2.5 text-center">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-text-muted">{k} hit rate</div>
              <div
                className={`text-xl font-bold tabular-nums leading-tight mt-0.5 ${
                  pct == null ? 'text-text-tertiary' : pct >= 50 ? 'text-success' : 'text-danger'
                }`}
              >
                {pct == null ? '--' : `${pct.toFixed(0)}%`}
              </div>
              <div className="text-[10px] text-text-muted">{h ? `${h.correct}/${h.graded} graded` : 'no graded calls'}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
                                                                                 
//                                                                       
// ---------------------------------------------------------------------------
function Shell({
  children,
  embedded,
  onRefresh,
  refreshing,
}: {
  children: React.ReactNode;
  embedded?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-bg-base text-text-primary">
      {                                                                         
                                                                                }
      {embedded ? (
        onRefresh && (
                                                                            
                                                                                
                                                                                
                                         
          <div className="flex justify-end pl-5 pr-[96px] pt-2 shrink-0">
            <button
              onClick={onRefresh}
              aria-label="Refresh"
              className="p-1.5 rounded-md text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        )
      ) : (
        <div className="flex items-center gap-2 px-5 py-3 border-b border-border-subtle shrink-0">
          <span className="text-[15px] font-bold tracking-tight text-text-primary">VANTAGE</span>
          <span className="text-[11px] text-text-muted">paper trading</span>
          {onRefresh && (
            <button
              onClick={onRefresh}
              aria-label="Refresh"
              className="ml-auto p-1.5 rounded-md text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>
          )}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin flex flex-col">{children}</div>
    </div>
  );
}

// ----------------------------------------------------------------------------
                                                                               
                                                                               
                                                                                
//                                                                    
// ----------------------------------------------------------------------------
function VantageDeskCard({ desk }: { desk: Record<string, unknown> }) {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const headline = str(desk.headline);
  const thesis = str(desk.thesis);
  const focus = str(desk.focus);
  const note = str(desk.note);
  const status = str(desk.status).toLowerCase();
  const watching = arr(desk.watching).slice(0, 12);
  const risks = arr(desk.risks).slice(0, 8);
  const updated = str(desk.updated);
  const has = headline || thesis || focus || note || watching.length || risks.length;

  if (!has) {
    return (
      <div className="rounded-xl border border-dashed border-border-subtle bg-bg-panel/40 px-3.5 py-3 flex items-center gap-2.5 text-[11px] text-text-muted">
        <Activity size={14} className="shrink-0 text-text-tertiary" />
        <span>No desk note yet. Ask VANTAGE to post its read with <span className="font-mono text-text-tertiary">trading_desk set</span>.</span>
      </div>
    );
  }
  const tone =
    status === 'risk-off' ? 'border-danger/30' : status === 'watching' ? 'border-accent/30' : status === 'idle' ? 'border-border-subtle' : 'border-success/30';
  const dot =
    status === 'risk-off' ? 'bg-danger' : status === 'watching' ? 'bg-accent' : status === 'idle' ? 'bg-text-tertiary' : 'bg-success';
  const ago = (() => {
    const t = Date.parse(updated);
    if (!isFinite(t)) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return `${Math.floor(s)}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    return `${Math.floor(s / 86400)}d`;
  })();

  return (
    <section className={`relative overflow-hidden rounded-2xl border ${tone} bg-gradient-to-br from-bg-elevated via-bg-panel to-bg-panel p-4`}>
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${dot} ${status === 'risk-off' ? 'animate-pulse' : ''}`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[9px] uppercase tracking-wider text-text-muted font-semibold">Agent desk</span>
            {status && <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded text-text-secondary bg-bg-base/60">{status}</span>}
            {ago && <span className="text-[9px] text-text-muted ml-auto tabular-nums">{ago}</span>}
          </div>
          {headline && <div className="text-sm font-semibold text-text-primary leading-snug mt-1 break-words">{headline}</div>}
          {thesis && <div className="text-[11px] text-text-secondary leading-snug mt-1 break-words">{thesis}</div>}
          {focus && <div className="text-[11px] text-text-tertiary leading-snug mt-1 break-words">{focus}</div>}
          {watching.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {watching.map((w, i) => (
                <span key={i} className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-accent/10 text-accent border border-accent/20">{w}</span>
              ))}
            </div>
          )}
          {risks.length > 0 && (
            <div className="flex flex-col gap-1 mt-2">
              <span className="text-[9px] uppercase tracking-wider text-warn font-semibold flex items-center gap-1"><AlertTriangle size={11} /> Risks</span>
              <ul className="flex flex-col gap-0.5">
                {risks.map((r, i) => (
                  <li key={i} className="text-[11px] text-text-secondary flex items-start gap-1.5">
                    <span className="mt-1 h-1 w-1 rounded-full bg-warn/70 shrink-0" />
                    <span className="min-w-0 break-words">{r}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {note && <p className="text-[10px] text-text-muted leading-snug mt-2 break-words border-t border-border-subtle/50 pt-2">{note}</p>}
        </div>
      </div>
    </section>
  );
}
