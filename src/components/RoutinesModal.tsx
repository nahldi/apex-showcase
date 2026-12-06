                                                                              
                                                                           
                                                                               
                                                                              
                                                                            
                                                                            
         
import { useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  Plus,
  Trash2,
  Play,
  Square,
  Pencil,
  FileText,
  Activity,
  Bot,
  MessageSquareText,
  MessagesSquare,
  Loader2,
  AlertCircle,
  RotateCcw,
  Check,
  Copy,
  X,
  Sparkles,
  Pin,
  Eye,
  EyeOff,
  type LucideIcon,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { Modal, Button, Input, Textarea, Select, Switch } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSessions } from '../stores/sessions';
import type {
  Routine,
  RoutineMode,
  RoutineTriggerType,
  AutonomousRunStatus,
  PermissionMode,
  RoutineRunStats,
  RoutineTerminalReason,
} from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

const MODES: Array<{ id: RoutineMode; label: string; chip: string; desc: string; icon: LucideIcon }> = [
  {
    id: 'origin-session',
    label: 'This session',
    chip: 'This session',
    desc: "Runs in the session you create it from, using that session's permissions (so a bypass session never prompts for tool approval). No new session is opened.",
    icon: Pin,
  },
  {
    id: 'inject',
    label: 'Inject prompt',
    chip: 'Inject',
    desc: 'Drops the prompt into whichever chat session is active when it fires.',
    icon: MessageSquareText,
  },
  {
    id: 'spawn-session',
    label: 'Spawn session',
    chip: 'Spawn',
    desc: 'Creates a new chat session and sends the prompt there.',
    icon: MessagesSquare,
  },
  {
    id: 'autonomous-headless',
    label: 'Autonomous',
    chip: 'Auto',
    desc: 'Runs as a background agent and writes to a log file. No UI needed.',
    icon: Bot,
  },
];

const TRIGGER_TYPES: Array<{ id: RoutineTriggerType; label: string; desc: string; placeholder?: string }> = [
  { id: 'schedule', label: 'Schedule', desc: 'Fire from cron or an interval.' },
  { id: 'command', label: 'Command', desc: 'Fire when you type a matching slash-style command.', placeholder: '/daily-check' },
  { id: 'prompt', label: 'Prompt', desc: 'Fire when a sent prompt matches text or /regex/.', placeholder: '/\\bstandup\\b/i' },
  { id: 'agent', label: 'Agent', desc: 'Fire only through run_routine or routine_trigger.' },
  { id: 'http', label: 'HTTP', desc: 'Fire from a loopback-only webhook with a secret.', placeholder: '/routine/daily-check' },
  { id: 'mcp_tool', label: 'Tool', desc: 'Fire through the agent tool path using a tool-style name.', placeholder: 'daily_check' },
];

function modeMeta(mode: RoutineMode | undefined) {
  return MODES.find((m) => m.id === (mode || 'inject')) || MODES[0];
}

function triggerTypeOf(r: Pick<Routine, 'triggerType'> | null | undefined): RoutineTriggerType {
  return r?.triggerType || 'schedule';
}

function triggerMeta(type: RoutineTriggerType | undefined) {
  return TRIGGER_TYPES.find((t) => t.id === (type || 'schedule')) || TRIGGER_TYPES[0];
}

function routineSlug(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'routine';
}

function hasTriggerValue(r: Routine): boolean {
  const type = triggerTypeOf(r);
  if (type === 'command' || type === 'prompt') return !!r.triggerPattern?.trim();
  if (type === 'http') return !!r.httpPath?.trim() && !!r.triggerSecret?.trim();
  if (type === 'mcp_tool') return !!r.mcpToolName?.trim();
  return true;
}

const TERMINAL_LABEL: Record<RoutineTerminalReason, string> = {
  iterations: 'Finished · max runs',
  'stop-condition': 'Finished · stop matched',
  manual: 'Stopped',
  error: 'Errored',
  'safety-cap': 'Safety cap',
};

const SCHEDULE_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'every 15m', value: 'every 15m' },
  { label: 'every 1h', value: 'every 1h' },
  { label: 'every 6h', value: 'every 6h' },
  { label: 'Weekdays 9am', value: '0 9 * * 1-5' },
];

                                                       
                                                                               
