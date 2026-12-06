                                                                        
  
                                                                               
                                                                              
                                                                        
                                                       
  
                                                                                
                                                                            
                                                                             
                                                                                
                                                                         
                                                
                                                                          
  
                                                                             
                                                                              
                                                                            
                                                        

import { useEffect, useState } from 'react';
import type { ContinuityDigest } from '../../electron/continuityDigest';

// ---------------------------------------------------------------------------
//                                                   
// ---------------------------------------------------------------------------

   
                                                        
                                                                          
                                                              
   
interface ContinuityBridge {
  continuity?: { lastSession: () => Promise<ContinuityDigest | null> };
}

export interface LastSessionDigestState {
                                                                                
  digest: ContinuityDigest | null;
                                                    
  loading: boolean;
}

   
                                                                           
                                                                             
                                                                           
                                      
   
export function useLastSessionDigest(): LastSessionDigestState {
  const [digest, setDigest] = useState<ContinuityDigest | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const bridge = (window as unknown as { api?: ContinuityBridge }).api;
    const fetchLast = bridge?.continuity?.lastSession;
    if (!fetchLast) {
                                                                                  
      setLoading(false);
      return;
    }
    fetchLast()
      .then((d) => { if (alive) setDigest(d ?? null); })
      .catch(() => { if (alive) setDigest(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  return { digest, loading };
}

// ---------------------------------------------------------------------------
//                                                 
// ---------------------------------------------------------------------------

export interface LastExitDiagnosis {
  kind: 'orderly' | 'update' | 'native-abort' | 'renderer-crash' | 'hang' | 'unknown';
  whenISO: string | null;
  detail: string;
  hint?: string;
  sessionsSafe: boolean;
                                                                                  
  inFlightReplyMayBeTruncated?: boolean;
}

                                                                               
                                                                                
export const CRASH_KINDS: ReadonlyArray<LastExitDiagnosis['kind']> = ['native-abort', 'renderer-crash', 'hang'];
const CRASH_BANNER_SEEN_KEY = 'apex.crash-banner-seen';

interface LastExitBridge {
  app?: { lastExitDiagnosis?: () => Promise<LastExitDiagnosis> };
}

   
                                                                              
                                                                               
                                                                            
                                                                               
                                                             
   
export function useLastExitDiagnosis(): LastExitDiagnosis | null {
  const [diag, setDiag] = useState<LastExitDiagnosis | null>(null);

  useEffect(() => {
    let alive = true;
    const bridge = (window as unknown as { api?: LastExitBridge }).api;
    const fetchDiag = bridge?.app?.lastExitDiagnosis;
    if (!fetchDiag) return;
    fetchDiag()
      .then((d) => {
        if (!alive || !d || !CRASH_KINDS.includes(d.kind)) return;
        const stamp = d.whenISO ?? 'unknown-when';
        try {
          if (sessionStorage.getItem(CRASH_BANNER_SEEN_KEY) === stamp) return;                           
          sessionStorage.setItem(CRASH_BANNER_SEEN_KEY, stamp);
        } catch {                                               }
        setDiag(d);
      })
      .catch(() => {                                                    });
    return () => { alive = false; };
  }, []);

  return diag;
}

// ---------------------------------------------------------------------------
//                                           
// ---------------------------------------------------------------------------

                                                           
export function crashReason(diag: LastExitDiagnosis): string {
  if (diag.hint === 'gpu') return 'It looks like a graphics-driver crash.';
  switch (diag.kind) {
    case 'renderer-crash': return 'The interface process crashed.';
    case 'hang': return 'The window stopped responding.';
                                                                                
                                                      
    default: return 'The app was force-closed or lost power.';
  }
}

                                                                           
export function formatWhen(whenISO: string | null): string {
  if (!whenISO) return '';
  const t = Date.parse(whenISO);
  if (!Number.isFinite(t)) return '';
  try {
    return new Date(t).toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  } catch { return ''; }
}

                                                    
export function relativeTime(ts: number): string {
  const delta = Date.now() - ts;
  if (!Number.isFinite(delta) || delta < 0) return '';
  const mins = Math.round(delta / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

                                                   
export function baseName(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

// ---------------------------------------------------------------------------
//                          
// ---------------------------------------------------------------------------

export interface CrashRecoveryModalProps {
                                                                                     
  diag: LastExitDiagnosis | null;
                                                                                           
  digest: ContinuityDigest | null;
                                                                               
  onDismiss: () => void;
}
