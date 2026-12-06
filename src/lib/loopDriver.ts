                        
  
                                                                             
                                                                             
                                                                                 
                                                                              
                                                                                 
                                                                                 
                                                               
  
                                                                            
                                                                               
                                                                                 
                                                                                 

import { useSessions } from '../stores/sessions';
import * as queueDrain from './queueDrain';

export interface LoopState {
  prompt: string;
  iterations: number;
  maxIterations: number;
  startedAt: number;
  maxRuntimeMs: number;
  stopRegex?: RegExp;
  active: boolean;
}

export interface LoopOptions {
  maxIterations?: number;
  maxRuntimeMs?: number;
  stopCondition?: string;
}

                                                                                
                                             
const DEFAULT_MAX_ITERATIONS = 25;
const DEFAULT_MAX_RUNTIME_MS = 30 * 60 * 1000;

const loops = new Map<string, LoopState>();

                                                                           
                                                                                
                                                                              
                                                                                  
                                                                                
                                                                                 
                                                      
const enqueuing = new Set<string>();

                                                                                
function enqueueSend(sessionId: string, prompt: string): void {
  try {
    enqueuing.add(sessionId);
    useSessions.getState().setSessionQueue(sessionId, (q) => [...q, prompt]);
    queueDrain.notifyTurnEnded(sessionId);
  } catch {
                                                                                
  } finally {
    enqueuing.delete(sessionId);
  }
}

                                                                 
function lastAssistantMessage(sessionId: string): { content?: string; error?: string } | undefined {
  try {
    const s = useSessions.getState().sessions.find((x) => x.id === sessionId);
    if (!s || !Array.isArray(s.messages)) return undefined;
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      if (m && m.role === 'assistant') return m as { content?: string; error?: string };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function compileStopRegex(stopCondition?: string): RegExp | undefined {
  const raw = (stopCondition || '').trim();
  if (!raw) return undefined;
  try {
    return new RegExp(raw, 'i');
  } catch {
                                                                             
    const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(escaped, 'i');
  }
}

   
                                                                              
                                                                              
   
export function startLoop(sessionId: string, prompt: string, opts?: LoopOptions): void {
  if (!sessionId) return;
  const p = (prompt || '').trim();
  if (!p) return;
  const maxIterations =
    opts?.maxIterations && opts.maxIterations > 0 ? Math.floor(opts.maxIterations) : DEFAULT_MAX_ITERATIONS;
  const maxRuntimeMs =
    opts?.maxRuntimeMs && opts.maxRuntimeMs > 0 ? Math.floor(opts.maxRuntimeMs) : DEFAULT_MAX_RUNTIME_MS;
  loops.set(sessionId, {
    prompt: p,
    iterations: 0,
    maxIterations,
    startedAt: Date.now(),
    maxRuntimeMs,
    stopRegex: compileStopRegex(opts?.stopCondition),
    active: true,
  });
  enqueueSend(sessionId, p);
}

                                                               
export function stopLoop(sessionId: string): boolean {
  const st = loops.get(sessionId);
  if (!st || !st.active) {
    loops.delete(sessionId);
    return false;
  }
  st.active = false;
  loops.delete(sessionId);
  return true;
}

                                                        
export function isLooping(sessionId: string): boolean {
  const st = loops.get(sessionId);
  return !!st && st.active;
}

function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

                                                                        
export function loopStatus(sessionId: string): string {
  const st = loops.get(sessionId);
  if (!st || !st.active) return 'not looping';
  const elapsed = fmtElapsed(Date.now() - st.startedAt);
  const budget = fmtElapsed(st.maxRuntimeMs);
  return `looping: iteration ${st.iterations}/${st.maxIterations}, elapsed ${elapsed} (cap ${budget})`;
}

   
                                                                                 
                                                                           
                                                                        
               
   
export function onTurnEnded(sessionId: string): void {
  try {
                                                                             
                                                                      
    if (enqueuing.has(sessionId)) return;

    const st = loops.get(sessionId);
    if (!st || !st.active) return;

    st.iterations += 1;

                                    
    if (st.iterations >= st.maxIterations) {
      stopLoop(sessionId);
      return;
    }

                                     
    if (Date.now() - st.startedAt >= st.maxRuntimeMs) {
      stopLoop(sessionId);
      return;
    }

                                                                               
    const last = lastAssistantMessage(sessionId);
    if (last && last.error) {
      stopLoop(sessionId);
      return;
    }

                                                                         
    if (st.stopRegex && last && typeof last.content === 'string' && st.stopRegex.test(last.content)) {
      stopLoop(sessionId);
      return;
    }

                                          
    enqueueSend(sessionId, st.prompt);
  } catch {
                                                                                
    try {
      stopLoop(sessionId);
    } catch {
                            
    }
  }
}

                                                                               
queueDrain.registerTurnEndedObserver(onTurnEnded);
