export const MOTION_PHASES = [
  'idle',
  'queued',
  'thinking',
  'tool',
  'browser',
  'streaming',
  'compaction',
  'steered',
  'done',
  'error',
  'stopped',
] as const;

export type MotionPhase = (typeof MOTION_PHASES)[number];
export type ProofState = 'pending' | 'success' | 'partial' | 'error' | 'retry' | 'reverted';
export type MotionTargetKind = 'browser' | 'editor' | 'terminal' | 'transcript';

type WorkflowLike = {
  phase?: string;
  tool?: string;
  ok?: boolean;
  verified?: boolean;
};

type ToolOutcomeLike = {
  name?: string;
  inProgress?: boolean;
  result?: string;
  ok?: boolean;
  verified?: boolean;
};

export type ToolTransportOutcome = 'pending' | 'success' | 'failure';
export type DiagnosticHealth = 'unknown' | 'healthy' | 'warning' | 'error';
export interface ClassifiedToolOutcome { transportOutcome: ToolTransportOutcome; diagnosticHealth: DiagnosticHealth }

type MessageLike = {
  role?: string;
  content?: string;
  thinking?: string;
  thinkingStartedAt?: number | null;
  thinkingMs?: number | null;
  streaming?: boolean;
  error?: string;
  steered?: boolean;
  stopped?: boolean;
  compacting?: boolean;
  compaction?: boolean;
  toolCalls?: ToolOutcomeLike[];
};

const BROWSER_TOOL_RE = /browser|navigate|screenshot|click|web_search|web_fetch|open_url/i;
const EDITOR_TOOL_RE = /edit_file|write_file|read_file|grep|list_files|apply_patch|workspace|code/i;
const TERMINAL_TOOL_RE = /bash|shell|terminal|process|command|exec|npm|git/i;
const ERROR_RESULT_RE = /^\s*(?:error\b|permission denied|failed\b)/i;

function explicitOutcomeFromResult(result?: string): { ok?: boolean; verified?: boolean } {
  const text = result?.trim();
  if (!text || (text[0] !== '{' && text[0] !== '[')) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    const candidate = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!candidate || typeof candidate !== 'object') return {};
    const value = candidate as Record<string, unknown>;
    return {
      ok: typeof value.ok === 'boolean' ? value.ok : undefined,
      verified: typeof value.verified === 'boolean' ? value.verified : undefined,
    };
  } catch {
    return {};
  }
}

