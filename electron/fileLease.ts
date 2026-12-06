                                                                              
                                                                             
                                                                              
                                                                             
                                                                                
                                                                                 
  
                                                                                
                                                                 
                                                                             
  
                                                                            
                                                                             
                                                                                 

import path from 'node:path';

                                                                       
                                                                              
export const FILE_LEASE_PREFIX = 'file-lease::';

                                                                           
                                                                               
                                                                            
export function canonicalLeasePath(p: string): string {
  let r: string;
  try { r = path.resolve(String(p ?? '')); } catch { r = String(p ?? ''); }
  r = r.replace(/\\/g, '/');
  if (process.platform === 'win32') r = r.toLowerCase();
  return r;
}

                                                       
export function fileLeaseKey(canonicalPath: string): string {
  return FILE_LEASE_PREFIX + canonicalPath;
}

                                                                         
                                                                          
                                                                  
function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') i++;                                       
        re += '.*';
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if ('\\^$.|+()[]{}/'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp('^' + re + '$');
}

                                                                               
export function leaseMatchesPath(leasePathOrGlob: string, targetCanonical: string): boolean {
  if (!leasePathOrGlob || !targetCanonical) return false;
  if (!/[*?[\]{}]/.test(leasePathOrGlob)) return leasePathOrGlob === targetCanonical;
  try { return globToRegExp(leasePathOrGlob).test(targetCanonical); } catch { return leasePathOrGlob === targetCanonical; }
}

                                                                            
export interface LeaseCandidate { owner: string; pathOrGlob: string }

export interface LeaseDecision { allowed: boolean; error?: string; leasedBy?: string }

   
                                                                           
  
                                                                             
                                                                  
                                                     
                                                                              
                                                                            
                                                                             
   
export function decideLeaseWrite(input: {
  callerIsWorker: boolean;
  callerJobId?: string;
  targetCanonical: string;
  leases: LeaseCandidate[];
  isLiveWorker: (owner: string) => boolean;
  titleForOwner?: (owner: string) => string | undefined;
}): LeaseDecision {
                                                                 
  if (!input.callerIsWorker) return { allowed: true };
  const target = input.targetCanonical;
  let blocker: LeaseCandidate | undefined;
  for (const lease of input.leases || []) {
    if (!lease || !leaseMatchesPath(lease.pathOrGlob, target)) continue;
    if (lease.owner === input.callerJobId) return { allowed: true };                         
    if (!input.isLiveWorker(lease.owner)) continue;                                           
    if (!blocker) blocker = lease;
  }
  if (!blocker) return { allowed: true };
  const title = input.titleForOwner?.(blocker.owner);
  const who = title ? `${blocker.owner} (${title})` : blocker.owner;
  return { allowed: false, leasedBy: blocker.owner, error: `file leased by ${who} — coordinate or wait` };
}
