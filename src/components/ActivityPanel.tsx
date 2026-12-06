import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Activity, X, Terminal, Server, Cpu, Loader2, Pin, Zap, Moon, Play, Globe, Volume2, VolumeX, Info, Square, Eye, ListTree, ChevronDown, Check, AlertTriangle } from 'lucide-react';
import { Button, focusRing } from './ui';
import type { ProcEntry, AgentBrowserTarget, AgentTerminal, UnmanagedWorkerWarning, WorkflowEvent, AgentControlStatus, AppErrorEntry, GlobalAgentRosterEntry, OperatorAssuranceReceipt } from '../types';
import { providerForModel, providerLabel } from '../lib/models';
import { useSessions, sessionsListEqual } from '../stores/sessions';

                                                                              
                                                            
                                                                                
                                                                                 
                                                                          
                                                                             
                                                                              
                                                                                
                                                                              
                                                                                 
                                                                        
                                                                        
                                                           
                                                                               
                                                                                
                                          
  
                                                                          
                                                                          
                                                                          
                                        

function kindMeta(kind: ProcEntry['kind']): { label: string; Icon: typeof Terminal } {
  switch (kind) {
    case 'bg': return { label: 'process', Icon: Cpu };
    case 'shell': return { label: 'shell', Icon: Terminal };
    case 'mcp': return { label: 'mcp', Icon: Server };
    case 'cmd': return { label: 'command', Icon: Play };
    default: return { label: kind, Icon: Cpu };
  }
}

