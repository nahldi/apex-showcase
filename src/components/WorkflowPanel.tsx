import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Globe,
  Loader2,
  Network,
  Send,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { GlobalAgentRosterEntry, InterruptedWorker, WorkflowEvent } from '../types';
import { providerForModel } from '../lib/models';
import { useSessions, sessionsListEqual } from '../stores/sessions';
import { summarizeTool } from './chat/toolMeta';
import { Button, focusRing } from './ui';
import {
  LiquidGlassStatus,
  ProofPress,
  motionPhaseFromWorkflow,
  motionPhaseForTool,
  proofStateForOutcome,
  type MotionPhase,
} from './motion';

interface WorkflowPanelProps {
  sessionId?: string;
  onClose?: () => void;
                                                                                  
  onJumpToUrl?: (url: string, sessionId?: string) => void;
}

interface ToolCall {
  callId: number;
  tool: string;
  input?: string;
  result?: string;
  ok?: boolean;
  durationMs?: number;
  ts: number;
  pending: boolean;
}
interface BrowserActivity {
  action: string;
  url?: string;
  tabIndex?: number;
  ts: number;
}

interface AgentState {
  agentId: string;
  parentSessionId?: string;
  title: string;
  agentType?: string;
  model?: string;
                                                                                                
  provider?: string;
                                                                                            
  effort?: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  motionPhase: MotionPhase;
  thoughts: string;
  output: string;
  tools: ToolCall[];
  toolsByCall: Map<number, ToolCall>;
  browser: BrowserActivity[];
  currentRound?: number;
  roundBaseThoughts: string;
  roundBaseOutput: string;
  roundBaseTools: ToolCall[];
  roundBaseToolsByCall: Map<number, ToolCall>;
  roundBaseBrowser: BrowserActivity[];
                                                                          
  steers: SteerMsg[];
  startedTs: number;
  durationMs?: number;
  tokens?: number;
  ok?: boolean;
  lastTs: number;
}
interface SteerMsg {
  text: string;
  ts: number;
}

const THOUGHT_CAP = 4000;
const TOOL_CAP = 60;
const STEER_CAP = 30;
                                                                              
                                                                                    
const FINISHED_CAP = 40;

function capTail(value: string): string {
  if (value.length <= THOUGHT_CAP) return value;
  return value.slice(value.length - THOUGHT_CAP);
}

                                                                                 
                                                                                 
                                                        
function friendlyModelLabel(model?: string): string | undefined {
  if (!model) return undefined;
  const m = model.trim();
  const exact: Record<string, string> = {
    'claude-opus-5': 'Opus 5',
    'claude-opus-4-8': 'Opus 4.8',
    'claude-fable-5': 'Fable 5',
    'claude-mythos-5': 'Mythos 5',
    'gpt-5.6-sol': 'GPT-5.6 Sol',
    'gpt-5.6-terra': 'GPT-5.6 Terra',
    'gpt-5.6-luna': 'GPT-5.6 Luna',
    'gpt-5.5': 'GPT-5.5',
    'gpt-5.5-codex': 'GPT-5.5 Codex',
    'grok-4.3': 'Grok',
    'kimi-k3': 'Kimi K3',
    'kimi-k2.7-code': 'Kimi K2.7 Code',
    'kimi-k2.7-code-highspeed': 'Kimi K2.7 Code Highspeed',
    'kimi-k2.6': 'Kimi K2.6',
  };
  if (exact[m]) return exact[m];
  const lower = m.toLowerCase();
                                                             
  if (lower.startsWith('claude-opus')) return 'Opus';
  if (lower.startsWith('claude-fable')) return 'Fable';
  if (lower.startsWith('claude-mythos')) return 'Mythos';
  if (lower.startsWith('claude-sonnet')) return 'Sonnet';
  if (lower.startsWith('claude-haiku')) return 'Haiku';
  if (lower.startsWith('gpt-')) return m.replace(/^gpt-/i, 'GPT-');
  if (lower.startsWith('grok')) return 'Grok';
  if (lower.startsWith('kimi-')) return m.replace(/^kimi-/i, 'Kimi ');
  return m;
}

                                                                             
                                                                             
                                                                              
                                                                               
                                                   
function providerDotColor(provider?: string, model?: string): string {
  const raw = (provider || '').toLowerCase();
                                                                      
  if (!raw && !model) return 'rgb(var(--text-tertiary-rgb))';                               
                                                                                         
                                                                                 
  const KNOWN = new Set(['claude', 'openai', 'bedrock', 'vertex', 'xai', 'moonshot']);
  const p = KNOWN.has(raw) ? raw : raw === 'grok' ? 'xai' : providerForModel(raw || model);
  switch (p) {
    case 'claude':
      return 'rgb(var(--provider-claude-rgb))';
    case 'openai':
      return 'rgb(var(--provider-openai-rgb))';
    case 'bedrock':
      return 'rgb(var(--provider-bedrock-rgb))';
    case 'vertex':
      return 'rgb(var(--provider-vertex-rgb))';
    case 'xai':
      return 'rgb(var(--provider-xai-rgb))';
    case 'moonshot':
      return 'rgb(var(--provider-moonshot-rgb))';
    default:
      return 'rgb(var(--text-tertiary-rgb))';                               
  }
}
type RecoveryActionState = {
  action: 'resume' | 'dismiss';
  phase: 'pending' | 'success' | 'error';
  message: string;
};

                                                                              
                                                                                  
