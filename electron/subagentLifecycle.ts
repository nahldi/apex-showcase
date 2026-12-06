                                                                       
  
                                                                             
                                                                           
                                                                               
                                             
  
                        



                                                                             
                                                                             
                                                                               
                                                                                      
                                                                            
                                                                            
                                                                        
                                                                    
                                                                            
                                                                         
                                                                  
                                                                               
                                                                              
                                                                                                                                                                                                                                          

export type SubagentStopKind =
  | 'operator'                                                                              
  | 'parent-session-deleted'                                              
  | 'runtime-cap'                                                                          
                                                                                          
  | 'idle-stall'                                                                             
                                                                                            
                                                                                               
  | 'engine-stop'                                                                      
  | 'app-exit'                                                                  
  | 'provider-cap'                                                                           
                                                                                               
  | 'provider-error';                                                 

export interface SubagentTermination {
  kind: SubagentStopKind;
                                                                 
  reason: string;
  at: number;
                                                                             
                                                 
  suppressAutoResume: boolean;
}

const STOP_KIND_LABEL: Record<SubagentStopKind, string> = {
  'operator': 'stopped by the operator (worker kill control)',
  'parent-session-deleted': 'stopped because its parent session was deleted',
  'runtime-cap': 'stopped by its configured runtime cap',
  'idle-stall': 'stopped by the no-progress watchdog (consecutive empty rounds)',
  'engine-stop': 'stopped because the engine it ran under was stopped',
  'app-exit': 'interrupted because Apex exited before it completed',
  'provider-cap': 'stopped by a provider usage/rate cap (resumable — switch provider or retry)',
  'provider-error': 'failed with a provider error',
};

                                                                              
                                                                          
export function suppressesAutoResume(kind: SubagentStopKind): boolean {
  return kind === 'operator' || kind === 'engine-stop' || kind === 'parent-session-deleted';
}

                                                                          
                                                                               
export function isBareCancelText(raw: unknown): boolean {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[.!]+$/, '');
  if (!s) return true;
  return (
    s === 'cancelled' || s === 'canceled' || s === 'cancelled by user' ||
    s === 'aborted' || s === 'aborterror' || s === 'abort' ||
    s === 'the operation was aborted' || s === 'this operation was aborted' ||
    s === 'the user aborted a request' || s === 'request was aborted' ||
    s === 'error: cancelled' || s === 'error: canceled'
  );
}

                                                                        
                                                                           
                                                                        
export function canonicalStopReason(kind: SubagentStopKind, detail?: string): string {
  const base = STOP_KIND_LABEL[kind] || `stopped (${kind})`;
  const d = String(detail ?? '').trim();
  if (!d || isBareCancelText(d) || d.toLowerCase() === base.toLowerCase()) return base;
  return `${base}: ${d}`;
}

                                                                              
                                                                       
export function requestStop(
  existing: SubagentTermination | null | undefined,
  kind: SubagentStopKind,
  detail?: string,
  at?: number,
): { termination: SubagentTermination; accepted: boolean } {
  if (existing) return { termination: existing, accepted: false };
  return {
    termination: {
      kind,
      reason: canonicalStopReason(kind, detail),
      at: at ?? Date.now(),
      suppressAutoResume: suppressesAutoResume(kind),
    },
    accepted: true,
  };
}

                                                                               
                                                                              
                                                                              
                                                                           
export function resolveTerminalReason(
  termination: SubagentTermination | null | undefined,
  rawError?: unknown,
): string {
  if (termination) return termination.reason;
  const raw = rawError instanceof Error ? rawError.message : String(rawError ?? '');
  if (isBareCancelText(raw)) {
    return 'stopped by an untyped abort signal (no recorded cause) — partial output was preserved; treat as interrupted, not failed';
  }
  return raw;
}

   
                                                                      
                                                                           
                                                                             
                                                  
   
export function shouldForceStopWorker(input: {
  status: 'running' | 'done' | 'error';
  ageMs: number;                                                                     
  hasStopRequest: boolean;                                       
  parentSessionDeleted: boolean;                                              
}): boolean {
  if (input.status !== 'running') return false;
  return input.hasStopRequest || input.parentSessionDeleted;
}

                                                                               
                                                                         
