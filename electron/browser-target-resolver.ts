                                      
                                                                         
                                                                          
                                                                            
                                                 

export type WebviewInfo = {
  id: number;
  boundSessionId: string | null;
  url: string;
};

export type AffinityInfo = {
  wcId: number;
  kind: 'headless' | 'pane';
  alive: boolean;
  stillInSlot: boolean;
} | null;

export type TargetDecision =
  | { kind: 'affinity'; wcId: number }
  | { kind: 'lone-webview'; wcId: number }
  | { kind: 'own-pool' };

   
                                                                              
                                                                                
                                                                                                     
                                                                   
   
export function resolveBrowserToolTarget(input: {
  sessionId: string | null;
  focusedSessionId: string | null;
  webviews: WebviewInfo[];
  affinity: AffinityInfo;
}): TargetDecision {
  const { sessionId, focusedSessionId, webviews, affinity } = input;

                                                                                  
  if (affinity && affinity.kind === 'headless' && affinity.alive && affinity.stillInSlot) {
    const only = webviews.length === 1 ? webviews[0] : null;
    const onlyBound = only ? only.boundSessionId : null;
    const onlyBlank = only ? (!only.url || only.url === 'about:blank') : true;
    if (only && !onlyBound && onlyBlank) {
      return { kind: 'affinity', wcId: affinity.wcId };
    }
  }

                                                         
  if (webviews.length === 1) {
    const only = webviews[0];
    const boundTo = only.boundSessionId;
    if (!sessionId) {
                             
      return { kind: 'lone-webview', wcId: only.id };
    }
    if (boundTo === sessionId) {
      return { kind: 'lone-webview', wcId: only.id };
    }
    if (!boundTo && sessionId === focusedSessionId) {
                                                                     
      return { kind: 'lone-webview', wcId: only.id };
    }
                                                                            
  }

  return { kind: 'own-pool' };
}