function reduceEvent(prev: Map<string, AgentState>, ev: WorkflowEvent, cloneMap = true): Map<string, AgentState> {
  const next = cloneMap ? new Map(prev) : prev;
  const existing = next.get(ev.agentId);
                                                                                   
                                                                                  
  const evx = ev as WorkflowEvent & { provider?: string; effort?: string };

  const base: AgentState = existing ?? {
    agentId: ev.agentId,
    parentSessionId: ev.parentSessionId,
    title: ev.title || ev.agentType || 'Sub-agent',
    agentType: ev.agentType,
    model: ev.model,
    provider: evx.provider,
    effort: evx.effort,
    status: 'running',
    motionPhase: 'queued',
    thoughts: '',
    output: '',
    tools: [],
    toolsByCall: new Map(),
    browser: [],
    roundBaseThoughts: '',
    roundBaseOutput: '',
    roundBaseTools: [],
    roundBaseToolsByCall: new Map(),
    roundBaseBrowser: [],
    steers: [],
    startedTs: ev.ts,
    lastTs: ev.ts,
  };

  const agent: AgentState = {
    ...base,
    parentSessionId: ev.parentSessionId ?? base.parentSessionId,
    agentType: ev.agentType ?? base.agentType,
    model: ev.model ?? base.model,
    provider: evx.provider ?? base.provider,
    effort: evx.effort ?? base.effort,
    title: ev.title || base.title,
    lastTs: ev.ts,
                                                                                
                                                                               
                                          
    toolsByCall: base.toolsByCall,
    tools: base.tools,
    steers: base.steers,
    motionPhase: motionPhaseFromWorkflow(ev),
  };

                                                                         
                                                                                
  const phase = ev.phase as WorkflowEvent['phase'] | 'tokens' | 'steer';
  switch (phase) {
    case 'start':
      agent.status = 'running';
      agent.startedTs = ev.ts;
      break;
    case 'snapshot': {
      const snapshot = ev.snapshot;
      if (!snapshot) break;
      const tools = snapshot.tools.slice(-TOOL_CAP);
      const toolsByCall = new Map(tools.map((tool) => [tool.callId, tool]));
      agent.output = capTail(snapshot.output);
      agent.thoughts = capTail(snapshot.thoughts);
      agent.tools = tools;
      agent.toolsByCall = toolsByCall;
      agent.browser = snapshot.browser.slice(-TOOL_CAP);
      agent.steers = snapshot.steer.slice(-STEER_CAP);
      agent.currentRound = ev.round;
      agent.roundBaseOutput = agent.output;
      agent.roundBaseThoughts = agent.thoughts;
      agent.roundBaseTools = tools.slice();
      agent.roundBaseToolsByCall = new Map(toolsByCall);
      agent.roundBaseBrowser = agent.browser.slice();
      break;
    }
    case 'round':
      if (typeof ev.round === 'number') {
        agent.currentRound = ev.round;
        agent.roundBaseThoughts = agent.thoughts;
        agent.roundBaseOutput = agent.output;
        agent.roundBaseTools = agent.tools.slice();
        agent.roundBaseToolsByCall = new Map(agent.toolsByCall);
        agent.roundBaseBrowser = agent.browser.slice();
      }
      break;
    case 'reset':
      if (typeof ev.round === 'number' && ev.round === agent.currentRound) {
        agent.thoughts = agent.roundBaseThoughts;
        agent.output = agent.roundBaseOutput;
        agent.tools = agent.roundBaseTools.slice();
        agent.toolsByCall = new Map(agent.roundBaseToolsByCall);
        agent.browser = agent.roundBaseBrowser.slice();
      }
      break;
    case 'thinking':
      if (ev.text) agent.thoughts = capTail(agent.thoughts + ev.text);
      break;
    case 'text':
      if (ev.text) agent.output = capTail(agent.output + ev.text);
      break;
    case 'tool': {
      const call: ToolCall = {
        callId: ev.callId ?? agent.tools.length + 1,
        tool: ev.tool || 'tool',
        input: ev.toolInput,
        ts: ev.ts,
        pending: true,
      };
      agent.tools = [...agent.tools, call].slice(-TOOL_CAP);
                                                                            
                                                                                  
                                                                               
                                                                            
      const nextByCall = new Map(agent.toolsByCall);
      nextByCall.set(call.callId, call);
      if (nextByCall.size > agent.tools.length) {
        const live = new Set(agent.tools.map((t) => t.callId));
        for (const key of nextByCall.keys()) if (!live.has(key)) nextByCall.delete(key);
      }
      agent.toolsByCall = nextByCall;
      break;
    }
    case 'tool_result': {
      const id = ev.callId;
      const existingCall = id != null ? agent.toolsByCall.get(id) : undefined;
      if (existingCall) {
        const updated: ToolCall = {
          ...existingCall,
          result: ev.toolResult,
          ok: ev.ok,
          durationMs: ev.durationMs,
          pending: false,
        };
        agent.toolsByCall = new Map(agent.toolsByCall);
        agent.toolsByCall.set(updated.callId, updated);
        agent.tools = agent.tools.map((t) => (t.callId === updated.callId ? updated : t));
      }
      break;
    }
    case 'browser': {
      const act: BrowserActivity = {
        action: ev.tool || 'navigate',
        url: ev.text || undefined,
        tabIndex: ev.tabIndex,
        ts: ev.ts,
      };
      agent.browser = [...agent.browser, act].slice(-40);
      break;
    }
    case 'tokens':
                                                                                  
      if (typeof ev.tokens === 'number') agent.tokens = ev.tokens;
      break;
    case 'steer':
                                                                              
      if (ev.text) agent.steers = [...agent.steers, { text: ev.text, ts: ev.ts }].slice(-STEER_CAP);
      break;
    case 'done':
      agent.status = 'done';
      agent.durationMs = ev.durationMs ?? agent.durationMs;
      agent.tokens = ev.tokens ?? agent.tokens;
      agent.ok = ev.ok ?? true;
      break;
    case 'error':
      agent.status = 'error';
      agent.durationMs = ev.durationMs ?? agent.durationMs;
      agent.tokens = ev.tokens ?? agent.tokens;
      agent.ok = false;
      break;
    default:
      break;
  }

  next.set(ev.agentId, agent);
  return next;
}

                                                                        
                                                                                
                                                                              
                                                                                
                                                                                 
                                                                              
                                                                               
function seedFromRoster(prev: Map<string, AgentState>, roster: GlobalAgentRosterEntry[]): Map<string, AgentState> {
  let next: Map<string, AgentState> | null = null;
  for (const r of roster) {
    const id = r.agentId || r.jobId;
    if (!id || (next ?? prev).has(id)) continue;
    if (!next) next = new Map(prev);
    next.set(id, {
      agentId: id,
      parentSessionId: r.parentSessionId || undefined,
      title: r.title || 'Sub-agent',
      agentType: 'subagent',
      model: r.model || undefined,
      provider: r.provider || undefined,
      effort: r.effort || undefined,
      status: 'running',
      motionPhase: 'queued',
      thoughts: '',
      output: '',
      tools: [],
      toolsByCall: new Map(),
      browser: [],
      roundBaseThoughts: '',
      roundBaseOutput: '',
      roundBaseTools: [],
      roundBaseToolsByCall: new Map(),
      roundBaseBrowser: [],
      steers: [],
      startedTs: r.startedAt || Date.now(),
      lastTs: r.startedAt || Date.now(),
    });
  }
  return next ?? prev;
}

                                                                            
                                                                              
                                                                         
                                                                              
                                                                                 
function reconcileWithRoster(
  prev: Map<string, AgentState>,
  roster: GlobalAgentRosterEntry[],
): Map<string, AgentState> {
  const liveIds = new Set<string>();
  for (const entry of roster) {
    if (entry.agentId) liveIds.add(entry.agentId);
    if (entry.jobId) liveIds.add(entry.jobId);
  }

  let next = seedFromRoster(prev, roster);
  let changed = next !== prev;
  for (const [agentId, agent] of next) {
    if (agent.status !== 'running' || liveIds.has(agentId)) continue;
    if (!changed) {
      next = new Map(next);
      changed = true;
    }
    const endedAt = Date.now();
    next.set(agentId, {
      ...agent,
      status: 'stopped',
      motionPhase: 'stopped',
      lastTs: endedAt,
      durationMs: agent.durationMs ?? Math.max(0, endedAt - agent.startedTs),
    });
  }
  return changed ? capFinishedAgents(next) : next;
}

