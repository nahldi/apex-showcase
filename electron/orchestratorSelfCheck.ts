                                                                      
  
                                                                               
                                                                         
                                                               
  
                                                                               
                                                                               
                                                                               
                                                        
  
                                                                                     

export const ORCHESTRATOR_SELFCHECK_VERSION = 1;

export type WorkBalanceTier = 'ultracode' | 'ascend' | 'other';

export interface TurnWorkTally {
                                                                                                   
  selfMutations: number;
                                      
  workersSpawned: number;
                                                                  
  workerMessages: number;
  tier: WorkBalanceTier;
}

export interface WorkBalanceVerdict {
  nudge: boolean;
  severity: 'none' | 'soft' | 'hard';
                                               
  text: string;
}

const NONE: WorkBalanceVerdict = { nudge: false, severity: 'none', text: '' };

export function evaluateWorkBalance(tally: TurnWorkTally): WorkBalanceVerdict {
  const delegation = tally.workersSpawned + tally.workerMessages;
  const n = tally.selfMutations;

  if (tally.tier === 'other') return NONE;
  if (n <= 1) return NONE;

                                                                                
                                                                                 
  if (n >= 3 && delegation === 0) {
    return {
      nudge: true,
      severity: 'hard',
      text: `Work-balance check (HARD): ${n} direct edits, 0 sub-agents this turn — a process violation, not a preference. At ultracode EVERY file edit is delegated — there is no "load-bearing seam" or "one core file" exception. Stop editing; spawn a worker with the exact anchors and verify its diff.`,
    };
  }

                                                                               
  if (n >= 8 && delegation <= 1) {
    return {
      nudge: true,
      severity: 'hard',
      text: `Work-balance check (HARD): ${n} direct edits with only ${delegation} sub-agent(s) this turn — one token spawn does not buy solo grinding. At ultracode EVERY file edit is delegated — there is no "load-bearing seam" or "one core file" exception. Stop editing; spawn a worker with the exact anchors and verify its diff.`,
    };
  }

                                                                                     
  if (n >= 2 && delegation === 0) {
    return {
      nudge: true,
      severity: 'soft',
      text: `Work-balance check: ${n} direct edits, 0 sub-agents this turn. You are at orchestrator tier — delegate now. There is no "load-bearing seam" you must own; hand the edit to a worker with the exact file anchors and verify its diff.`,
    };
  }

                                                                              
                                                         
  if (n >= 12 && n >= 6 * (delegation + 1)) {
    return {
      nudge: true,
      severity: 'soft',
      text: `Work-balance check: ${n} direct edits with only ${delegation} sub-agents this turn — that is still grinding solo. Delegate the remaining edits to workers and keep only verification.`,
    };
  }

  return NONE;
}
