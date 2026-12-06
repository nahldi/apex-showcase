import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, MessageSquare, Network, Square, X } from 'lucide-react';
import type { GlobalAgentRosterEntry } from '../types';
import { cn, focusRing } from './ui';
import { Tooltip } from './Tooltip';
import { ContextMenu, type CtxItem } from './ContextMenu';

   
                                                                             
  
                                                                             
                                                                            
                                                                               
                                                                             
                                                                              
                                                                               
  
                                                                             
                                                                               
                                                                             
   

                                                                             
const POLL_MS = 5000;

                                                                              
                                                                             
                                                                               
                                                                              
                                                                         
const FAILED_LINGER_MS = 10 * 60_000;

                                                                        
                                                                           
                                                                     
interface FailedWorker {
  entry: GlobalAgentRosterEntry;
  endedAt: number;
  reason?: string;
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

                                                                               
function providerLabel(provider: string): string {
  switch (provider) {
    case 'claude': return 'Claude';
    case 'openai': return 'GPT';
    case 'xai': return 'Grok';
    case 'moonshot': return 'Kimi';
    default: return provider || '';
  }
}

                                                                           
function modelLabel(model: string): string {
  return model.replace(/^claude-/, '').replace(/^gpt-/, 'gpt-');
}

                                                                              
                                                                            
                                                                              
                                                           
function sameRosterSnapshot(a: GlobalAgentRosterEntry[], b: GlobalAgentRosterEntry[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.jobId !== y.jobId
      || x.agentId !== y.agentId
      || x.parentSessionId !== y.parentSessionId
      || x.sessionTitle !== y.sessionTitle
      || x.title !== y.title
      || x.model !== y.model
      || x.provider !== y.provider
      || x.effort !== y.effort
      || x.startedAt !== y.startedAt
    ) return false;
  }
  return true;
}

type RosterStopPhase = 'pending' | 'accepted';
type RosterStopAction =
  | { type: 'request' | 'accept' | 'reject'; jobId: string }
  | { type: 'prune'; liveJobIds: Set<string> };

function reduceRosterStopPhases(previous: Map<string, RosterStopPhase>, action: RosterStopAction): Map<string, RosterStopPhase> {
  if (action.type === 'prune') {
    if ([...previous.keys()].every((jobId) => action.liveJobIds.has(jobId))) return previous;
    return new Map([...previous].filter(([jobId]) => action.liveJobIds.has(jobId)));
  }
  const current = previous.get(action.jobId);
  if (action.type === 'request') {
    if (current === 'pending' || current === 'accepted') return previous;
    const next = new Map(previous);
    next.set(action.jobId, 'pending');
    return next;
  }
  if (action.type === 'accept') {
    if (current === 'accepted' || current !== 'pending') return previous;
    const next = new Map(previous);
    next.set(action.jobId, 'accepted');
    return next;
  }
  if (!current) return previous;
  const next = new Map(previous);
  next.delete(action.jobId);
  return next;
}

function countActiveRosterAgents(roster: GlobalAgentRosterEntry[], stopPhases: Map<string, RosterStopPhase>): number {
  return roster.reduce((count, agent) => count + (stopPhases.get(agent.jobId) === 'accepted' ? 0 : 1), 0);
}

function nextRosterDialogFocus(dialog: HTMLElement, activeElement: Element | null, backwards: boolean): HTMLElement | null {
  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
  if (focusable.length === 0) return dialog;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!dialog.contains(activeElement)) return backwards ? last : first;
  if (backwards && activeElement === first) return last;
  if (!backwards && activeElement === last) return first;
  return null;
}

