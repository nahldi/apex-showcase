                                                                               
                                                                         

  
                                                                               
                                                                             
                                                                                
                                                                              
                                                                                
                            
  
                                                                             
                                                                          
                                                                  
                                                                               
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrompt } from '../lib/useNativePrompt';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronRight,
  CircleDollarSign,
  Coins,
  Filter,
  FlaskConical,
  Gauge,
  Bot,
  Power,
  RefreshCw,
  Shield,
  Target,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { Modal } from './Modal';
import type { ElxrApprovalRow, ElxrDaemonStatus, ElxrPanelData } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

function usd(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '$0';
  return v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v * 100) / 100}`;
}

function pct(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? `${Math.round(v * 100)}%` : 'n/a';
}

function compactNum(n: unknown): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(Math.round(v));
}

                         
function Stat({ label, value, accent }: { label: string; value: string; accent?: 'success' | 'warn' | 'danger' | 'accent' }) {
  const color =
    accent === 'success' ? 'text-success'
    : accent === 'warn' ? 'text-warn'
    : accent === 'danger' ? 'text-danger'
    : accent === 'accent' ? 'text-accent'
    : 'text-text-primary';
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[9px] uppercase tracking-wider text-text-muted font-semibold">{label}</span>
      <span className={`text-sm font-semibold tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

                  
function Card({
  title,
  icon,
  children,
  badge,
  className = '',
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-border-subtle bg-bg-panel p-3.5 flex flex-col gap-2.5 ${className}`}>
      <div className="flex items-center gap-1.5 text-text-secondary">
        {icon}
        <span className="text-[11px] font-semibold uppercase tracking-wider">{title}</span>
        {badge && <span className="ml-auto">{badge}</span>}
      </div>
      {children}
    </div>
  );
}

                             
function FuelBar({ label, used, cap, unit }: { label: string; used: number; cap: number; unit: string }) {
  const ratio = cap > 0 ? Math.min(1, used / cap) : 0;
  const color = ratio >= 0.9 ? 'bg-danger' : ratio >= 0.7 ? 'bg-warn' : 'bg-success';
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[10px] text-text-tertiary">
        <span>{label}</span>
        <span className="tabular-nums">
          {unit === '$' ? `$${used.toFixed(2)} / $${cap.toFixed(2)}` : `${Math.round(used).toLocaleString()} / ${Math.round(cap).toLocaleString()} ${unit}`}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-bg-elevated overflow-hidden">
        <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

                                                                                 
function StatusDot({ tone, pulse }: { tone: 'success' | 'warn' | 'muted' | 'danger'; pulse?: boolean }) {
  const bg = tone === 'success' ? 'bg-success' : tone === 'warn' ? 'bg-warn' : tone === 'danger' ? 'bg-danger' : 'bg-text-muted';
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0">
      {pulse && <span className={`absolute inline-flex h-full w-full rounded-full ${bg} opacity-60 animate-ping`} />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${bg}`} />
    </span>
  );
}

                                                                             
                                                                            
                                                          
function FunnelFlow({ counts }: { counts: Record<string, number> }) {
  const stages = [
    { key: 'leads', label: 'Leads', icon: <Target size={13} /> },
    { key: 'findings', label: 'Findings', icon: <FlaskConical size={13} /> },
    { key: 'submissions', label: 'Submissions', icon: <TrendingUp size={13} /> },
    { key: 'payouts', label: 'Payouts', icon: <Coins size={13} /> },
  ];
  const vals = stages.map((s) => Number(counts[s.key]) || 0);
  const max = Math.max(1, ...vals);
  return (
    <div className="flex items-stretch gap-1">
      {stages.map((s, i) => {
        const v = vals[i];
        const ratio = v / max;
        const isPay = s.key === 'payouts';
        return (
          <div key={s.key} className="flex items-center gap-1 flex-1 min-w-0">
            <div className="flex-1 min-w-0 rounded-lg bg-bg-elevated border border-border-subtle px-2.5 py-2 flex flex-col gap-1.5">
              <div className="flex items-center gap-1 text-text-tertiary">
                <span className={isPay ? 'text-accent' : ''}>{s.icon}</span>
                <span className="text-[9px] uppercase tracking-wider font-semibold truncate">{s.label}</span>
              </div>
              <span className={`text-xl font-bold tabular-nums leading-none ${isPay ? 'text-accent' : 'text-text-primary'}`}>{v}</span>
              <div className="h-1 rounded-full bg-bg-base overflow-hidden">
                <div
                  className={`h-full rounded-full ${isPay ? 'bg-accent' : 'bg-text-tertiary/50'} transition-all`}
                  style={{ width: `${Math.max(4, ratio * 100)}%` }}
                />
              </div>
            </div>
            {i < stages.length - 1 && <ChevronRight size={14} className="text-text-muted shrink-0" />}
          </div>
        );
      })}
    </div>
  );
}

