                                                                                                                                                                     
  
                                                                          
                                            
  
                                                                           
                                                                 
                                                                
                                                                     
                                                                          
                                                                      
         
  
                                                                         
                                                                           
                                                                           
                                                                
                                                                           
                                                                         

import { useEffect, useState } from 'react';

export type LensId = 'browser' | 'editor' | 'chat';

export type CurrentPhase = 'idle' | 'attending' | 'thinking' | 'tool' | 'stream' | 'error';

export interface AgentActivityDetail {
  active?: boolean;
  intensity?: number;
  phase?: CurrentPhase;
  target?: LensId;
  label?: string;
}

export interface CurrentState {
  active: boolean;
                                           
  intensity: number;
  phase: CurrentPhase;
  target: LensId | null;
  label: string | null;
                                                                                
  seq: number;
}

export const IDLE_STATE: CurrentState = {
  active: false,
  intensity: 0,
  phase: 'idle',
  target: null,
  label: null,
  seq: 0,
};

const EVENT_NAME = 'cab:agent-activity';
const STOP_EVENT = 'cab:stop-stream';
                                                                          
const IDLE_DECAY_MS = 60_000;

const LENS_IDS: readonly LensId[] = ['browser', 'editor', 'chat'];
const PHASES: readonly CurrentPhase[] = ['idle', 'attending', 'thinking', 'tool', 'stream', 'error'];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

                                                                          
export function normalizeDetail(detail: unknown, prevSeq: number): CurrentState {
  const d = (detail || {}) as AgentActivityDetail;
  const active = d.active === true;
  const intensity = clamp01(typeof d.intensity === 'number' ? d.intensity : active ? 0.6 : 0);
  const phase: CurrentPhase =
    d.phase && (PHASES as readonly string[]).includes(d.phase) ? d.phase : active ? 'thinking' : 'idle';
  const target: LensId | null =
    d.target && (LENS_IDS as readonly string[]).includes(d.target) ? d.target : null;
  return {
    active: active && phase !== 'idle',
    intensity: phase === 'idle' ? 0 : intensity,
    phase: active ? phase : 'idle',
    target,
    label: typeof d.label === 'string' && d.label ? d.label.slice(0, 80) : null,
    seq: prevSeq + 1,
  };
}

                                                                       
export function emitAgentActivity(detail: AgentActivityDetail): void {
  try {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail }));
  } catch {
                                                      
  }
}

   
                                                                           
                                                                              
                              
   
export function subscribeAgentActivity(cb: (state: CurrentState) => void): () => void {
  let seq = 0;
  const onActivity = (e: Event) => {
    const next = normalizeDetail((e as CustomEvent).detail, seq);
    seq = next.seq;
    cb(next);
  };
  const onStop = () => {
    seq += 1;
    cb({ ...IDLE_STATE, seq });
  };
  window.addEventListener(EVENT_NAME, onActivity as EventListener);
  window.addEventListener(STOP_EVENT, onStop);
  return () => {
    window.removeEventListener(EVENT_NAME, onActivity as EventListener);
    window.removeEventListener(STOP_EVENT, onStop);
  };
}

   
                                                                          
                                                                             
   
export function useCurrentActivity(): CurrentState {
  const [state, setState] = useState<CurrentState>(IDLE_STATE);
  useEffect(() => {
    let decay: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeAgentActivity((next) => {
      setState(next);
      if (decay) clearTimeout(decay);
      if (next.active) {
        decay = setTimeout(() => setState((s) => ({ ...IDLE_STATE, seq: s.seq + 1 })), IDLE_DECAY_MS);
      }
    });
    return () => {
      if (decay) clearTimeout(decay);
      unsub();
    };
  }, []);
  return state;
}

                                                                             
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const on = () => setReduced(mq.matches);
      mq.addEventListener('change', on);
      return () => mq.removeEventListener('change', on);
    } catch {
      return undefined;
    }
  }, []);
  return reduced;
}

                                                             
export interface PoolRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LensRects = Partial<Record<LensId, PoolRect>>;

                                                                        
export function readRgbToken(el: Element, name: string, fallback: [number, number, number]): [number, number, number] {
  try {
    const raw = getComputedStyle(el).getPropertyValue(name).trim();
    const parts = raw.split(/[\s,]+/).map((n) => parseFloat(n));
    if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) {
      return [parts[0] / 255, parts[1] / 255, parts[2] / 255];
    }
  } catch {
                      
  }
  return fallback;
}

                                                                
export function readHexToken(el: Element, name: string, fallback: [number, number, number]): [number, number, number] {
  try {
    const raw = getComputedStyle(el).getPropertyValue(name).trim();
    const m = /^#?([0-9a-f]{6})$/i.exec(raw);
    if (m) {
      const v = parseInt(m[1], 16);
      return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    }
  } catch {
                      
  }
  return fallback;
}