export function shouldEvictConversation(busy: boolean, idleMs: number, idleLimitMs: number): boolean {
  return !busy && idleMs > idleLimitMs;
}

export interface TerminalDeliveryDecision {
                                                                               
                                                                                   
  deliver: boolean;
                                                                              
  suppressAutoResume: boolean;
                                                                                
  orphanForOperator: boolean;
}

                                                                            
                                                                             
                                                                      
export function terminalDeliveryPolicy(input: {
  termination?: SubagentTermination | null;
  parentAddressable: boolean;
}): TerminalDeliveryDecision {
  const suppress = input.termination ? input.termination.suppressAutoResume : false;
  if (!input.parentAddressable) {
    return { deliver: true, suppressAutoResume: suppress, orphanForOperator: true };
  }
  return { deliver: true, suppressAutoResume: suppress, orphanForOperator: false };
}

                                                                               
                                                                                
                                                                            
                                                                                
export function completionAutoResumeSuppressed(input: {
  parentTurnActive: boolean;
  terminalSuppressed: boolean;
}): boolean {
  return input.parentTurnActive || input.terminalSuppressed;
}

                                                                                                                                                      
  
                                                                             
                                                                                 
                                                                                 
                                                                              
                                                                               
                                                                             
                                                                          

export type AgentNoticeLifecycle = 'terminal' | 'transient' | 'persistent';
export type AgentNoticeKind =
  | 'terminal'
  | 'model-fallback'
  | 'suspected-stuck'
  | 'soft-limit'
  | 'action-approval'
  | 'operator-decision';

export type AgentNoticeSourceStatus = 'running' | 'done' | 'error' | 'interrupted' | 'unknown';

export interface AgentNoticeSourceState {
  status: AgentNoticeSourceStatus;
                                                                               
  generation: number;
}

export interface AgentNoticeMetadata {
  schema: 2;
  kind: AgentNoticeKind;
  lifecycle: AgentNoticeLifecycle;
                                                                                 
                                                                          
  sourceJobId: string;
                                                                                    
  sourceGeneration: number;
  emittedAt: number;
}

export interface AgentNoticeCandidate {
  note: string;
  metadata?: AgentNoticeMetadata;
  suppressAutoResume?: boolean;
}

export interface AgentNoticeConsumptionPlan {
                                                                            
  deliverIndexes: number[];
                                                                                 
  suppressedIndexes: number[];
                                                                             
  resumableIndexes: number[];
}

const TRANSIENT_AGENT_NOTICE_KINDS = new Set<AgentNoticeKind>([
  'model-fallback',
  'suspected-stuck',
  'soft-limit',
  'action-approval',
]);

export function createAgentNoticeMetadata(
  kind: AgentNoticeKind,
  sourceJobId: string,
  sourceGeneration: number,
  emittedAt = Date.now(),
): AgentNoticeMetadata {
  const canonicalSourceJobId = String(sourceJobId || '').trim();
  if (!canonicalSourceJobId) throw new Error(`agent notice ${kind} requires a canonical sourceJobId`);
  const lifecycle: AgentNoticeLifecycle =
    kind === 'terminal' ? 'terminal' :
    TRANSIENT_AGENT_NOTICE_KINDS.has(kind) ? 'transient' :
    'persistent';
  return {
    schema: 2,
    kind,
    lifecycle,
    sourceJobId: canonicalSourceJobId,
    sourceGeneration: Number.isFinite(sourceGeneration) ? sourceGeneration : 0,
    emittedAt: Number.isFinite(emittedAt) ? emittedAt : Date.now(),
  };
}

                                                                           
                                                                                
                                                                             
                                                                                 
                                                                 
export function inferLegacyAgentNoticeMetadata(note: string): AgentNoticeMetadata | undefined {
  const text = String(note || '');
  const terminal = text.match(/\[event:([^:\]\s]+):\d+\]/);
  if (terminal?.[1]) return createAgentNoticeMetadata('terminal', terminal[1], 0, 0);
  if (/^\[Operator decision on the blocker you reported:/i.test(text)) {
    return createAgentNoticeMetadata('operator-decision', 'legacy:operator-decision', 0, 0);
  }
  const fallback = text.match(/^\[worker model-fallback\][\s\S]*?\(([^()\r\n]+)\) was rerouted\b/);
  if (fallback?.[1]) return createAgentNoticeMetadata('model-fallback', fallback[1], 0, 0);
  const stuck = text.match(/^\[worker suspected-stuck\][\s\S]*?\(([^()\r\n]+)\)/);
  if (stuck?.[1]) return createAgentNoticeMetadata('suspected-stuck', stuck[1], 0, 0);
  const soft = text.match(/^\[subagent soft-limit\][\s\S]*?\(([^()\r\n]+)\)/);
  if (soft?.[1]) return createAgentNoticeMetadata('soft-limit', soft[1], 0, 0);
  return undefined;
}

                                                                               
                                                                           
                                                
export function shouldPurgeAgentNoticeForTerminal(
  metadata: AgentNoticeMetadata | undefined,
  sourceJobId: string,
  sourceGeneration: number,
): boolean {
  return !!metadata &&
    metadata.lifecycle === 'transient' &&
    metadata.sourceJobId === sourceJobId &&
    metadata.sourceGeneration === sourceGeneration;
}

                                                                              
                                                                                