function settleWorkflowAgentStopped(previous: Map<string, AgentState>, agentId: string, endedAt = Date.now()): Map<string, AgentState> {
  const agent = previous.get(agentId);
  if (!agent || agent.status !== 'running') return previous;
  const next = new Map(previous);
  next.set(agentId, {
    ...agent,
    status: 'stopped',
    motionPhase: 'stopped',
    lastTs: endedAt,
    durationMs: agent.durationMs ?? Math.max(0, endedAt - agent.startedTs),
  });
  return capFinishedAgents(next);
}

                                                                      
                                                                                
                                                                      
function capFinishedAgents(map: Map<string, AgentState>): Map<string, AgentState> {
  const finished: AgentState[] = [];
  for (const a of map.values()) {
    if (a.status !== 'running') finished.push(a);
  }
  if (finished.length <= FINISHED_CAP) return map;
  finished.sort((a, b) => a.lastTs - b.lastTs);
  const evict = finished.slice(0, finished.length - FINISHED_CAP);
  const next = new Map(map);
  for (const a of evict) next.delete(a.agentId);
  return next;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}

function formatTokens(n: number): string {
  if (n < 1000) return `${n}`;
  return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
}

                                                                  
function uniqueBrowserPages(browser: BrowserActivity[]): BrowserActivity[] {
  const seen = new Set<string>();
  const out: BrowserActivity[] = [];
  for (const b of browser) {
    if (!b.url) continue;
    if (seen.has(b.url)) continue;
    seen.add(b.url);
    out.push(b);
  }
  return out;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url.length > 36 ? url.slice(0, 36) + '…' : url;
  }
}

