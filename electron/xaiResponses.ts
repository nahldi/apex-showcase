   
                                       
  
                                                                 
                                                                 
                                                                           
                                                           
                                   
  
                                                                           
                                                                         
                                                                              
   

import { sanitizeTopLevelToolSchema } from './toolSchemaSanitize.js';

// ---------------------------------------------------------------------------
//                             
// ---------------------------------------------------------------------------

                                                             
export const XAI_RESPONSES_ENDPOINT = 'https://api.x.ai/v1/responses';

                                                                    
export const XAI_RESPONSES_STORE = false as const;

export type XaiReasoningEffort = 'low' | 'medium' | 'high';

export type XaiRoundUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  thinking_output_tokens?: number;
                                                                    
  context_entry?: number;
                                                                             
  context_used?: number;
                                                                             
  input_tokens_are_fresh?: boolean;
  context_window?: number;
};

export type XaiResponsesFunctionTool = {
  type: 'function';
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
};

                                                                  
export type XaiIncomingToolDef = {
  name?: unknown;
  description?: unknown;
  input_schema?: unknown;
                                                      
  parameters?: unknown;
  type?: unknown;
};

export type XaiFunctionCallItem = {
  call_id: string;
  name: string;
                                                                         
  arguments: string;
};

export type XaiStreamAction =
  | { kind: 'thinking'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'function_call'; call: XaiFunctionCallItem }
  | { kind: 'usage'; usage: XaiRoundUsage }
  | { kind: 'completed' }
  | { kind: 'noop' };

export type XaiToolUseBlock = {
  type: 'tool_use';
                                                                   
  id: string;
  name: string;
  input: unknown;
  call_id: string;
};

export type XaiTextBlock = {
  type: 'text';
  text: string;
};

export type XaiFinalContentBlock = XaiTextBlock | XaiToolUseBlock;

export type XaiResponsesAssembly = {
  text: string;
  thinkingText: string;
  finalContent: XaiFinalContentBlock[];
  functionCalls: XaiFunctionCallItem[];
  usage: XaiRoundUsage | null;
  stopReason: 'tool_use' | 'end_turn' | 'stop' | null;
};

export type XaiResponsesAccumulator = {
  text: string;
  thinkingText: string;
                                                                                        
  functionCalls: Map<string, XaiFunctionCallItem>;
                                                                               
                                                                                  
                            
  emittedCalls: Set<string>;
                                                                         
                                                                                    
                                                                                          
                                                                                           
  completeCalls: Set<string>;
                                                                             
                                                                                      
  conflictedCalls: Set<string>;
                                                                                 
                                                             
  failedHard: boolean;
                                                                                    
                                                                           
  incomplete: boolean;
                                                                                 
                                                                                      
                                                             
  completedOk: boolean;
  usage: XaiRoundUsage | null;
  completed: boolean;
};

// ---------------------------------------------------------------------------
//                                 
// ---------------------------------------------------------------------------

   
                                                                             
                                                                                
                                                                            
                                                                    
   
export function clampXaiReasoningEffort(effort: unknown): XaiReasoningEffort {
  const e = String(effort || '').toLowerCase().trim();
  if (e === 'low' || e === 'medium' || e === 'high') return e;
  if (e === 'fast' || e === 'minimal') return 'low';
  if (e === 'xhigh' || e === 'ascend' || e === 'ascended' || e === 'max' || e === 'ultracode') {
    return 'high';
  }
  return 'medium';
}

// ---------------------------------------------------------------------------
//                          
// ---------------------------------------------------------------------------

   
                                                                      
                                                                          
                                                                           
                                                                         
                                                                       
                                        
   