export function planAgentNoticeConsumption(input: {
  notices: readonly AgentNoticeCandidate[];
  sourceStates: Readonly<Record<string, AgentNoticeSourceState | undefined>>;
}): AgentNoticeConsumptionPlan {
  const deliverIndexes: number[] = [];
  const suppressedIndexes: number[] = [];
  const resumableIndexes: number[] = [];
  const states = input.sourceStates || {};

  for (let index = 0; index < input.notices.length; index++) {
    const candidate = input.notices[index];
    const metadata = candidate.metadata || inferLegacyAgentNoticeMetadata(candidate.note);
    if (!metadata) {
                                                                                
                                                                          
      deliverIndexes.push(index);
      continue;
    }
    const source = states[metadata.sourceJobId];
    const deliver =
      metadata.lifecycle !== 'transient' ||
      (!!source &&
        source.status === 'running' &&
        source.generation === metadata.sourceGeneration);
    if (!deliver) {
      suppressedIndexes.push(index);
      continue;
    }
    deliverIndexes.push(index);
    if (!candidate.suppressAutoResume) resumableIndexes.push(index);
  }
  return { deliverIndexes, suppressedIndexes, resumableIndexes };
}

                                                                                                                                                  

                                                                         
                                                                              
                                                                               
                                                                         
                                                                               
                                                                      
                                                        
export const DELIBERATE_STOP_NOTE_MARKER = '[stop:deliberate]';

                                                                    
                                            
export function deliberateStopNoteStamp(suppressAutoResume: boolean): string {
  return suppressAutoResume ? `\n${DELIBERATE_STOP_NOTE_MARKER}` : '';
}

                                                                          
                                                                               
                                  
                                                                          
                                                                            
                             
                                                                        
                                                                             
                                                                             
                       
                                                                  
                                                                               
                                                                        
export function noteSuppressionDecision(
  text: string | undefined | null,
  extractIds: (s: string) => string[],
  lookupSuppress: (id: string) => boolean | undefined,
): boolean {
  const s = String(text ?? '');
  if (s.includes(DELIBERATE_STOP_NOTE_MARKER)) return true; // deliberate → suppressed, by construction
  let ids: string[];
  try { ids = extractIds(s) || []; } catch { return true; }                                                  
  if (!ids.length) return false;                                          
  try {
    return ids.some((id) => {
      const suppress = lookupSuppress(id);
      return suppress === undefined || suppress === true; // missing entry = indeterminate → suppressed
    });
  } catch { return true; }                                                 
}

                                                                                                  

                                                                            
export const PARTIAL_ARTIFACT_MAX_CHARS = 400_000;
                                                                                 
export const PARTIAL_CHECKPOINT_MIN_INTERVAL_MS = 5_000;

export function sanitizeJobIdForPath(jobId: string): string {
  return String(jobId || 'job').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'job';
}

                                                                         
export function partialArtifactRelPath(jobId: string): string {
  return `subagent-output/${sanitizeJobIdForPath(jobId)}.partial.md`;
}

                                                                          
                                                               
export function shouldCheckpointPartial(lastCheckpointAt: number, now: number, hasNewContent: boolean): boolean {
  if (!hasNewContent) return false;
  return now - lastCheckpointAt >= PARTIAL_CHECKPOINT_MIN_INTERVAL_MS;
}

                                                                               
                                                                         
                                                                              
                                                               
