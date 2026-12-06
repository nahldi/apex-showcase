import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Gauge,
  GitMerge,
  Pause,
  Play,
  RefreshCw,
  Satellite,
  Send,
  Square,
  Target,
  Users,
  X,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton, cn } from './ui';
import { providerLabel } from '../lib/models';
import { useArtifacts } from '../stores/artifacts';
import type {
  AIProvider,
  AppErrorEntry,
  GlobalAgentRosterEntry,
  ProviderHeadroom,
  WorkflowEvent,
} from '../types';
import {
  LiquidGlassStatus,
  MotionLab,
  ProofPress,
  motionPhaseFromWorkflow,
  proofStateForOutcome,
  type ProofState,
} from './motion';

const POLL_MS = 3000;
const ERRORS_SHOWN = 10;
const FINISHED_SHOWN = 6;

function fmt(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K';
  return String(Math.round(n));
}

function fmtElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
}

function fmtAgo(ts: number): string {
  const distance = Date.now() - ts;
  if (distance < 60_000) return `${Math.max(1, Math.floor(distance / 1000))}s ago`;
  if (distance < 3_600_000) return `${Math.floor(distance / 60_000)}m ago`;
  if (distance < 86_400_000) return `${Math.floor(distance / 3_600_000)}h ago`;
  return `${Math.floor(distance / 86_400_000)}d ago`;
}

function phaseLabel(event: WorkflowEvent | undefined): string {
  if (!event) return 'running';
  switch (event.phase) {
    case 'thinking': return 'thinking';
    case 'tool': return event.tool ? `tool · ${event.tool}` : 'tool call';
    case 'tool_result': return event.tool ? `result · ${event.tool}` : 'tool result';
    case 'browser': return 'browsing';
    case 'text': return 'writing';
    case 'steer': return 'steered';
    case 'tokens': return 'streaming';
    case 'start': return 'starting';
    default: return event.phase;
  }
}

const HEADROOM_STATUS: Record<ProviderHeadroom['status'], { label: string; cls: string }> = {
  ok: { label: 'OK', cls: 'bg-success/15 text-success' },
  limited: { label: 'Limited', cls: 'bg-warn/15 text-warn' },
  exhausted: { label: 'Exhausted', cls: 'bg-danger/15 text-danger' },
};

interface FinishedLane {
  agentId: string;
  parentSessionId?: string;
  title: string;
  model?: string;
  provider?: string;
  text?: string;
  ok?: boolean;
  proof: ProofState;
  ts: number;
  durationMs?: number;
  eventKey: string;
  live: boolean;
}

function SectionTitle({
  icon: Icon,
  label,
  count,
}: {
  icon: typeof Users;
  label: string;
  count?: number;
}) {
  return (
    <div className="mb-2 mt-5 flex items-center gap-1.5 first:mt-0">
      <Icon size={13} className="text-text-tertiary" aria-hidden="true" />
      <span className="text-[13px] font-semibold text-text-primary">{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span className="rounded-full bg-bg-elevated px-1.5 py-px text-[10.5px] tabular-nums text-text-muted shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
          {count}
        </span>
      )}
    </div>
  );
}