function makeAuditTemplate(): Routine {
  return {
    id: nanoid(),
    name: 'Autonomous app audit',
    schedule: 'every 1h',
    prompt:
      'You are an autonomous overnight auditor for Apex, working in the ' +
      'workspace this session is rooted in. Read AUDIT_LOG.md ' +
      'first to know prior iterations. Pick a fresh rotation slot (UI test / bug ' +
      'hunt / roadmap ship / research / polish). Do real work. tsc -b must stay ' +
      'clean. Append a `## Iteration N` section to AUDIT_LOG.md with what you did, ' +
      'bugs found + fixed, file:line refs, next-iter plan. Stop after maxIterations.',
    enabled: true,
    triggerType: 'schedule',
    mode: 'autonomous-headless',
    maxIterations: 8,
    iterationsDone: 0,
    model: 'claude-opus-5',
    permissionMode: 'bypassPermissions',
    enableTools: true,
    maxRuntimeMs: 30 * 60_000,
    maxToolCalls: 25,
    tokenBudget: 200_000,
    notifyOnCompletion: true,
    notifyOnFailure: true,
  };
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                        
function CheckRow({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-[12px] text-text-secondary hover:text-text-primary transition-colors"
    >
      <span
        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
          checked ? 'bg-accent border-accent' : 'border-border bg-bg-input'
        }`}
      >
        {checked && <Check size={11} className="text-bg-base" />}
      </span>
      {label}
    </button>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <MicroLabel>{label}</MicroLabel>
      {children}
      {hint && <p className="text-[11px] text-text-muted leading-relaxed">{hint}</p>}
    </div>
  );
}

const cardActionCls =
  'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors';

function fmtRelative(ts: number): string {
  const ms = ts - Date.now();
  if (ms <= 0) return 'now';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `in ${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `in ${h}h ${m % 60}m`;
  return `in ${Math.floor(h / 24)}d`;
}

function minutesFromMs(ms?: number): number {
  return ms && ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0;
}

function fmtCapMs(ms?: number): string {
  if (!ms || ms <= 0) return 'off';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

function capNumber(value: string, max: number): number {
  const n = parseInt(value || '0', 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, n);
}

type SchedCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; nextDelayMs: number }
  | { state: 'bad'; error: string };

export function RoutinesModal({ open, onClose }: Props) {
  const ask = usePrompt();
                                                                              
                                                               
  const liveSessionIds = useSessions((s) => s.sessions.map((x) => x.id).join(','));
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<Routine | null>(null);
  const [statuses, setStatuses] = useState<Record<string, AutonomousRunStatus>>({});
  const [runStats, setRunStats] = useState<RoutineRunStats | null>(null);
  const [viewLogFor, setViewLogFor] = useState<string | null>(null);
  const [logText, setLogText] = useState<string>('');
  const [logCopied, setLogCopied] = useState<false | 'copied' | 'failed'>(false);
  const [cardMsg, setCardMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [saveErr, setSaveErr] = useState('');
  const [revealSecret, setRevealSecret] = useState(false);
  const [schedCheck, setSchedCheck] = useState<SchedCheck>({ state: 'idle' });
  const [skillOptions, setSkillOptions] = useState<Array<{ name: string; enabled: boolean }>>([]);

                                                                            
                                                                            
                                                                    
  const openRef = useRef(open);
  openRef.current = open;
  const pendingTemplate = useRef(false);
  useEffect(() => {
    function onTemplate() {
      if (openRef.current) setEditing(makeAuditTemplate());
      else pendingTemplate.current = true;
    }
    window.addEventListener('cab:autonomous-audit-template', onTemplate);
    return () => window.removeEventListener('cab:autonomous-audit-template', onTemplate);
  }, []);

                                                                               
                                                                            
  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setCardMsg({});
    setViewLogFor(null);
    setLogText('');
    setEditing(pendingTemplate.current ? makeAuditTemplate() : null);
    pendingTemplate.current = false;
    let cancelled = false;
    (async () => {
      try {
        const [s, stats, skills] = await Promise.all([
          window.api.settings.get(),
          window.api.routine.stats(),
          window.api.skills.list().catch(() => []),
        ]);
        if (cancelled) return;
        setRoutines(((s.routines as Routine[]) || []).slice());
        setRunStats(stats);
        setSkillOptions(
          [...skills]
            .map((sk) => ({ name: sk.name, enabled: !!sk.enabled }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      } catch {
        if (!cancelled) {
          setRoutines([]);
          setRunStats(null);
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

                                                                               
                                                                    
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let id: ReturnType<typeof setTimeout> | null = null;
    async function poll() {
      if (cancelled) return;
                                                                            
                                                                                
                                                                               
                                                                           
      let next = 5000;
      try {
        if (routines.length === 0 && !viewLogFor) {
          next = 10000;
          return;
        }
        const [list, stats] = await Promise.all([window.api.autonomous.list(), window.api.routine.stats()]);
        if (cancelled) return;
        setRunStats(stats);
        const m: Record<string, AutonomousRunStatus> = {};
        for (const s of list) m[s.routineId] = s;
        setStatuses(m);
        if (viewLogFor) {
          const text = await window.api.autonomous.logTail(viewLogFor, 400);
          if (!cancelled) setLogText(text);
        }
        const anyRunning = list.some((s) => s.running);
        next = viewLogFor || anyRunning ? 1500 : 5000;
      } catch {
                                                                          
        next = 5000;
      } finally {
        if (!cancelled) id = setTimeout(poll, next);
      }
    }
    poll();
    return () => {
      cancelled = true;
      if (id) clearTimeout(id);
    };
  }, [open, viewLogFor, routines.length]);

                                                                              
                                                                         
                              
  const editingSchedule = editing?.schedule ?? null;
  const editingTriggerType = triggerTypeOf(editing);
  useEffect(() => {
    if (editingSchedule === null) {
      setSchedCheck({ state: 'idle' });
      return;
    }
    if (editingTriggerType !== 'schedule') {
      setSchedCheck({ state: 'idle' });
      return;
    }
    const sched = editingSchedule.trim();
    if (!sched) {
      setSchedCheck({ state: 'bad', error: 'Schedule is required.' });
      return;
    }
    setSchedCheck({ state: 'checking' });
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const v = await window.api.routine.validate(sched);
        if (cancelled) return;
        setSchedCheck(
          v.valid
            ? { state: 'ok', nextDelayMs: v.nextDelayMs }
            : { state: 'bad', error: v.error || 'Invalid schedule. Use cron or "every 30m".' },
        );
      } catch {
                                                                        
        if (!cancelled) setSchedCheck({ state: 'idle' });
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [editingSchedule, editingTriggerType]);

                                                                                
                                                                                
                                                                                  
  async function persist(next: Routine[]): Promise<string | null> {
    const prev = routines;
    setRoutines(next);
    try {
      await window.api.settings.set({ routines: next });
      return null;
    } catch (e) {
      setRoutines(prev);
      return e instanceof Error ? e.message : String(e);
    }
  }

  function setMsg(id: string, msg: { ok: boolean; text: string } | null) {
    setCardMsg((prev) => {
      const next = { ...prev };
      if (msg) next[id] = msg;
      else delete next[id];
      return next;
    });
  }

  function startNew() {
    setSaveErr('');
    const st = useSessions.getState();
    const active = st.sessions.find((x) => x.id === st.activeId && !x.isArchived);
    setEditing({
      id: nanoid(),
      name: 'New routine',
      schedule: 'every 1h',
      prompt: '',
      enabled: true,
      triggerType: 'schedule',
                                                                             
                                                                            
                                                                              
                                                                          
      mode: active ? 'origin-session' : 'inject',
      originSessionId: active?.id,
      workspaceDir: active?.workspaceDir || active?.cwd || undefined,
      permissionMode: (active?.permissionMode as PermissionMode | undefined) || undefined,
      model: active?.model,
      maxIterations: 0,
      iterationsDone: 0,
      enableTools: false,
      maxRuntimeMs: 30 * 60_000,
      maxToolCalls: 25,
      tokenBudget: 200_000,
      notifyOnCompletion: true,
      notifyOnFailure: true,
      skills: [],
    });
  }

  async function save(r: Routine) {
    const next = routines.find((x) => x.id === r.id) ? routines.map((x) => (x.id === r.id ? r : x)) : [...routines, r];
    const err = await persist(next);
    if (err) {
      setSaveErr(`Save failed: ${err}`);
      return;                                              
    }
    setSaveErr('');
    setEditing(null);
  }

  async function remove(r: Routine) {
    const running = !!statuses[r.id]?.running;
    const q = running ? `Delete "${r.name}"? Its running job will be stopped.` : `Delete "${r.name}"?`;
    if (!(await ask.confirm(q, { okLabel: 'Delete', danger: true }))) return;
                                                                            
                                                                            
                                                                              
                                                                                 
                                                                               
                                                                            
    if (running) {
      let stopped = false;
      let cancelError = '';
      try {
        stopped = (await window.api.autonomous.cancel(r.id)) === true;
      } catch (e) {
        cancelError = e instanceof Error ? e.message : String(e);
      }
      if (!stopped) {
                                                                           
                                                                            
                                                                        
        let stillRunning = true;
        try {
          const live = await window.api.autonomous.list();
          stillRunning = live.some((s) => s.routineId === r.id && s.running);
        } catch {
          stillRunning = true;                                               
        }
        if (stillRunning) {
          setMsg(r.id, {
            ok: false,
            text: cancelError
              ? `Not deleted: could not stop the running job (${cancelError}). It is still running — stop it, then delete.`
              : 'Not deleted: the running job did not stop. It is still running — press Stop, then delete.',
          });
          return;
        }
      }
    }
    const err = await persist(routines.filter((x) => x.id !== r.id));
    if (err) setMsg(r.id, { ok: false, text: `Delete failed: ${err}` });
  }

                                                                          
                                                                       
                                                            
  async function toggle(r: Routine, enabled: boolean) {
    const rearm = enabled && !!r.terminalAt;
    const next = routines.map((x) =>
      x.id === r.id
        ? rearm
          ? {
              ...x,
              enabled: true,
              terminalAt: undefined,
              terminalReason: undefined,
              iterationsDone: 0,
            }
          : { ...x, enabled }
        : x,
    );
    const err = await persist(next);
    if (err) {
      setMsg(r.id, { ok: false, text: `Could not save the toggle: ${err}` });
      return;
    }
    if (rearm) setMsg(r.id, { ok: true, text: 'Re-armed. The schedule is live again.' });
  }

  async function runNow(r: Routine) {
    if (r.mode !== 'autonomous-headless') return;                                      
    setMsg(r.id, null);
    try {
      const res = await window.api.autonomous.run({
        routineId: r.id,
        name: r.name,
        prompt: r.prompt,
        model: r.model || 'claude-opus-5',
        permissionMode: (r.permissionMode as PermissionMode) || 'default',
        systemPrompt: r.systemPrompt,
        skills: r.skills,
        enableTools: !!r.enableTools,
        maxRuntimeMs: r.maxRuntimeMs,
        maxToolCalls: r.maxToolCalls,
        tokenBudget: r.tokenBudget,
        notifyOnCompletion: r.notifyOnCompletion,
        notifyOnFailure: r.notifyOnFailure,
      });
      window.api.routine.stats().then(setRunStats).catch(() => {});
                                                                              
                                  
      if (!res.ok) setMsg(r.id, { ok: false, text: res.error || 'Run failed.' });
    } catch (e) {
      setMsg(r.id, { ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  async function cancelRun(routineId: string) {
    try {
      await window.api.autonomous.cancel(routineId);
    } catch (e) {
      setMsg(routineId, { ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  function openLog(id: string) {
    setLogText('');                                          
    setLogCopied(false);
    setViewLogFor(id);
  }

  async function copyLog() {
    try {
      await window.api.clipboard.writeText(logText);
      setLogCopied('copied');
    } catch {
      setLogCopied('failed');
    }
    setTimeout(() => setLogCopied(false), 1500);
  }

                                                                              
  const logRoutine = viewLogFor ? routines.find((r) => r.id === viewLogFor) : null;
  const logSt = viewLogFor ? statuses[viewLogFor] : undefined;
  const logRef = useRef<HTMLPreElement>(null);
  const stickBottom = useRef(true);
  useEffect(() => {
    const el = logRef.current;
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [logText]);

  if (viewLogFor) {
    return (
      <Modal
        open={open}
        onClose={() => setViewLogFor(null)}
        title={`Log · ${logRoutine?.name || viewLogFor.slice(0, 8)}`}
        icon={<FileText size={15} className="text-accent" />}
        size="lg"
        footer={
          <>
            <div className="mr-auto flex items-center gap-2 text-[11px] text-text-tertiary">
              {logSt?.running ? (
                <span className="inline-flex items-center gap-1.5 text-accent">
                  <Activity size={11} className="animate-pulse" /> Running · tailing live
                </span>
              ) : (
                <span>Last 400 lines</span>
              )}
              {logSt?.bytesWritten ? <span>· {(logSt.bytesWritten / 1024).toFixed(1)} KB total</span> : null}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={copyLog}
              disabled={!logText}
              aria-label="Copy log to clipboard"
              leftIcon={logCopied === 'copied' ? <Check size={12} className="text-success" /> : <Copy size={12} />}
            >
              {logCopied === 'copied' ? 'Copied' : logCopied === 'failed' ? 'Copy failed' : 'Copy'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setViewLogFor(null)}>
              Back to routines
            </Button>
          </>
        }
      >
        <pre
          ref={logRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
          }}
          className="text-[11px] font-mono text-text-secondary bg-bg-base border border-border-subtle rounded-lg p-3 max-h-[60vh] min-h-[200px] overflow-auto whitespace-pre-wrap"
        >
          {logText || 'No output yet. It appears here as the agent writes.'}
        </pre>
      </Modal>
    );
  }

                                                                              
  const isNew = editing ? !routines.some((x) => x.id === editing.id) : false;
  const saveDisabled =
    !editing ||
    !editing.name.trim() ||
    !editing.prompt.trim() ||
    !hasTriggerValue(editing) ||
    (triggerTypeOf(editing) === 'schedule' && (schedCheck.state === 'bad' || schedCheck.state === 'checking'));
  const editingMeta = editing ? modeMeta(editing.mode) : null;
  const editingTriggerMeta = editing ? triggerMeta(editing.triggerType) : null;
  function setRoutineSkills(name: string, on: boolean) {
    if (!editing) return;
    const cur = new Set(editing.skills || []);
    if (on) cur.add(name);
    else cur.delete(name);
    setEditing({ ...editing, skills: [...cur].sort((a, b) => a.localeCompare(b)) });
  }
  const dailyCapPill = runStats ? (
    <span
      className={`h-6 px-2 rounded-md border text-[11px] tabular-nums flex items-center gap-1.5 ${
        runStats.remaining <= 0
          ? 'border-danger/30 bg-danger/10 text-danger'
          : runStats.remaining <= 3
            ? 'border-warn/30 bg-warn/10 text-warn'
            : 'border-border-subtle bg-bg-elevated text-text-tertiary'
      }`}
      aria-label={`Routine daily runs ${runStats.count} of ${runStats.cap}`}
    >
      {runStats.count}/{runStats.cap} runs today
    </span>
  ) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
                                                                          
                                                                           
      onRequestClose={
        editing
          ? () => {
              void (async () => {
                if (await ask.confirm('Discard this unsaved routine?', { okLabel: 'Discard', danger: true })) onClose();
              })();
            }
          : undefined
      }
      title={editing ? (isNew ? 'New routine' : 'Edit routine') : 'Routines'}
      icon={<CalendarClock size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose={!!editing}
      footer={
        editing ? (
          <>
            {saveErr && (
              <span className="text-[11px] text-danger mr-auto flex items-center gap-1 min-w-0 truncate">
                <AlertCircle size={12} className="shrink-0" />
                {saveErr}
              </span>
            )}
            <Button variant="ghost" size="sm" onClick={() => { setSaveErr(''); setEditing(null); }}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => editing && save(editing)}
              disabled={saveDisabled}
            >
              {isNew ? 'Create routine' : 'Save changes'}
            </Button>
          </>
        ) : (
          <Button variant="primary" size="sm" onClick={startNew} leftIcon={<Plus size={12} />}>
            New routine
          </Button>
        )
      }
    >
      {editing ? (
        <div className="flex flex-col gap-4 animate-fade-in">
          {!!editing.terminalAt && (
            <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              This routine has finished ({(TERMINAL_LABEL[editing.terminalReason || 'manual'] || TERMINAL_LABEL.manual).toLowerCase()}). Saving
              keeps it finished; re-arm it from its card to run again.
            </div>
          )}

          {                            }
          <div className="flex flex-col gap-1.5">
            <MicroLabel>Mode</MicroLabel>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Routine mode">
              {MODES.map((m) => {
                const on = (editing.mode || 'inject') === m.id;
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                                                                                    
                                                                                           
                      const st = useSessions.getState();
                      const bindingIsLive = !!editing.originSessionId && st.sessions.some(
                        (x) => x.id === editing.originSessionId && !x.isArchived,
                      );
                      if (m.id === 'origin-session' && !bindingIsLive) {
                        const active = st.sessions.find((x) => x.id === st.activeId && !x.isArchived);
                        setEditing({
                          ...editing,
                          mode: m.id,
                          originSessionId: active?.id,
                          workspaceDir: active?.workspaceDir || active?.cwd || editing.workspaceDir,
                          permissionMode: (active?.permissionMode as PermissionMode | undefined) || editing.permissionMode,
                          model: active?.model || editing.model,
                        });
                      } else {
                        setEditing({ ...editing, mode: m.id });
                      }
                    }}
                    className={`h-9 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      on
                        ? 'border-accent/60 bg-accent/10 text-text-primary'
                        : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                    }`}
                  >
                    <Icon size={13} className={on ? 'text-accent' : ''} />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-text-muted leading-relaxed">{editingMeta?.desc}</p>
            {editing.mode === 'origin-session' && (() => {
              const bound = editing.originSessionId;
              const present = bound ? liveSessionIds.split(',').includes(bound) : false;
              const title = bound ? (useSessions.getState().sessions.find((s) => s.id === bound)?.title || 'Untitled session') : null;
              const ws = editing.workspaceDir ? editing.workspaceDir.split(/[\\/]/).filter(Boolean).pop() : '';
              if (bound && present) {
                return (
                  <p className="text-[11px] text-text-secondary leading-relaxed">
                    Runs in <span className="text-text-primary font-medium">{title}</span>{ws ? ` (${ws})` : ''}, using that session's permissions.
                  </p>
                );
              }
              return (
                <p className="text-[11px] text-warn leading-relaxed">
                  {bound
                    ? 'The session this was bound to was closed. Open the session you want, then reselect "This session".'
                    : 'No active session to bind to. Open a chat session, then reselect "This session".'}
                </p>
              );
            })()}
          </div>

          <div className="flex flex-col gap-1.5">
            <MicroLabel>Trigger</MicroLabel>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Routine trigger">
              {TRIGGER_TYPES.map((t) => {
                const on = triggerTypeOf(editing) === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      const slug = routineSlug(editing.name);
                      setEditing({
                        ...editing,
                        triggerType: t.id,
                        schedule: t.id === 'schedule' ? editing.schedule : editing.schedule || 'manual',
                        triggerPattern:
                          t.id === 'command'
                            ? editing.triggerPattern || `/${slug}`
                            : t.id === 'prompt'
                              ? editing.triggerPattern || slug
                              : editing.triggerPattern,
                        httpPath: t.id === 'http' ? editing.httpPath || `/routine/${slug}` : editing.httpPath,
                        triggerSecret: t.id === 'http' ? editing.triggerSecret || nanoid(24) : editing.triggerSecret,
                        mcpToolName: t.id === 'mcp_tool' ? editing.mcpToolName || slug.replace(/-/g, '_') : editing.mcpToolName,
                      });
                    }}
                    className={`h-8 px-2 rounded-lg border text-xs font-medium transition-colors ${
                      on
                        ? 'border-accent/60 bg-accent/10 text-text-primary'
                        : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-text-muted leading-relaxed">{editingTriggerMeta?.desc}</p>
          </div>

          {triggerTypeOf(editing) !== 'schedule' && triggerTypeOf(editing) !== 'agent' && (
            <div className="grid grid-cols-2 gap-3">
              {(triggerTypeOf(editing) === 'command' || triggerTypeOf(editing) === 'prompt') && (
                <Field label="Trigger value">
                  <Input
                    value={editing.triggerPattern || ''}
                    onChange={(e) => setEditing({ ...editing, triggerPattern: e.target.value || undefined })}
                    placeholder={editingTriggerMeta?.placeholder || ''}
                  />
                </Field>
              )}
              {triggerTypeOf(editing) === 'http' && (
                <>
                  <Field label="Trigger value">
                    <Input
                      value={editing.httpPath || ''}
                      onChange={(e) => setEditing({ ...editing, httpPath: e.target.value || undefined })}
                      placeholder={editingTriggerMeta?.placeholder || ''}
                      className="font-mono"
                    />
                  </Field>
                  <Field label="Secret">
                    <div className="flex items-center gap-2">
                      <Input
                        value={editing.triggerSecret || ''}
                        onChange={(e) => setEditing({ ...editing, triggerSecret: e.target.value || undefined })}
                        placeholder="required"
                        className="font-mono flex-1"
                        style={!revealSecret ? ({ WebkitTextSecurity: 'disc' } as any) : undefined}
                      />
                      <button
                        type="button"
                        onClick={() => setRevealSecret((v) => !v)}
                        className="text-[10px] text-text-tertiary hover:text-text-primary flex items-center gap-1 transition-colors shrink-0"
                        title={revealSecret ? 'Hide the secret' : 'Reveal the secret'}
                      >
                        {revealSecret ? <EyeOff size={11} /> : <Eye size={11} />}
                        {revealSecret ? 'Hide' : 'Reveal'}
                      </button>
                    </div>
                  </Field>
                </>
              )}
              {triggerTypeOf(editing) === 'mcp_tool' && (
                <Field label="Trigger value">
                  <Input
                    value={editing.mcpToolName || ''}
                    onChange={(e) => setEditing({ ...editing, mcpToolName: e.target.value || undefined })}
                    placeholder={editingTriggerMeta?.placeholder || ''}
                    className="font-mono"
                  />
                </Field>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Name">
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Morning standup digest"
              />
            </Field>
            <Field label="Schedule">
              <Input
                value={editing.schedule}
                onChange={(e) => setEditing({ ...editing, schedule: e.target.value })}
                className="font-mono"
                placeholder='0 9 * * 1-5 or "every 30m"'
                aria-invalid={schedCheck.state === 'bad'}
              />
            </Field>
          </div>

          {                                 }
          <div className="flex flex-wrap items-center gap-1.5 -mt-1.5">
            {SCHEDULE_PRESETS.map((p) => (
              <button
                key={p.value}
                onClick={() => setEditing({ ...editing, schedule: p.value })}
                className={`h-6 px-2 rounded-md border text-[10px] font-mono transition-colors ${
                  editing.schedule === p.value
                    ? 'border-accent/60 bg-accent/10 text-text-primary'
                    : 'border-border-subtle bg-bg-elevated text-text-tertiary hover:text-text-primary hover:border-border'
                }`}
              >
                {p.label}
              </button>
            ))}
            <span className="ml-auto text-[11px] flex items-center gap-1.5">
              {schedCheck.state === 'checking' && (
                <span className="text-text-muted flex items-center gap-1">
                  <Loader2 size={11} className="animate-spin" /> Checking…
                </span>
              )}
              {schedCheck.state === 'ok' && (
                <span className="text-success flex items-center gap-1">
                  <Check size={11} /> Valid · first fire {fmtRelative(Date.now() + schedCheck.nextDelayMs)}
                </span>
              )}
              {schedCheck.state === 'bad' && (
                <span className="text-danger flex items-center gap-1">
                  <AlertCircle size={11} /> {schedCheck.error}
                </span>
              )}
            </span>
          </div>

          <Field label="Prompt">
            <Textarea
              value={editing.prompt}
              onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
              rows={5}
              className="leading-relaxed !resize-none"
              placeholder="Check git status and report changed files"
            />
          </Field>

          {editing.mode === 'autonomous-headless' && (
            <div className="rounded-xl border border-border-subtle bg-bg-panel p-3.5 flex flex-col gap-3.5 animate-fade-in">
              <div className="flex items-center gap-2">
                <Bot size={13} className="text-accent" />
                <MicroLabel>Autonomous settings</MicroLabel>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Max iterations (0 = infinite)">
                  <Input
                    type="number"
                    min={0}
                    value={editing.maxIterations ?? 0}
                    onChange={(e) => {
                      const n = parseInt(e.target.value || '0', 10);
                      setEditing({ ...editing, maxIterations: Number.isFinite(n) ? Math.max(0, n) : 0 });
                    }}
                  />
                </Field>
                <Field label="Model (blank = default)">
                  <Input
                    value={editing.model || ''}
                    onChange={(e) => setEditing({ ...editing, model: e.target.value || undefined })}
                    placeholder="claude-opus-5 or gpt-5.6-sol"
                    className="font-mono"
                  />
                </Field>
              </div>
              <div className="rounded-lg border border-border-subtle bg-bg-base/70 p-3 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <AlertCircle size={12} className="text-warn" />
                  <MicroLabel>Safety caps</MicroLabel>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Runtime cap (min)">
                    <Input
                      type="number"
                      min={0}
                      value={minutesFromMs(editing.maxRuntimeMs)}
                      onChange={(e) => {
                        const minutes = capNumber(e.target.value, 24 * 60);
                        setEditing({ ...editing, maxRuntimeMs: minutes > 0 ? minutes * 60_000 : 0 });
                      }}
                    />
                  </Field>
                  <Field label="Tool-call cap">
                    <Input
                      type="number"
                      min={0}
                      value={editing.maxToolCalls ?? 0}
                      onChange={(e) => setEditing({ ...editing, maxToolCalls: capNumber(e.target.value, 500) })}
                    />
                  </Field>
                  <Field label="Token budget">
                    <Input
                      type="number"
                      min={0}
                      step={1000}
                      value={editing.tokenBudget ?? 0}
                      onChange={(e) => setEditing({ ...editing, tokenBudget: capNumber(e.target.value, 5_000_000) })}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <CheckRow
                    checked={editing.notifyOnCompletion !== false}
                    onChange={(v) => setEditing({ ...editing, notifyOnCompletion: v })}
                    label="Notify when done"
                  />
                  <CheckRow
                    checked={editing.notifyOnFailure !== false}
                    onChange={(v) => setEditing({ ...editing, notifyOnFailure: v })}
                    label="Notify on failure"
                  />
                </div>
              </div>
              <Field label="Stop condition (regex on output, optional)">
                <Input
                  value={editing.stopCondition || ''}
                  onChange={(e) => setEditing({ ...editing, stopCondition: e.target.value || undefined })}
                  placeholder="^DONE$ or \bfinish(ed)?\b"
                  className="font-mono"
                />
              </Field>
              <Field label="System prompt (optional)">
                <Textarea
                  value={editing.systemPrompt || ''}
                  onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value || undefined })}
                  rows={3}
                  placeholder="You are a focused automation agent for this workspace…"
                  className="leading-relaxed !resize-none"
                />
              </Field>
              <Field
                label="Attached skills"
                hint="Selected skills are appended to this routine's system prompt when it runs."
              >
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto rounded-lg border border-border-subtle bg-bg-base p-2">
                  {skillOptions.length === 0 ? (
                    <div className="col-span-2 px-1 py-2 text-[11px] text-text-muted">No skills installed.</div>
                  ) : (
                    skillOptions.map((sk) => {
                      const checked = (editing.skills || []).includes(sk.name);
                      return (
                        <button
                          key={sk.name}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => setRoutineSkills(sk.name, !checked)}
                          title={sk.name}
                          className={`min-w-0 h-7 px-2 rounded-md border text-[11px] flex items-center gap-1.5 transition-colors ${
                            checked
                              ? 'border-accent/50 bg-accent/10 text-text-primary'
                              : 'border-transparent text-text-tertiary hover:text-text-primary hover:bg-bg-hover'
                          }`}
                        >
                          <span
                            className={`h-3.5 w-3.5 rounded border flex items-center justify-center shrink-0 ${
                              checked ? 'bg-accent border-accent' : 'border-border bg-bg-input'
                            }`}
                          >
                            {checked && <Check size={9} className="text-bg-base" />}
                          </span>
                          <Sparkles size={10} className={checked ? 'text-accent shrink-0' : 'shrink-0'} />
                          <span className="truncate">{sk.name}</span>
                          {!sk.enabled && <span className="ml-auto shrink-0 text-[9px] text-text-muted">off</span>}
                        </button>
                      );
                    })
                  )}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-3 items-end">
                <Field label="Approval mode">
                  <Select
                    value={editing.permissionMode || 'default'}
                    onChange={(e) => setEditing({ ...editing, permissionMode: e.target.value as PermissionMode })}
                  >
                    <option value="default">Default</option>
                    <option value="acceptEdits">Accept edits</option>
                    <option value="bypassPermissions">Bypass permissions</option>
                    <option value="plan">Plan only</option>
                    <option value="dontAsk">Don't ask</option>
                  </Select>
                </Field>
                <div className="pb-2">
                  <CheckRow
                    checked={!!editing.enableTools}
                    onChange={(v) => setEditing({ ...editing, enableTools: v })}
                    label={
                      <span>
                        Enable tools <span className="text-text-muted">(bash, file edit, browser…)</span>
                      </span>
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      ) : !loaded ? (
        <div className="flex items-center justify-center gap-2 py-12 text-text-tertiary text-xs">
          <Loader2 size={14} className="animate-spin" /> Loading routines…
        </div>
      ) : routines.length === 0 ? (
                                   
        <div className="flex flex-col items-center gap-2.5 py-8 text-center animate-fade-in">
          {dailyCapPill}
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <CalendarClock size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No routines yet</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            A routine fires a prompt on a schedule: into your active chat, into a fresh session, or as a headless
            background agent with its own log.
          </p>
          <Button
            variant="primary"
            size="md"
            onClick={startNew}
            leftIcon={<Plus size={14} />}
            className="mt-1.5"
          >
            Create a routine
          </Button>
        </div>
      ) : (
                            
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-2 px-0.5">
            <MicroLabel>Scheduled</MicroLabel>
            <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
              {routines.length}
            </span>
            <span className="ml-auto">{dailyCapPill}</span>
          </div>

          {routines.map((r) => {
            const st = statuses[r.id];
            const running = !!st?.running;
            const mode = modeMeta(r.mode);
            const Icon = mode.icon;
            const terminal = !!r.terminalAt;
            const active = r.enabled && !terminal;
            const msg = cardMsg[r.id];
            const itersDone = st?.iterationsDone ?? r.iterationsDone ?? 0;
            const toolCallCap = st?.toolCallCap ?? r.maxToolCalls ?? 0;
            const tokenBudget = st?.tokenBudget ?? r.tokenBudget ?? 0;
            const tokenTotal = st?.tokenTotal ?? ((st?.inputTokens || 0) + (st?.outputTokens || 0));
            const runtimeCapMs = st?.runtimeCapMs ?? r.maxRuntimeMs ?? 0;
            const showNextFire = !!st?.nextFireAt && active && !running && st.nextFireAt > Date.now() - 2000;
            return (
              <div
                key={r.id}
                className={`group rounded-xl border bg-bg-panel p-3.5 transition-all animate-fade-in hover:shadow-e2 ${
                  running ? 'border-accent/40' : 'border-border-subtle hover:border-border'
                }`}
              >
                <div className="flex items-start gap-3">
                  {                }
                  <span
                    className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      active
                        ? 'bg-accent/10 border-accent/20 text-accent'
                        : 'bg-bg-elevated border-border-subtle text-text-tertiary'
                    }`}
                    aria-hidden="true"
                  >
                    <Icon size={15} />
                  </span>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-[13px] font-semibold text-text-primary truncate">{r.name}</span>
                      <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-bg-input text-text-tertiary border border-border-subtle">
                        {mode.chip}
                      </span>
                      {running && (
                        <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent/15 text-accent border border-accent/30 flex items-center gap-1">
                          <Activity size={9} className="animate-pulse" />
                          Live
                        </span>
                      )}
                      {terminal && (
                        <span
                          className={`shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                            r.terminalReason === 'error'
                              ? 'bg-danger/10 text-danger border-danger/30'
                              : 'bg-bg-elevated text-text-tertiary border-border-subtle'
                          }`}
                        >
                          {TERMINAL_LABEL[r.terminalReason || 'manual']}
                        </span>
                      )}
                      {!r.enabled && !terminal && (
                        <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-bg-elevated text-text-tertiary border border-border-subtle">
                          Paused
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 flex-wrap text-[11px] text-text-tertiary">
                      <code className="font-mono text-text-secondary">{r.schedule}</code>
                      {r.workspaceDir && (
                        <span className="inline-flex items-center gap-1 text-text-secondary" title={r.workspaceDir}>
                          <Pin size={10} className="text-accent/70" />
                          {r.workspaceDir.split(/[\\/]/).filter(Boolean).pop()}
                        </span>
                      )}
                      {r.mode === 'origin-session' && r.originSessionId && !liveSessionIds.split(',').includes(r.originSessionId) && (
                        <span className="text-warn" title="The session this routine runs in was closed. Re-enable it from a session to rebind.">
                          · session closed
                        </span>
                      )}
                      {showNextFire && st?.nextFireAt && (
                        <span className="text-success">· next {fmtRelative(st.nextFireAt)}</span>
                      )}
                      {(itersDone > 0 || !!r.maxIterations) && (
                        <span>
                          · {itersDone}
                          {r.maxIterations ? ` / ${r.maxIterations}` : ''} runs
                        </span>
                      )}
                      {st?.bytesWritten ? <span>· {(st.bytesWritten / 1024).toFixed(1)} KB log</span> : null}
                      {r.skills?.length ? (
                        <span>
                          · {r.skills.length} skill{r.skills.length === 1 ? '' : 's'}
                        </span>
                      ) : null}
                      {st?.inputTokens || st?.outputTokens ? (
                        <span>
                          · {(st.inputTokens || 0).toLocaleString()} in / {(st.outputTokens || 0).toLocaleString()} out
                        </span>
                      ) : null}
                    </div>

                    {(runtimeCapMs || toolCallCap || tokenBudget || st?.lastSafetyStop) ? (
                      <div className="mt-1 flex items-center gap-2 flex-wrap text-[11px] text-text-tertiary">
                        {runtimeCapMs ? <span>runtime cap {fmtCapMs(runtimeCapMs)}</span> : null}
                        {toolCallCap ? (
                          <span>
                            tools {(st?.toolCalls || 0).toLocaleString()} / {toolCallCap.toLocaleString()}
                          </span>
                        ) : null}
                        {tokenBudget ? (
                          <span>
                            budget {tokenTotal.toLocaleString()} / {tokenBudget.toLocaleString()}
                          </span>
                        ) : null}
                        {st?.lastSafetyStop ? <span className="text-warn">{st.lastSafetyStop}</span> : null}
                      </div>
                    ) : null}

                    {r.prompt && <div className="mt-1 text-[11px] text-text-muted truncate">{r.prompt}</div>}
                  </div>

                  {             }
                  <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                    <span className="mr-1.5">
                      <Switch
                        checked={r.enabled}
                        onCheckedChange={(v) => toggle(r, v)}
                        aria-label={`${r.enabled ? 'Disable' : 'Enable'} routine ${r.name}`}
                      />
                    </span>
                    {terminal && (
                      <button
                        onClick={() => toggle(r, true)}
                        className={cardActionCls}
                        title="Re-arm (clear finished state and resume the schedule)"
                        aria-label={`Re-arm routine ${r.name}`}
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                    {(r.mode || 'inject') === 'autonomous-headless' && (
                      <>
                        {running ? (
                          <button
                            onClick={() => cancelRun(r.id)}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-danger hover:bg-danger/10 transition-colors"
                            title="Stop the running job"
                            aria-label={`Stop running job for ${r.name}`}
                          >
                            <Square size={12} />
                          </button>
                        ) : (
                          <button
                            onClick={() => runNow(r)}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-bg-hover transition-colors"
                            title="Run now"
                            aria-label={`Run ${r.name} now`}
                          >
                            <Play size={13} />
                          </button>
                        )}
                        <button
                          onClick={() => openLog(r.id)}
                          className={cardActionCls}
                          title="View log"
                          aria-label={`View log for ${r.name}`}
                        >
                          <FileText size={13} />
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => { setSaveErr(''); setEditing(r); }}
                      className={cardActionCls}
                      title="Edit"
                      aria-label={`Edit routine ${r.name}`}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => remove(r)}
                      className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                      title="Delete"
                      aria-label={`Delete routine ${r.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {                                                         }
                {msg && (
                  <div
                    className={`mt-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] break-words animate-fade-in ${
                      msg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
                    }`}
                  >
                    {msg.ok ? (
                      <Check size={12} className="mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle size={12} className="mt-0.5 shrink-0" />
                    )}
                    <span className="flex-1 min-w-0">{msg.text}</span>
                    <button
                      onClick={() => setMsg(r.id, null)}
                      className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                      aria-label="Dismiss message"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {                                                          }
          <button
            onClick={startNew}
            className="h-10 rounded-xl border border-dashed border-border text-text-tertiary hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors flex items-center justify-center gap-1.5 text-xs font-medium"
          >
            <Plus size={13} /> Add another routine
          </button>
        </div>
      )}
    </Modal>
  );
}
