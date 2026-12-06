import { useEffect, useState } from 'react';
import type { PaneTreeNode } from '../types';
import { useSessions } from '../stores/sessions';
import { BrowserPane } from './BrowserPane';
import { SplitContainer } from './SplitContainer';
import { SplitDropZones } from './SplitDropZones';
import { leafCount, insertAtEdge, removeLeaf } from '../lib/paneTree';
import { useDragActive } from '../lib/dragActive';

                                                                                
                                                                                
                                                                               
                                                                     





const BROWSER_WARM_CAP = 3;

   
                                      
                                                                             
                                                                              
                                                                       
                                                                            
                                                                               
                                                                     
   
export function BrowserSlot({
  activeId,
  tree,
  onTreeChange,
}: {
  activeId: string | null;
  tree: PaneTreeNode | null | undefined;
  onTreeChange: (next: PaneTreeNode | null) => void;
}) {
  const dragActive = useDragActive();
  const isSplit = !!(tree && leafCount(tree) > 1);

                                                                             
                                                                             
                                                                  
  const [warm, setWarm] = useState<string[]>(() => (activeId ? [activeId] : []));
  useEffect(() => {
    if (!activeId) return;
    setWarm((prev) => {
      if (prev[0] === activeId) return prev;                           
      return [activeId, ...prev.filter((id) => id !== activeId)].slice(0, BROWSER_WARM_CAP);
    });
  }, [activeId]);

                                                                            
                                                                                
                                                                         
                                                                         
  const sessionIdKey = useSessions((s) => s.sessions.map((x) => x.id).join('\n'));
  useEffect(() => {
    const live = new Set(sessionIdKey.split('\n'));
    setWarm((prev) => {
      const next = prev.filter((id) => live.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [sessionIdKey]);

  if (isSplit) {
    return (
      <SplitContainer
        tree={tree}
        fallbackSessionId={activeId}
        onTreeChange={onTreeChange}
        renderLeaf={(sessionId, ownerLabel, onClose) => (
          <div className="h-full min-h-0" data-motion-session-id={sessionId}>
            <BrowserPane
              sessionIdOverride={sessionId}
              ownerLabel={ownerLabel || undefined}
                                                                                    
                                                                                       
                                                                                     
                                                                                  
              onCloseSplit={ownerLabel ? onClose : undefined}
            />
          </div>
        )}
      />
    );
  }

                                                                               
                                                     
    
                                                                            
                                                                         
                                                                              
                                                                               
                                                                            
                                                                                
                                                                                
                                                                             
                                                                            
                                                                            
                                                                              
  const members = activeId && !warm.includes(activeId) ? [activeId, ...warm] : warm;
  const pool = [...members].sort();

  return (
    <div className="relative h-full w-full min-w-0 min-h-0">
      {pool.map((sid) => (
        <div
          key={sid}
          className="absolute inset-0"
          data-motion-session-id={sid}
          style={{ display: sid === activeId ? 'block' : 'none', zIndex: sid === activeId ? 1 : 0 }}
          aria-hidden={sid !== activeId}
        >
          <BrowserPane sessionIdOverride={sid} />
        </div>
      ))}
      {                                                                             }
      <SplitDropZones
        active={dragActive}
        onDropSession={(dropId, edge) => {
          if (!activeId || dropId === activeId) return;
          const base: PaneTreeNode =
            tree && leafCount(tree) >= 1 ? tree : { kind: 'leaf', sessionId: activeId };
          const without = removeLeaf(base, dropId) || base;
          onTreeChange(insertAtEdge(without, activeId, dropId, edge));
        }}
      />
    </div>
  );
}
