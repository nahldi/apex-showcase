import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  Compass,
  Cpu,
  FolderOpen,
  RefreshCw,
  Server,
  Shield,
  Wrench,
} from 'lucide-react';
import { Modal } from './Modal';
import { useSessions } from '../stores/sessions';
import { contextWindowFor, providerForModel, providerLabel } from '../lib/models';
import { contextTokensFromUsage } from '../lib/cost';
import type {
  AIProvider,
  AppFile,
  AuthStatus,
  AutonomousRunStatus,
  Message,
  OpenAIAuthStatus,
  RoutineRunStats,
  Session,
} from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface ChannelInfo {
  channel: 'prod' | 'dev';
  displayName: string;
  version: string;
  buildId?: string;
  sourceCommit?: string | null;
}

interface GitSummary {
  branch: string | null;
  ahead: number;
  behind: number;
  dirty: number;
  added: number;
  removed: number;
}

interface McpStatus {
  name: string;
  running: boolean;
  tools: number;
  ready: boolean;
}

interface OrientationSnapshot {
  loading: boolean;
  tools: Array<{ name: string; description: string }>;
  mcp: McpStatus[];
  memory: AppFile[];
  git: GitSummary | null;
  channel: ChannelInfo | null;
  routine: RoutineRunStats | null;
  autonomous: AutonomousRunStatus[];
  claude: AuthStatus | null;
  openai: OpenAIAuthStatus | null;
  errors: string[];
}

const EMPTY_SNAPSHOT: OrientationSnapshot = {
  loading: false,
  tools: [],
  mcp: [],
  memory: [],
  git: null,
  channel: null,
  routine: null,
  autonomous: [],
  claude: null,
  openai: null,
  errors: [],
};