export function sanitizeXaiToolSchema(schema: unknown): Record<string, unknown> {
  const parentProps =
    schema && typeof schema === 'object' && !Array.isArray(schema)
      ? (schema as Record<string, unknown>).properties
      : undefined;
  const sanitized = sanitizeTopLevelToolSchema(schema) as Record<string, unknown>;
  if (
    parentProps &&
    typeof parentProps === 'object' &&
    !Array.isArray(parentProps) &&
    Object.keys(parentProps as object).length > 0
  ) {
    const sp = sanitized.properties;
    if (!sp || typeof sp !== 'object' || Array.isArray(sp) || Object.keys(sp as object).length === 0) {
      return { ...sanitized, type: 'object', properties: { ...(parentProps as object) } };
    }
    return {
      ...sanitized,
      type: 'object',
      properties: { ...(parentProps as object), ...(sp as object) },
    };
  }
  if (!sanitized || typeof sanitized !== 'object' || Array.isArray(sanitized)) {
    return { type: 'object', properties: {} };
  }
  return sanitized;
}

   
                                                                             
                                                                             
                                                                         
   
export function normalizeXaiResponsesTools(
  tools: XaiIncomingToolDef[] | null | undefined,
): XaiResponsesFunctionTool[] {
  if (!Array.isArray(tools) || tools.length === 0) return [];
  const out: XaiResponsesFunctionTool[] = [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    const name = String(t.name || '').trim();
    if (!name) continue;
    const rawSchema =
      t.input_schema !== undefined && t.input_schema !== null
        ? t.input_schema
        : t.parameters !== undefined && t.parameters !== null
          ? t.parameters
          : { type: 'object', properties: {} };
    const parameters = sanitizeXaiToolSchema(rawSchema);
    const tool: XaiResponsesFunctionTool = {
      type: 'function',
      name,
      parameters,
    };
    if (t.description != null && String(t.description).length > 0) {
      tool.description = String(t.description);
    }
    out.push(tool);
  }
  return out;
}

   
                                                                           
                                                                        
   
export function hasRootUnionSchema(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return false;
  const s = schema as Record<string, unknown>;
  return (
    Object.prototype.hasOwnProperty.call(s, 'oneOf') ||
    Object.prototype.hasOwnProperty.call(s, 'anyOf') ||
    Object.prototype.hasOwnProperty.call(s, 'allOf')
  );
}

// ---------------------------------------------------------------------------
//                                        
// ---------------------------------------------------------------------------

   
                                                         
                                                               
   
export function applyXaiResponsesRequestDefaults(
  body: Record<string, unknown>,
  opts?: { effort?: unknown; model?: string; promptCacheKey?: string },
): Record<string, unknown> {
                                                                        
                                                                                
  const next: Record<string, unknown> = {
    ...body,
    store: XAI_RESPONSES_STORE,
    include: ['reasoning.encrypted_content'],
  };
  if (opts?.model) next.model = opts.model;
  const promptCacheKey = String(opts?.promptCacheKey || '').trim();
  if (promptCacheKey) next.prompt_cache_key = promptCacheKey.slice(0, 64);
                                                                              
                                                                                
                                                                              
                                                     
  const effort = clampXaiReasoningEffort(opts?.effort);
  const prevReasoning =
    next.reasoning && typeof next.reasoning === 'object' && !Array.isArray(next.reasoning)
      ? (next.reasoning as Record<string, unknown>)
      : {};
  next.reasoning = { ...prevReasoning, effort };
  if ('reasoning_effort' in next) delete next.reasoning_effort;
  return next;
}

                                                             
export function assertXaiResponsesStoreFalse(body: Record<string, unknown>): void {
  if (body.store !== false) {
    throw new Error(
      `xAI Responses contract violation: store must be false (got ${JSON.stringify(body.store)})`,
    );
  }
}

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

   
                                                                    
                                                            
   
