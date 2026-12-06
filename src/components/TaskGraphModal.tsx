import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarClock,
  Circle,
  GitBranch,
  Globe2,
  MessageSquare,
  Network,
  RefreshCw,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import { Modal } from './Modal';
import { useSessions, sessionsListEqual } from '../stores/sessions';
import type { AutonomousRunStatus, ProcessSnapshot, Routine, Session, ToolCall, ToolHealthSnapshot } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

type NodeKind = 'session' | 'branch' | 'browser' | 'routine' | 'autonomous' | 'terminal' | 'process' | 'remote' | 'tool';
type NodeStatus = 'active' | 'running' | 'ok' | 'warn' | 'error' | 'idle';

interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  detail: string;
  status: NodeStatus;
  ts?: number;
  fields?: Array<[string, string]>;
}

interface GraphEdge {
  from: string;
  to: string;
  label: string;
}

interface TerminalTab {
  id: string;
  name: string;
  cwd?: string;
  createdAt: number;
}

interface RemoteSession {
  id: string;
  pid?: number;
  sessionUrl?: string;
  status: string;
  startedAt: number;
  recentLog: string[];
  error?: string;
  cabSessionId?: string;
  cwd?: string;
  bin?: string;
}

const KIND_LABEL: Record<NodeKind, string> = {
  session: 'Sessions',
  branch: 'Branches',
  browser: 'Browser tabs',
  routine: 'Routines',
  autonomous: 'Autonomous runs',
  terminal: 'Terminals',
  process: 'Processes',
  remote: 'Remote control',
  tool: 'Tool activity',
};

