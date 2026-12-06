                                                                              
                                                                              
                                                                              
                                                                              
                                                                            
                                                                             
                                                                
  
                                                                             
                                                                              
                                                                        
                                                                                

interface StreamHandle {
  reqId: string;
  cleanup: () => void;
}

const streams = new Map<string, StreamHandle>();

                                                                          
                                                                                   
export function register(sessionId: string, reqId: string, cleanup: () => void): void {
  const prev = streams.get(sessionId);
  if (prev && prev.reqId !== reqId) {
    try { prev.cleanup(); } catch {}
  }
  streams.set(sessionId, { reqId, cleanup });
}

                                                                              
                                           
export function unregister(sessionId: string, reqId: string): void {
  const h = streams.get(sessionId);
  if (h && h.reqId === reqId) streams.delete(sessionId);
}

export function isActive(sessionId: string | null | undefined): boolean {
  return !!sessionId && streams.has(sessionId);
}

export function activeReqId(sessionId: string | null | undefined): string | null {
  if (!sessionId) return null;
  return streams.get(sessionId)?.reqId ?? null;
}

                                                                               
                                                                             
export function stop(sessionId: string): string | null {
  const h = streams.get(sessionId);
  if (!h) return null;
  try { h.cleanup(); } catch {}
  streams.delete(sessionId);
  return h.reqId;
}

export function allActiveSessionIds(): string[] {
  return Array.from(streams.keys());
}