export function hasPartialWorkToCheckpoint(input: {
  assembled: string;
  toolCalls: number;
  progressTail?: string;
  toolSummaries?: readonly string[];
}): boolean {
  if (String(input.assembled ?? '').trim()) return true;
  if (input.toolCalls > 0) return true;
  if (String(input.progressTail ?? '').trim()) return true;
  if (input.toolSummaries && input.toolSummaries.some((s) => String(s || '').trim())) return true;
  return false;
}

                                                                           
export const PARTIAL_ARTIFACT_MAX_TOOL_LINES = 200;

                                                                             
                                                                          
                                                                             
                                                           
export function buildPartialArtifactMarkdown(input: {
  jobId: string;
  title: string;
  model?: string;
  startedAt: number;
  now: number;
  assembled: string;
  toolCalls: number;
  tokens: number;
  terminalReason?: string;
                                                                                          
  progressTail?: string;
                                                                                    
  toolSummaries?: readonly string[];
}): string {
  let body = String(input.assembled ?? '');
  if (body.length > PARTIAL_ARTIFACT_MAX_CHARS) {
    body = `[…${body.length - PARTIAL_ARTIFACT_MAX_CHARS} earlier chars trimmed…]\n` + body.slice(-PARTIAL_ARTIFACT_MAX_CHARS);
  }
  const mins = Math.max(0, Math.round((input.now - input.startedAt) / 60_000));
  const tools = (input.toolSummaries || []).map((s) => String(s || '').trim()).filter(Boolean);
  const toolBlock = tools.length
    ? `\n## Completed tool calls (${input.toolCalls} total)\n\n` +
      (tools.length > PARTIAL_ARTIFACT_MAX_TOOL_LINES
        ? `[…${tools.length - PARTIAL_ARTIFACT_MAX_TOOL_LINES} earlier tool calls trimmed…]\n`
        : '') +
      tools.slice(-PARTIAL_ARTIFACT_MAX_TOOL_LINES).map((t) => `- ${t}`).join('\n') + '\n'
    : '';
  const tail = String(input.progressTail ?? '').trim();
  const tailBlock = !body.trim() && tail ? `\n## Streamed progress tail\n\n${tail}\n` : '';
  return (
    `# Partial worker output — ${input.title || input.jobId}\n\n` +
    `- job: ${input.jobId}\n` +
    (input.model ? `- model: ${input.model}\n` : '') +
    `- started: ${new Date(input.startedAt).toISOString()}\n` +
    `- checkpointed: ${new Date(input.now).toISOString()} (~${mins}m in)\n` +
    `- tool calls: ${input.toolCalls} · tokens: ${input.tokens}\n` +
    (input.terminalReason ? `- terminal: ${input.terminalReason}\n` : `- status: still running at checkpoint time\n`) +
    toolBlock +
    tailBlock +
    `\n---\n\n${body}\n`
  );
}

                                                                                                                                            
                                                                              
                                                                           
                                                                           
                                                             

                                                                         
                                        
export const SUSPECTED_STUCK_EMPTY_ROUNDS = 12;

export interface SuspectedStuck {
  at: number;
  emptyRounds: number;
}

                                                                                                                                              
                                                                            
                                                                              
                                                                                 
                                                                            
                                                                            

export const SYNTH_INTERRUPTED_TOOL_RESULT =
  '[interrupted: this tool call did not complete before the worker stopped — do NOT assume it ran; re-issue it if still needed]';

export interface ToolFlowBlock { type: string; id?: string; tool_use_id?: string; content?: unknown; [k: string]: unknown }

                                                                              
                                                                              
export function hasDanglingToolUse(messages: ReadonlyArray<{ role: string; content: unknown }>): boolean {
  const last = messages.length ? messages[messages.length - 1] : undefined;
  if (!last || last.role !== 'assistant' || !Array.isArray(last.content)) return false;
  return (last.content as ToolFlowBlock[]).some((b) => b && b.type === 'tool_use');
}

                                                                           
                                                                               
                                                                           
                                                        
