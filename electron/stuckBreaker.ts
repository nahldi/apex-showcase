                                                        
  
                                                                              
                                                                             
                                                                                
                                                                             
                                                             
  
                                                                              

export interface StuckState {
                                                                  
  recent: { sig: string; ts: number }[];
                                                                      
  classStrikes: Record<string, number>;
}

export interface StuckInput {
  tool: string;
                                                                                       
  errorClass: string;
  ts?: number;
}

export interface StuckVerdict {
                                                                                  
  break: boolean;
                                                                       
  strikes: number;
                                                                
  advisory: string;
                                                                                           
  deficit?: 'observation' | 'actuator' | 'horizon';
}

const WINDOW = 12;

export function makeStuckState(): StuckState {
  return { recent: [], classStrikes: {} };
}

function signature(input: StuckInput): string {
  const tool = String(input.tool || 'tool').trim();
  const cls = String(input.errorClass || 'error').trim();
  return `${tool}::${cls}`;
}

                                                                  
export function observeToolFailure(state: StuckState, input: StuckInput): void {
  if (!state || !Array.isArray(state.recent)) return;
  state.recent.push({ sig: signature(input), ts: input.ts ?? Date.now() });
  if (state.recent.length > WINDOW) state.recent.splice(0, state.recent.length - WINDOW);
  const cls = String(input.errorClass || 'error').trim();
  if (!state.classStrikes) state.classStrikes = {};
  state.classStrikes[cls] = (state.classStrikes[cls] || 0) + 1;
}

   
                                                                             
                                                                              
                                                                                  
                                      
                                                                                 
   
export function checkStuck(state: StuckState, input: StuckInput): StuckVerdict {
  const sig = signature(input);
  const prior = state && Array.isArray(state.recent)
    ? state.recent.reduce((n, e) => (e.sig === sig ? n + 1 : n), 0)
    : 0;
  const strikes = prior + 1;                               
  if (strikes < 2) return { break: false, strikes, advisory: '' };

  const cls = String(input.errorClass || 'error').trim();
  const deficit: 'observation' | 'actuator' | 'horizon' | undefined =
    cls === 'not-found' ? 'observation' :
    cls === 'denied' ? 'actuator' :
    cls === 'timeout' ? 'horizon' : undefined;

                                                                             
                                                                                
                                                     
    
                                                                                 
                                                                                
                                                                             
                                                                            
  let advisory: string;
  if (deficit === 'observation') {
    advisory =
      `STOP: ${input.tool} failed ${strikes}x with ${cls} this turn. Observation deficit: the actuator works, ` +
      `you are acting on stale state. Switch to reading the current state first, then act on what it says.`;
  } else if (deficit === 'actuator') {
    advisory =
      `STOP: ${input.tool} failed ${strikes}x with ${cls} this turn. Actuator deficit: the request itself is ` +
      `refused, so re-sending it elsewhere changes nothing. Switch to asking for something narrower.`;
  } else if (deficit === 'horizon') {
    advisory =
      `STOP: ${input.tool} failed ${strikes}x with ${cls} this turn. Horizon deficit: the work does not fit the ` +
      `bound. Switch to delegating it to a sub-agent, or raise the bound explicitly.`;
  } else {
    advisory =
      `STOP: ${input.tool} failed with the same error (${input.errorClass}) ${strikes}x this turn. ` +
      `The strategy CLASS is exhausted - do not retry with tweaked parameters. Switch approach: ` +
      `use a different tool, read more surrounding context first, or delegate this to a sub-agent.`;
  }
  return { break: true, strikes, advisory, deficit };
}