export default function GlobalAgentRoster({ vertical = false }: { vertical?: boolean }): React.ReactElement | null {
  const [roster, setRoster] = useState<GlobalAgentRosterEntry[]>([]);
  const [open, setOpen] = useState(false);
                                                                      
  const [, setTick] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rosterDialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

                                                                            
                                                                                
                                                                             
                                                                           
  const [steering, setSteering] = useState<{ jobId: string; agentId: string; mode: 'steer' | 'talk' } | null>(null);
  const [steerText, setSteerText] = useState('');
  const [steerBusy, setSteerBusy] = useState(false);
  const [steerError, setSteerError] = useState<string | null>(null);
  const [stopPhases, setStopPhases] = useState<Map<string, RosterStopPhase>>(() => new Map());
  const stopPhasesRef = useRef<Map<string, RosterStopPhase>>(new Map());
  const [stopErrors, setStopErrors] = useState<Map<string, string>>(() => new Map());
                                                                          
                                                                               
  const [failed, setFailed] = useState<Map<string, FailedWorker>>(() => new Map());
                                                                     
  const rosterRef = useRef<GlobalAgentRosterEntry[]>([]);

  const closeComposer = useCallback(() => {
    setSteering(null);
    setSteerText('');
    setSteerBusy(false);
    setSteerError(null);
  }, []);

  const openComposer = useCallback((a: GlobalAgentRosterEntry, mode: 'steer' | 'talk') => {
    setSteering({ jobId: a.jobId, agentId: a.agentId, mode });
    setSteerText('');
    setSteerError(null);
  }, []);

  const sendSteer = useCallback(async () => {
    const target = steering;
    const message = steerText.trim();
    if (!target || !message || steerBusy) return;
    setSteerBusy(true);
    setSteerError(null);
    try {
                                                                         
      const wf = window.api?.workflow as {
        steerSubagent?: (agentId: string, message: string) => Promise<{ ok: boolean; queued?: boolean; error?: string }>;
      } | undefined;
      if (typeof wf?.steerSubagent !== 'function') throw new Error('steer unavailable in this build');
      const res = await wf.steerSubagent(target.agentId, message);
      if (res?.ok) closeComposer();
      else setSteerError(res?.error || 'worker did not accept the message');
    } catch (err) {
      setSteerError(err instanceof Error ? err.message : String(err));
    } finally {
      setSteerBusy(false);
    }
  }, [steering, steerText, steerBusy, closeComposer]);

  const applyStopPhase = useCallback((action: RosterStopAction) => {
    const next = reduceRosterStopPhases(stopPhasesRef.current, action);
    if (next === stopPhasesRef.current) return false;
    stopPhasesRef.current = next;
    setStopPhases(next);
    return true;
  }, []);

  const stopAgent = useCallback(async (a: GlobalAgentRosterEntry) => {
                                                                            
                                                                  
    if (!applyStopPhase({ type: 'request', jobId: a.jobId })) return;
    setStopErrors((prev) => {
      if (!prev.has(a.jobId)) return prev;
      const next = new Map(prev);
      next.delete(a.jobId);
      return next;
    });
    setSteering((cur) => (cur?.jobId === a.jobId ? null : cur));
    try {
      const result = await window.api?.workflow?.killSubagent(a.agentId);
      if (!result?.ok) throw new Error(result?.error || 'Stop request was not accepted.');
      applyStopPhase({ type: 'accept', jobId: a.jobId });
    } catch (error) {
                                                                        
      applyStopPhase({ type: 'reject', jobId: a.jobId });
      if (rosterRef.current.some((worker) => worker.jobId === a.jobId)) {
        setStopErrors((prev) => {
          const next = new Map(prev);
          next.set(a.jobId, error instanceof Error ? error.message : 'Stop request failed.');
          return next;
        });
      }
    }
  }, [applyStopPhase]);

  const dismissAgent = useCallback((a: GlobalAgentRosterEntry) => {
    try { void window.api?.workflow?.dismissInterrupted(a.jobId).catch(() => {}); } catch {}
                                                                              
    setRoster((prev) => prev.filter((x) => x.jobId !== a.jobId));
    applyStopPhase({ type: 'reject', jobId: a.jobId });
  }, [applyStopPhase]);

                                                                           
                                                                           
  useEffect(() => {
    let alive = true;
    let pushRevision = 0;
    const apply = (r: GlobalAgentRosterEntry[]) => {
      if (!alive) return;
      const next = Array.isArray(r) ? r : [];
      rosterRef.current = next;
      setRoster((previous) => sameRosterSnapshot(previous, next) ? previous : next);
    };
    const applyPush = (r: GlobalAgentRosterEntry[]) => {
      pushRevision += 1;
      apply(r);
    };
    const fetchNow = () => {
      const revisionAtRequest = pushRevision;
      try {
        window.api?.agents?.globalRoster().then((snapshot) => {
                                                                                
                                                                                 
          if (revisionAtRequest === pushRevision) apply(snapshot);
        }).catch(() => {});
      } catch {}
    };
    let unsub: (() => void) | undefined;
    try { unsub = window.api?.agents?.onGlobalRoster(applyPush); } catch {}
    fetchNow();
    const poll = setInterval(fetchNow, POLL_MS);
    return () => { alive = false; clearInterval(poll); try { unsub?.(); } catch {} };
  }, []);

                                                                                
                                                                                
  useEffect(() => {
    const liveJobIds = new Set(roster.map((agent) => agent.jobId));
    applyStopPhase({ type: 'prune', liveJobIds });
    setStopErrors((previous) => {
      if ([...previous.keys()].every((jobId) => liveJobIds.has(jobId))) return previous;
      return new Map([...previous].filter(([jobId]) => liveJobIds.has(jobId)));
    });
  }, [roster, applyStopPhase]);

                                                                            
                                                                          
                                                                          
                                                
  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      unsub = window.api?.workflow?.onSubagentDone?.((info: {
        jobId?: string; agentId?: string; sessionId?: string | null;
        title?: string; status?: string; resultPreview?: string;
      }) => {
        const jobId = typeof info?.jobId === 'string' ? info.jobId : '';
        if (!jobId || info.status !== 'error') return;
        if (stopPhasesRef.current.get(jobId) === 'accepted') {
                                                                                  
                                                                        
                                                  
          return;
        }
        const known = rosterRef.current.find((x) => x.jobId === jobId);
        const entry: GlobalAgentRosterEntry = known ?? {
          jobId,
          agentId: typeof info.agentId === 'string' && info.agentId ? info.agentId : jobId,
          parentSessionId: typeof info.sessionId === 'string' ? info.sessionId : '',
          sessionTitle: '',
          title: typeof info.title === 'string' && info.title ? info.title : 'Sub-agent',
          model: '',
          provider: '',
          effort: '',
          startedAt: Date.now(),
          elapsedMs: 0,
        };
        const reason = typeof info.resultPreview === 'string' ? info.resultPreview.trim() : '';
        setFailed((prev) => {
          const next = new Map(prev);
          next.set(jobId, { entry, endedAt: Date.now(), reason: reason || undefined });
          return next;
        });
      });
    } catch {                                                                 }
    return () => { try { unsub?.(); } catch {} };
  }, [applyStopPhase]);

                                                                            
  useEffect(() => {
    if (failed.size === 0) return;
    const t = setInterval(() => {
      setFailed((prev) => {
        const cutoff = Date.now() - FAILED_LINGER_MS;
        let next: Map<string, FailedWorker> | null = null;
        for (const [jobId, f] of prev) {
          if (f.endedAt < cutoff) {
            if (!next) next = new Map(prev);
            next.delete(jobId);
          }
        }
        return next ?? prev;
      });
    }, 30_000);
    return () => clearInterval(t);
  }, [failed.size]);

  const dismissFailed = useCallback((jobId: string) => {
    setFailed((prev) => {
      if (!prev.has(jobId)) return prev;
      const next = new Map(prev);
      next.delete(jobId);
      return next;
    });
  }, []);

                                                                                
                                                                 
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [open]);

                                                                              
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : triggerRef.current;
    const frame = window.requestAnimationFrame(() => {
      const dialog = rosterDialogRef.current;
      const target = dialog?.querySelector<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ) || dialog;
      target?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      previousFocusRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    };
  }, [open]);

                                                                            
                                                                   
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const dialog = rosterDialogRef.current;
        if (!dialog) return;
        const target = nextRosterDialogFocus(dialog, document.activeElement, e.shiftKey);
        if (!target) return;
        e.preventDefault();
        target.focus();
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (steering) { closeComposer(); return; }
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, steering, closeComposer]);

                                                             
  useEffect(() => {
    if (!open) closeComposer();
  }, [open, closeComposer]);

                                                                             
                                                                           
  const failedShown = useMemo(() => {
    const cutoff = Date.now() - FAILED_LINGER_MS;
    const live = new Set(roster.map((a) => a.jobId));
    return [...failed.values()].filter((f) => f.endedAt >= cutoff && !live.has(f.entry.jobId));
  }, [failed, roster]);
  const failedIds = useMemo(() => new Set(failedShown.map((f) => f.entry.jobId)), [failedShown]);
  const failedReasonById = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of failedShown) if (f.reason) m.set(f.entry.jobId, f.reason);
    return m;
  }, [failedShown]);

                                                                            
                           
  const groups = useMemo(() => {
    const bySession = new Map<string, { title: string; agents: GlobalAgentRosterEntry[] }>();
    for (const a of [...roster, ...failedShown.map((f) => f.entry)]) {
      const key = a.parentSessionId || '(background)';
      let g = bySession.get(key);
      if (!g) { g = { title: a.sessionTitle || key, agents: [] }; bySession.set(key, g); }
      g.agents.push(a);
    }
    return [...bySession.values()].sort(
      (x, y) => Math.min(...x.agents.map((a) => a.startedAt)) - Math.min(...y.agents.map((a) => a.startedAt)),
    );
  }, [roster, failedShown]);

  const activeCount = countActiveRosterAgents(roster, stopPhases);
  const acceptedCount = roster.length - activeCount;
  const displayCount = activeCount || acceptedCount || failedShown.length;
  const count = roster.length;
                                                                              
                                                                      
  if (count === 0 && failedShown.length === 0) return null;

  const now = Date.now();

  return (
    <div ref={rootRef} className="relative pointer-events-auto" data-testid="global-agent-roster">
      <Tooltip
        label={
          activeCount > 0
            ? `${activeCount} agent${activeCount === 1 ? '' : 's'} working across all sessions${acceptedCount > 0 ? ` · ${acceptedCount} stopping` : ''}${failedShown.length > 0 ? ` · ${failedShown.length} failed` : ''}`
            : acceptedCount > 0
              ? `${acceptedCount} agent${acceptedCount === 1 ? '' : 's'} stopping`
              : `${failedShown.length} agent${failedShown.length === 1 ? '' : 's'} failed recently`
        }
        side={vertical ? 'right' : 'bottom'}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={
            activeCount > 0
              ? `Show ${activeCount} sub-agent${activeCount === 1 ? '' : 's'} running across all sessions${acceptedCount > 0 ? ` and ${acceptedCount} stopping` : ''}${failedShown.length > 0 ? ` and ${failedShown.length} failed` : ''}`
              : acceptedCount > 0
                ? `Show ${acceptedCount} stopping sub-agent${acceptedCount === 1 ? '' : 's'}`
                : `Show ${failedShown.length} recently failed sub-agent${failedShown.length === 1 ? '' : 's'}`
          }
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls="global-agent-roster-dialog"
          className={cn(
            'relative h-7 px-2 rounded-md flex items-center gap-1.5 transition shrink-0 select-none',
            activeCount > 0 ? 'text-accent hover:bg-accent/15' : acceptedCount > 0 ? 'text-text-muted hover:bg-bg-hover' : 'text-danger hover:bg-danger/15',
            focusRing,
            open && (activeCount > 0 ? 'bg-accent/15' : acceptedCount > 0 ? 'bg-bg-hover' : 'bg-danger/15'),
          )}
        >
          <Network size={13} aria-hidden="true" />
          <span className="text-[10px] font-semibold tabular-nums">{displayCount}</span>
          {activeCount > 0 ? (
            <span aria-hidden className="absolute -right-0 -top-0 flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping motion-reduce:animate-none rounded-full bg-accent/70" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
            </span>
          ) : (
            <span aria-hidden className={cn(
              'absolute -right-0 -top-0 inline-flex h-1.5 w-1.5 rounded-full',
              acceptedCount > 0 ? 'bg-text-muted' : 'bg-danger',
            )} />
          )}
          {activeCount > 0 && failedShown.length > 0 && (
            <span aria-hidden className="absolute -right-0 -bottom-0 inline-flex h-1.5 w-1.5 rounded-full bg-danger" />
          )}
        </button>
      </Tooltip>

      {open && (
        <div
          id="global-agent-roster-dialog"
          ref={rosterDialogRef}
          role="dialog"
          aria-label="Agents across all sessions"
          aria-modal="true"
          tabIndex={-1}
          className={cn(
            'absolute w-80 max-h-96 overflow-y-auto z-50 bg-bg-overlay border border-border-subtle rounded-md elev-3 py-1.5',
            vertical ? 'left-full top-0 ml-1.5' : 'right-0 top-full mt-1.5',
          )}
        >
          <div className="px-3 pt-1 pb-1.5 text-[11px] font-medium text-text-tertiary">
            {activeCount} {activeCount === 1 ? 'agent' : 'agents'} running · all sessions
            {acceptedCount > 0 && <span> · {acceptedCount} stopping</span>}
            {failedShown.length > 0 && (
              <span className="text-danger/90"> · {failedShown.length} failed</span>
            )}
          </div>
          {groups.map((g) => (
            <div key={g.title + g.agents[0]?.parentSessionId} className="px-1.5 pb-1">
              <div className="px-1.5 pt-1.5 pb-0.5 flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-medium text-text-secondary truncate" title={g.title}>
                  {g.title}
                </span>
                <span className="text-[10px] text-text-muted shrink-0 tabular-nums">{g.agents.length}</span>
              </div>
              {g.agents.map((a) => {
                const name = a.title || 'Sub-agent';
                const stopPhase = stopPhases.get(a.jobId);
                const isStopPending = stopPhase === 'pending';
                const isStopAccepted = stopPhase === 'accepted';
                const isFailed = failedIds.has(a.jobId);
                const failReason = failedReasonById.get(a.jobId);
                const stopError = stopErrors.get(a.jobId);
                                                                                   
                                                                              
                const items: CtxItem[] = isFailed
                  ? [{
                      label: 'Dismiss',
                      ariaLabel: `Dismiss failed sub-agent ${name}`,
                      icon: <X size={13} aria-hidden="true" />,
                      hint: 'clear',
                      destructive: true,
                      onClick: () => dismissFailed(a.jobId),
                    }]
                  : isStopAccepted
                  ? [{
                      label: 'Dismiss',
                      ariaLabel: `Dismiss stopped sub-agent ${name}`,
                      icon: <X size={13} aria-hidden="true" />,
                      hint: 'clear',
                      destructive: true,
                      onClick: () => dismissAgent(a),
                    }]
                  : [
                      {
                        label: 'Steer',
                        ariaLabel: `Steer sub-agent ${name}`,
                        icon: <Compass size={13} aria-hidden="true" />,
                        hint: 'redirect',
                        onClick: () => openComposer(a, 'steer'),
                      },
                      {
                        label: 'Talk',
                        ariaLabel: `Send a message to sub-agent ${name}`,
                        icon: <MessageSquare size={13} aria-hidden="true" />,
                        hint: 'message',
                        onClick: () => openComposer(a, 'talk'),
                      },
                      { label: '', separator: true },
                      {
                        label: 'Stop',
                        ariaLabel: `Stop sub-agent ${name}`,
                        icon: <Square size={13} aria-hidden="true" />,
                        destructive: true,
                        disabled: isStopPending,
                        hint: isStopPending ? 'sending…' : undefined,
                        onClick: () => void stopAgent(a),
                      },
                    ];
                return (
                  <ContextMenu key={a.jobId} items={items} menuLabel={`Actions for sub-agent ${name}`}>
                    {(openMenu) => (
                      <div
                        onContextMenu={openMenu}
                        className="rounded-sm hover:bg-bg-hover min-w-0"
                      >
                        <div className="flex items-center gap-2 px-1.5 py-1 min-w-0">
                          <span
                            aria-hidden
                            className={cn(
                              'w-1.5 h-1.5 rounded-full shrink-0',
                              isFailed ? 'bg-danger/80' : isStopAccepted ? 'bg-text-muted' : 'bg-accent/70',
                            )}
                          />
                          <div className="flex-1 min-w-0">
                            <div
                              className="text-xs text-text-primary truncate"
                              title={isFailed && failReason ? `${a.title} — ${failReason}` : a.title}
                            >
                              {name}
                            </div>
                            <div
                              role={stopError ? 'alert' : undefined}
                              className={cn(
                                'text-[10px] font-mono truncate',
                                stopError || (isFailed && failReason) ? 'text-danger/80' : 'text-text-muted',
                              )}
                              title={stopError || (isFailed && failReason ? failReason : undefined)}
                            >
                              {stopError ? `Stop failed: ${stopError}` : isFailed && failReason ? failReason : (
                                <>
                                  {modelLabel(a.model)}
                                  {a.provider ? ` · ${providerLabel(a.provider)}` : ''}
                                  {a.effort ? ` · ${a.effort}` : ''}
                                </>
                              )}
                            </div>
                          </div>
                          <span
                            role={isStopPending || isStopAccepted ? 'status' : undefined}
                            aria-live={isStopPending || isStopAccepted ? 'polite' : undefined}
                            className={cn(
                              'text-[11px] font-mono tabular-nums shrink-0',
                              isFailed ? 'text-danger/90' : 'text-text-tertiary',
                            )}
                          >
                            {isFailed ? 'failed' : isStopAccepted ? 'stopped' : isStopPending ? 'sending stop…' : formatElapsed(now - a.startedAt)}
                          </span>
                          {isFailed && (
                            <button
                              type="button"
                              onClick={() => dismissFailed(a.jobId)}
                              aria-label={`Dismiss failed sub-agent ${name}`}
                              className={cn(
                                'shrink-0 h-5 w-5 rounded-sm flex items-center justify-center',
                                'text-text-muted hover:text-text-primary hover:bg-bg-hover',
                                focusRing,
                              )}
                            >
                              <X size={11} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {steering?.jobId === a.jobId && (
                          <form
                            className="px-1.5 pb-1.5 pt-0.5"
                            onSubmit={(e) => { e.preventDefault(); void sendSteer(); }}
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                autoFocus
                                type="text"
                                value={steerText}
                                onChange={(e) => { setSteerText(e.target.value); if (steerError) setSteerError(null); }}
                                placeholder={steering.mode === 'talk' ? `Ask ${name}…` : `Steer ${name}…`}
                                aria-label={steering.mode === 'talk'
                                  ? `Message to sub-agent ${name}`
                                  : `Steer instruction for sub-agent ${name}`}
                                disabled={steerBusy}
                                className={cn(
                                  'flex-1 min-w-0 h-6 px-2 rounded-sm bg-bg-inset border border-border-subtle',
                                  'text-xs text-text-primary placeholder:text-text-muted',
                                  'focus:outline-none focus:border-accent',
                                )}
                              />
                              <button
                                type="submit"
                                disabled={!steerText.trim() || steerBusy}
                                aria-label={`Send to sub-agent ${name}`}
                                className={cn(
                                  'h-6 px-2 rounded-sm text-[11px] font-medium text-accent hover:bg-accent/15',
                                  'disabled:opacity-40 disabled:hover:bg-transparent shrink-0',
                                  focusRing,
                                )}
                              >
                                {steerBusy ? 'Sending…' : 'Send'}
                              </button>
                            </div>
                            {steerError && (
                              <div role="alert" className="pt-1 text-[10px] text-danger truncate" title={steerError}>
                                {steerError}
                              </div>
                            )}
                          </form>
                        )}
                      </div>
                    )}
                  </ContextMenu>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