export function closeDanglingToolUse<M extends { role: string; content: unknown }>(
  messages: ReadonlyArray<M>,
  completedResults?: ReadonlyArray<ToolFlowBlock>,
): M[] {
  if (!hasDanglingToolUse(messages)) return [...messages];
  const last = messages[messages.length - 1];
  const ids = (last.content as ToolFlowBlock[])
    .filter((b) => b && b.type === 'tool_use')
    .map((b) => String(b.id ?? ''));
  const done = new Map<string, ToolFlowBlock>();
  for (const r of completedResults || []) {
    if (r && r.type === 'tool_result' && r.tool_use_id != null) done.set(String(r.tool_use_id), r);
  }
  const results: ToolFlowBlock[] = ids.map((id) =>
    done.get(id) ?? { type: 'tool_result', tool_use_id: id, content: SYNTH_INTERRUPTED_TOOL_RESULT });
  return [...messages, { role: 'user', content: results } as unknown as M];
}

                                                                               
                                                                             
                                                                          
                                                            
export const ORPHAN_TOOL_RESULT_PLACEHOLDER =
  '(tool results withheld: their tool calls are no longer in context)';

function toolUseIdsOf(msg: { role: string; content: unknown }): string[] {
  if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.content)) return [];
  return (msg.content as ToolFlowBlock[])
    .filter((b) => b && b.type === 'tool_use')
    .map((b) => String(b.id ?? ''));
}

                                                                               
                                                                          
                                                                           
                                                                           
export function toolFlowViolations(
  messages: ReadonlyArray<{ role: string; content: unknown }>,
): Array<{ index: number; kind: 'unresolved_tool_use' | 'orphan_tool_result'; ids: string[] }> {
  const out: Array<{ index: number; kind: 'unresolved_tool_use' | 'orphan_tool_result'; ids: string[] }> = [];
  let pending: string[] = [];
  let pendingIndex = -1;
  for (let index = 0; index < messages.length; index += 1) {
    const msg = messages[index];
    const blocks = Array.isArray(msg?.content) ? (msg.content as ToolFlowBlock[]) : [];
    const results = blocks.filter((b) => b && b.type === 'tool_result');
    const hasResults = msg?.role === 'user' && results.length > 0;
    if (pending.length) {
      if (hasResults) {
        const have = new Set(results.map((b) => String(b.tool_use_id ?? '')));
        const missing = pending.filter((id) => !have.has(id));
        if (missing.length) out.push({ index: pendingIndex, kind: 'unresolved_tool_use', ids: missing });
      } else {
        out.push({ index: pendingIndex, kind: 'unresolved_tool_use', ids: [...pending] });
      }
      pending = [];
      pendingIndex = -1;
    } else if (hasResults) {
      out.push({ index, kind: 'orphan_tool_result', ids: results.map((b) => String(b.tool_use_id ?? '')) });
    }
    if (!hasResults) {
      const ids = toolUseIdsOf(msg);
      if (ids.length) { pending = ids; pendingIndex = index; }
    }
  }
  if (pending.length) out.push({ index: pendingIndex, kind: 'unresolved_tool_use', ids: pending });
  return out;
}

                                                                    
  
                                                                                
                                                                                
                                                                                   
                                                                  
                                                                           
  
                                                                                
                                           
                                                                          
                                                                             
                                                                                  
                                                                             
                                          
                                                                             
                                                                          
                                                                             
                                                         
export function repairToolFlow<M extends { role: string; content: unknown }>(
  messages: ReadonlyArray<M>,
  completedResults?: ReadonlyArray<ToolFlowBlock>,
): M[] {
  const salvaged = new Map<string, ToolFlowBlock>();
  for (const r of completedResults || []) {
    if (r && r.type === 'tool_result' && r.tool_use_id != null) salvaged.set(String(r.tool_use_id), r);
  }
  const synthFor = (id: string): ToolFlowBlock =>
    salvaged.get(id) ?? { type: 'tool_result', tool_use_id: id, content: SYNTH_INTERRUPTED_TOOL_RESULT };

  const out: M[] = [];
  let pending: string[] = [];                                                          

  for (const msg of messages) {
    const hasResults = msg.role === 'user' && Array.isArray(msg.content)
      && (msg.content as ToolFlowBlock[]).some((b) => b && b.type === 'tool_result');

    if (pending.length) {
      if (hasResults) {
        const blocks = msg.content as ToolFlowBlock[];
        const want = new Set(pending);
        const kept = blocks.filter((b) => b && b.type === 'tool_result' && want.has(String(b.tool_use_id ?? '')));
        const have = new Set(kept.map((b) => String(b.tool_use_id ?? '')));
        const synth = pending.filter((id) => !have.has(id)).map(synthFor);
        const rest = blocks.filter((b) => !(b && b.type === 'tool_result'));
        const content: ToolFlowBlock[] = [...kept, ...synth, ...rest];
        if (!content.length) content.push({ type: 'text', text: ORPHAN_TOOL_RESULT_PLACEHOLDER });
        out.push({ ...msg, content } as M);
        pending = [];
        continue;
      }
                                                                                
                                                                              
      out.push({ role: 'user', content: pending.map(synthFor) } as unknown as M);
      pending = [];
                                                                  
    }

    if (hasResults) {
                                                                                
                                                                           
      const rest = (msg.content as ToolFlowBlock[]).filter((b) => !(b && b.type === 'tool_result'));
      const content = rest.length ? rest : [{ type: 'text', text: ORPHAN_TOOL_RESULT_PLACEHOLDER } as ToolFlowBlock];
      out.push({ ...msg, content } as M);
      continue;
    }

    out.push(msg);
    pending = toolUseIdsOf(msg);
  }
  if (pending.length) out.push({ role: 'user', content: pending.map(synthFor) } as unknown as M);
  return out;
}

                                                                          
                                                                           
