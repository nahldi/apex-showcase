                                                                                
                                                                           
                                                                   


  
                                                                                 
                                                                              
                                                                                
                                                                                    
                                                                                
                                                                            
                                                                                  
                                                                                
                                                                                  
                                                                             
                                                                              
                                                                                
                                                                            
  
                                                                     
                                                                                 
import type { Participant } from '../types';
import { parseMentions, wokenVoicePreamble } from './participants';

                                                                   
export const MAX_AGENT_HOPS = 6;
                                                                              
                                                                                  
export const MAX_CONFIGURABLE_HOPS = 50;

                                                                        
                                                                          
                                                    
export interface WakeState {
  hop: number;
  woken: string[];
}

                                                         
export function initialWakeState(): WakeState {
  return { hop: 0, woken: [] };
}

                                           
export interface WakePlan {
                                                            
  targets: string[];
                                                                          
  stop: boolean;
                                                          
  reason: string;
                                                                             
  nextState: WakeState;
}

                                                                              
                                                                          
                                                        
                                                
                                                                             
                                                                               
                                                                                  
                                                                               
                                                                        
                                                                
export function clampMaxHops(n: number | undefined): number {
  if (typeof n !== 'number' || Number.isNaN(n)) return MAX_AGENT_HOPS;
  if (n <= 0) return Infinity;
  if (!Number.isFinite(n)) return Infinity;
  return Math.max(1, Math.min(Math.round(n), MAX_CONFIGURABLE_HOPS));
}

export function planNextWake(args: {
  finishedAuthorId: string;
  finishedText: string;
  participants: Participant[];
  chatMode: 'all' | 'mention';
  state: WakeState;
                                                                         
                                                                           
  maxHops?: number;
                                                                         
                                                                                
                                                                                
                                                                              
                                                                              
                                                                                
                                                                    
  alreadyQueued?: string[];
}): WakePlan {
  const { finishedAuthorId, finishedText, participants, chatMode, state } = args;
  const maxHops = clampMaxHops(args.maxHops);
  const alreadyQueued = new Set(args.alreadyQueued || []);
  const keep: WakeState = { hop: state.hop, woken: [...state.woken] };

  if (state.hop >= maxHops) {
    return {
      targets: [],
      stop: true,
      reason: `hop budget exhausted (${maxHops})`,
      nextState: keep,
    };
  }

  const woken = new Set(state.woken);
  const active = (participants || []).filter((p) => p && p.active);

  let targets: string[];
  if (chatMode === 'all') {
                                                                              
                                                                                
                                                         
    const candidates = active.map((p) => p.id);
    targets = candidates.filter((id) => id !== finishedAuthorId && !woken.has(id));
  } else {
                                                                                
                                                                                 
                                                                            
                                                                             
                                                                                 
                                                                                  
                                                                          
                                                                                
                                  
    const candidates = parseMentions(finishedText, active).map((p) => p.id);
    targets = candidates.filter((id) => id !== finishedAuthorId);
  }

                                                                              
                                                                         
                                                                                   
                                                                                  
  if (alreadyQueued.size) targets = targets.filter((id) => !alreadyQueued.has(id));

  if (!targets.length) {
    return {
      targets: [],
      stop: true,
      reason: chatMode === 'all' ? 'all responded' : 'no new mentions',
      nextState: keep,
    };
  }

                                                                                
                                                                              
                                                                              
                                                                
  const nextWoken =
    chatMode === 'all' && !woken.has(finishedAuthorId)
      ? Array.from(new Set([...state.woken, finishedAuthorId, ...targets]))
      : Array.from(new Set([...state.woken, ...targets]));

  return {
    targets,
    stop: false,
    reason:
      chatMode === 'all'
        ? `waking ${targets.length} remaining participant(s)`
        : `mentioned: ${targets.join(', ')}`,
    nextState: { hop: state.hop + 1, woken: nextWoken },
  };
}

                                                                              
                                                                             
export function wakeUserMarker(fromName: string, _toName: string): string {
                                                                                
                                                                              
  return `[${fromName} mentioned you \u2014 respond in the group chat]\n\n${wokenVoicePreamble(fromName)}`;
}
