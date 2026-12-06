import { useEffect, useRef } from 'react';
import { ChatPane } from './ChatPane';
import * as queueDrain from '../lib/queueDrain';
import { useSessions } from '../stores/sessions';

                                                                        
                                                                               
                                                                             
                         
  
                                                                               
                                                                                 
                                                                               
                                                                                  
                                                                                 
                                                                              
                                                                             
                                                                                    
                                                                                
                                                                               
                                                                                
                                                                                  
                                         
  
                                                                    
                                                                               
                                                                                   
                                                                               
export function BackgroundSenders({
  ids,
  onReady,
}: {
  ids: string[];
  onReady: (id: string) => void;
}) {
                                                                          
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    if (!ids.length) return;
    const poll = setInterval(() => {
      const sessions = useSessions.getState().sessions;
      for (const id of ids) {
        const s = sessions.find((x) => x.id === id);
                                                                                  
        if (!s) { onReadyRef.current(id); continue; }
        const queueEmpty = !(Array.isArray(s.queued) && s.queued.length);
        const drained = !(queueDrain.hasQueuedAttachments(id));
                                                                                  
                                                                               
                                                                                   
        if (queueDrain.hasSender(id) && queueEmpty && drained) onReadyRef.current(id);
      }
    }, 300);
    return () => clearInterval(poll);
  }, [ids]);

  if (!ids.length) return null;
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        opacity: 0,
                                                  
        contain: 'strict',
        clip: 'rect(0 0 0 0)',
      }}
    >
      {ids.map((id) => (
        <ChatPane key={id} sessionIdOverride={id} />
      ))}
    </div>
  );
}