export function suspectedStuckNote(job: { id: string; title: string }, emptyRounds: number): string {
  return (
    `[worker suspected-stuck] Background sub-agent "${job.title}" (${job.id}) looks stuck: ` +
    `${emptyRounds} consecutive rounds with no output and no tool calls.\n` +
    `It is STILL RUNNING (nothing auto-kills a worker for stalling). ` +
    `You decide: steer it with message_subagent (job_id ${job.id}), or stop it explicitly ` +
    `via the Workflow panel kill control if it is genuinely wedged. If it resumes making ` +
    `progress on its own, this flag clears.`
  );
}

                                                                            
export function partialPreview(assembled: string, maxChars = 700): string {
  const s = String(assembled ?? '').trim();
  if (!s) return '';
  if (s.length <= maxChars) return s;
  return `…${s.slice(-maxChars)}`;
}

                                                                       
                                                                        
export function describeConfiguredCaps(opts: {
  maxRuntimeMs?: number;
  maxToolCalls?: number;
  tokenBudget?: number;
}): { maxRuntimeMs?: number; maxToolCalls?: number; tokenBudget?: number; note: string } | null {
  const out: { maxRuntimeMs?: number; maxToolCalls?: number; tokenBudget?: number; note: string } = { note: '' };
  const parts: string[] = [];
  if (opts.maxRuntimeMs && opts.maxRuntimeMs > 0) { out.maxRuntimeMs = opts.maxRuntimeMs; parts.push(`runtime ${Math.round(opts.maxRuntimeMs / 60_000)}m`); }
  if (opts.maxToolCalls && opts.maxToolCalls > 0) { out.maxToolCalls = opts.maxToolCalls; parts.push(`${opts.maxToolCalls} tool calls`); }
  if (opts.tokenBudget && opts.tokenBudget > 0) { out.tokenBudget = opts.tokenBudget; parts.push(`${opts.tokenBudget} tokens`); }
  if (!parts.length) return null;
  out.note = `caps: ${parts.join(' · ')}`;
  return out;
}

                                                                                
                                                                                
                                                                              
                                                            
                                                                              
                                                                               
                                                                           
                                                                              
                                                                           
                                                              
                                                                                

                                                                           
export interface ResumableResultLike { suppressAutoResume?: boolean }

                                                                     
                                                                        
                                                      
export function canAutoResume(fresh: ReadonlyArray<ResumableResultLike>): boolean {
  return fresh.some((r) => !r?.suppressAutoResume);
}

                                                                            
                                                                               
                                                                           
                                                                           
                                                                               
                                                                        
export function shouldResumeAfterRedelivery(i: {
  queuedAny: boolean;                                                        
  resumableAny: boolean;                                                        
  hasFreshResumable: boolean;                                                              
}): boolean {
  if (i.queuedAny) return i.resumableAny;
  return i.hasFreshResumable;
}