export function mapXaiResponsesUsage(
  usage: unknown,
  contextWindow?: number,
): XaiRoundUsage | null {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return null;
  const u = usage as Record<string, unknown>;

  const inputRaw = num(u.input_tokens ?? u.prompt_tokens);
  const outputRaw = num(u.output_tokens ?? u.completion_tokens);
  if (inputRaw == null && outputRaw == null) return null;

  const inputDetails =
    u.input_tokens_details && typeof u.input_tokens_details === 'object'
      ? (u.input_tokens_details as Record<string, unknown>)
      : u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
        ? (u.prompt_tokens_details as Record<string, unknown>)
        : null;
  const outputDetails =
    u.output_tokens_details && typeof u.output_tokens_details === 'object'
      ? (u.output_tokens_details as Record<string, unknown>)
      : u.completion_tokens_details && typeof u.completion_tokens_details === 'object'
        ? (u.completion_tokens_details as Record<string, unknown>)
        : null;

  const cached = num(inputDetails?.cached_tokens);
  const reasoning = num(outputDetails?.reasoning_tokens);

                                                                             
  const inputTotal = inputRaw ?? 0;
  const fresh =
    cached != null && cached >= 0 ? Math.max(0, inputTotal - cached) : inputTotal;

  const out: XaiRoundUsage = {
    input_tokens: fresh,
    output_tokens: outputRaw ?? 0,
    input_tokens_are_fresh: true,
    context_entry: inputTotal,
    context_used: inputTotal + (outputRaw ?? 0),
  };
  if (cached != null && cached > 0) out.cache_read_input_tokens = cached;
  if (reasoning != null && reasoning > 0) out.thinking_output_tokens = reasoning;
  if (contextWindow != null && contextWindow > 0) out.context_window = contextWindow;
  else {
    const liveCw = num(u.context_window ?? u.model_context_window);
    if (liveCw != null && liveCw > 0) out.context_window = liveCw;
  }
  return out;
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

// ---------------------------------------------------------------------------
//                                            
// ---------------------------------------------------------------------------

   
                                                                   
                                                                               
                                                             
   
export function extractXaiFunctionCall(item: unknown): XaiFunctionCallItem | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const it = item as Record<string, unknown>;
  const type = String(it.type || '');
                                                                 
  if (
    type &&
    type !== 'function_call' &&
    type !== 'function_call_output' &&
    !type.endsWith('function_call')
  ) {
                                                                                 
                                                                      
    if (type.startsWith('response.') || type === 'message' || type === 'reasoning') return null;
  }
  const name = String(it.name || '').trim();
  const callId = String(it.call_id || it.callId || it.id || '').trim();
  if (!name || !callId) return null;
                                                                                   
  if (type === 'message' || type === 'reasoning') return null;
  let args = '';
  if (typeof it.arguments === 'string') args = it.arguments;
  else if (it.arguments != null) {
    try {
      args = JSON.stringify(it.arguments);
    } catch {
      args = '{}';
    }
  } else if (typeof it.input === 'string') {
    args = it.input;
  } else if (it.input != null && typeof it.input === 'object') {
    try {
      args = JSON.stringify(it.input);
    } catch {
      args = '{}';
    }
  }
  return { call_id: callId, name, arguments: args };
}

                                                                        
export function parseXaiFunctionArguments(raw: string): unknown {
  const s = (raw || '').trim();
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
                                                                              
                                                                          
    return { _raw: raw };
  }
}

// ---------------------------------------------------------------------------
//                    
// ---------------------------------------------------------------------------