export function ElxrControlPanel({ open, onClose }: Props) {
  const ask = usePrompt();
  const [data, setData] = useState<ElxrPanelData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busyDaemon, setBusyDaemon] = useState(false);
  const [busyApproval, setBusyApproval] = useState<string | null>(null);
  const [briefOpen, setBriefOpen] = useState(false);
                                                              
  const [cfgInterval, setCfgInterval] = useState('300');
  const [cfgUsd, setCfgUsd] = useState('5');
  const [cfgTokens, setCfgTokens] = useState('500000');
  const cfgTouched = useRef(false);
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
          const d = await window.api.elxr.panel();
          if (refreshGenerationRef.current !== generation) continue;
          setData(d);
          setErr(d.ok ? null : d.error || 'panel load failed');
          const b = d.daemon?.budget;
          if (!cfgTouched.current && d.daemon) {
            if (Number.isFinite(Number(d.daemon.interval_s))) setCfgInterval(String(d.daemon.interval_s));
            if (b && Number.isFinite(Number(b.usd_cap))) setCfgUsd(String(b.usd_cap));
            if (b && Number.isFinite(Number(b.tokens_cap))) setCfgTokens(String(b.tokens_cap));
          }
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
    if (!open) return;
    void refresh();
    const t = setInterval(() => { void refresh(); }, 5000);
    return () => {
      clearInterval(t);
      refreshGenerationRef.current += 1;
      refreshQueuedRef.current = false;
    };
  }, [open, refresh]);

  async function daemonAction(action: 'arm' | 'disarm' | 'tick' | 'auto_execute', enabled?: boolean) {
    if (action === 'arm') {
      const msg =
        `ARM the ELXR daemon?\n\n` +
        `It starts the planning heartbeat every ${cfgInterval}s: it ranks + plans work and escalates YELLOW for your tap. ` +
        `Unattended GREEN execution stays OFF until you turn on Auto-execute ` +
        `(budget cap $${cfgUsd}/day, ${Number(cfgTokens).toLocaleString()} tokens/day). RED never runs.`;
      if (!(await ask.confirm(msg, { okLabel: 'Arm daemon', danger: true }))) return;
    }
    if (action === 'auto_execute' && enabled) {
      const msg =
        `Enable UNATTENDED auto-execute?\n\n` +
        `The daemon will lease + run GREEN jobs on its own each tick, within the budget cap, with no per-job tap. ` +
        `YELLOW still waits for your approval. RED never runs. You can turn this off anytime.`;
      if (!(await ask.confirm(msg, { okLabel: 'Enable auto-execute', danger: true }))) return;
    }
    setBusyDaemon(true);
    try {
      const cfg =
        action === 'arm'
          ? { interval_s: Number(cfgInterval) || 300, max_usd_day: Number(cfgUsd) || 5, max_tokens_day: Number(cfgTokens) || 500000 }
          : action === 'auto_execute'
            ? { enabled: !!enabled }
            : undefined;
      const r = await window.api.elxr.daemon(action, cfg);
      if (!r.ok) setErr(r.error || `${action} failed`);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyDaemon(false);
    }
  }

  async function resolveApproval(id: string, approved: boolean) {
    setBusyApproval(id);
    try {
      const r = await window.api.elxr.approve(id, approved);
      if (!r.ok) setErr(r.error || 'approval update failed');
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyApproval(null);
    }
  }

  const dash = (data?.dashboard || {}) as Record<string, any>;
  const money = (dash.money || {}) as Record<string, any>;
  const funnel = (dash.funnel || {}) as Record<string, any>;
  const perf = (dash.performance || {}) as Record<string, any>;
  const counts = (funnel.counts || {}) as Record<string, number>;
  const cost = (data?.cost || {}) as Record<string, any>;
  const daemon: ElxrDaemonStatus = data?.daemon || { available: false, armed: false };
  const approvals: ElxrApprovalRow[] = (data?.approvals || []).filter((a) => a.status === 'pending');

  const landed = Number(money.landed_total_usd) || 0;
  const pipeline = Number(money.projected_pipeline_usd) || 0;
  const totalCost = Number(cost.total_usd ?? cost.usd_total ?? 0) || 0;
  const roi = totalCost > 0 ? landed / totalCost : null;

  const byChannel = Object.entries((money.by_channel || {}) as Record<string, { landed_usd?: number }>)
    .map(([k, v]) => ({ channel: k, usd: Number(v?.landed_usd) || 0 }))
    .filter((c) => c.usd > 0)
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 5);

  const budget = daemon.budget || {};
  const tokensUsed = Number(budget.tokens_used) || 0;
  const tokensCap = Number(budget.tokens_cap) || 0;
  const usdUsed = Number(budget.usd_used) || 0;
  const usdCap = Number(budget.usd_cap) || 0;

                                                                                     
  const moneyTotal = landed + pipeline;
  const landedRatio = moneyTotal > 0 ? landed / moneyTotal : 0;

                                   
  const dTone: 'success' | 'warn' | 'muted' | 'danger' = !daemon.available
    ? 'muted'
    : daemon.armed
      ? budget.throttled ? 'warn' : 'success'
      : 'muted';
  const dLabel = !daemon.available ? 'NOT WIRED' : daemon.armed ? (budget.throttled ? 'THROTTLED' : 'ARMED') : 'DISARMED';

  return (
    <Modal open={open} onClose={onClose} title="ELXR Control Panel" icon={<Shield size={15} className="text-accent" />} size="xl">
      <div className="flex flex-col gap-3">
        {                                    }
        <div className="flex items-center gap-2 text-[11px] text-text-tertiary">
          <span className="truncate">
            {data?.workspaceDir ? (
              <>workspace: <span className="font-mono text-text-secondary" title={data.workspaceDir}>{data.workspaceDir}</span></>
            ) : (
              'No workspace set for the active session. Open a session with a workspace to see its ELXR state.'
            )}
          </span>
          <button
            onClick={refresh}
            disabled={loading}
            aria-label="Refresh"
            className="ml-auto p-1.5 rounded-md hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition shrink-0"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {err && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2">{err}</div>
        )}

        {                                                           }
        <div className="relative overflow-hidden rounded-2xl border border-border-subtle bg-gradient-to-br from-accent/12 via-bg-panel to-bg-panel p-4">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            {                               }
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold flex items-center gap-1">
                <CircleDollarSign size={11} className="text-success" /> Landed (cash)
              </span>
              <span className="text-3xl font-bold tabular-nums text-success leading-none">{usd(landed)}</span>
              <span className="text-[10px] text-text-muted">
                {usd(pipeline)} projected <span className="opacity-70">(not cash)</span>
              </span>
            </div>

            {         }
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold flex items-center gap-1">
                <Gauge size={11} /> ROI
              </span>
              <span className={`text-3xl font-bold tabular-nums leading-none ${roi == null ? 'text-text-tertiary' : roi >= 1 ? 'text-success' : 'text-danger'}`}>
                {roi == null ? 'n/a' : `${roi.toFixed(1)}x`}
              </span>
              <span className="text-[10px] text-text-muted">{usd(totalCost)} true cost</span>
            </div>

            {                 }
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold flex items-center gap-1">
                <Coins size={11} className="text-accent" /> Payouts
              </span>
              <span className="text-3xl font-bold tabular-nums text-accent leading-none">{counts.payouts ?? 0}</span>
              <span className="text-[10px] text-text-muted">{pct(perf.win_rate)} win rate</span>
            </div>

            {                                          }
            <div className="ml-auto flex flex-col items-end gap-1.5">
              <div
                className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-bold ${
                  dTone === 'success' ? 'border-success/30 bg-success/10 text-success'
                  : dTone === 'warn' ? 'border-warn/30 bg-warn/10 text-warn'
                  : 'border-border-subtle bg-bg-elevated text-text-tertiary'
                }`}
              >
                <StatusDot tone={dTone} pulse={daemon.armed && !daemon.running} />
                {dLabel}
                {daemon.running && <span className="text-[10px] font-medium opacity-80">· ticking</span>}
              </div>
              {approvals.length > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-warn/15 text-warn flex items-center gap-1">
                  <AlertTriangle size={10} /> {approvals.length} waiting on you
                </span>
              )}
            </div>
          </div>

          {                                   }
          {moneyTotal > 0 && (
            <div className="mt-3.5 flex flex-col gap-1">
              <div className="h-2 rounded-full bg-bg-elevated overflow-hidden flex">
                <div className="h-full bg-success transition-all" style={{ width: `${landedRatio * 100}%` }} title={`Landed ${usd(landed)}`} />
                <div className="h-full bg-warn/40 transition-all" style={{ width: `${(1 - landedRatio) * 100}%` }} title={`Projected ${usd(pipeline)}`} />
              </div>
              <div className="flex items-center justify-between text-[9px] text-text-muted">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-success inline-block" /> landed cash</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-warn/40 inline-block" /> projected pipeline</span>
              </div>
            </div>
          )}
        </div>

        {                                                                        }
        <Card
          title="Autonomy daemon (E19)"
          icon={<Power size={12} />}
          badge={
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${
                dTone === 'success' ? 'bg-success/15 text-success'
                : dTone === 'warn' ? 'bg-warn/15 text-warn'
                : 'bg-bg-elevated text-text-muted'
              }`}
            >
              <StatusDot tone={dTone} pulse={daemon.armed && !daemon.running} />
              {dLabel}
            </span>
          }
        >
          {!daemon.available ? (
            <p className="text-xs text-text-tertiary">
              Daemon runtime not available in this build. Everything else on this panel still works.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Last tick" value={daemon.last_tick ? new Date(daemon.last_tick).toLocaleTimeString() : 'never'} />
                <Stat label="Interval" value={`${daemon.interval_s ?? (Number(cfgInterval) || 300)}s`} />
                <Stat
                  label="State"
                  value={daemon.running ? 'tick running' : daemon.armed ? 'idle (armed)' : 'off'}
                  accent={daemon.armed ? 'success' : undefined}
                />
              </div>
              {(tokensCap > 0 || usdCap > 0) && (
                <div className="flex flex-col gap-2 rounded-lg bg-bg-base/50 p-2.5">
                  {usdCap > 0 && <FuelBar label="Daily spend" used={usdUsed} cap={usdCap} unit="$" />}
                  {tokensCap > 0 && <FuelBar label="Daily tokens" used={tokensUsed} cap={tokensCap} unit="tok" />}
                </div>
              )}
              <div className="flex items-end gap-2 flex-wrap">
                {!daemon.armed && (
                  <>
                    <label className="flex flex-col gap-0.5 text-[10px] text-text-muted">
                      interval (s)
                      <input
                        value={cfgInterval}
                        onChange={(e) => { cfgTouched.current = true; setCfgInterval(e.target.value); }}
                        className="w-20 px-2 py-1 rounded-md bg-bg-elevated border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                        inputMode="numeric"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[10px] text-text-muted">
                      $/day cap
                      <input
                        value={cfgUsd}
                        onChange={(e) => { cfgTouched.current = true; setCfgUsd(e.target.value); }}
                        className="w-20 px-2 py-1 rounded-md bg-bg-elevated border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                        inputMode="decimal"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[10px] text-text-muted">
                      tokens/day cap
                      <input
                        value={cfgTokens}
                        onChange={(e) => { cfgTouched.current = true; setCfgTokens(e.target.value); }}
                        className="w-24 px-2 py-1 rounded-md bg-bg-elevated border border-border-subtle text-xs text-text-primary outline-none focus:border-accent"
                        inputMode="numeric"
                      />
                    </label>
                  </>
                )}
                <button
                  onClick={() => daemonAction(daemon.armed ? 'disarm' : 'arm')}
                  disabled={busyDaemon}
                  className={`h-8 px-4 rounded-lg text-xs font-bold transition disabled:opacity-50 flex items-center gap-1.5 ${
                    daemon.armed
                      ? 'bg-danger/15 text-danger hover:bg-danger/25'
                      : 'bg-success/15 text-success hover:bg-success/25 ring-1 ring-success/20'
                  }`}
                >
                  <Power size={13} />
                  {daemon.armed ? 'Disarm' : 'Arm daemon'}
                </button>
                {daemon.armed && (
                  <button
                    onClick={() => daemonAction('tick')}
                    disabled={busyDaemon}
                    className="h-8 px-3 rounded-lg text-xs bg-bg-elevated text-text-secondary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-50 flex items-center gap-1"
                  >
                    <Zap size={12} /> Tick now
                  </button>
                )}
                {daemon.armed && (
                  <button
                    onClick={() => daemonAction('auto_execute', !daemon.auto_execute)}
                    disabled={busyDaemon}
                    title="When on, the daemon runs GREEN jobs unattended each tick within the budget cap. Off = plan-only (the safe default)."
                    className={`h-8 px-3 rounded-lg text-xs transition disabled:opacity-50 flex items-center gap-1 ${
                      daemon.auto_execute
                        ? 'bg-warn/15 text-warn ring-1 ring-warn/20 hover:bg-warn/25'
                        : 'bg-bg-elevated text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                    }`}
                  >
                    <Bot size={12} /> Auto-exec {daemon.auto_execute ? 'on' : 'off'}
                  </button>
                )}
                {daemon.armed && (
                  <span className="text-[10px] text-text-muted basis-full">
                    {daemon.auto_execute
                      ? 'Auto-execute ON: GREEN jobs run unattended within the budget cap. YELLOW waits for you.'
                      : 'Plan-only: the heartbeat ranks + plans and escalates YELLOW. No GREEN job runs until you enable Auto-exec.'}
                  </span>
                )}
                {daemon.note && <span className="text-[10px] text-text-muted basis-full">{daemon.note}</span>}
              </div>
            </>
          )}
        </Card>

        {                                                                 }
        <Card title="Pipeline" icon={<Filter size={12} />}>
          <FunnelFlow counts={counts} />
        </Card>

        {                                                                }
        {approvals.length > 0 && (
          <Card
            title="Blocked on you"
            icon={<AlertTriangle size={12} className="text-warn" />}
            badge={<span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-warn/15 text-warn">{approvals.length} waiting</span>}
          >
            <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto scrollbar-thin">
              {approvals.map((a) => (
                <div key={a.id} className="flex items-start gap-2 rounded-lg bg-bg-elevated border border-border-subtle px-2.5 py-2">
                  <span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${a.tier === 'yellow' ? 'bg-warn' : a.tier === 'red' ? 'bg-danger' : 'bg-success'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-text-primary">{a.summary}</div>
                    <div className="text-[10px] text-text-muted">
                      {a.kind}
                      {Number.isFinite(Number(a.value_usd)) && Number(a.value_usd) > 0 ? ` · ${usd(a.value_usd)}` : ''}
                      {' · '}
                      {new Date(a.created).toLocaleTimeString()}
                    </div>
                    {a.preview && (
                      <pre className="mt-1 text-[10px] text-text-tertiary bg-bg-panel rounded p-1.5 max-h-20 overflow-y-auto whitespace-pre-wrap break-words">
                        {a.preview.slice(0, 600)}
                      </pre>
                    )}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => resolveApproval(a.id, true)}
                      disabled={busyApproval === a.id}
                      aria-label="Approve"
                      className="p-1.5 rounded-md bg-success/15 text-success hover:bg-success/25 transition disabled:opacity-50"
                    >
                      <Check size={12} />
                    </button>
                    <button
                      onClick={() => resolveApproval(a.id, false)}
                      disabled={busyApproval === a.id}
                      aria-label="Reject"
                      className="p-1.5 rounded-md bg-danger/15 text-danger hover:bg-danger/25 transition disabled:opacity-50"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {                                                                            }
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card title="Money by channel" icon={<CircleDollarSign size={12} />}>
            {byChannel.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {byChannel.map((c) => {
                  const r = byChannel[0].usd > 0 ? c.usd / byChannel[0].usd : 0;
                  return (
                    <div key={c.channel} className="flex flex-col gap-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-text-secondary truncate">{c.channel}</span>
                        <span className="text-text-primary tabular-nums">{usd(c.usd)}</span>
                      </div>
                      <div className="h-1 rounded-full bg-bg-elevated overflow-hidden">
                        <div className="h-full rounded-full bg-success/70" style={{ width: `${Math.max(4, r * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-text-muted">No landed payouts yet. This fills as cash lands.</p>
            )}
            <p className="text-[9px] text-text-muted leading-snug">Only stage=landed counts as cash.</p>
          </Card>

          <Card title="Cost + ROI (E27)" icon={<Gauge size={12} />}>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="True cost" value={usd(totalCost)} />
              <Stat label="ROI" value={roi == null ? 'n/a' : `${roi.toFixed(1)}x`} accent={roi == null ? undefined : roi >= 1 ? 'success' : 'danger'} />
              <Stat label="Tokens" value={compactNum(cost.total_tokens ?? cost.tokens_total ?? 0)} />
              <Stat label="Lab time" value={`${Math.round(Number(cost.total_lab_seconds ?? cost.lab_seconds_total ?? 0) / 60)}m`} />
            </div>
          </Card>

          <Card title="Performance" icon={<Activity size={12} />}>
            <div className="grid grid-cols-1 gap-2">
              <Stat label="Win rate" value={pct(perf.win_rate)} accent="success" />
              <Stat label="Dud rate" value={pct(perf.dud_rate)} accent={Number(perf.dud_rate) > 0.5 ? 'danger' : undefined} />
              <Stat label="Time to pay" value={perf.time_to_pay_days != null ? `${perf.time_to_pay_days}d` : 'n/a'} />
            </div>
          </Card>
        </div>

        {                                                                           }
        {typeof dash.brief === 'string' && dash.brief && (
          <div className="rounded-xl border border-border-subtle bg-bg-panel">
            <button
              onClick={() => setBriefOpen((v) => !v)}
              className="w-full flex items-center gap-1.5 px-3.5 py-2.5 text-text-secondary hover:text-text-primary transition"
            >
              <Zap size={12} />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Daily brief</span>
              <ChevronRight size={13} className={`ml-auto transition-transform ${briefOpen ? 'rotate-90' : ''}`} />
            </button>
            {briefOpen && (
              <pre className="px-3.5 pb-3.5 text-[11px] text-text-secondary whitespace-pre-wrap break-words font-sans leading-relaxed">{dash.brief}</pre>
            )}
          </div>
        )}

        {typeof dash.honesty_note === 'string' && dash.honesty_note && (
          <p className="text-[9px] text-text-muted leading-snug px-1">{dash.honesty_note}</p>
        )}
      </div>
    </Modal>
  );
}