function resultObject(result?: string): Record<string, unknown> | null {
  const text = result?.trim() || '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

export function classifyToolOutcome(call: ToolOutcomeLike): ClassifiedToolOutcome {
  if (call.inProgress) return { transportOutcome: 'pending', diagnosticHealth: 'unknown' };
  const parsed = resultObject(call.result);
  if (call.name === 'app_doctor') {
    const severity = String(parsed?.worstSeverity || '').toLowerCase();
    const errorCount = Number((parsed?.counts as Record<string, unknown> | undefined)?.error || 0);
    const warningCount = Number((parsed?.counts as Record<string, unknown> | undefined)?.warn || 0);
    const diagnosticHealth: DiagnosticHealth = severity === 'error' || severity === 'critical' || errorCount > 0
      ? 'error' : severity === 'warn' || severity === 'warning' || warningCount > 0 ? 'warning' : parsed ? 'healthy' : 'unknown';
    return { transportOutcome: ERROR_RESULT_RE.test(call.result || '') || call.ok === false ? 'failure' : 'success', diagnosticHealth };
  }
  const explicit = explicitOutcomeFromResult(call.result);
  return { transportOutcome: call.ok === false || explicit.ok === false || ERROR_RESULT_RE.test(call.result || '') ? 'failure' : 'success', diagnosticHealth: 'unknown' };
}

export function toolOutcomePresentation(call: ToolOutcomeLike): { label: string; tone: 'neutral' | 'danger' | 'warning' } {
  const outcome = classifyToolOutcome(call);
  if (outcome.transportOutcome === 'failure') return { label: 'Tool failed', tone: 'danger' };
  if (outcome.diagnosticHealth === 'error') return { label: 'Diagnostic found errors', tone: 'warning' };
  if (outcome.diagnosticHealth === 'warning') return { label: 'Diagnostic found warnings', tone: 'warning' };
  return { label: 'Tool completed', tone: 'neutral' };
}

export function motionTargetForTool(name?: string): MotionTargetKind {
  if (BROWSER_TOOL_RE.test(name || '')) return 'browser';
  if (EDITOR_TOOL_RE.test(name || '')) return 'editor';
  if (TERMINAL_TOOL_RE.test(name || '')) return 'terminal';
  return 'transcript';
}

export function motionPhaseFromWorkflow(event?: WorkflowLike | null): MotionPhase {
  if (!event?.phase) return 'idle';
  switch (event.phase) {
    case 'start': return 'queued';
    case 'thinking': return 'thinking';
    case 'tool': return BROWSER_TOOL_RE.test(event.tool || '') ? 'browser' : 'tool';
    case 'browser': return 'browser';
    case 'tool_result': return event.ok === false ? 'error' : 'streaming';
    case 'text':
    case 'tokens': return 'streaming';
    case 'compaction':
    case 'compacting': return 'compaction';
    case 'steer': return 'steered';
    case 'done': return event.ok === false ? 'error' : 'done';
    case 'error': return 'error';
    case 'stopped':
    case 'cancelled': return 'stopped';
    default: return 'idle';
  }
}

export function motionPhaseForMessage(message?: MessageLike | null): MotionPhase {
  if (!message) return 'idle';
  if (message.stopped) return 'stopped';
  if (message.compacting || message.compaction) return 'compaction';
  if (message.error) return /cancel|abort|stopp/i.test(message.error) ? 'stopped' : 'error';
  if (message.steered && message.streaming) return 'steered';
  const calls = message.toolCalls || [];
  const active = [...calls].reverse().find((call) => call.inProgress);
  if (active) return BROWSER_TOOL_RE.test(active.name || '') ? 'browser' : 'tool';
  if (message.streaming && message.content) return 'streaming';
  if (message.streaming && (message.thinking || message.thinkingStartedAt != null) && message.thinkingMs == null) return 'thinking';
  if (message.streaming) return 'queued';
  if (message.role === 'assistant' && (message.content || calls.length || message.thinking)) return 'done';
  return 'idle';
}

export function motionPhaseForTool(call: ToolOutcomeLike): MotionPhase {
  if (call.inProgress) return BROWSER_TOOL_RE.test(call.name || '') ? 'browser' : 'tool';
  const { transportOutcome } = classifyToolOutcome(call);
  if (transportOutcome === 'failure') return 'error';
  return call.result !== undefined ? 'done' : 'idle';
}

export function proofStateForOutcome(outcome: ToolOutcomeLike & { phase?: MotionPhase }): ProofState {
  const phase = outcome.phase ?? motionPhaseForTool(outcome);
  if (phase === 'error' || outcome.ok === false) return 'error';
  if (phase === 'stopped') return 'reverted';
  if (phase !== 'done') return 'pending';
  const explicit = explicitOutcomeFromResult(outcome.result);
  const verified = outcome.verified ?? explicit.verified;
  const ok = outcome.ok ?? explicit.ok;
  if (verified === true || ok === true) return 'success';
  return 'partial';
}

export function proofStateForPhase(phase: MotionPhase, verified?: boolean): ProofState {
  return proofStateForOutcome({ phase, verified });
}

export function motionAriaLabel(phase: MotionPhase): string {
  const labels: Record<MotionPhase, string> = {
    idle: 'Idle',
    queued: 'Queued to begin',
    thinking: 'Thinking',
    tool: 'Using a tool',
    browser: 'Acting in the browser',
    streaming: 'Writing the response',
    compaction: 'Compacting context',
    steered: 'Applying operator guidance',
    done: 'Completed and settled',
    error: 'Stopped by an error',
    stopped: 'Stopped by the operator',
  };
  return labels[phase];
}