function fmtUptime(ms?: number): string {
  if (!ms || ms < 0) return '';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

                                                                            
                                                                                
const ERRORS_SHOWN = 60;

                                                                            
function fmtErrorAgo(ts: number): string {
  const d = Date.now() - ts;
  if (!Number.isFinite(d) || d < 0) return '';
  const m = Math.floor(d / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

                                                                        
                                                                             
function errorKindTone(kind: string): string {
  switch (kind) {
    case 'tool-error':
    case 'stream-error':
      return 'bg-danger/10 text-danger';
    case 'stuck-breaker':
      return 'bg-warn/10 text-warn';
    default:
      return 'bg-bg-overlay text-text-tertiary';
  }
}

                                                                               
function fmtDuration(ms?: number): string {
  if (!ms || ms < 0) return '';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url.length > 40 ? url.slice(0, 40) + '…' : url;
  }
}

const IDLE_BADGE_MS = 60_000;                                                       
const FINISHED_AGENTS_SHOWN = 5;                                                 

const TARGET_KIND_LABEL: Record<AgentBrowserTarget['kind'], string> = {
  'bg-tab': 'bg tab',
  ghost: 'ghost',
  headless: 'headless',
  visible: 'visible',
};

                                                                  
                                                                           
                                                                         
                                                                        
function StateChip({ state, label }: { state: 'running' | 'alive' | 'done' | 'error' | 'idle' | 'off'; label?: string }) {
  const name = label || (state === 'alive' ? 'running' : state === 'off' ? 'stopped' : state);
  if (state === 'done') return <Check size={12} className="shrink-0 text-success" role="img" aria-label={name} />;
  const cls =
    state === 'running' ? 'bg-accent animate-pulse-soft motion-reduce:animate-none'
      : state === 'alive' ? 'bg-success animate-pulse-soft motion-reduce:animate-none'
        : state === 'error' ? 'bg-danger'
          : state === 'idle' ? 'bg-warn'
            : 'bg-text-muted';
  return <span className={`h-2 w-2 rounded-full shrink-0 ${cls}`} role="img" aria-label={name} />;
}

                                                                               
                              
function Tag({ children, title, tone }: { children: ReactNode; title?: string; tone?: 'accent' | 'success' }) {
  const toneCls = tone === 'accent'
    ? 'bg-accent/15 text-accent font-medium normal-case tracking-normal'
    : tone === 'success'
      ? 'bg-success/12 text-success font-medium normal-case tracking-normal'
      : 'bg-bg-input text-text-muted uppercase tracking-wide';
  return (
    <span className={`shrink-0 rounded px-1.5 py-px text-[9px] ${toneCls}`} title={title}>
      {children}
    </span>
  );
}

                                                                             
                                                                              
interface AgentSummary {
  agentId: string;
                                                                           
                                                                               
  parentSessionId?: string;
  title: string;
  model?: string;
  provider?: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  startedTs: number;
  lastTs: number;
}

                                                                            
                                                                                
                                                                               
                                                                           
                                                                  
const UNMANAGED_AGENT_PREFIX = 'codex-unmanaged-';
function isUnmanagedWorkflowEvent(ev: WorkflowEvent): boolean {
  return typeof ev?.agentId === 'string' && ev.agentId.startsWith(UNMANAGED_AGENT_PREFIX);
}

                                                                                
                                                                           
function warningFromWorkflowEvent(ev: WorkflowEvent): UnmanagedWorkerWarning {
  return {
    id: ev.agentId,                                                                           
    ts: ev.ts || Date.now(),
    kind: 'worker',
    provider: (ev as { provider?: string }).provider,
    label: ev.title || 'Unmanaged provider worker',
    ...(ev.text ? { detail: ev.text } : {}),
  };
}

function foldAgentEvent(prev: Map<string, AgentSummary>, ev: WorkflowEvent): Map<string, AgentSummary> {
  if (!ev || !ev.agentId) return prev;
  if (isUnmanagedWorkflowEvent(ev)) return prev;                               
  const next = new Map(prev);
  const cur = next.get(ev.agentId) || {
    agentId: ev.agentId,
    parentSessionId: ev.parentSessionId,
    title: ev.title || ev.agentType || 'sub-agent',
    model: ev.model,
    provider: (ev as any).provider,
    status: 'running' as const,
    startedTs: ev.ts || Date.now(),
    lastTs: ev.ts || Date.now(),
  };
  const agent: AgentSummary = { ...cur };
  if (ev.title) agent.title = ev.title;
  if (ev.parentSessionId) agent.parentSessionId = ev.parentSessionId;
  if (ev.model) agent.model = ev.model;
  if ((ev as any).provider) agent.provider = (ev as any).provider;
  agent.lastTs = Math.max(agent.lastTs, ev.ts || Date.now());
  if (ev.phase === 'done') agent.status = 'error' === agent.status ? 'error' : 'done';
  else if (ev.phase === 'error') agent.status = 'error';
  next.set(ev.agentId, agent);
  return next;
}

                                                                                
                                                                           
                                                                                
                                                                                
function reconcileActivityAgentsWithRoster(previous: Map<string, AgentSummary>, roster: GlobalAgentRosterEntry[], now = Date.now()): Map<string, AgentSummary> {
  const liveIds = new Set<string>();
  for (const entry of roster) {
    if (entry.agentId) liveIds.add(entry.agentId);
    if (entry.jobId) liveIds.add(entry.jobId);
  }

  let next: Map<string, AgentSummary> | null = null;
  for (const entry of roster) {
    const id = entry.agentId || entry.jobId;
    if (!id || previous.has(id)) continue;
    if (!next) next = new Map(previous);
    next.set(id, {
      agentId: id,
      parentSessionId: entry.parentSessionId || undefined,
      title: entry.title || 'Sub-agent',
      model: entry.model || undefined,
      provider: entry.provider || undefined,
      status: 'running',
      startedTs: entry.startedAt || now,
      lastTs: entry.startedAt || now,
    });
  }

  const current = next ?? previous;
  for (const [agentId, agent] of current) {
    if (agent.status !== 'running' || liveIds.has(agentId)) continue;
    if (!next) next = new Map(previous);
    next.set(agentId, { ...agent, status: 'stopped', lastTs: now });
  }
  return next ?? previous;
}

function applyActivityRosterSnapshot(previous: Map<string, AgentSummary>, rosterSnapshot: GlobalAgentRosterEntry[] | null, now = Date.now()): Map<string, AgentSummary> {
  return rosterSnapshot === null
    ? previous
    : reconcileActivityAgentsWithRoster(previous, rosterSnapshot, now);
}

function nextActivityDialogFocus(dialog: HTMLElement, activeElement: Element | null, backwards: boolean): HTMLElement | null {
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

export interface FrameEventBatcher<T> {
  enqueue: (event: T) => void;
  dispose: () => void;
}

type FrameScheduler = (callback: () => void) => number;
type FrameCanceler = (handle: number) => void;

                                                                            
                                                                           
                                                                        
export function createFrameEventBatcher<T>(
  commit: (events: readonly T[]) => void,
  schedule: FrameScheduler = (callback) => window.requestAnimationFrame(callback),
  cancel: FrameCanceler = (handle) => window.cancelAnimationFrame(handle),
): FrameEventBatcher<T> {
  let pending: T[] = [];
  let scheduled: number | null = null;
  let disposed = false;

  const flush = () => {
    scheduled = null;
    if (disposed || pending.length === 0) return;
    const events = pending;
    pending = [];
    commit(events);
  };

  return {
    enqueue(event) {
      if (disposed) return;
      pending.push(event);
      if (scheduled === null) scheduled = schedule(flush);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pending = [];
      if (scheduled !== null) {
        cancel(scheduled);
        scheduled = null;
      }
    },
  };
}

export function ActivityPanel() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ProcEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [killing, setKilling] = useState<string | null>(null);
  const [clearingFinished, setClearingFinished] = useState(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [cfg, setCfg] = useState<{ autoKillIdle: boolean; autoKillIdleMs: number }>({ autoKillIdle: false, autoKillIdleMs: 0 });
  const [savingCfg, setSavingCfg] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activityDialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

                                                                             
                                                                             
                                                                  
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const sessionTitleFor = useCallback(
    (pid?: string): string => {
      if (!pid) return 'Other';
      const found = sessions.find((x) => x.id === pid);
      const t = found?.title?.trim();
      return t || `Session ${pid.slice(-4)}`;
    },
    [sessions],
  );

                                                                           
                                                                        
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const toggleSection = useCallback((key: string) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);

                                                                                                                                                               
  const [agents, setAgents] = useState<Map<string, AgentSummary>>(new Map());
  const latestAgentRosterRef = useRef<GlobalAgentRosterEntry[] | null>(null);
  const [stoppingAgent, setStoppingAgent] = useState<string | null>(null);
  const stoppingAgentsRef = useRef<Set<string>>(new Set());
  const [agentStopError, setAgentStopError] = useState<{ agentId: string; message: string } | null>(null);

                                                                                                                   
  const [targets, setTargets] = useState<AgentBrowserTarget[]>([]);
                                                                               
                                                                
  const [targetsAvailable, setTargetsAvailable] = useState<boolean | null>(null);
  const [targetBusy, setTargetBusy] = useState<string | null>(null);

                                                                             
                                                                       
  const [terminals, setTerminals] = useState<AgentTerminal[]>([]);
  const [terminalBusy, setTerminalBusy] = useState<string | null>(null);
                                                                                
                                                                           
                                                                              
                                          
  const [confirmStopId, setConfirmStopId] = useState<string | null>(null);
  const confirmStopTimer = useRef<number | null>(null);
  const armStopConfirm = useCallback((id: string) => {
    setConfirmStopId(id);
    if (confirmStopTimer.current) window.clearTimeout(confirmStopTimer.current);
    confirmStopTimer.current = window.setTimeout(() => setConfirmStopId(null), 4000);
  }, []);
  useEffect(() => () => { if (confirmStopTimer.current) window.clearTimeout(confirmStopTimer.current); }, []);

                                                                                                                                                           
  const [warnings, setWarnings] = useState<UnmanagedWorkerWarning[]>([]);

                                                                             
                                                                         
                                                           
  const [errors, setErrors] = useState<AppErrorEntry[]>([]);
  const [errorScope, setErrorScope] = useState<'all' | 'session'>('all');
  const [clearError, setClearError] = useState('');
  const [clearingErrors, setClearingErrors] = useState(false);
  const activeSessionId = useSessions((s) => s.activeId);
  const [operatorAssurance, setOperatorAssurance] = useState<OperatorAssuranceReceipt | null>(null);
  const refreshOperatorAssurance = useCallback(async () => {
    const get = window.api.operatorAssurance?.get;
    if (!get) { setOperatorAssurance(null); return; }
    try {
      const receipt = await get(activeSessionId || undefined);
      setOperatorAssurance(receipt?.assuranceSchema === 'operator_assurance_v1' ? receipt : null);
    } catch {
      setOperatorAssurance(null);
    }
  }, [activeSessionId]);
  const refreshErrors = useCallback(async () => {
    const api = window.api.activity;
    if (!api?.listErrors) return;                                                 
    try {
      const list = await api.listErrors(
        errorScope === 'session' && activeSessionId ? { sessionId: activeSessionId } : undefined,
      );
      if (Array.isArray(list)) setErrors(list);
    } catch {
                                                              
    }
  }, [errorScope, activeSessionId]);

                                                                          
                                                                              
  const clearErrorLog = useCallback(async () => {
    const clear = window.api.activity?.clearErrors;
    if (!clear || clearingErrors) return;
    setClearingErrors(true);
    setClearError('');
    try {
      await clear();
      await refreshErrors();
    } catch (cause) {
      setClearError(`Error log was not cleared: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setClearingErrors(false);
    }
  }, [clearingErrors, refreshErrors]);

                                                                            
                                                                            
                                                                        
                                                                      
  const [agentCtl, setAgentCtl] = useState<AgentControlStatus | null>(null);
  const [savingAgentCtl, setSavingAgentCtl] = useState(false);

  const refreshAgentCtl = useCallback(async () => {
    const api = window.api.agentControl;
    if (!api) { setAgentCtl(null); return; }
    try {
      const s = await api.status();
      if (s && typeof s.enabled === 'boolean') setAgentCtl(s);
    } catch {
                                                              
    }
  }, []);

  const toggleAgentCtl = useCallback(async () => {
    const api = window.api.agentControl;
    if (!api || !agentCtl) return;
    setSavingAgentCtl(true);
    try {
      const s = await api.setEnabled(!agentCtl.enabled);
      if (s && typeof s.enabled === 'boolean') setAgentCtl(s);
      else await refreshAgentCtl();
    } catch {
      await refreshAgentCtl();
    } finally {
      setSavingAgentCtl(false);
    }
  }, [agentCtl, refreshAgentCtl]);

  const refresh = useCallback(async () => {
    try {
      const list = await window.api.procs.list();
      setRows(Array.isArray(list) ? list : []);
    } catch {
      setRows([]);
    }
  }, []);

  const refreshTargets = useCallback(async () => {
    const api = window.api.activity;
    if (!api) { setTargetsAvailable(false); return; }
    try {
      const list = await api.browserTargets();
      setTargets(Array.isArray(list) ? list : []);
      setTargetsAvailable(true);
    } catch {
                                                                            
      setTargets([]);
      setTargetsAvailable(false);
    }
  }, []);

  const clearFinished = useCallback(async () => {
    setClearingFinished(true);
    try {
      await window.api.procs.clearExited();
    } catch {
                                                                             
    } finally {
      setClearingFinished(false);
      refresh();
    }
  }, [refresh]);

  const refreshTerminals = useCallback(async () => {
    try {
      const list = await window.api.terminal.list();
      setTerminals(Array.isArray(list) ? list : []);
    } catch {
      setTerminals([]);
    }
  }, []);

  const refreshAgents = useCallback(async () => {
    try {
      const recent = await window.api.workflow.recent();
      if (!Array.isArray(recent)) return;
                                                                             
                                                                            
                                                                                
                                                                         
                                                                                 
                                                                              
                                                        
      let rosterSnapshot: GlobalAgentRosterEntry[] | null = null;
      try {
        const snapshot = await window.api.agents?.globalRoster();
        if (Array.isArray(snapshot)) {
          rosterSnapshot = snapshot;
          latestAgentRosterRef.current = snapshot;
        }
      } catch {                                                            }
      setAgents(() => {
        let map = new Map<string, AgentSummary>();
        for (const ev of recent) map = foldAgentEvent(map, ev);
        return applyActivityRosterSnapshot(map, rosterSnapshot);
      });
                                                                               
                                                                             
                                                           
      if (!window.api.activity) {
        const unmanaged = recent.filter(isUnmanagedWorkflowEvent);
        if (unmanaged.length) {
          setWarnings((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            const add = unmanaged.filter((ev) => !seen.has(ev.agentId)).map(warningFromWorkflowEvent);
            return add.length ? [...prev, ...add].slice(-20) : prev;
          });
        }
      }
    } catch {
                                                                       
    }
  }, []);

  const refreshWarnings = useCallback(async () => {
    const api = window.api.activity;
    if (!api) return;
    try {
      const list = await api.unmanagedWarnings();
      if (Array.isArray(list)) setWarnings(list.slice(-20));
    } catch {
                                                    
    }
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const c = await window.api.procs.getConfig();
      if (c) setCfg({ autoKillIdle: !!c.autoKillIdle, autoKillIdleMs: c.autoKillIdleMs || 0 });
    } catch {
                       
    }
  }, []);

  const toggleAutoKill = useCallback(async () => {
    setSavingCfg(true);
    try {
      const res = await window.api.procs.setConfig({ autoKillIdle: !cfg.autoKillIdle });
      if (res && res.ok) setCfg({ autoKillIdle: !!res.autoKillIdle, autoKillIdleMs: res.autoKillIdleMs || 0 });
      else await loadConfig();
    } catch {
      await loadConfig();
    } finally {
      setSavingCfg(false);
    }
  }, [cfg.autoKillIdle, loadConfig]);

  const togglePin = useCallback(async (id: string, next: boolean) => {
    setPinningId(id);
    try {
      await window.api.procs.pin(id, next);
    } catch {
                                          
    } finally {
      setPinningId(null);
      refresh();
    }
  }, [refresh]);

                            
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === 'activity') setOpen(true);
    };
    window.addEventListener('cab:open-modal', onOpen as EventListener);
    return () => window.removeEventListener('cab:open-modal', onOpen as EventListener);
  }, []);

                                                                             
                                                                              
                                                                              
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const frame = window.requestAnimationFrame(() => {
      const dialog = activityDialogRef.current;
      const target = dialog?.querySelector<HTMLElement>('[data-activity-autofocus]')
        || dialog;
      target?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      previousFocusRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    };
  }, [open]);

  const handleActivityDialogKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setOpen(false); return; }
    if (e.key !== 'Tab') return;
    const dialog = activityDialogRef.current;
    if (!dialog) return;
    const target = nextActivityDialogFocus(dialog, document.activeElement, e.shiftKey);
    if (!target) return;
    e.preventDefault();
    target.focus();
  }, []);

                                                                              
                                                        
  useEffect(() => {
    if (!open) {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      return;
    }
    setLoading(true);
    Promise.all([refresh(), loadConfig(), refreshTargets(), refreshTerminals(), refreshAgents(), refreshWarnings(), refreshAgentCtl(), refreshErrors(), refreshOperatorAssurance()]).finally(() => setLoading(false));
    timerRef.current = setInterval(() => { refresh(); refreshTargets(); refreshTerminals(); refreshErrors(); refreshOperatorAssurance(); }, 3000);
    const workflowEvents = createFrameEventBatcher<WorkflowEvent>((events) => {
      setAgents((prev) => {
        let next = prev;
        for (const event of events) next = foldAgentEvent(next, event);
        return applyActivityRosterSnapshot(next, latestAgentRosterRef.current);
      });
    });
    const unsubs: Array<() => void> = [];
    try {
      const u = window.api.procs.onChanged(() => { refresh(); });
      if (u) unsubs.push(u);
    } catch {                                                          }
    try {
      const u = window.api.activity?.onBrowserTargets((list) => {
        setTargets(Array.isArray(list) ? list : []);
        setTargetsAvailable(true);
      });
      if (u) unsubs.push(u);
    } catch {                     }
    try {
      const u = window.api.activity?.onUnmanagedWarning((w) => {
        if (!w || !w.id) return;
        setWarnings((prev) => {
          const i = prev.findIndex((x) => x.id === w.id);
          if (i >= 0) { const next = prev.slice(); next[i] = w; return next; }                                  
          return [...prev.slice(-19), w];
        });
      });
      if (u) unsubs.push(u);
    } catch {                     }
    try {
      const u = window.api.agentControl?.onStatus((s) => {
        if (s && typeof s.enabled === 'boolean') setAgentCtl(s);
      });
      if (u) unsubs.push(u);
    } catch {                                          }
    try {
      const u = window.api.workflow.onEvent((ev) => {
        if (isUnmanagedWorkflowEvent(ev)) {
                                                                                
                                                                                 
          if (!window.api.activity) {
            setWarnings((prev) => (prev.some((x) => x.id === ev.agentId) ? prev : [...prev.slice(-19), warningFromWorkflowEvent(ev)]));
          }
          return;
        }
        workflowEvents.enqueue(ev);
      });
      if (u) unsubs.push(u);
    } catch {                                   }
    try {
      const u = window.api.agents?.onGlobalRoster((snapshot) => {
        if (!Array.isArray(snapshot)) return;
        latestAgentRosterRef.current = snapshot;
        setAgents((previous) => reconcileActivityAgentsWithRoster(previous, snapshot));
      });
      if (u) unsubs.push(u);
    } catch {                                                                      }
    return () => {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      workflowEvents.dispose();
      for (const u of unsubs) { try { u(); } catch {            } }
    };
  }, [open, refresh, loadConfig, refreshTargets, refreshTerminals, refreshAgents, refreshWarnings, refreshAgentCtl, refreshErrors, refreshOperatorAssurance]);

  const kill = useCallback(async (id: string) => {
    setKilling(id);
    try {
      await window.api.procs.kill(id);
    } catch {
                                          
    } finally {
      setKilling(null);
      refresh();
    }
  }, [refresh]);

  const stopAgent = useCallback(async (agentId: string) => {
                                                                                
                                               
    if (stoppingAgentsRef.current.has(agentId)) return;
    stoppingAgentsRef.current.add(agentId);
    setStoppingAgent(agentId);
    setAgentStopError(null);
    try {
      const result = await window.api.workflow.killSubagent(agentId);
      if (!result?.ok) throw new Error(result?.error || 'Stop request was not accepted.');
                                                                                  
                                                                                    
                                                          
      setAgents((previous) => {
        const current = previous.get(agentId);
        if (!current || current.status !== 'running') return previous;
        const next = new Map(previous);
        next.set(agentId, { ...current, status: 'stopped', lastTs: Date.now() });
        return next;
      });
    } catch (error) {
      setAgentStopError({
        agentId,
        message: error instanceof Error ? error.message : 'Stop request failed.',
      });
    } finally {
      stoppingAgentsRef.current.delete(agentId);
      setStoppingAgent((current) => current === agentId ? null : current);
    }
  }, []);

  const openWorkflow = useCallback((agentId?: string) => {
                                                                            
                                                           
    window.dispatchEvent(new CustomEvent('cab:open-workflow', { detail: agentId ? { agentId } : undefined }));
    setOpen(false);
  }, []);

  const focusTarget = useCallback(async (targetId: string) => {
    const api = window.api.activity;
    if (!api) return;
    setTargetBusy(targetId);
    try {
      const res = await api.focusBrowserTarget(targetId);
      if (res?.ok) setOpen(false);                                                      
    } catch {                  } finally {
      setTargetBusy(null);
      refreshTargets();
    }
  }, [refreshTargets]);

  const muteTarget = useCallback(async (targetId: string, muted: boolean) => {
    const api = window.api.activity;
    if (!api) return;
    setTargetBusy(targetId);
                                                                          
    setTargets((prev) => prev.map((t) => (t.targetId === targetId ? { ...t, muted } : t)));
    try {
      await api.muteBrowserTarget(targetId, muted);
    } catch {                  } finally {
      setTargetBusy(null);
      refreshTargets();
    }
  }, [refreshTargets]);

  const closeTarget = useCallback(async (targetId: string) => {
    const api = window.api.activity;
    if (!api) return;
    setTargetBusy(targetId);
    try {
      await api.closeBrowserTarget(targetId);
    } catch {                  } finally {
      setTargetBusy(null);
      refreshTargets();
    }
  }, [refreshTargets]);

  const showTerminal = useCallback(async (id: string) => {
    setTerminalBusy(`show:${id}`);
    try {
      const result = await window.api.terminal.show(id);
      if (result?.ok) setOpen(false);
    } catch {                                           } finally {
      setTerminalBusy(null);
      refreshTerminals();
    }
  }, [refreshTerminals]);

  const interruptTerminal = useCallback(async (id: string) => {
    setTerminalBusy(`interrupt:${id}`);
    try {
      await window.api.terminal.interrupt(id);
    } catch {                                           } finally {
      setTerminalBusy(null);
      refreshTerminals();
    }
  }, [refreshTerminals]);

  const pinTerminal = useCallback(async (terminal: AgentTerminal) => {
    setTerminalBusy(`pin:${terminal.id}`);
    setTerminals((current) => current.map((item) => (
      item.id === terminal.id ? { ...item, pinned: !terminal.pinned } : item
    )));
    try {
      await window.api.terminal.pin(terminal.id, !terminal.pinned);
    } catch {                                             } finally {
      setTerminalBusy(null);
      refreshTerminals();
    }
  }, [refreshTerminals]);

  const closeTerminal = useCallback(async (terminal: AgentTerminal) => {
    setConfirmStopId(null);
    if (confirmStopTimer.current) window.clearTimeout(confirmStopTimer.current);
    setTerminalBusy(`close:${terminal.id}`);
    try {
      await window.api.terminal.close(terminal.id);
    } catch {                                           } finally {
      setTerminalBusy(null);
      refreshTerminals();
    }
  }, [refreshTerminals]);

  const agentRows = useMemo(() => {
    const all = [...agents.values()];
    const running = all.filter((a) => a.status === 'running').sort((a, b) => b.startedTs - a.startedTs);
    const finished = all.filter((a) => a.status !== 'running').sort((a, b) => b.lastTs - a.lastTs).slice(0, FINISHED_AGENTS_SHOWN);
    return { running, finished };
  }, [agents]);

  if (!open) return null;

  const runningProcs = rows.filter((r) => r.status !== 'exited');
  const finishedProcs = rows.filter((r) => r.status === 'exited');
  const audibleCount = targets.reduce((n, t) => (t.audible && !t.muted ? n + 1 : n), 0);
  const activityCount = runningProcs.length + agentRows.running.length + targets.length + terminals.filter((terminal) => terminal.status === 'running').length;
  const empty = rows.length === 0 && terminals.length === 0 && targets.length === 0 && agentRows.running.length === 0 && agentRows.finished.length === 0 && warnings.length === 0;

                                                                           
                                                                
  const sectionHeader = (key: string, label: string, count: number, right?: React.ReactNode) => {
    const isCollapsed = collapsedSections.has(key);
    const header = (
      <button
        type="button"
        onClick={() => toggleSection(key)}
        aria-expanded={!isCollapsed}
        className={`w-full shrink-0 mt-2 px-3 py-1.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-text-muted hover:text-text-secondary transition-colors ${focusRing}`}
      >
        <ChevronDown size={11} aria-hidden className={`shrink-0 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
        <span>{label}</span>
        {count > 0 && (
          <span className="rounded bg-bg-overlay px-1.5 py-px font-mono text-[9.5px] tabular-nums normal-case tracking-normal text-text-tertiary">{count}</span>
        )}
        <span className="ml-1.5 flex-1 border-t border-border-subtle" aria-hidden />
      </button>
    );
                                                                         
                                                                             
                                                                            
    if (!right) return header;
    return (
      <div className="relative shrink-0">
        {header}
        <span className="absolute right-3 top-2 bottom-0 flex items-center bg-bg-elevated pl-1.5">{right}</span>
      </div>
    );
  };

                                                                            
                                                                 
  const rowCls = 'rounded-xl px-2 py-2 flex items-start gap-2.5 hover:bg-bg-hover transition-colors';
  const gutterCls = 'w-4 shrink-0 flex justify-center pt-[5px]';
  const titleCls = 'text-[12px] font-medium text-text-primary truncate';
  const metaCls = 'mt-0.5 flex items-center gap-x-2 min-w-0 text-[10.5px] text-text-muted';
  const actionsCls = 'shrink-0 flex items-center gap-0.5';
  const iconBtnCls = `h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-40 ${focusRing}`;
  const dangerBtnCls = `h-6 w-6 rounded-md flex items-center justify-center text-danger hover:bg-danger/12 transition-colors disabled:opacity-40 ${focusRing}`;

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      {              }
      <div
        className="absolute inset-0 bg-black/30 backdrop-blur-[1px]"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      {                                                                          }
      <div
        ref={(el) => {
          activityDialogRef.current = el;
                                                                                  
          if (el && document.activeElement === document.body) el.focus();
        }}
        role="dialog"
        aria-label="Activity panel"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={handleActivityDialogKeyDown}
        className="relative h-full w-[360px] max-w-[86vw] flex flex-col bg-bg-elevated shadow-e4"
      >
        <div className="h-10 shrink-0 flex items-center justify-between pl-3 pr-1.5 border-b border-border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <Activity size={13} className="text-text-secondary shrink-0" />
            <span className="text-[13px] text-text-secondary font-semibold">Activity</span>
            {activityCount > 0 && (
              <span className="inline-flex items-center rounded-md bg-bg-overlay px-1.5 py-0.5 font-mono text-[10.5px] text-text-tertiary tabular-nums">
                {activityCount}
              </span>
            )}
            {audibleCount > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-warn"
                style={{ background: 'var(--cd-idlesoft)', boxShadow: 'inset 0 0 0 1px var(--cd-idlering)' }}
                title={`${audibleCount} agent page${audibleCount === 1 ? ' is' : 's are'} playing audio`}
              >
                <Volume2 size={10} className="animate-pulse-soft" /> audio
              </span>
            )}
            {loading && <Loader2 size={11} className="text-text-tertiary animate-spin" />}
          </div>
          <button
            type="button"
            data-activity-autofocus
            onClick={() => setOpen(false)}
            className={`h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors ${focusRing}`}
            aria-label="Close activity panel"
          >
            <X size={13} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pb-2">
          {                                                                      
                                                                             
                                                                        
                                                                                                 }
          {agentCtl && (
            <div className="px-2 pt-1.5 pb-0.5">
              <div className="rounded-xl bg-bg-overlay/60 px-2.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <Eye size={12} className={`shrink-0 ${agentCtl.enabled ? 'text-accent' : 'text-text-tertiary'}`} aria-hidden />
                    <div className="text-[11.5px] font-semibold text-text-primary leading-tight">Agent control</div>
                  </div>
                  <button
                    role="switch"
                    aria-checked={agentCtl.enabled}
                    aria-label="Let the agent see and control this app"
                    disabled={savingAgentCtl}
                    onClick={toggleAgentCtl}
                    className={`relative shrink-0 h-6 w-10 rounded-full transition-colors disabled:opacity-50 ${agentCtl.enabled ? '' : 'bg-bg-overlay'} ${focusRing}`}
                    style={agentCtl.enabled ? { background: 'var(--cd-acgrad)', boxShadow: 'var(--cd-acsh)' } : { boxShadow: 'var(--cd-wellin)' }}
                    title={agentCtl.enabled ? 'Turn off agent control' : 'Let the agent see and drive this app'}
                  >
                    <span className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-text-primary shadow transition-all ${agentCtl.enabled ? 'left-[19px]' : 'left-[3px]'}`} />
                  </button>
                </div>
                <div className="mt-1 text-[10px] text-text-muted leading-snug">
                  Lets the agent see and drive this app on-demand. A banner shows whenever it is viewing or controlling, and you can stop it anytime.
                </div>
                {agentCtl.enabled && (
                  <div className={`mt-1.5 flex items-center gap-1.5 text-[10px] ${agentCtl.controlling ? 'text-danger' : 'text-text-secondary'}`}>
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${agentCtl.controlling ? 'bg-danger animate-pulse-soft' : 'bg-success'}`}
                      role="img"
                      aria-label={agentCtl.controlling ? 'controlling' : 'listening'}
                    />
                    <span className="truncate">
                      {agentCtl.controlling
                        ? `Controlling now - ${agentCtl.lastAction || 'active'}`
                        : `On - listening on 127.0.0.1:${agentCtl.port ?? '?'}`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {operatorAssurance && (
            <>
              {sectionHeader('assurance', 'Return receipt', operatorAssurance.evidenceIds.length)}
              {!collapsedSections.has('assurance') && (
                <div className="px-2 space-y-0.5">
                  <div className="rounded-xl bg-bg-overlay/60 px-2 py-2 flex items-start gap-2.5">
                    <span className={gutterCls}>
                      {operatorAssurance.degraded
                        ? <AlertTriangle size={12} className="shrink-0 text-warn" aria-hidden />
                        : <Check size={12} className="shrink-0 text-success" aria-hidden />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={titleCls} title={operatorAssurance.goal || undefined}>
                        {operatorAssurance.goal || 'No verified goal recorded'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-secondary leading-snug">
                        {operatorAssurance.lastVerifiedCompletedAction
                          || 'No verified completed action is available yet.'}
                      </div>
                      <div className={metaCls}>
                        <span className="shrink-0">{operatorAssurance.evidenceIds.length} evidence receipt{operatorAssurance.evidenceIds.length === 1 ? '' : 's'}</span>
                        {operatorAssurance.activeEffect && <span className="truncate">active: {operatorAssurance.activeEffect}</span>}
                        {operatorAssurance.freshnessCdt && <span className="truncate">{operatorAssurance.freshnessCdt}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {empty && (
            <div className="px-3 py-10 text-center text-[11.5px] text-text-muted">
              Nothing running - no agents, terminals, processes or agent pages.
            </div>
          )}

          {                                                                       
                                                                                                                                            }
          {warnings.length > 0 && (
            <>
              {sectionHeader('warnings', 'Warnings', warnings.length)}
              {!collapsedSections.has('warnings') && (
                <div className="px-2 space-y-0.5">
                  {warnings.map((w) => (
                    <div key={w.id} className="rounded-xl bg-bg-overlay/60 px-2 py-2 flex items-start gap-2.5">
                      <span className={gutterCls}>
                        <Info size={12} className="shrink-0 text-text-tertiary" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-text-secondary truncate" title={w.label}>
                          {w.provider ? `${providerLabel(providerForModel(w.provider))} - ` : ''}{w.label}{w.count && w.count > 1 ? ` ×${w.count}` : ''}
                        </div>
                        <div className={metaCls}>
                          <span className="shrink-0">unmanaged {w.kind || 'worker'}</span>
                          {w.detail && <span className="truncate" title={w.detail}>{w.detail}</span>}
                        </div>
                      </div>
                      <button
                        onClick={() => setWarnings((prev) => prev.filter((x) => x.id !== w.id))}
                        className={iconBtnCls}
                        aria-label="Dismiss warning"
                        title="Dismiss"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {                                                                       
                                                                           
                                                                         
                                                                                    }
          {sectionHeader(
            'errors',
            'Errors',
            errors.length,
            errors.length > 0 && window.api.activity?.clearErrors ? (
              <button
                type="button"
                onClick={() => void clearErrorLog()}
                disabled={clearingErrors}
                aria-busy={clearingErrors}
                className={`px-1 py-0.5 rounded text-[10px] font-medium normal-case tracking-normal text-text-tertiary hover:text-text-secondary transition-colors ${focusRing}`}
              >
                Clear
              </button>
            ) : undefined,
          )}
          {!collapsedSections.has('errors') && (
            <div className="px-2 space-y-0.5">
              {clearError && <div role="alert" className="rounded-md border border-danger/25 bg-danger/10 px-2 py-1 text-[10px] text-danger">{clearError}</div>}
              <div className="flex items-center justify-between px-1 pb-0.5">
                <div role="group" aria-label="Error scope" className="inline-flex rounded-lg bg-bg-overlay p-0.5">
                  {(['all', 'session'] as const).map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      aria-pressed={errorScope === scope}
                      onClick={() => setErrorScope(scope)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${focusRing} ${
                        errorScope === scope
                          ? 'bg-bg-elevated text-text-primary shadow-e1'
                          : 'text-text-muted hover:text-text-secondary'
                      }`}
                    >
                      {scope === 'all' ? 'All sessions' : 'This session'}
                    </button>
                  ))}
                </div>
                {errors.length > ERRORS_SHOWN && (
                  <span className="text-[9.5px] text-text-muted tabular-nums">latest {ERRORS_SHOWN} of {errors.length}</span>
                )}
              </div>
              {errors.length === 0 ? (
                <div className="rounded-xl bg-bg-overlay/40 px-3 py-4 text-center text-[10.5px] text-text-muted leading-snug">
                  No recorded errors{errorScope === 'session' ? ' for this session' : ''}.
                  Failed tool calls, tripped stuck-breakers and stream errors land here with their reason.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-0.5 pr-0.5">
                  {errors.slice(0, ERRORS_SHOWN).map((er, i) => (
                    <div key={`${er.ts}-${i}`} className="rounded-xl bg-bg-overlay/60 px-2 py-2 flex items-start gap-2.5">
                      <span className={gutterCls}>
                        <AlertTriangle size={12} className={`shrink-0 ${er.kind === 'stuck-breaker' ? 'text-warn' : 'text-danger'}`} aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`shrink-0 rounded px-1.5 py-px text-[9.5px] font-medium ${errorKindTone(er.kind)}`}>{er.kind}</span>
                          {er.tool && <span className="font-mono text-[10.5px] text-text-secondary truncate">{er.tool}</span>}
                          <span className="ml-auto shrink-0 text-[9.5px] text-text-muted tabular-nums">{fmtErrorAgo(er.ts)}</span>
                        </div>
                        <div
                          className="mt-0.5 text-[11px] text-text-secondary leading-snug line-clamp-2 break-words"
                          title={er.detail || er.message}
                        >
                          {er.message}
                        </div>
                        <div className={metaCls}>
                          {er.provider && <span className="shrink-0">{providerLabel(providerForModel(er.provider))}</span>}
                          {errorScope === 'all' && er.sessionId && (
                            <span className="truncate" title={er.sessionId}>{sessionTitleFor(er.sessionId)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {                                                                                }
          {(agentRows.running.length > 0 || agentRows.finished.length > 0) && (
            <>
              {sectionHeader('agents', 'Agents & jobs', agentRows.running.length)}
              {!collapsedSections.has('agents') && (
                <div className="px-2 space-y-0.5">
                  {agentRows.running.length === 0 && (
                    <div className="px-2 py-1 text-[10.5px] text-text-muted">No active agents - recent runs below.</div>
                  )}
                  {[...agentRows.running, ...agentRows.finished].map((a) => {
                    const running = a.status === 'running';
                    const stopped = a.status === 'stopped';
                    const prov = providerForModel(a.provider || a.model);
                    return (
                      <div key={a.agentId} className={rowCls}>
                        <span className={gutterCls}>
                          <StateChip
                            state={running ? 'running' : a.status === 'error' ? 'error' : stopped ? 'off' : 'done'}
                            label={stopped ? 'stopped' : undefined}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className={titleCls} title={a.title}>{a.title}</div>
                          <div className={metaCls}>
                            <span className="truncate" title={a.model || providerLabel(prov)}>
                              {providerLabel(prov)}{a.model ? ` · ${a.model}` : ''}
                            </span>
                            {a.parentSessionId && (
                              <span
                                className="truncate max-w-[120px] text-text-muted"
                                title={`Session: ${sessionTitleFor(a.parentSessionId)}`}
                              >
                                in {sessionTitleFor(a.parentSessionId)}
                              </span>
                            )}
                            {running
                              ? <span className="shrink-0 font-mono tabular-nums text-text-tertiary">{fmtDuration(Date.now() - a.startedTs)}</span>
                              : <span className="shrink-0">{a.status === 'error' ? 'failed' : stopped ? 'stopped' : 'done'}</span>}
                            {agentStopError?.agentId === a.agentId && (
                              <span role="alert" className="min-w-0 truncate text-danger" title={agentStopError.message}>
                                Stop failed: {agentStopError.message}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className={actionsCls}>
                          <button
                            onClick={() => openWorkflow(a.agentId)}
                            className={iconBtnCls}
                            title="Open in Workflow (full timeline, steer, thoughts)"
                            aria-label={`Open ${a.title} in Workflow`}
                          >
                            <ListTree size={12} />
                          </button>
                          {running && (
                            <button
                              type="button"
                              onClick={() => void stopAgent(a.agentId)}
                              disabled={stoppingAgent === a.agentId}
                              aria-busy={stoppingAgent === a.agentId || undefined}
                              className={dangerBtnCls}
                              title="Stop this agent"
                              aria-label={`Stop ${a.title}`}
                            >
                              <Square size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {                                                                        
                                                                                       }
          {terminals.length > 0 && (
            <>
              {sectionHeader('terminals', 'Agent terminals', terminals.filter((terminal) => terminal.status === 'running').length)}
              {!collapsedSections.has('terminals') && (
                <div className="px-2 space-y-0.5">
                  {terminals.map((terminal) => {
                    const running = terminal.status === 'running';
                    const busy = terminalBusy?.endsWith(`:${terminal.id}`) || false;
                    return (
                      <div key={terminal.id} className={rowCls}>
                        <span className={gutterCls}>
                          <StateChip
                            state={running ? 'alive' : terminal.status === 'interrupted' ? 'idle' : 'off'}
                            label={terminal.status}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={titleCls} title={terminal.cwd ? `${terminal.name} - ${terminal.cwd}` : terminal.name}>{terminal.name}</span>
                            <Tag>{terminal.shell === 'powershell' ? 'PowerShell' : 'CMD'}</Tag>
                            {terminal.attached && <Tag tone="success">attached</Tag>}
                            {terminal.pinned && <Tag tone="accent" title="Pinned - kept available">kept</Tag>}
                          </div>
                          <div className={metaCls}>
                            {terminal.pid != null && <span className="shrink-0 font-mono tabular-nums">PID {terminal.pid}</span>}
                            {!running && <span className="shrink-0">{terminal.status}</span>}
                            {terminal.ownerLabel && <span className="truncate max-w-[110px]" title={`Owner: ${terminal.ownerLabel}`}>{terminal.ownerLabel}</span>}
                            {terminal.provider && <span className="shrink-0">{providerLabel(providerForModel(terminal.provider))}</span>}
                          </div>
                        </div>
                        <div className={actionsCls}>
                          <button
                            type="button"
                            onClick={() => void showTerminal(terminal.id)}
                            disabled={busy}
                            className={iconBtnCls}
                            title="Show this same terminal in Apex"
                            aria-label={`Show ${terminal.name}`}
                          >
                            <Eye size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void interruptTerminal(terminal.id)}
                            disabled={busy || !running}
                            className={`h-6 w-6 rounded-md flex items-center justify-center text-warn hover:bg-bg-hover transition-colors disabled:opacity-40 ${focusRing}`}
                            title="Interrupt current command"
                            aria-label={`Interrupt ${terminal.name}`}
                          >
                            <Square size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void pinTerminal(terminal)}
                            disabled={busy}
                            className={`h-6 w-6 rounded-md flex items-center justify-center hover:bg-bg-hover transition-colors disabled:opacity-40 ${terminal.pinned ? 'text-accent' : 'text-text-tertiary hover:text-text-primary'} ${focusRing}`}
                            title={terminal.pinned ? 'Unpin terminal' : 'Pin terminal - keep available'}
                            aria-label={`${terminal.pinned ? 'Unpin' : 'Pin'} ${terminal.name}`}
                            aria-pressed={terminal.pinned}
                          >
                            <Pin size={12} className={terminal.pinned ? 'fill-current' : ''} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirmStopId === terminal.id) void closeTerminal(terminal);
                              else armStopConfirm(terminal.id);
                            }}
                            disabled={busy}
                            className={confirmStopId === terminal.id
                              ? `h-6 px-1.5 rounded-md flex items-center justify-center text-[10px] font-semibold text-danger bg-danger/15 shadow-[inset_0_0_0_1px_var(--cd-stopring)] transition-colors disabled:opacity-40 ${focusRing}`
                              : dangerBtnCls}
                            title={confirmStopId === terminal.id
                              ? `Click again to stop ${terminal.name} — its process and running command will end`
                              : 'Close terminal process'}
                            aria-label={confirmStopId === terminal.id ? `Confirm stop ${terminal.name}` : `Close ${terminal.name}`}
                          >
                            {confirmStopId === terminal.id ? 'Stop?' : <X size={12} />}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {                                                                                  }
          {(targets.length > 0 || targetsAvailable === false) && (
            <>
              {sectionHeader('pages', 'Agent browser pages', targets.length)}
              {!collapsedSections.has('pages') && (
                <div className="px-2 space-y-0.5">
                  {targetsAvailable === false && (
                    <div className="px-2 py-1 text-[10.5px] text-text-muted">
                      Agent page visibility needs the updated main process - list unavailable in this build.
                    </div>
                  )}
                  {targets.map((t) => {
                    const audible = !!t.audible && !t.muted;
                    const busy = targetBusy === t.targetId;
                    return (
                      <div key={t.targetId} className={rowCls}>
                        <span className={gutterCls}>
                          <Globe size={12} className={`shrink-0 ${audible ? 'text-warn' : 'text-text-tertiary'}`} aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={titleCls} title={t.url}>{t.title || hostOf(t.url)}</span>
                            <Tag>{TARGET_KIND_LABEL[t.kind] || t.kind}</Tag>
                            {audible && (
                              <span
                                className="shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-px text-[9px] font-semibold text-warn"
                                style={{ background: 'var(--cd-idlesoft)', boxShadow: 'inset 0 0 0 1px var(--cd-idlering)' }}
                                title="This page is playing audio"
                              >
                                <Volume2 size={8} className="animate-pulse-soft" /> audio
                              </span>
                            )}
                            {t.muted && <Tag title="Audio muted">muted</Tag>}
                          </div>
                          <div className={metaCls}>
                            <span className="font-mono truncate max-w-[160px]" title={t.url}>{hostOf(t.url)}</span>
                            {t.ownerLabel && <span className="truncate max-w-[110px]" title={`Owner: ${t.ownerLabel}`}>{t.ownerLabel}</span>}
                            {(t.sessionTitle || t.sessionId) && (
                              <span className="truncate max-w-[110px]" title={t.sessionTitle || t.sessionId}>
                                {t.sessionTitle || `session ${t.sessionId!.slice(0, 8)}`}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className={actionsCls}>
                          <button
                            onClick={() => focusTarget(t.targetId)}
                            disabled={busy}
                            className={iconBtnCls}
                            title="Focus - adopt this page into the visible browser pane"
                            aria-label={`Focus ${t.title || hostOf(t.url)}`}
                          >
                            <Eye size={12} />
                          </button>
                          <button
                            onClick={() => muteTarget(t.targetId, !t.muted)}
                            disabled={busy}
                            className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 ${audible ? 'text-warn' : 'text-text-tertiary hover:text-text-primary'} hover:bg-bg-hover ${focusRing}`}
                            title={t.muted ? 'Unmute this page' : 'Mute this page'}
                            aria-label={`${t.muted ? 'Unmute' : 'Mute'} ${t.title || hostOf(t.url)}`}
                            aria-pressed={!!t.muted}
                          >
                            {t.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                          </button>
                          <button
                            onClick={() => closeTarget(t.targetId)}
                            disabled={busy}
                            className={dangerBtnCls}
                            title="Close this page"
                            aria-label={`Close ${t.title || hostOf(t.url)}`}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {                                                                                                                         }
          {rows.length > 0 && (
            <>
              {sectionHeader(
                'procs',
                'Background processes',
                runningProcs.length,
                finishedProcs.length > 0 ? (
                  <span className="flex items-center gap-1.5 normal-case tracking-normal">
                    <span className="text-[10px] font-normal text-text-muted">· {finishedProcs.length} finished</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={clearingFinished}
                      onClick={clearFinished}
                      className="px-2 text-[10px]"
                    >
                      Clear finished
                    </Button>
                  </span>
                ) : undefined,
              )}
              {!collapsedSections.has('procs') && (
                <div className="px-2 space-y-0.5">
                  {rows.map((r) => {
                    const { label } = kindMeta(r.kind);
                    const killable = r.kind === 'bg' || r.kind === 'shell' || r.kind === 'cmd';
                    const exited = r.status === 'exited';
                    const pinned = !!r.pinned;
                    const idle = !exited && r.idleMs != null && r.idleMs > IDLE_BADGE_MS;
                    const cmdText = r.cmd || r.name;
                    return (
                      <div key={r.id} className={rowCls}>
                        <span className={gutterCls}>
                          <StateChip state={exited ? 'off' : idle ? 'idle' : 'alive'} label={exited ? 'exited' : idle ? 'idle' : 'running'} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={titleCls} title={cmdText}>{cmdText}</span>
                            <Tag>{label}</Tag>
                            {pinned && <Tag tone="accent" title="Pinned - exempt from auto-kill">kept</Tag>}
                            {idle && (
                              <span
                                className="shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-warn"
                                style={{ background: 'var(--cd-idlesoft)', boxShadow: 'inset 0 0 0 1px var(--cd-idlering)' }}
                                title={`Idle ${fmtDuration(r.idleMs)}`}
                              >
                                <Moon size={8} /> idle {fmtDuration(r.idleMs)}
                              </span>
                            )}
                          </div>
                          <div className={metaCls}>
                            {r.pid != null && <span className="shrink-0 font-mono tabular-nums">PID {r.pid}</span>}
                            {r.uptimeMs != null && r.uptimeMs > 0 && <span className="shrink-0 font-mono tabular-nums">up {fmtUptime(r.uptimeMs)}</span>}
                            {exited && <span className="shrink-0">exited</span>}
                            {(r.sessionTitle || r.sessionId) && (
                              <span className="truncate max-w-[120px]" title={r.sessionTitle || r.sessionId}>
                                {r.sessionTitle ? r.sessionTitle : `session ${r.sessionId!.slice(0, 8)}`}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className={actionsCls}>
                          {killable && (
                            <button
                              onClick={() => togglePin(r.id, !pinned)}
                              disabled={pinningId === r.id || exited}
                              className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors disabled:opacity-40 disabled:pointer-events-none ${pinned ? 'text-accent hover:bg-accent/10' : 'text-text-tertiary hover:text-text-primary hover:bg-bg-hover'} ${focusRing}`}
                              title={pinned ? 'Unpin - allow auto-kill' : 'Pin - keep alive (exempt from auto-kill)'}
                              aria-pressed={pinned}
                            >
                              <Pin size={12} className={pinned ? 'fill-current' : ''} />
                            </button>
                          )}
                          {killable ? (
                            <button
                              onClick={() => kill(r.id)}
                              disabled={killing === r.id || exited}
                              className={`rounded-md px-2 py-1 text-[10.5px] font-semibold text-danger hover:bg-danger/12 transition-colors disabled:opacity-40 disabled:pointer-events-none ${focusRing}`}
                              title={exited ? 'Already exited' : 'Terminate this process'}
                            >
                              {killing === r.id ? '...' : 'Kill'}
                            </button>
                          ) : (
                            <span className="rounded-md bg-bg-overlay px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-text-muted" title="MCP servers are core and cannot be stopped here">core</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="shrink-0 border-t border-border-subtle">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="min-w-0 flex items-center gap-1.5">
              {cfg.autoKillIdle
                ? <Zap size={12} className="shrink-0 text-accent" />
                : <Moon size={12} className="shrink-0 text-text-tertiary" />}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-text-primary leading-tight">Auto-kill idle</div>
                <div className="text-[9.5px] text-text-muted leading-tight">
                  {cfg.autoKillIdle
                    ? (cfg.autoKillIdleMs > 0 ? `Stops idle procs after ${fmtDuration(cfg.autoKillIdleMs)} idle · pinned exempt` : 'On · pinned exempt')
                    : 'Off - idle procs stay up until you kill them'}
                </div>
              </div>
            </div>
            <button
              role="switch"
              aria-checked={cfg.autoKillIdle}
              aria-label="Toggle auto-kill idle processes"
              disabled={savingCfg}
              onClick={toggleAutoKill}
              className={`relative shrink-0 h-6 w-10 rounded-full transition-colors disabled:opacity-50 ${cfg.autoKillIdle ? '' : 'bg-bg-overlay'} ${focusRing}`}
              style={cfg.autoKillIdle ? { background: 'var(--cd-acgrad)', boxShadow: 'var(--cd-acsh)' } : { boxShadow: 'var(--cd-wellin)' }}
              title={cfg.autoKillIdle ? 'Disable auto-kill' : 'Enable auto-kill of idle processes'}
            >
              <span className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-text-primary shadow transition-all ${cfg.autoKillIdle ? 'left-[19px]' : 'left-[3px]'}`} />
            </button>
          </div>
          <div className="px-3 pb-2 text-[10px] text-text-muted">
            Agents, background dev/test servers, shells, MCP connectors and every agent-owned browser page - nothing runs hidden.
          </div>
        </div>
      </div>
    </div>
  );
}