export function createXaiResponsesAccumulator(): XaiResponsesAccumulator {
  return {
    text: '',
    thinkingText: '',
    functionCalls: new Map(),
    emittedCalls: new Set(),
    completeCalls: new Set(),
    conflictedCalls: new Set(),
    failedHard: false,
    incomplete: false,
    completedOk: false,
    usage: null,
    completed: false,
  };
}

   
                                                                              
                                                 
  
                                                   
                                    
                                            
                                 
                                                                                  
                                           
   
export function reduceXaiResponsesEvent(
  state: XaiResponsesAccumulator,
  event: unknown,
): XaiStreamAction[] {
  if (event == null) return [{ kind: 'noop' }];
                                           
  if (event === '[DONE]') {
    state.completed = true;
    return [{ kind: 'completed' }];
  }
  if (typeof event !== 'object' || Array.isArray(event)) return [{ kind: 'noop' }];
  const ev = event as Record<string, unknown>;
  const type = String(ev.type || '');
  const actions: XaiStreamAction[] = [];

                                                                               
  if (
    type === 'response.reasoning_text.delta' ||
    type === 'response.reasoning_summary_text.delta' ||
    type === 'response.reasoning.delta'
  ) {
    const delta = extractDeltaText(ev);
    if (delta) {
      state.thinkingText += delta;
      actions.push({ kind: 'thinking', text: delta });
    }
    return actions.length ? actions : [{ kind: 'noop' }];
  }

                                                                               
  if (
    type === 'response.output_text.delta' ||
    type === 'response.text.delta' ||
    type === 'response.content_part.delta'
  ) {
    const delta = extractDeltaText(ev);
    if (delta) {
      state.text += delta;
      actions.push({ kind: 'text', text: delta });
    }
    return actions.length ? actions : [{ kind: 'noop' }];
  }

                                                                               
  if (
    type === 'response.output_item.done' ||
    type === 'response.output_item.added' ||
    type === 'response.function_call_arguments.done'
  ) {
    const item = (ev.item && typeof ev.item === 'object' ? ev.item : ev) as Record<string, unknown>;
                                                                                   
                                                                                
                                                                                   
                                                                   
    const candidate =
      type === 'response.function_call_arguments.done' && item.type !== 'function_call'
        ? { ...item, type: 'function_call' }
        : item;
    const call = extractXaiFunctionCall(candidate);
    if (call) {
                                                                                 
                                                                                        
                                                                                 
                                                                                      
                                                                                   
      noteFunctionCall(state, call, { complete: type !== 'response.output_item.added' });
    }
    return actions.length ? actions : [{ kind: 'noop' }];
  }

                                                                                 
  if (
    type === 'response.failed' ||
    type === 'response.error' ||
    type === 'response.cancelled' ||
    type === 'response.canceled' ||
    type === 'response.incomplete'
  ) {
    state.completed = true;
    if (type === 'response.incomplete') state.incomplete = true;
    else state.failedHard = true;
    const response = ev.response && typeof ev.response === 'object' ? (ev.response as Record<string, unknown>) : ev;
    const usage = mapXaiResponsesUsage(response.usage ?? ev.usage);
    if (usage) { state.usage = usage; actions.push({ kind: 'usage', usage }); }
                                                                                  
    actions.push({ kind: 'completed' });
    return actions;
  }

                                                                               
  if (type === 'response.completed' || type === 'response.done') {
    state.completed = true;
    const response =
      ev.response && typeof ev.response === 'object'
        ? (ev.response as Record<string, unknown>)
        : ev;
                                                                      
    const status = String(response.status ?? ev.status ?? '').toLowerCase();
    if (status === 'failed' || status === 'errored' || status === 'error' || status === 'cancelled' || status === 'canceled') state.failedHard = true;
    else if (status === 'incomplete') state.incomplete = true;
    const usage = mapXaiResponsesUsage(response.usage ?? ev.usage);
    if (usage) {
      state.usage = usage;
      actions.push({ kind: 'usage', usage });
    }
                                                                                          
                                                                                          
                                                                                              
    harvestOutputArray(state, response.output, actions);
                                                  
    if (response !== ev) harvestOutputArray(state, ev.output, actions);
    if (!state.failedHard && !state.incomplete) state.completedOk = true;
    flushCompleteCalls(state, actions);
    actions.push({ kind: 'completed' });
    return actions;
  }

                                                                               
  if (type === 'response.usage' || type === 'response.usage.done') {
    const usage = mapXaiResponsesUsage(ev.usage ?? (ev.response as any)?.usage);
    if (usage) {
      state.usage = usage;
      return [{ kind: 'usage', usage }];
    }
    return [{ kind: 'noop' }];
  }

                                                                               
  if (type === 'function_call' || (ev.call_id && ev.name && !type.startsWith('response.'))) {
    const call = extractXaiFunctionCall(ev);
    if (call) {
                                                                                     
                                                                            
      noteFunctionCall(state, call, { complete: true });
      return actions.length ? actions : [{ kind: 'noop' }];
    }
  }

  return [{ kind: 'noop' }];
}

function extractDeltaText(ev: Record<string, unknown>): string {
  if (typeof ev.delta === 'string') return ev.delta;
  if (ev.delta && typeof ev.delta === 'object') {
    const d = ev.delta as Record<string, unknown>;
    if (typeof d.text === 'string') return d.text;
    if (typeof d.delta === 'string') return d.delta;
  }
  if (typeof ev.text === 'string') return ev.text;
  return '';
}

                                                                              
                                                                                      
                                                                            
                                                                                 
function noteFunctionCall(
  state: XaiResponsesAccumulator,
  call: XaiFunctionCallItem,
  opts: { complete: boolean },
): void {
  rememberFunctionCall(state, call);
  if (opts.complete) state.completeCalls.add(call.call_id);
}

                                                                            
                                                                                    
function isXaiCallValid(call: XaiFunctionCallItem | undefined): boolean {
  if (!call || typeof call.name !== 'string' || call.name.length === 0) return false;
  const raw = String(call.arguments || '');
  if (raw.length === 0) return true;                          
  try { const p = JSON.parse(raw); return !!p && typeof p === 'object' && !Array.isArray(p); } catch { return false; }
}

                                                                                   
                                                                              
                                                                          
function flushCompleteCalls(state: XaiResponsesAccumulator, actions: XaiStreamAction[]): void {
  if (!state.completedOk || state.failedHard || state.incomplete) return;
  for (const [callId, call] of state.functionCalls) {
    if (!state.completeCalls.has(callId) || state.conflictedCalls.has(callId) || state.emittedCalls.has(callId)) continue;
    if (!isXaiCallValid(call)) continue;
    state.emittedCalls.add(callId);
    actions.push({ kind: 'function_call', call });
  }
}