function StatusDot({ status, phase }: { status: AgentState['status']; phase: MotionPhase }) {
  if (status === 'running') {
    return <LiquidGlassStatus compact phase={phase} className="shrink-0" />;
  }
  if (status === 'done') {
    return (
      <span className="flex h-2.5 w-2.5 shrink-0 items-center justify-center text-success" role="img" aria-label="done">
        <Check size={12} strokeWidth={3} aria-hidden="true" />
      </span>
    );
  }
  if (status === 'stopped') {
    return (
      <span className="flex h-2.5 w-2.5 shrink-0 items-center justify-center text-text-muted" role="img" aria-label="stopped">
        <Square size={9} fill="currentColor" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex h-2.5 w-2.5 shrink-0 items-center justify-center text-danger" role="img" aria-label="failed">
      <AlertTriangle size={12} strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}

function ElapsedLabel({ agent }: { agent: AgentState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (agent.status !== 'running') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [agent.status]);
  const ms =
    agent.status === 'running'
      ? Math.max(0, now - agent.startedTs)
      : agent.durationMs ?? Math.max(0, agent.lastTs - agent.startedTs);
  return <span className="tabular-nums">{formatDuration(ms)}</span>;
}

function ToolRow({ call }: { call: ToolCall }) {
                                                                             
                                                                              
                                                                                
                                                                         
  const nativeViaApex = /^codex_/i.test(call.tool || '');
  const { label: nativeLabel } = summarizeTool({ name: call.tool, input: undefined } as never);
  const phase = motionPhaseForTool({ name: call.tool, inProgress: call.pending, result: call.pending ? undefined : '', ok: call.ok });
  const proofState = proofStateForOutcome({ phase, ok: call.ok });
  return (
    <ProofPress state={proofState} live={call.pending}>
    <div data-motion-phase={phase} className="rounded border border-border-subtle/70 bg-bg-base/40 px-1.5 py-1">
      <div className="flex items-center gap-1.5">
        {call.pending ? (
          <Loader2 size={9} className="apexWf-spin shrink-0 text-accent" />
        ) : call.ok === false ? (
          <AlertTriangle size={9} className="shrink-0 text-danger" />
        ) : (
          <Check size={9} className="shrink-0 text-success" />
        )}
        <span
          className={`text-[10.5px] text-text-secondary ${nativeViaApex ? '' : 'font-mono'}`}
          title={call.tool}
        >
          {nativeViaApex ? nativeLabel : call.tool}
        </span>
        {nativeViaApex && (
          <span
            className="shrink-0 rounded bg-bg-elevated px-1 py-px text-[8.5px] font-medium uppercase tracking-wide text-text-muted"
            title={`Provider-native tool (${call.tool}) executed through Apex`}
          >
            via Apex
          </span>
        )}
        {call.input && (
          <span className="truncate font-mono text-[10px] text-text-muted" title={call.input}>
            {call.input}
          </span>
        )}
        {typeof call.durationMs === 'number' && (
          <span className="ml-auto shrink-0 text-[9px] tabular-nums text-text-tertiary">
            {formatDuration(call.durationMs)}
          </span>
        )}
      </div>
      {call.result && (
        <div
          className={`mt-0.5 pl-[15px] font-mono text-[10px] leading-snug break-words whitespace-pre-wrap ${
            call.ok === false ? 'text-danger/80' : 'text-text-muted'
          }`}
        >
          {call.result.length > 220 ? call.result.slice(0, 220) + '…' : call.result}
        </div>
      )}
    </div>
    </ProofPress>
  );
}

const AgentCard = memo(function AgentCard({
  agent,
  sessionLabel,
  expanded,
  onToggle,
  onStopAccepted,
  onJumpToUrl,
}: {
  agent: AgentState;
                                                                                     
  sessionLabel?: string;
  expanded: boolean;
  onToggle: (agentId: string, defaultExpanded: boolean) => void;
  onStopAccepted: (agentId: string) => void;
  onJumpToUrl?: (url: string, sessionId?: string) => void;
}) {
  const thoughtsRef = useRef<HTMLDivElement | null>(null);
  const pages = useMemo(() => uniqueBrowserPages(agent.browser), [agent.browser]);
  const failedTools = useMemo(
    () => agent.tools.reduce((n, t) => (t.ok === false ? n + 1 : n), 0),
    [agent.tools],
  );

                                                                                
                                                                                
                                                                                
                                                                                
                                                                             
  const [optimisticSteers, setOptimisticSteers] = useState<{ id: number; text: string }[]>([]);
  const steerSeq = useRef(0);
  const steerChips = useMemo(() => {
    const confirmed = agent.steers.map((s) => ({ text: s.text, pending: false }));
                                                                    
    const remaining = new Map<string, number>();
    for (const s of agent.steers) remaining.set(s.text, (remaining.get(s.text) || 0) + 1);
    const pending: { text: string; pending: boolean }[] = [];
    for (const o of optimisticSteers) {
      const left = remaining.get(o.text) || 0;
      if (left > 0) {
        remaining.set(o.text, left - 1);                                                               
      } else {
        pending.push({ text: o.text, pending: true });
      }
    }
    return [...confirmed, ...pending];
  }, [agent.steers, optimisticSteers]);

  useEffect(() => {
    const el = thoughtsRef.current;
    if (el && expanded && agent.status === 'running') {
      el.scrollTop = el.scrollHeight;
    }
  }, [agent.thoughts, expanded, agent.status]);

  const [stopState, setStopState] = useState<{
    phase: 'pending' | 'accepted' | 'error';
    message: string;
  } | null>(null);
  const stopPhaseRef = useRef<'pending' | 'accepted' | 'error' | null>(null);
  useEffect(() => {
    if (agent.status !== 'running') {
      stopPhaseRef.current = null;
      setStopState(null);
    }
  }, [agent.status]);
  const requestStop = useCallback(async () => {
                                                                             
    if (stopPhaseRef.current === 'pending' || stopPhaseRef.current === 'accepted') return;
    stopPhaseRef.current = 'pending';
    setStopState({ phase: 'pending', message: 'Sending stop request…' });
    try {
      const result = await window.api.workflow.killSubagent(agent.agentId);
      if (!result?.ok) throw new Error(result?.error || 'Stop request was not accepted.');
      stopPhaseRef.current = 'accepted';
      setStopState({ phase: 'accepted', message: 'Stopping…' });
      onStopAccepted(agent.agentId);
    } catch (error) {
      stopPhaseRef.current = 'error';
      setStopState({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Stop request failed.',
      });
    }
  }, [agent.agentId, onStopAccepted]);

  const running = agent.status === 'running';

  return (
    <div
      className={`rounded-lg border bg-bg-input/60 transition-colors ${
        running ? 'border-accent/40' : 'border-border-subtle'
      } ${agent.status === 'error' ? 'border-danger/40' : ''}`}
    >
      <div
        onClick={() => onToggle(agent.agentId, agent.status === 'running')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
                                                                              
                                                                             
                                                   
          if (e.currentTarget !== e.target) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle(agent.agentId, agent.status === 'running');
          }
        }}
        className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-2 text-left"
        aria-expanded={expanded}
      >
        <span className="text-text-muted shrink-0">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
        <StatusDot status={agent.status} phase={agent.motionPhase} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-[13px] font-medium text-text-primary">{agent.title}</span>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-text-muted min-w-0">
            {                                                                        
                                                                                       }
            {agent.model && (
              <span
                className="inline-flex shrink-0 items-center gap-1 font-medium text-text-secondary"
                title={agent.model}
              >
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: providerDotColor(agent.provider, agent.model) }}
                />
                {friendlyModelLabel(agent.model)}
              </span>
            )}
            {agent.effort && (
              <span
                className="shrink-0 rounded bg-bg-elevated px-1 py-px text-[9px] font-medium uppercase tracking-wide text-text-secondary"
                title={`Effort: ${agent.effort}`}
              >
                {agent.effort}
              </span>
            )}
            {sessionLabel && (
              <span
                className="min-w-0 max-w-[9rem] truncate rounded bg-bg-elevated px-1 py-px text-[10px] text-text-muted"
                title={`Session: ${sessionLabel}`}
              >
                {sessionLabel}
              </span>
            )}
            {agent.agentType && <span className="truncate min-w-0">{agent.agentType}</span>}
            {agent.tools.length > 0 && (
              <>
                <span className="text-text-muted/50">·</span>
                <span className="tabular-nums">{agent.tools.length} tools</span>
              </>
            )}
            {failedTools > 0 && (
              <span className="tabular-nums text-danger/80" title={`${failedTools} failed tool call${failedTools === 1 ? '' : 's'}`}>
                {failedTools} failed
              </span>
            )}
            {pages.length > 0 && (
              <>
                <span className="text-text-muted/50">·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Globe size={9} />
                  <span className="tabular-nums">{pages.length}</span>
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[10px] text-text-secondary">
          {typeof agent.tokens === 'number' && agent.tokens > 0 && (
            <span className="tabular-nums">{formatTokens(agent.tokens)} tok</span>
          )}
          <span className="inline-flex items-center gap-1">
            {running && stopState?.phase !== 'accepted' && <Loader2 size={10} className="apexWf-spin text-accent" />}
            <ElapsedLabel agent={agent} />
          </span>
          {stopState?.phase === 'accepted' && (
            <span role="status" aria-live="polite" className="max-w-20 truncate text-warn" title={stopState.message}>
              stopping
            </span>
          )}
          {stopState?.phase === 'error' && (
            <span role="alert" className="max-w-24 truncate text-danger" title={stopState.message}>
              Stop failed
            </span>
          )}
          {running && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void requestStop();
              }}
              disabled={stopState?.phase === 'pending' || stopState?.phase === 'accepted'}
              aria-busy={stopState?.phase === 'pending' || undefined}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
              title={stopState?.phase === 'accepted' ? 'Stop requested' : 'Stop sub-agent'}
              aria-label="Stop sub-agent"
            >
              {stopState?.phase === 'pending'
                ? <Loader2 size={11} className="apexWf-spin" aria-hidden="true" />
                : <Square size={11} fill="currentColor" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="px-2.5 pb-2.5 pt-0.5 space-y-2">
          {                                                                  }
          {pages.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-text-muted">
                <Globe size={10} /> Browser
              </div>
              <div className="space-y-0.5">
                {pages.map((p, idx) => (
                  <button
                    key={`${p.url}-${idx}`}
                    onClick={() => p.url && onJumpToUrl?.(p.url, agent.parentSessionId)}
                    className="group flex w-full items-center gap-1.5 rounded border border-border-subtle/60 bg-bg-base/40 px-1.5 py-1 text-left transition-colors hover:border-accent/50 hover:bg-bg-hover"
                    title={`Open: ${p.url}`}
                  >
                    <Globe size={10} className="shrink-0 text-text-muted group-hover:text-accent" />
                    <span className="truncate text-[11px] text-text-secondary group-hover:text-text-primary">
                      {hostOf(p.url || '')}
                    </span>
                    <span className="ml-auto shrink-0 text-[9px] text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      open ↗
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {                                                 }
          {agent.tools.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-text-muted">
                <Wrench size={10} /> Tool calls
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto scrollbar-thin pr-0.5">
                {agent.tools.map((t) => (
                  <ToolRow key={t.callId} call={t} />
                ))}
              </div>
            </div>
          )}

          {                   }
          {agent.thoughts ? (
            <div
              ref={thoughtsRef}
              className="max-h-44 overflow-y-auto scrollbar-thin rounded bg-bg-base/50 px-2 py-1.5 font-mono text-[11px] italic leading-relaxed text-text-muted whitespace-pre-wrap break-words"
            >
              {agent.thoughts}
            </div>
          ) : running && agent.tools.length === 0 ? (
            <div className="px-2 py-1.5 text-[11px] italic text-text-muted">Thinking…</div>
          ) : null}

          {                            }
          {agent.output && (
            <div className="rounded bg-bg-base/40 px-2 py-1.5 text-[11px] leading-relaxed text-text-secondary whitespace-pre-wrap break-words">
              {agent.output}
            </div>
          )}

          {                                                           }
          {steerChips.length > 0 && (
            <div className="space-y-1">
              {steerChips.map((c, idx) => (
                <div
                  key={`${idx}-${c.text}`}
                  className={`flex items-start gap-1.5 rounded border border-accent/30 bg-accent/10 px-1.5 py-1 ${c.pending ? 'opacity-70' : ''}`}
                >
                  <span className="shrink-0 pt-px text-[10px] font-semibold text-accent">you →</span>
                  <span className="min-w-0 flex-1 text-[11px] leading-relaxed text-text-secondary whitespace-pre-wrap break-words">
                    {c.text}
                  </span>
                  {c.pending && (
                    <span className="shrink-0 pt-px text-[9px] text-text-tertiary">queued</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {                                                       }
          {running && (
            <SteerInput
              agentId={agent.agentId}
              onSent={(text) => setOptimisticSteers((prev) => [...prev, { id: ++steerSeq.current, text }])}
            />
          )}
        </div>
      )}
    </div>
  );
});

                                                        
                                                                                   
                                                                                    
function steerSubagentApi(
  agentId: string,
  message: string,
): Promise<{ ok: boolean; queued?: boolean; error?: string }> {
  const wf = window.api.workflow as typeof window.api.workflow & {
    steerSubagent?: (agentId: string, message: string) => Promise<{ ok: boolean; queued?: boolean; error?: string }>;
  };
  if (typeof wf.steerSubagent !== 'function') {
    return Promise.resolve({ ok: false, error: 'steering unavailable' });
  }
  return wf.steerSubagent(agentId, message);
}

                                                                       
                                                                   
function SteerInput({ agentId, onSent }: { agentId: string; onSent: (text: string) => void }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await steerSubagentApi(agentId, t);
      if (res?.ok) {
        onSent(t);
        setText('');
      } else {
        setError(res?.error || 'agent not accepting steers');
      }
    } catch {
      setError('failed to send');
    } finally {
      setSending(false);
    }
  }, [text, sending, agentId, onSent]);

  return (
    <div className="space-y-1">
      <div className="flex items-end gap-1.5">
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          placeholder="Steer this agent…"
          className="min-h-[28px] max-h-24 min-w-0 flex-1 resize-none rounded border border-border-subtle bg-bg-base/50 px-2 py-1 text-[11px] leading-relaxed text-text-primary placeholder:text-text-muted focus:border-accent/60 focus:outline-none"
        />
        <button
          onClick={(e) => {
            e.stopPropagation();
            void send();
          }}
          disabled={sending || !text.trim()}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent transition-colors hover:bg-accent/25 disabled:pointer-events-none disabled:opacity-40"
          title="Send to sub-agent"
          aria-label="Send steer to sub-agent"
        >
          {sending ? <Loader2 size={12} className="apexWf-spin" /> : <Send size={12} />}
        </button>
      </div>
      {error && <div className="px-0.5 text-[10px] text-danger/80">{error}</div>}
    </div>
  );
}

export function WorkflowPanel(props: WorkflowPanelProps) {
  const { sessionId, onClose, onJumpToUrl } = props;
  const [agents, setAgents] = useState<Map<string, AgentState>>(() => new Map());
  const [collapsedOverride, setCollapsedOverride] = useState<Map<string, boolean>>(() => new Map());
  const [interruptedWorkers, setInterruptedWorkers] = useState<InterruptedWorker[]>([]);
  const [recoveryActions, setRecoveryActions] = useState<Map<string, RecoveryActionState>>(() => new Map());
  const loadInterrupted = useCallback(async () => {
    const result = await window.api.workflow.listInterrupted({ includeDismissed: true });
    setInterruptedWorkers(Array.isArray(result?.jobs) ? result.jobs : []);
  }, []);
  const runRecoveryAction = useCallback(async (worker: InterruptedWorker, action: 'resume' | 'dismiss') => {
    const current = recoveryActions.get(worker.jobId);
    if (current?.phase === 'pending' || (current?.phase === 'success' && current.action === action)) return;
    setRecoveryActions((previous) => {
      const next = new Map(previous);
      next.set(worker.jobId, { action, phase: 'pending', message: action === 'resume' ? 'Resuming…' : 'Dismissing…' });
      return next;
    });
    try {
      const result = action === 'resume'
        ? await window.api.workflow.resumeInterrupted(worker.jobId)
        : await window.api.workflow.dismissInterrupted(worker.jobId);
      if (!result.ok) throw new Error(result.error || `${action} failed`);
      const message = action === 'resume'
        ? result.already ? 'Already resumed.' : `Resumed${result.replacementJobId ? ` as ${result.replacementJobId}` : ''}.`
        : result.already ? 'Already dismissed.' : 'Dismissed.';
      setRecoveryActions((previous) => {
        const next = new Map(previous);
        next.set(worker.jobId, { action, phase: 'success', message });
        return next;
      });
      await loadInterrupted();
    } catch (error) {
      setRecoveryActions((previous) => {
        const next = new Map(previous);
        next.set(worker.jobId, { action, phase: 'error', message: error instanceof Error ? error.message : String(error) });
        return next;
      });
    }
  }, [loadInterrupted, recoveryActions]);

  useEffect(() => {
    void loadInterrupted().catch(() => {});
  }, [loadInterrupted]);

                                                                              
                                                                                
                                                                                
                                                                                
                                                                              
                                                                     
  const pendingEventsRef = useRef<WorkflowEvent[]>([]);
  const flushRafRef = useRef<number | null>(null);
  const flushEvents = useCallback(() => {
    flushRafRef.current = null;
    const batch = pendingEventsRef.current;
    if (batch.length === 0) return;
    pendingEventsRef.current = [];
    setAgents((prev) => {
      const next = new Map(prev);
      let mayNeedCap = false;
      for (const ev of batch) {
        reduceEvent(next, ev, false);
        if (ev.phase === 'done' || ev.phase === 'error') mayNeedCap = true;
      }
      return mayNeedCap ? capFinishedAgents(next) : next;
    });
  }, []);
  const push = useCallback(
    (ev: WorkflowEvent) => {
      pendingEventsRef.current.push(ev);
      if (flushRafRef.current == null) {
        flushRafRef.current = requestAnimationFrame(flushEvents);
      }
    },
    [flushEvents],
  );

                                                               
  useEffect(() => {
    let cancelled = false;
    let off: (() => void) | undefined;
    let offRoster: (() => void) | undefined;

    (async () => {
      try {
                                                                             
                                                                               
                                                         
        const recent = await window.api.workflow.recent();
        if (!cancelled && Array.isArray(recent) && recent.length > 0) {
          setAgents((prev) => {
            const next = new Map(prev);
            for (const ev of recent) reduceEvent(next, ev, false);
            return capFinishedAgents(next);
          });
        }
      } catch {
                                                                         
      }
      try {
                                                                            
                                                                     
                                                              
        const roster = await window.api.agents?.globalRoster();
        if (!cancelled && Array.isArray(roster)) {
          setAgents((prev) => reconcileWithRoster(prev, roster));
        }
      } catch {
                                                                        
      }
      if (cancelled) return;
                                                                               
                                                                              
                                             
      off = window.api.workflow.onEvent((ev) => {
        push(ev);
        if (ev.recovery) void loadInterrupted().catch(() => {});
      });
                                                                                
                                                              
      try {
        offRoster = window.api.agents?.onGlobalRoster((roster) => {
          if (Array.isArray(roster)) {
                                                                               
                                                              
            setAgents((prev) => reconcileWithRoster(prev, roster));
          }
        });
      } catch {                }
    })();

    return () => {
      cancelled = true;
      if (off) off();
      if (offRoster) offRoster();
      if (flushRafRef.current != null) {
        cancelAnimationFrame(flushRafRef.current);
        flushRafRef.current = null;
      }
    };
                                                                              
                                                                         
  }, [loadInterrupted, push]);

  const ordered = useMemo(() => Array.from(agents.values()).sort((a, b) => a.startedTs - b.startedTs), [agents]);
  const activeCount = useMemo(() => ordered.filter((a) => a.status === 'running').length, [ordered]);

                                                                                
                                                                              
                                                                           
                                                                             
                                                                                
                                                                            
                                                                                   
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const splitSessionId = useSessions((s) => s.splitSessionId);

                                                                               
                                                                           
  const titleFor = useCallback(
    (pid?: string): string => {
      if (!pid) return 'Other';
      const found = sessions.find((x) => x.id === pid);
      const t = found?.title?.trim();
      return t || `Session ${pid.slice(-4)}`;
    },
    [sessions],
  );

                                                                                 
                                                                             
                                                                          
                                                                              
                                            
  const OTHER_KEY = '__other__';
  const groups = useMemo(() => {
    const byKey = new Map<string, AgentState[]>();
    for (const a of ordered) {
      const key = a.parentSessionId || OTHER_KEY;
      const arr = byKey.get(key);
      if (arr) arr.push(a);
      else byKey.set(key, [a]);
    }
    const recencyOf = (list: AgentState[]) => list.reduce((m, a) => Math.max(m, a.startedTs), 0);
    const keys = Array.from(byKey.keys());
    keys.sort((ka, kb) => {
      const aActive = ka === sessionId;
      const bActive = kb === sessionId;
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aSplit = ka === splitSessionId;
      const bSplit = kb === splitSessionId;
      if (aSplit !== bSplit) return aSplit ? -1 : 1;
      const aOther = ka === OTHER_KEY;
      const bOther = kb === OTHER_KEY;
      if (aOther !== bOther) return aOther ? 1 : -1;
      return recencyOf(byKey.get(kb)!) - recencyOf(byKey.get(ka)!);
    });
    return keys.map((key) => {
      const list = byKey.get(key)!;
      return {
        key,
        pid: key === OTHER_KEY ? undefined : key,
        title: key === OTHER_KEY ? 'Other' : titleFor(key),
        agents: list,
        running: list.filter((a) => a.status === 'running').length,
      };
    });
  }, [ordered, sessionId, splitSessionId, titleFor]);

  const clearAll = useCallback(() => {
    window.api.workflow.clear().catch(() => {});
    setAgents(new Map());
    setCollapsedOverride(new Map());
  }, []);

  const onStopAccepted = useCallback((agentId: string) => {
    setAgents((previous) => settleWorkflowAgentStopped(previous, agentId));
  }, []);

  const toggle = useCallback((agentId: string, defaultExpanded: boolean) => {
    setCollapsedOverride((prev) => {
      const next = new Map(prev);
      const current = next.has(agentId) ? next.get(agentId) : defaultExpanded;
      next.set(agentId, !current);
      return next;
    });
  }, []);

  const isExpanded = useCallback(
    (agent: AgentState): boolean => {
      const defaultExpanded = agent.status === 'running';
      const override = collapsedOverride.get(agent.agentId);
      return override === undefined ? defaultExpanded : override;
    },
    [collapsedOverride],
  );

                                                                                
                                                                               
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const toggleGroup = useCallback((key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  return (
    <div className="flex h-full flex-col bg-bg-panel">
      <style>{`
        @keyframes apexWfSpin { to { transform: rotate(360deg); } }
        .apexWf-spin { animation: apexWfSpin 1s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .apexWf-spin { animation: none !important; }
        }
      `}</style>

      <div className="h-9 shrink-0 flex items-center justify-between pl-2.5 pr-1.5 border-b border-border-subtle bg-bg-elevated/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <Network size={12} className="text-accent shrink-0" />
          <span className="text-xs uppercase tracking-wider text-text-muted font-semibold">Workflow</span>
          {activeCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent">
              <span className="tabular-nums">{activeCount}</span> active
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'activity' }))}
            className={`h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors ${focusRing}`}
            title="Open Activity (processes, agent browser pages, audio)"
            aria-label="Open activity panel"
          >
            <Activity size={12} />
          </button>
          <button
            onClick={clearAll}
            disabled={ordered.length === 0}
            className={`h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
            title="Clear workflow"
            aria-label="Clear workflow events"
          >
            <Trash2 size={12} />
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className={`h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors ${focusRing}`}
              title="Close workflow"
              aria-label="Close workflow panel"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {ordered.length === 0 && interruptedWorkers.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <Network size={28} className="text-text-muted/50" />
          <p className="max-w-[15rem] text-xs leading-relaxed text-text-muted">
            No active workflow. Spawn sub-agents and watch their live thoughts, tool calls, and browser tabs here.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto scrollbar-thin p-2 space-y-2">
          {interruptedWorkers.length > 0 && (
            <section aria-labelledby="interrupted-workers-title" className="space-y-2 border-b border-border-subtle pb-2">
              <div className="flex items-center gap-1.5 px-1">
                <AlertTriangle size={12} className="shrink-0 text-warning" aria-hidden="true" />
                <h2 id="interrupted-workers-title" className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                  Interrupted workers
                </h2>
                <span className="tabular-nums text-[10px] text-text-muted">{interruptedWorkers.length}</span>
              </div>
              {interruptedWorkers.map((worker) => {
                const actionState = recoveryActions.get(worker.jobId);
                const pending = actionState?.phase === 'pending';
                const terminal = worker.status === 'resumed' || worker.status === 'dismissed';
                return (
                  <article key={worker.jobId} className="space-y-2 rounded-lg border border-border-subtle bg-bg-elevated px-3 py-2.5">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-text-primary" title={worker.title}>{worker.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-text-muted">
                          <span className="font-mono">{worker.jobId}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{worker.status}</span>
                          {worker.hasCheckpoint && <span>checkpoint saved</span>}
                        </div>
                      </div>
                      {terminal && <Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />}
                    </div>
                    {worker.partialPreview && (
                      <p className="line-clamp-2 break-words text-[10px] leading-relaxed text-text-tertiary" title={worker.partialPreview}>
                        {worker.partialPreview}
                      </p>
                    )}
                    {!terminal && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={pending && actionState?.action === 'resume'}
                          disabled={pending || (worker.status !== 'interrupted' && worker.status !== 'resuming')}
                          onClick={() => void runRecoveryAction(worker, 'resume')}
                        >
                          {worker.status === 'resuming' ? 'Retry resume' : 'Resume'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={pending && actionState?.action === 'dismiss'}
                          disabled={pending || worker.status !== 'interrupted'}
                          onClick={() => void runRecoveryAction(worker, 'dismiss')}
                        >
                          Dismiss
                        </Button>
                      </div>
                    )}
                    {actionState && (
                      <p
                        role={actionState.phase === 'error' ? 'alert' : 'status'}
                        aria-live={actionState.phase === 'error' ? 'assertive' : 'polite'}
                        className={`text-[10px] ${actionState.phase === 'error' ? 'text-danger' : actionState.phase === 'success' ? 'text-success' : 'text-text-muted'}`}
                      >
                        {actionState.message}
                      </p>
                    )}
                  </article>
                );
              })}
            </section>
          )}
          {groups.map((group) => {
            const groupCollapsed = collapsedGroups.has(group.key);
            const isFocus = group.pid != null && group.pid === sessionId;
            return (
              <div key={group.key} className="space-y-2">
                {                                                               }
                <div
                  onClick={() => toggleGroup(group.key)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleGroup(group.key);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-bg-hover/60"
                  aria-expanded={!groupCollapsed}
                  title={group.pid ? `Session: ${group.title}` : 'Agents with no owning session'}
                >
                  <span className="shrink-0 text-text-muted">
                    {groupCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </span>
                  <span
                    className={`truncate text-[11px] font-semibold uppercase tracking-wider ${
                      isFocus ? 'text-accent' : 'text-text-secondary'
                    }`}
                  >
                    {group.title}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-text-muted">{group.agents.length}</span>
                  {group.running > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-1.5 py-0.5 text-[9px] font-medium text-accent">
                      <span className="tabular-nums">{group.running}</span> active
                    </span>
                  )}
                </div>
                {!groupCollapsed &&
                  group.agents.map((agent) => (
                    <AgentCard
                      key={agent.agentId}
                      agent={agent}
                      sessionLabel={group.title}
                      expanded={isExpanded(agent)}
                      onToggle={toggle}
                      onStopAccepted={onStopAccepted}
                      onJumpToUrl={onJumpToUrl}
                    />
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