export function MissionControlPanel({ onClose }: { onClose: () => void }) {
  const addArtifact = useArtifacts((state) => state.addPanel);
  const [roster, setRoster] = useState<GlobalAgentRosterEntry[] | null>(null);
  const [headroom, setHeadroom] = useState<ProviderHeadroom[] | null>(null);
  const [errors, setErrors] = useState<AppErrorEntry[] | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [finished, setFinished] = useState<FinishedLane[]>([]);
  const [swarmGoal, setSwarmGoal] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [steerDraft, setSteerDraft] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pausedIds, setPausedIds] = useState<Set<string>>(() => new Set());
  const [actionMessage, setActionMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [latestMotionEvent, setLatestMotionEvent] = useState<{
    phase: ReturnType<typeof motionPhaseFromWorkflow>;
    at: number;
    event: string;
    eventKey: string;
    live: boolean;
  } | null>(null);
  const lastEventRef = useRef<Map<string, WorkflowEvent>>(new Map());
  const [, bump] = useState(0);

  const noteEvent = useCallback((event: WorkflowEvent, live = false) => {
    lastEventRef.current.set(event.agentId, event);
    const eventPhase = motionPhaseFromWorkflow(event);
    const eventKey = `${event.agentId}:${event.phase}:${event.ts}`;
    setLatestMotionEvent({
      phase: eventPhase,
      at: event.ts,
      event: phaseLabel(event),
      eventKey,
      live,
    });

    if (event.phase === 'done' || event.phase === 'error') {
      setFinished((previous) => {
        const next = previous.filter((lane) => lane.agentId !== event.agentId);
        next.unshift({
          agentId: event.agentId,
          parentSessionId: event.parentSessionId,
          title: event.title || event.agentType || event.agentId,
          model: event.model,
          provider: event.provider,
          text: event.text,
          ok: event.ok,
          proof: proofStateForOutcome({ phase: eventPhase, ok: event.ok }),
          ts: event.ts,
          durationMs: event.durationMs,
          eventKey,
          live,
        });
        return next.slice(0, FINISHED_SHOWN);
      });
    }
  }, []);

  const refresh = useCallback(() => {
    window.api.agents?.globalRoster()
      .then((result) => setRoster(Array.isArray(result) ? result : []))
      .catch(() => setRoster([]));
    window.api.orchestrator?.headroom()
      .then((result) => setHeadroom(Array.isArray(result) ? result : []))
      .catch(() => setHeadroom([]));

    const activity = window.api.activity;
    if (activity?.listErrors) {
      activity.listErrors({ limit: 50 })
        .then((result) => setErrors(Array.isArray(result) ? result : []))
        .catch(() => setErrors([]));
    } else {
      setErrors([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let offWorkflow: (() => void) | undefined;
    let offRoster: (() => void) | undefined;

    void (async () => {
      try {
        const recent = await window.api.workflow.recent();
        if (!cancelled && Array.isArray(recent)) {
          for (const event of recent) noteEvent(event, false);
          bump((value) => value + 1);
        }
      } catch {
                                                                        
      }
      if (cancelled) return;
      offWorkflow = window.api.workflow.onEvent((event) => {
        noteEvent(event, true);
        bump((value) => value + 1);
      });
      try {
        offRoster = window.api.agents?.onGlobalRoster((result) => {
          if (Array.isArray(result)) setRoster(result);
        });
      } catch {
                                            
      }
    })();

    return () => {
      cancelled = true;
      offWorkflow?.();
      offRoster?.();
    };
  }, [noteEvent]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const running = useMemo(
    () => (roster ?? []).slice().sort((a, b) => a.startedAt - b.startedAt),
    [roster],
  );
  const runningIds = useMemo(() => new Set(running.map((lane) => lane.agentId)), [running]);
  const recentFinished = useMemo(
    () => finished.filter((lane) => !runningIds.has(lane.agentId)),
    [finished, runningIds],
  );
  const selected = running.find((lane) => lane.agentId === selectedAgentId) ?? null;
  const loading = roster == null || headroom == null || errors == null;
  const supportsPause = typeof window.api.workflow.pauseSubagent === 'function'
    && typeof window.api.workflow.resumeSubagent === 'function';

  useEffect(() => {
    if (running.length === 0) {
      setSelectedAgentId(null);
      return;
    }
    if (!selectedAgentId || !running.some((lane) => lane.agentId === selectedAgentId)) {
      setSelectedAgentId(running[0].agentId);
    }
  }, [running, selectedAgentId]);

  async function sendGoal() {
    const goal = swarmGoal.trim();
    if (!goal || running.length === 0) return;
    setBusyAction('goal');
    setActionMessage(null);
    try {
      const results = await Promise.all(
        running.map((lane) => window.api.workflow.steerSubagent(lane.agentId, `Swarm goal: ${goal}`)),
      );
      const failed = results.filter((result) => !result.ok);
      if (failed.length > 0) throw new Error(`${failed.length} lane${failed.length === 1 ? '' : 's'} rejected the goal.`);
      setActionMessage({ tone: 'ok', text: `Goal sent to ${running.length} live lane${running.length === 1 ? '' : 's'}.` });
    } catch (error) {
      setActionMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusyAction(null);
    }
  }

  async function steerSelected() {
    const message = steerDraft.trim();
    if (!selected || !message) return;
    setBusyAction(`steer:${selected.agentId}`);
    setActionMessage(null);
    try {
      const result = await window.api.workflow.steerSubagent(selected.agentId, message);
      if (!result.ok) throw new Error(result.error || 'The lane rejected the steer.');
      setSteerDraft('');
      setActionMessage({ tone: 'ok', text: result.queued ? 'Steer queued for the selected lane.' : 'Steer delivered to the selected lane.' });
    } catch (error) {
      setActionMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusyAction(null);
    }
  }

  async function stopSelected() {
    if (!selected) return;
    setBusyAction(`stop:${selected.agentId}`);
    setActionMessage(null);
    try {
      const result = await window.api.workflow.killSubagent(selected.agentId);
      if (!result.ok) throw new Error(result.error || 'The lane did not stop.');
      setActionMessage({ tone: 'ok', text: 'Stop requested. The lane stays visible until main reports its terminal state.' });
    } catch (error) {
      setActionMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusyAction(null);
    }
  }

  async function togglePauseSelected() {
    if (!selected || !supportsPause) return;
    const paused = pausedIds.has(selected.agentId);
    const action = paused ? window.api.workflow.resumeSubagent : window.api.workflow.pauseSubagent;
    if (!action) return;
    setBusyAction(`pause:${selected.agentId}`);
    setActionMessage(null);
    try {
      const result = await action(selected.agentId);
      if (!result.ok) throw new Error(result.error || `The lane did not ${paused ? 'resume' : 'pause'}.`);
      setPausedIds((previous) => {
        const next = new Set(previous);
        if (paused) next.delete(selected.agentId);
        else next.add(selected.agentId);
        return next;
      });
      setActionMessage({ tone: 'ok', text: paused ? 'Lane resumed.' : 'Lane paused.' });
    } catch (error) {
      setActionMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusyAction(null);
    }
  }

  function mergeToStage(lane: FinishedLane) {
    const markdown = lane.text?.trim() || [
      `# ${lane.title}`,
      '',
      `Worker: ${lane.agentId}`,
      `Status: ${lane.proof === 'success' ? 'verified' : lane.proof === 'error' ? 'error' : 'unverified'}`,
      `Finished: ${new Date(lane.ts).toLocaleString()}`,
      '',
      'No text handoff was included in the terminal workflow event.',
    ].join('\n');

    addArtifact({
      id: `worker:${lane.agentId}`,
      title: `${lane.title} handoff`,
      sessionId: lane.parentSessionId,
      markdown,
      format: 'markdown',
      source: 'worker-merge',
    });
    setActionMessage({ tone: 'ok', text: `${lane.title} merged into Artifact Stage.` });
  }

  return (
    <div className="flex h-full flex-col bg-bg-base" data-testid="mission-control-panel">
      <div className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
        <Satellite size={15} className="text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold leading-tight text-text-primary">Mission Control</div>
          <div className="text-[11px] leading-tight text-text-tertiary">
            {running.length === 0 ? 'Fleet idle' : `${running.length} worker${running.length === 1 ? '' : 's'} live`} · refreshes every {POLL_MS / 1000}s
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={refresh} aria-label="Refresh now" title="Refresh now">
          <RefreshCw size={13} />
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close Mission Control">
          <X size={14} />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading ? (
          <div className="space-y-2" aria-label="Loading mission control">
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-16 w-full rounded-lg" />)}
          </div>
        ) : (
          <>
            <SectionTitle icon={Target} label="Work Swarm" count={running.length} />
            <div className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
              <div className="flex items-start gap-2 p-3">
                <Input
                  value={swarmGoal}
                  onChange={(event) => setSwarmGoal(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void sendGoal();
                  }}
                  placeholder="Set one goal for every live lane"
                  aria-label="Work Swarm goal"
                  size="sm"
                  leftIcon={<Target size={12} />}
                  disabled={running.length === 0}
                  className="flex-1"
                />
                <Button
                  variant="primary"
                  size="sm"
                  loading={busyAction === 'goal'}
                  disabled={!swarmGoal.trim() || running.length === 0 || busyAction != null}
                  onClick={() => void sendGoal()}
                  leftIcon={<Send size={11} />}
                >
                  Send goal
                </Button>
              </div>

              <div className="border-t border-border-subtle">
                {running.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[11.5px] text-text-tertiary">
                    No workers are running. New lanes appear here with live phase and controls.
                  </div>
                ) : (
                  <ul className="divide-y divide-border-subtle" aria-label="Running Work Swarm lanes">
                    {running.map((lane) => {
                      const event = lastEventRef.current.get(lane.agentId);
                      const motionPhase = motionPhaseFromWorkflow(event);
                      const isSelected = selectedAgentId === lane.agentId;
                      const paused = pausedIds.has(lane.agentId);
                      return (
                        <li key={lane.jobId} data-motion-phase={motionPhase}>
                          <button
                            type="button"
                            onClick={() => setSelectedAgentId(lane.agentId)}
                            aria-pressed={isSelected}
                            className={cn(
                              'flex w-full items-center gap-2 px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70',
                              isSelected ? 'bg-accent/10' : 'hover:bg-bg-hover',
                            )}
                          >
                            <LiquidGlassStatus compact phase={motionPhase} eventKey={event?.ts} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12px] font-medium text-text-primary" title={lane.title}>
                                {lane.title || 'Worker'}
                              </span>
                              <span className="mt-0.5 flex items-center gap-2 text-[10.5px] text-text-tertiary">
                                <span className="truncate">{lane.model}</span>
                                <span className="truncate text-text-muted">{paused ? 'paused' : phaseLabel(event)}</span>
                                <span className="ml-auto max-w-[38%] shrink-0 truncate text-text-muted" title={lane.sessionTitle}>
                                  {lane.sessionTitle}
                                </span>
                              </span>
                            </span>
                            <span className="shrink-0 text-[10.5px] tabular-nums text-text-muted">
                              {fmtElapsed(lane.startedAt > 0 ? Date.now() - lane.startedAt : lane.elapsedMs)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {selected && (
                <div className="border-t border-border-subtle bg-bg-elevated/55 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-text-secondary">
                      Control: {selected.title || 'Worker'}
                    </span>
                    {supportsPause && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyAction === `pause:${selected.agentId}`}
                        disabled={busyAction != null}
                        onClick={() => void togglePauseSelected()}
                        leftIcon={pausedIds.has(selected.agentId) ? <Play size={11} /> : <Pause size={11} />}
                      >
                        {pausedIds.has(selected.agentId) ? 'Resume' : 'Pause'}
                      </Button>
                    )}
                    <Button
                      variant="danger"
                      size="sm"
                      loading={busyAction === `stop:${selected.agentId}`}
                      disabled={busyAction != null}
                      onClick={() => void stopSelected()}
                      leftIcon={<Square size={10} />}
                    >
                      Stop
                    </Button>
                  </div>
                  <div className="flex items-start gap-2">
                    <Input
                      value={steerDraft}
                      onChange={(event) => setSteerDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void steerSelected();
                      }}
                      placeholder="Steer the selected lane"
                      aria-label="Steer selected worker"
                      size="sm"
                      disabled={busyAction != null}
                      className="flex-1"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyAction === `steer:${selected.agentId}`}
                      disabled={!steerDraft.trim() || busyAction != null}
                      onClick={() => void steerSelected()}
                    >
                      Steer
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {actionMessage && (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  'mt-2 rounded-lg border px-3 py-2 text-[11px]',
                  actionMessage.tone === 'error'
                    ? 'border-danger/30 bg-danger/10 text-danger'
                    : 'border-success/30 bg-success/10 text-success',
                )}
              >
                {actionMessage.text}
              </div>
            )}

            {recentFinished.length > 0 && (
              <>
                <SectionTitle icon={GitMerge} label="Recent handoffs" count={recentFinished.length} />
                <ul className="overflow-hidden rounded-lg border border-border-subtle" aria-label="Recently finished workers">
                  {recentFinished.map((lane) => (
                    <li key={lane.agentId} className="border-b border-border-subtle last:border-b-0">
                      <ProofPress state={lane.proof} eventKey={lane.eventKey} live={lane.live}>
                        <div className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
                          <span className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            lane.proof === 'success' ? 'bg-success' : lane.proof === 'error' ? 'bg-danger' : 'bg-warn',
                          )} aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate text-text-secondary" title={lane.title}>{lane.title}</span>
                          <span className="shrink-0 tabular-nums text-text-muted">
                            {lane.proof === 'success' ? 'verified' : lane.proof === 'error' ? 'error' : 'unverified'}
                            {lane.durationMs ? ` · ${fmtElapsed(lane.durationMs)}` : ''} · {fmtAgo(lane.ts)}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => mergeToStage(lane)}
                            aria-label={`Merge ${lane.title} into Artifact Stage`}
                            title="Merge into Artifact Stage"
                          >
                            <GitMerge size={12} />
                          </Button>
                        </div>
                      </ProofPress>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {import.meta.env.DEV && (
              <>
                <SectionTitle icon={Satellite} label="Motion Lab" />
                <MotionLab latestEvent={latestMotionEvent} />
              </>
            )}

            <SectionTitle icon={Gauge} label="Provider headroom" />
            {headroom.length === 0 ? (
              <div className="rounded-lg bg-bg-elevated px-3 py-3 text-[11.5px] text-text-tertiary shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
                Headroom unavailable in this main process.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5" aria-label="Provider delegation headroom">
                {headroom.map((row) => {
                  const state = HEADROOM_STATUS[row.status] ?? HEADROOM_STATUS.ok;
                  const percent = row.tokenLimit && row.tokenLimit > 0
                    ? Math.min(100, Math.round((row.tokensUsed / row.tokenLimit) * 100))
                    : null;
                  return (
                    <div key={row.provider} className="rounded-lg bg-bg-elevated px-3 py-2 shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11.5px] font-medium text-text-primary">
                          {providerLabel(row.provider as AIProvider)}
                        </span>
                        <span className={cn('rounded-full px-1.5 py-px text-[9.5px] font-medium', state.cls)}>{state.label}</span>
                      </div>
                      <div className="mt-1 text-[10.5px] tabular-nums text-text-secondary">
                        {fmt(row.tokensUsed)}{row.tokenLimit ? ` / ${fmt(row.tokenLimit)}` : ''} tok
                        {percent != null ? ` · ${percent}%` : ''}
                      </div>
                      <div className="text-[10.5px] tabular-nums text-text-tertiary">
                        {row.workerSlotsFree}/{row.workerSlotsTotal} worker slots free
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {                                                                 
                                                                               
                                                                               
                                                                        }
            <SectionTitle icon={AlertTriangle} label="Recent problems" count={errors.length} />
            {errors.length === 0 ? (
              <div className="rounded-lg bg-bg-elevated px-3 py-3 text-[11.5px] text-text-tertiary shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
                Nothing has gone wrong lately. If a tool or a reply fails, it shows up here.
              </div>
            ) : (
              <div className="rounded-lg bg-bg-elevated px-3 py-2 shadow-[inset_0_0_0_1px_var(--cd-hairline)]">
                <button
                  type="button"
                  onClick={() => setShowErrorDetails((v) => !v)}
                  aria-expanded={showErrorDetails}
                  className={`w-full flex items-center gap-2 text-left text-[11.5px] text-text-secondary hover:text-text-primary transition focus-visible:ring-2 focus-visible:ring-accent/40 outline-none`}
                >
                  <span className="flex-1">
                    {errors.length === 1 ? 'One problem recently.' : `${errors.length} problems recently.`} Everything else is running normally.
                  </span>
                  <span className="shrink-0 text-[10px] text-text-muted">{showErrorDetails ? 'Hide details' : 'Show details'}</span>
                </button>
                {showErrorDetails && (
                  <ul className="mt-2 space-y-1" aria-label="Recent app errors">
                    {errors.slice(0, ERRORS_SHOWN).map((error, index) => (
                      <li key={`${error.ts}-${index}`} className="rounded-lg bg-bg-input px-3 py-1.5">
                        <div className="flex items-center gap-1.5 text-[10.5px]">
                          <Badge variant="danger">{error.kind}</Badge>
                          {error.tool && <span className="truncate font-mono text-text-tertiary">{error.tool}</span>}
                          {error.provider && <span className="truncate text-text-muted">{error.provider}</span>}
                          <span className="ml-auto shrink-0 tabular-nums text-text-muted">{fmtAgo(error.ts)}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-text-secondary" title={error.message}>{error.message}</div>
                      </li>
                    ))}
                    {errors.length > ERRORS_SHOWN && (
                      <li className="px-1 text-[9.5px] tabular-nums text-text-muted">
                        Latest {ERRORS_SHOWN} of {errors.length}. Open Activity for the full log.
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