export function AgentOrientationModal({ open, onClose }: Props) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const active = useMemo(() => sessions.find((s) => s.id === activeId) || sessions[0] || null, [sessions, activeId]);
  const [snapshot, setSnapshot] = useState<OrientationSnapshot>(EMPTY_SNAPSHOT);

  const workspace = active?.workspaceDir || active?.cwd || '';

  const refresh = useCallback(async () => {
    if (!open) return;
    setSnapshot((s) => ({ ...s, loading: true, errors: [] }));
    const next: OrientationSnapshot = { ...EMPTY_SNAPSHOT, loading: false };
    const jobs = {
      tools: window.api.agentTools.list(),
      mcp: window.api.mcp.status(),
      memory: window.api.memory.list(),
      channel: window.api.app.channelInfo(),
      routine: window.api.routine.stats(),
      autonomous: window.api.autonomous.list(),
      claude: window.api.auth.status(),
      openai: window.api.openai.status(),
      git: workspace ? window.api.git.summary(workspace) : Promise.resolve(null),
    };
    const results = await Promise.allSettled(Object.values(jobs));
    const keys = Object.keys(jobs) as Array<keyof typeof jobs>;
    results.forEach((result, index) => {
      const key = keys[index];
      if (result.status === 'rejected') {
        next.errors.push(`${key}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        return;
      }
      switch (key) {
        case 'tools':
          next.tools = result.value as OrientationSnapshot['tools'];
          break;
        case 'mcp':
          next.mcp = result.value as McpStatus[];
          break;
        case 'memory':
          next.memory = result.value as AppFile[];
          break;
        case 'channel':
          next.channel = result.value as ChannelInfo;
          break;
        case 'routine':
          next.routine = result.value as RoutineRunStats;
          break;
        case 'autonomous':
          next.autonomous = result.value as AutonomousRunStatus[];
          break;
        case 'claude':
          next.claude = result.value as AuthStatus;
          break;
        case 'openai':
          next.openai = result.value as OpenAIAuthStatus;
          break;
        case 'git':
          next.git = result.value as GitSummary | null;
          break;
      }
    });
    setSnapshot(next);
  }, [open, workspace]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, active?.id, refresh]);

  const provider = (active?.provider || providerForModel(active?.model)) as AIProvider;
  const context = useMemo(() => contextSnapshot(active), [active]);
  const browserUrl = active?.previewUrl || active?.previewTabs?.find(Boolean) || '';
  const runningMcp = snapshot.mcp.filter((s) => s.running).length;
  const readyMcp = snapshot.mcp.filter((s) => s.ready).length;
  const runningTasks = snapshot.autonomous.filter((s) => s.running).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Agent Orientation"
      icon={<Compass size={15} className="text-accent" />}
      size="xl"
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-text-primary truncate">
              {active?.title || 'No active session'}
            </div>
            <div className="text-[11px] text-text-tertiary mt-0.5 truncate">
              {workspace || 'No workspace selected'}
            </div>
          </div>
          <button
            onClick={refresh}
            className="h-8 px-2.5 rounded-lg border border-border-subtle bg-bg-panel hover:border-border hover:bg-bg-hover text-[11px] text-text-secondary hover:text-text-primary flex items-center gap-1.5 transition shrink-0"
            aria-label="Refresh orientation"
          >
            <RefreshCw size={12} className={snapshot.loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
          <Metric
            label="Provider"
            value={providerLabel(provider)}
            detail={active?.model || 'No model'}
            icon={<Bot size={12} />}
            tone={provider === 'openai' ? 'codex' : 'accent'}
          />
          <Metric
            label="Context"
            value={`${Math.round(context.pct * 100)}%`}
            detail={`${compact(context.tokens)} / ${compact(context.cap)} latest turn`}
            icon={<Activity size={12} />}
            ringPct={context.pct}
            tone={provider === 'openai' ? 'codex' : 'accent'}
          />
          <Metric
            label="Permissions"
            value={labelPermission(active?.permissionMode)}
            detail={active?.toolsEnabled === false ? 'Tools off' : 'Tools on'}
            icon={<Shield size={12} />}
            tone={active?.permissionMode === 'bypassPermissions' || active?.permissionMode === 'dontAsk' ? 'warn' : 'neutral'}
          />
          <Metric
            label="Channel"
            value={snapshot.channel?.channel === 'dev' ? 'Dev' : 'Prod'}
            detail={snapshot.channel ? `${snapshot.channel.version}${snapshot.channel.buildId ? ` - ${short(snapshot.channel.buildId)}` : ''}` : 'Loading'}
            icon={<Cpu size={12} />}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Section title="Session" icon={<Compass size={13} />}>
            <Fact label="App view" value={active?.appView || 'standard'} />
            <Fact label="Messages" value={(active?.messages.length || 0).toLocaleString()} />
            <Fact label="Session id" value={short(active?.id)} mono />
            <Fact label="Provider continuity" value={providerContinuity(active, provider)} mono />
            <Fact label="Code file" value={active?.codeFile || 'none'} mono />
          </Section>

          <Section title="Environment" icon={<FolderOpen size={13} />}>
            <Fact label="Workspace" value={workspace || 'none'} mono />
            <Fact label="Git" value={gitLabel(snapshot.git)} />
            <Fact label="Browser" value={browserUrl ? hostLabel(browserUrl) : 'no page'} mono />
            <Fact label="Open tabs" value={(active?.previewTabs?.filter(Boolean).length || (active?.previewUrl ? 1 : 0)).toLocaleString()} />
            <Fact label="Build" value={snapshot.channel?.sourceCommit ? short(snapshot.channel.sourceCommit) : snapshot.channel?.displayName || 'unknown'} mono />
          </Section>

          <Section title="Capabilities" icon={<Wrench size={13} />}>
            <Fact label="App tools" value={`${snapshot.tools.length.toLocaleString()} available`} />
            <Fact label="Tool sample" value={snapshot.tools.slice(0, 4).map((t) => t.name).join(', ') || 'none'} mono />
            <Fact label="MCP servers" value={`${readyMcp}/${snapshot.mcp.length} ready - ${runningMcp} running`} />
            <Fact label="Memory files" value={snapshot.memory.length.toLocaleString()} />
            <Fact label="Routine budget" value={snapshot.routine ? `${snapshot.routine.remaining}/${snapshot.routine.cap} remaining today` : 'unknown'} />
          </Section>

          <Section title="Provider Auth" icon={<Server size={13} />}>
            <StatusRow
              name="Claude"
              signedIn={!!snapshot.claude?.signedIn}
              detail={claudeAuthDetail(snapshot.claude)}
            />
            <StatusRow
              name="Codex / OpenAI"
              signedIn={!!snapshot.openai?.signedIn}
              detail={snapshot.openai?.email || snapshot.openai?.planType || snapshot.openai?.mode || (snapshot.openai ? 'available' : 'loading')}
              codex
            />
            <Fact label="OpenAI mode" value={snapshot.openai?.mode || 'unknown'} />
            <Fact label="Running tasks" value={runningTasks > 0 ? `${runningTasks} autonomous run${runningTasks === 1 ? '' : 's'}` : 'none active'} />
          </Section>
        </div>

        {snapshot.errors.length > 0 && (
          <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] text-text-tertiary flex gap-2">
            <AlertTriangle size={13} className="text-danger shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold text-danger">Some orientation probes failed</div>
              <div className="mt-1 space-y-0.5 font-mono break-all">
                {snapshot.errors.slice(0, 3).map((e) => (
                  <div key={e}>{e}</div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function contextSnapshot(session: Session | null) {
  if (!session) return { tokens: 0, cap: 200_000, pct: 0 };
  const reportedCap = [...session.messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.usage?.context_window)?.usage?.context_window;
  const cap = reportedCap || contextWindowFor(session.model);
  let tokens = 0;
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const m: Message = session.messages[i];
    if (m.role === 'assistant' && m.usage) {
	      const t = contextTokensFromUsage(m.usage, session.model);
      if (t) {
        tokens = t;
        break;
      }
    }
  }
  return { tokens, cap, pct: cap > 0 ? Math.min(1, tokens / cap) : 0 };
}

function providerContinuity(session: Session | null, provider: AIProvider) {
  if (!session) return 'none';
  if (provider === 'openai') {
    const state = session.providerState?.openai;
    return state?.codexThreadId ? `thread ${short(state.codexThreadId)}` : 'pending first Codex turn';
  }
  return session.cliSessionId ? `session ${short(session.cliSessionId)}` : 'app transcript';
}

function labelPermission(mode?: string) {
  if (!mode || mode === 'default') return 'Default';
  if (mode === 'acceptEdits') return 'Accept edits';
  if (mode === 'bypassPermissions') return 'Bypass';
  if (mode === 'dontAsk') return "Don't ask";
  return mode;
}

function gitLabel(git: GitSummary | null) {
  if (!git) return 'not a git workspace';
  const parts = [git.branch || 'detached'];
  if (git.dirty > 0) parts.push(`${git.dirty} dirty`);
  if (git.ahead > 0) parts.push(`${git.ahead} ahead`);
  if (git.behind > 0) parts.push(`${git.behind} behind`);
  return parts.join(' - ');
}

function claudeAuthDetail(auth: AuthStatus | null) {
  if (!auth) return 'loading';
  if (!auth.signedIn) return 'not signed in';
  if (auth.scope) return `scope ${auth.scope}`;
  if (auth.expiresAt) return `expires ${new Date(auth.expiresAt).toLocaleDateString()}`;
  return 'available';
}

function hostLabel(url: string) {
  try {
    const u = new URL(url);
    return `${u.protocol === 'file:' ? 'file' : u.hostname.replace(/^www\./, '')}${u.pathname && u.pathname !== '/' ? u.pathname.slice(0, 34) : ''}`;
  } catch {
    return url;
  }
}

function compact(n: number) {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

function short(v?: string | null) {
  if (!v) return 'none';
  return v.length > 12 ? `${v.slice(0, 7)}...${v.slice(-4)}` : v;
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
        {icon}
        {title}
      </div>
      <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden">{children}</div>
    </section>
  );
}

function Fact({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-h-[38px] px-3 py-2 border-b border-border-subtle last:border-b-0 flex items-center justify-between gap-3">
      <div className="text-[11px] text-text-muted shrink-0">{label}</div>
      <div
        className={`text-[11px] text-text-secondary text-right min-w-0 truncate ${mono ? 'font-mono tabular-nums' : ''}`}
        title={typeof value === 'string' ? value : undefined}
      >
        {value}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
  ringPct,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  ringPct?: number;
  tone?: 'neutral' | 'accent' | 'codex' | 'warn';
}) {
  const color =
    tone === 'codex' ? '#10a37f' : tone === 'warn' ? 'rgb(var(--warn-rgb))' : tone === 'accent' ? 'rgb(var(--accent-rgb))' : 'rgb(var(--text-muted-rgb))';
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-text-muted font-semibold">
            {icon}
            {label}
          </div>
          <div className="text-sm font-semibold text-text-primary mt-1 truncate">{value}</div>
          <div className="text-[11px] text-text-tertiary mt-0.5 truncate" title={detail}>
            {detail}
          </div>
        </div>
        {ringPct !== undefined && <MiniRing pct={ringPct} color={color} label={label} />}
      </div>
    </div>
  );
}

function MiniRing({ pct, color, label }: { pct: number; color: string; label: string }) {
  const fill = Math.max(0, Math.min(1, pct));
  const percent = Math.round(fill * 100);
  return (
    <div
      className="h-9 w-9 rounded-full p-[3px] shrink-0"
      style={{ background: `conic-gradient(${color} ${fill * 360}deg, rgb(var(--bg-elevated-rgb)) 0deg)` }}
      role="progressbar"
      aria-label={`${label} ${percent}%`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className="h-full w-full rounded-full bg-bg-base border border-border-subtle flex items-center justify-center text-[10px] font-mono font-semibold text-text-secondary">
        {percent}
      </div>
    </div>
  );
}

function StatusRow({ name, signedIn, detail, codex }: { name: string; signedIn: boolean; detail: string; codex?: boolean }) {
  return (
    <div className="min-h-[38px] px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        {signedIn ? (
          <CheckCircle2 size={13} className={codex ? 'text-[#10a37f]' : 'text-success'} />
        ) : (
          <Clock3 size={13} className="text-text-muted" />
        )}
        <span className="text-[11px] text-text-secondary">{name}</span>
      </div>
      <span className="text-[11px] text-text-muted truncate min-w-0 text-right" title={detail}>
        {signedIn ? detail : 'not signed in'}
      </span>
    </div>
  );
}