export function TaskGraphModal({ open, onClose }: Props) {
                                                                               
                                                                               
                                                                                
                                                                               
                                                                               
                                                                             
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const activeId = useSessions((s) => s.activeId);
  const streaming = useSessions((s) => s.streamingSessions);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [autonomous, setAutonomous] = useState<AutonomousRunStatus[]>([]);
  const [processes, setProcesses] = useState<ProcessSnapshot[]>([]);
  const [remote, setRemote] = useState<RemoteSession[]>([]);
  const [tools, setTools] = useState<ToolHealthSnapshot>({ generatedAt: 0, tools: [], recent: [] });
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<NodeKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState('');

  const refresh = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const [settingsNext, autonomousNext, processesNext, remoteNext, toolsNext] = await Promise.all([
        window.api.settings.get().catch(() => ({})),
        window.api.autonomous.list().catch(() => []),
        window.api.processes.list().catch(() => []),
        window.api.remoteControl.list().catch(() => []),
        window.api.agentTools.health().catch(() => ({ generatedAt: 0, tools: [], recent: [] })),
      ]);
      setSettings(settingsNext);
      setAutonomous(autonomousNext);
      setProcesses(processesNext);
      setRemote(remoteNext as RemoteSession[]);
      setTools(toolsNext);
    } finally {
      setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  const graph = useMemo(
    () => buildGraph({ sessions, activeId, streaming, settings, autonomous, processes, remote, tools }),
    [sessions, activeId, streaming, settings, autonomous, processes, remote, tools],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return graph.nodes.filter((node) => {
      if (kind !== 'all' && node.kind !== kind) return false;
      if (!q) return true;
      return `${node.label} ${node.detail} ${node.kind}`.toLowerCase().includes(q);
    });
  }, [graph.nodes, kind, query]);

  const selected = graph.nodes.find((node) => node.id === selectedId) || filtered[0] || graph.nodes[0] || null;
  const connected = selected ? graph.edges.filter((edge) => edge.from === selected.id || edge.to === selected.id) : [];
  const connectedNodes = connected
    .map((edge) => graph.nodes.find((node) => node.id === (edge.from === selected?.id ? edge.to : edge.from)))
    .filter(Boolean) as GraphNode[];

  const totals = useMemo(() => {
    const running = graph.nodes.filter((node) => node.status === 'running' || node.status === 'active').length;
    const issues = graph.nodes.filter((node) => node.status === 'warn' || node.status === 'error').length;
    return { running, issues };
  }, [graph.nodes]);

  return (
    <Modal open={open} onClose={onClose} title="Task Graph" icon={<Network size={15} className="text-accent" />} size="xl">
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <Stat label="Nodes" value={graph.nodes.length.toLocaleString()} icon={<Circle size={12} />} />
          <Stat label="Edges" value={graph.edges.length.toLocaleString()} icon={<GitBranch size={12} />} />
          <Stat label="Running" value={totals.running.toLocaleString()} icon={<Activity size={12} />} tone={totals.running > 0 ? 'ok' : 'neutral'} />
          <Stat label="Issues" value={totals.issues.toLocaleString()} icon={<AlertTriangle size={12} />} tone={totals.issues > 0 ? 'warn' : 'neutral'} />
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="relative min-w-0 lg:w-[340px]">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search graph"
              className="w-full h-8 pl-8 pr-2 rounded-lg bg-bg-input border border-border-subtle text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(['all', 'session', 'branch', 'routine', 'process', 'terminal', 'browser', 'tool'] as Array<NodeKind | 'all'>).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={`h-8 px-2.5 rounded-lg text-[11px] border transition capitalize ${
                  kind === k
                    ? 'bg-accent/15 border-accent/40 text-accent'
                    : 'bg-bg-panel border-border-subtle text-text-tertiary hover:text-text-primary hover:border-border'
                }`}
              >
                {k}
              </button>
            ))}
            <button
              onClick={refresh}
              className="h-8 w-8 rounded-lg border border-border-subtle bg-bg-panel hover:bg-bg-hover text-text-secondary hover:text-text-primary flex items-center justify-center transition"
              aria-label="Refresh task graph"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.85fr)] gap-4">
          <section className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
              Graph nodes ({filtered.length.toLocaleString()})
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-panel/80 max-h-[460px] overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="p-4 text-[12px] text-text-tertiary">No graph nodes match this filter.</div>
              ) : (
                filtered.map((node) => (
                  <button
                    key={node.id}
                    onClick={() => setSelectedId(node.id)}
                    className={`w-full min-h-[50px] px-3 py-2 border-b border-border-subtle last:border-b-0 text-left transition ${
                      selected?.id === node.id ? 'bg-accent/10' : 'hover:bg-bg-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <KindIcon kind={node.kind} />
                        <StatusDot status={node.status} />
                        <span className="text-[12px] font-semibold text-text-primary truncate">{node.label}</span>
                      </div>
                      <span className="text-[10px] uppercase tracking-[0.12em] text-text-muted shrink-0">
                        {node.kind}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-text-tertiary truncate">{node.detail}</div>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
              Inspector
            </div>
            {selected ? (
              <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden">
                <div className="p-3 border-b border-border-subtle">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <KindIcon kind={selected.kind} />
                        <StatusDot status={selected.status} />
                        <div className="text-sm font-semibold text-text-primary truncate">{selected.label}</div>
                      </div>
                      <div className="text-[11px] text-text-tertiary mt-1">{KIND_LABEL[selected.kind]}</div>
                    </div>
                    <span className={`shrink-0 h-6 px-2 rounded-md border text-[10px] uppercase tracking-[0.12em] ${statusClass(selected.status)}`}>
                      {selected.status}
                    </span>
                  </div>
                </div>
                <Fact label="Detail" value={selected.detail || 'none'} />
                <Fact label="Updated" value={selected.ts ? age(selected.ts) : 'unknown'} />
                {(selected.fields || []).map(([label, value]) => (
                  <Fact key={label} label={label} value={value || 'none'} mono />
                ))}

                <div className="p-3 border-t border-border-subtle">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
                    Connections ({connected.length.toLocaleString()})
                  </div>
                  {connected.length === 0 ? (
                    <div className="text-[12px] text-text-tertiary">No dependencies recorded for this node.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {connected.map((edge, index) => {
                        const other = connectedNodes[index];
                        return (
                          <div key={`${edge.from}:${edge.to}:${index}`} className="rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {other && <KindIcon kind={other.kind} />}
                                <span className="text-[11px] text-text-secondary truncate">
                                  {other?.label || 'missing node'}
                                </span>
                              </div>
                              <span className="text-[10px] text-text-muted shrink-0">{edge.label}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-[12px] text-text-tertiary">
                Open a session, routine, terminal, process, or browser tab to populate the task graph.
              </div>
            )}
          </section>
        </div>
      </div>
    </Modal>
  );
}

function buildGraph({
  sessions,
  activeId,
  streaming,
  settings,
  autonomous,
  processes,
  remote,
  tools,
}: {
  sessions: Session[];
  activeId: string | null;
  streaming: Record<string, boolean>;
  settings: Record<string, unknown>;
  autonomous: AutonomousRunStatus[];
  processes: ProcessSnapshot[];
  remote: RemoteSession[];
  tools: ToolHealthSnapshot;
}) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeIds = new Set<string>();
  const addNode = (node: GraphNode) => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };
  const addEdge = (from: string, to: string, label: string) => {
    if (!nodeIds.has(from) || !nodeIds.has(to)) return;
    edges.push({ from, to, label });
  };

  for (const session of sessions.filter((s) => !s.isArchived)) {
    const id = `session:${session.id}`;
    addNode({
      id,
      kind: 'session',
      label: session.title,
      detail: `${session.model} - ${session.messages.length} messages`,
      status: streaming[session.id] ? 'running' : session.id === activeId ? 'active' : 'idle',
      ts: session.lastActivityAt || session.updatedAt,
      fields: [
        ['Session id', session.id],
        ['Workspace', session.workspaceDir || session.cwd || 'none'],
        ['Permission', session.permissionMode],
        ['Tools', session.toolsEnabled === false ? 'off' : 'on'],
      ],
    });

    const tabs = session.previewTabs?.length ? session.previewTabs : session.previewUrl ? [session.previewUrl] : [];
    tabs.filter(Boolean).slice(0, 12).forEach((url, index) => {
      const tabId = `browser:${session.id}:${index}`;
      addNode({
        id: tabId,
        kind: 'browser',
        label: hostLabel(url),
        detail: url,
        status: index === 0 && url === session.previewUrl ? 'active' : 'idle',
        ts: session.updatedAt,
        fields: [
          ['URL', url],
          ['Session', session.title],
        ],
      });
      addEdge(id, tabId, 'browser tab');
    });
  }

  for (const session of sessions.filter((s) => !s.isArchived && s.parentSessionId)) {
    const parent = sessions.find((s) => s.id === session.parentSessionId && !s.isArchived);
    if (!parent) continue;
    const parentId = `session:${parent.id}`;
    const childId = `session:${session.id}`;
    if (!nodeIds.has(parentId) || !nodeIds.has(childId)) continue;
    const branchId = `branch:${parent.id}:${session.id}`;
    addNode({
      id: branchId,
      kind: 'branch',
      label: `${parent.title} -> ${session.title}`,
      detail: `${session.messages.length} message branch`,
      status: session.id === activeId ? 'active' : streaming[session.id] ? 'running' : 'idle',
      ts: session.createdAt || session.updatedAt,
      fields: [
        ['Parent session', parent.title],
        ['Parent id', parent.id],
        ['Child session', session.title],
        ['Child id', session.id],
        ['Fork point', 'saved parent lineage'],
      ],
    });
    addEdge(parentId, branchId, 'forked into');
    addEdge(branchId, childId, 'branch session');
  }

  const routines = safeRoutines(settings.routines);
  for (const routine of routines) {
    const run = autonomous.find((a) => a.routineId === routine.id);
    const id = `routine:${routine.id}`;
    addNode({
      id,
      kind: 'routine',
      label: routine.name,
      detail: `${routine.schedule} - ${routine.mode || 'inject'}`,
      status: routine.terminalReason === 'error' ? 'error' : run?.running ? 'running' : routine.enabled && !routine.terminalAt ? 'ok' : 'idle',
      ts: run?.lastChunkAt || routine.lastRun || routine.startedAt || routine.pausedAt || routine.terminalAt,
      fields: [
        ['Routine id', routine.id],
        ['Schedule', routine.schedule],
        ['Mode', routine.mode || 'inject'],
        ['Model', routine.model || 'default'],
        ['Terminal', routine.terminalReason || 'none'],
      ],
    });
    if (run) {
      const runId = `autonomous:${routine.id}`;
      addNode({
        id: runId,
        kind: 'autonomous',
        label: `${routine.name} run`,
        detail: run.running ? `${run.iterationsDone}/${run.maxIterations || '-'} iterations` : run.terminalReason || 'idle',
        status: run.terminalReason === 'error' ? 'error' : run.running ? 'running' : 'idle',
        ts: run.lastChunkAt || run.startedAt,
        fields: [
          ['Routine id', run.routineId],
          ['Iterations', `${run.iterationsDone}/${run.maxIterations || '-'}`],
          ['Bytes', String(run.bytesWritten || 0)],
          ['Terminal', run.terminalReason || 'none'],
        ],
      });
      addEdge(id, runId, 'run status');
    }
  }

  for (const tab of safeTerminalTabs(settings.terminalTabs)) {
    const id = `terminal:${tab.id}`;
    addNode({
      id,
      kind: 'terminal',
      label: tab.name,
      detail: tab.cwd || 'default shell cwd',
      status: 'idle',
      ts: tab.createdAt,
      fields: [
        ['Terminal id', tab.id],
        ['CWD', tab.cwd || 'default'],
      ],
    });
    const owner = sessions.find((session) => workspaceMatches(tab.cwd || '', session));
    if (owner) addEdge(`session:${owner.id}`, id, 'workspace terminal');
  }

  for (const process of processes) {
    const id = `process:${process.id}`;
    addNode({
      id,
      kind: 'process',
      label: process.name || process.id,
      detail: process.command,
      status: process.status === 'running' ? 'running' : process.exitCode === 0 ? 'idle' : 'warn',
      ts: process.startedAt,
      fields: [
        ['Process id', process.id],
        ['PID', process.pid == null ? 'none' : String(process.pid)],
        ['CWD', process.cwd || 'none'],
        ['Exit', process.exitCode == null ? 'running' : String(process.exitCode)],
        ['Output bytes', process.outputBytes.toLocaleString()],
      ],
    });
    const owner = sessions.find((session) => workspaceMatches(process.cwd || '', session));
    if (owner) addEdge(`session:${owner.id}`, id, 'workspace process');
  }

  for (const item of remote) {
    const id = `remote:${item.id}`;
    addNode({
      id,
      kind: 'remote',
      label: item.sessionUrl ? hostLabel(item.sessionUrl) : item.id,
      detail: item.error || item.status,
      status: item.status === 'live' ? 'running' : item.status === 'error' ? 'error' : 'idle',
      ts: item.startedAt,
      fields: [
        ['Remote id', item.id],
        ['CAB session', item.cabSessionId || 'none'],
        ['CWD', item.cwd || 'none'],
      ],
    });
    if (item.cabSessionId) addEdge(`session:${item.cabSessionId}`, id, 'remote control');
  }

  const transcriptRuns = recentTranscriptToolCalls(sessions);
  for (const run of transcriptRuns) {
    const id = `toolcall:${run.sessionId}:${run.call.id}`;
    const isEdit = run.call.name === 'write_file' || run.call.name === 'edit_file';
    addNode({
      id,
      kind: 'tool',
      label: run.call.name,
      detail: isEdit ? fileEditDetail(run.call) : summarizeResult(run.call.result || ''),
      status: run.call.inProgress ? 'running' : isToolError(run.call.result) ? 'error' : 'ok',
      ts: run.ts,
      fields: [
        ['Tool id', run.call.id],
        ['Session', run.sessionTitle],
        ['Input', preview(run.call.input)],
        ['Result', preview(run.call.result || '')],
      ],
    });
    addEdge(`session:${run.sessionId}`, id, isEdit ? 'file edit' : 'tool call');
  }

  for (const run of tools.recent.slice(0, 40)) {
    const id = `toolrun:${run.id}`;
    addNode({
      id,
      kind: 'tool',
      label: run.name,
      detail: run.error || `${run.permissionMode} - ${formatMs(run.latencyMs)}`,
      status: run.ok ? 'ok' : 'error',
      ts: run.ts,
      fields: [
        ['Run id', run.id],
        ['Permission', run.permissionMode],
        ['Risk', run.risk],
        ['Input', run.inputPreview],
        ['Result', run.resultPreview],
      ],
    });
    if (run.sessionId) addEdge(`session:${run.sessionId}`, id, 'live tool run');
  }

  nodes.sort((a, b) => statusWeight(b.status) - statusWeight(a.status) || (b.ts || 0) - (a.ts || 0) || a.label.localeCompare(b.label));
  return { nodes, edges };
}

function safeRoutines(value: unknown): Routine[] {
  return Array.isArray(value) ? value.filter((r): r is Routine => !!r && typeof r.id === 'string' && typeof r.name === 'string') : [];
}

function safeTerminalTabs(value: unknown): TerminalTab[] {
  return Array.isArray(value) ? value.filter((t): t is TerminalTab => !!t && typeof t.id === 'string' && typeof t.name === 'string').slice(0, 16) : [];
}

function recentTranscriptToolCalls(sessions: Session[]) {
  const out: Array<{ sessionId: string; sessionTitle: string; ts: number; call: ToolCall }> = [];
  for (const session of sessions) {
    for (const msg of session.messages) {
      for (const call of msg.toolCalls || []) {
        out.push({ sessionId: session.id, sessionTitle: session.title, ts: msg.ts, call });
      }
    }
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, 80);
}

function workspaceMatches(cwd: string, session: Session) {
  if (!cwd) return false;
  const a = normalizePath(cwd);
  const b = normalizePath(session.workspaceDir || session.cwd || '');
  return !!a && !!b && (a === b || a.startsWith(`${b}\\`) || b.startsWith(`${a}\\`));
}

function normalizePath(value: string) {
  return value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function fileEditDetail(call: ToolCall) {
  const input = call.input && typeof call.input === 'object' ? (call.input as Record<string, unknown>) : {};
  return String(input.path || input.file || call.result || 'file edit');
}

function summarizeResult(result: string) {
  return preview(result).replace(/\s+/g, ' ').slice(0, 120) || 'tool call';
}

function isToolError(result?: string) {
  return /^(error|tool error|permission denied|no response)/i.test(String(result || '').trim());
}

function preview(value: unknown) {
  let text = '';
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2);
  } catch {
    text = String(value || '');
  }
  return text.length > 500 ? `${text.slice(0, 500)} [truncated]` : text;
}

function statusWeight(status: NodeStatus) {
  return status === 'error' ? 5 : status === 'warn' ? 4 : status === 'running' ? 3 : status === 'active' ? 2 : status === 'ok' ? 1 : 0;
}

function Stat({ label, value, icon, tone = 'neutral' }: { label: string; value: string; icon: React.ReactNode; tone?: 'neutral' | 'ok' | 'warn' }) {
  const toneClass = tone === 'ok' ? 'text-success' : tone === 'warn' ? 'text-warn' : 'text-text-muted';
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
      <div className={`flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] font-semibold ${toneClass}`}>
        {icon}
        {label}
      </div>
      <div className="text-sm font-mono font-semibold text-text-primary mt-1 tabular-nums">{value}</div>
    </div>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-h-[38px] px-3 py-2 border-t border-border-subtle flex items-center justify-between gap-3">
      <div className="text-[11px] text-text-muted shrink-0">{label}</div>
      <div className={`text-[11px] text-text-secondary text-right min-w-0 truncate ${mono ? 'font-mono tabular-nums' : ''}`} title={value}>
        {value}
      </div>
    </div>
  );
}

function KindIcon({ kind }: { kind: NodeKind }) {
  const cls = 'text-text-tertiary shrink-0';
  if (kind === 'session') return <MessageSquare size={13} className={cls} />;
  if (kind === 'branch') return <GitBranch size={13} className={cls} />;
  if (kind === 'browser') return <Globe2 size={13} className={cls} />;
  if (kind === 'routine') return <CalendarClock size={13} className={cls} />;
  if (kind === 'autonomous') return <Bot size={13} className={cls} />;
  if (kind === 'terminal') return <Terminal size={13} className={cls} />;
  if (kind === 'process') return <Activity size={13} className={cls} />;
  if (kind === 'remote') return <Network size={13} className={cls} />;
  return <Wrench size={13} className={cls} />;
}

function StatusDot({ status }: { status: NodeStatus }) {
  const color =
    status === 'error'
      ? 'bg-danger'
      : status === 'warn'
        ? 'bg-warn'
        : status === 'running' || status === 'active'
          ? 'bg-accent'
          : status === 'ok'
            ? 'bg-success'
            : 'bg-text-muted';
  return <span className={`h-2 w-2 rounded-full ${color} shrink-0`} />;
}

function statusClass(status: NodeStatus) {
  if (status === 'error') return 'border-danger/30 bg-danger/10 text-danger';
  if (status === 'warn') return 'border-warn/30 bg-warn/10 text-warn';
  if (status === 'running' || status === 'active') return 'border-accent/30 bg-accent/10 text-accent';
  if (status === 'ok') return 'border-success/30 bg-success/10 text-success';
  return 'border-border-subtle bg-bg-input text-text-tertiary';
}

function hostLabel(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' ? u.pathname.split(/[\\/]/).pop() || 'file' : u.hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 80);
  }
}

function age(ts: number) {
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function formatMs(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}