function rememberFunctionCall(state: XaiResponsesAccumulator, call: XaiFunctionCallItem): void {
                                                                               
                                                                                   
                                                                                     
                                            
  const prev = state.functionCalls.get(call.call_id);
  if (prev) {
    if (prev.name && call.name && prev.name !== call.name) state.conflictedCalls.add(call.call_id);
    state.functionCalls.set(call.call_id, {
      call_id: call.call_id,
      name: call.name || prev.name,
      arguments: call.arguments || prev.arguments,
    });
  } else {
    state.functionCalls.set(call.call_id, call);
  }
}

function harvestOutputArray(
  state: XaiResponsesAccumulator,
  output: unknown,
  actions: XaiStreamAction[],
): void {
  if (!Array.isArray(output)) return;
  for (const entry of output) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
                                                                  
    if (e.type === 'message' && Array.isArray(e.content) && !state.text) {
      for (const part of e.content) {
        if (!part || typeof part !== 'object') continue;
        const p = part as Record<string, unknown>;
        if ((p.type === 'output_text' || p.type === 'text') && typeof p.text === 'string') {
          state.text += p.text;
          actions.push({ kind: 'text', text: p.text });
        }
      }
    }
                                             
    if (e.type === 'reasoning' && !state.thinkingText) {
      if (typeof e.text === 'string' && e.text) {
        state.thinkingText += e.text;
        actions.push({ kind: 'thinking', text: e.text });
      } else if (Array.isArray(e.summary)) {
        for (const s of e.summary) {
          if (s && typeof s === 'object' && typeof (s as any).text === 'string') {
            const t = String((s as any).text);
            state.thinkingText += t;
            actions.push({ kind: 'thinking', text: t });
          }
        }
      }
    }
    const call = extractXaiFunctionCall(e);
    if (call) {
                                                                                 
      const st = String((e as Record<string, unknown>).status ?? '').toLowerCase();
      const inProgress = st === 'in_progress' || st === 'incomplete' || st === 'searching' || st === 'pending';
      noteFunctionCall(state, call, { complete: !inProgress });
    }
  }
}

// ---------------------------------------------------------------------------
//                               
// ---------------------------------------------------------------------------

   
                                                     
                                                                           
                                       
                                                          
   
export function assembleXaiResponsesFinal(
  state: XaiResponsesAccumulator,
): XaiResponsesAssembly {
                                                                            
                                                                                   
                                                                                       
                                                                              
                                     
  const functionCalls = state.completedOk
    ? [...state.functionCalls.values()].filter(
        (c) => state.completeCalls.has(c.call_id) && !state.conflictedCalls.has(c.call_id) && isXaiCallValid(c),
      )
    : [];
  const finalContent: XaiFinalContentBlock[] = [];
  const text = state.text;
  if (text) finalContent.push({ type: 'text', text });
  for (const call of functionCalls) {
    finalContent.push({
      type: 'tool_use',
      id: call.call_id,
      name: call.name,
      input: parseXaiFunctionArguments(call.arguments),
      call_id: call.call_id,
    });
  }
  const stopReason: XaiResponsesAssembly['stopReason'] = functionCalls.length
    ? 'tool_use'
    : state.completedOk
      ? 'end_turn'
      : null;
  return {
    text,
    thinkingText: state.thinkingText,
    finalContent,
    functionCalls,
    usage: state.usage,
    stopReason,
  };
}

   
                                                               
                                     
   
export function reduceXaiResponsesEvents(
  events: unknown[],
): { actions: XaiStreamAction[]; assembly: XaiResponsesAssembly } {
  const state = createXaiResponsesAccumulator();
  const actions: XaiStreamAction[] = [];
  for (const ev of events) {
    const step = reduceXaiResponsesEvent(state, ev);
    for (const a of step) {
      if (a.kind !== 'noop') actions.push(a);
    }
  }
                                                                          
                                                                               
  flushCompleteCalls(state, actions);
  return { actions, assembly: assembleXaiResponsesFinal(state) };
}

   
                                                
                                                                        
                                      
   
export function parseXaiResponsesSseDataLine(line: string): unknown | null {
  const raw = line.endsWith('\r') ? line.slice(0, -1) : line;
  if (!raw.startsWith('data:')) return null;
  const data = raw.slice(5).trim();
  if (!data) return null;
  if (data === '[DONE]') return '[DONE]';
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
