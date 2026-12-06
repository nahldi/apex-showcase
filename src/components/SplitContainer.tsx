import { useEffect, useMemo, useRef, useState } from 'react';
import type { PaneTreeNode } from '../types';
import { SplitDropZones } from './SplitDropZones';
import { insertAtEdge, removeLeaf, setRatioAtPath, type DropEdge, leafCount, allLeafIds } from '../lib/paneTree';
import { useSessions, sessionsListEqual } from '../stores/sessions';
import { useDragActive } from '../lib/dragActive';
import { startPaneDrag } from '../lib/paneDrag';

interface Props {
                                                                        
  tree: PaneTreeNode | null | undefined;
                                                                       
  fallbackSessionId: string | null;
                                                                    
  onTreeChange: (next: PaneTreeNode | null) => void;
                                                                                  
  maxLeaves?: number;
     
                                                
                                                             
                                                                         
                                                                        
                                                                                
                                                                     
                                                                                
     
  renderLeaf: (sessionId: string, ownerLabel: string, onClose: () => void, isPrimary: boolean, isFocused: boolean) => React.ReactNode;
}

   
                                                                            
                                                                              
                                                                      
   
export function SplitContainer({ tree, fallbackSessionId, onTreeChange, maxLeaves = 4, renderLeaf }: Props) {
                                                                            
                                                                          
                                                          
  const dragActive = useDragActive();
                                                                                 
                                                                            
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
                                                                                  
                                                                             
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(fallbackSessionId);
  const previousFallbackSessionId = useRef(fallbackSessionId);

                                                                                
                                                       
    
                                                                         
                                                                              
                                                                            
                                                                                 
                                                                               
                                                                     
  const effective = useMemo<PaneTreeNode | null>(() => {
    if (tree && leafCount(tree) > 1) return tree;
    return fallbackSessionId ? { kind: 'leaf', sessionId: fallbackSessionId } : null;
  }, [tree, fallbackSessionId]);

  useEffect(() => {
    const ids = effective ? allLeafIds(effective) : new Set<string>();
    const fallbackChanged = previousFallbackSessionId.current !== fallbackSessionId;
    previousFallbackSessionId.current = fallbackSessionId;
    setFocusedSessionId((current) => {
      if (fallbackChanged && fallbackSessionId && ids.has(fallbackSessionId)) return fallbackSessionId;
      if (current && ids.has(current)) return current;
      if (fallbackSessionId && ids.has(fallbackSessionId)) return fallbackSessionId;
      return ids.values().next().value ?? null;
    });
  }, [effective, fallbackSessionId]);

                                                                         
                                                                        
                                                                        
  useEffect(() => {
    if (!tree) return;
    const known = new Set(sessions.map((s) => s.id));
    function walk(n: PaneTreeNode | null): boolean {
      if (!n) return false;
      if (n.kind === 'leaf') return !known.has(n.sessionId);
      return walk(n.a) || walk(n.b);
    }
    if (!walk(tree)) return;
    let next: PaneTreeNode | null = tree;
    for (const id of Array.from(allLeafIds(tree))) {
      if (!known.has(id)) next = removeLeaf(next, id);
    }
    onTreeChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, sessions]);

  function handleDrop(targetSessionId: string, droppedId: string, edge: DropEdge) {
    if (droppedId === targetSessionId) return;
    const current = effective;
    if (!current) {
      onTreeChange({ kind: 'leaf', sessionId: droppedId });
      return;
    }
                                                                                
                                                                                 
    if (allLeafIds(current).has(droppedId)) {
      onTreeChange(swapLeafSessions(current, targetSessionId, droppedId));
      return;
    }
    if (leafCount(current) >= maxLeaves) {
      console.warn('[split] max leaves reached', maxLeaves);
      return;
    }
    const next = insertAtEdge(current, targetSessionId, droppedId, edge);
    onTreeChange(next);
  }

  function handleClose(sessionId: string) {
    if (!effective) return;
    const next = removeLeaf(effective, sessionId);
    onTreeChange(next || null);
  }

  function ownerLabelFor(sessionId: string): string {
    const s = sessions.find((x) => x.id === sessionId);
    return s?.title || 'Session';
  }

  function render(node: PaneTreeNode | null, path: Array<'a' | 'b'>): React.ReactNode {
    if (!node) return null;
    if (node.kind === 'leaf') {
      const ownerLabel = ownerLabelFor(node.sessionId);
      const inSplit = leafCount(effective) > 1;
                                                                           
                                                                             
                                                       
      const isPrimary = !inSplit || node.sessionId === fallbackSessionId;
      return (
        <div
          key={node.sessionId}
          data-split-pane-focused={focusedSessionId === node.sessionId ? 'true' : 'false'}
          className="relative h-full w-full min-w-0 min-h-0 flex flex-col"
          onPointerDownCapture={() => setFocusedSessionId(node.sessionId)}
          onFocusCapture={() => setFocusedSessionId(node.sessionId)}
        >
          {renderLeaf(
            node.sessionId,
            inSplit ? ownerLabel : '',
            () => handleClose(node.sessionId),
            isPrimary,
            focusedSessionId === node.sessionId,
          )}
          <SplitDropZones
            active={dragActive}
            onDropSession={(id, edge) => handleDrop(node.sessionId, id, edge)}
          />
        </div>
      );
    }
    const isHorizontal = node.dir === 'horizontal';
    const aSize = `${node.ratio * 100}%`;
    const bSize = `${(1 - node.ratio) * 100}%`;
                                                                           
                                                                           
                                                                         
                                                                             
    const FLOOR = '160px';
    return (
      <div className={`flex ${isHorizontal ? 'flex-row' : 'flex-col'} h-full w-full min-w-0 min-h-0`}>
        <div
          style={isHorizontal ? { width: aSize, minWidth: FLOOR } : { height: aSize, minHeight: FLOOR }}
          className="min-w-0 min-h-0 flex"
        >
          {render(node.a, [...path, 'a'])}
        </div>
        <SplitDivider
          horizontal={isHorizontal}
          onResizeRatio={(ratio) => {
            const next = setRatioAtPath(effective!, path, ratio);
            onTreeChange(next);
          }}
          onReset={() => onTreeChange(setRatioAtPath(effective!, path, 0.5))}
        />
        <div
          style={isHorizontal ? { width: bSize, minWidth: FLOOR } : { height: bSize, minHeight: FLOOR }}
          className="min-w-0 min-h-0 flex"
        >
          {render(node.b, [...path, 'b'])}
        </div>
      </div>
    );
  }

  if (!effective) {
    return (
      <div className="h-full w-full flex items-center justify-center text-text-muted text-xs">
        No session selected
      </div>
    );
  }

  return <div className="h-full w-full">{render(effective, [])}</div>;
}

function swapLeafSessions(node: PaneTreeNode, first: string, second: string): PaneTreeNode {
  if (node.kind === 'leaf') {
    if (node.sessionId === first) return { ...node, sessionId: second };
    if (node.sessionId === second) return { ...node, sessionId: first };
    return node;
  }
  return { ...node, a: swapLeafSessions(node.a, first, second), b: swapLeafSessions(node.b, first, second) };
}

function SplitDivider({
  horizontal,
  onResizeRatio,
  onReset,
}: {
  horizontal: boolean;
                                                                                    
  onResizeRatio: (ratio: number) => void;
                                                    
  onReset: () => void;
}) {
                                                                             
                                                                          
                                                                               
                                              
  const ref = useRef<HTMLDivElement>(null);

  function down(e: React.MouseEvent) {
    e.preventDefault();
                                                                          
                                                                          
                                                         
    const parent = ref.current?.parentElement;
    const rect = parent?.getBoundingClientRect();
    if (!rect) return;
    const origin = horizontal ? rect.left : rect.top;
    const size = horizontal ? rect.width : rect.height;
    if (size === 0) return;
                                                                           
                                                                       
                                                                             
    startPaneDrag({
      axis: horizontal ? 'x' : 'y',
      onMove: (ev) => {
        const pos = horizontal ? ev.clientX : ev.clientY;
        const ratio = (pos - origin) / size;
        if (!Number.isFinite(ratio)) return;
        onResizeRatio(ratio);
      },
    });
  }

  return (
    <div
      ref={ref}
      onMouseDown={down}
      onDoubleClick={onReset}
      title="Drag to resize · double-click to reset to 50/50"
                                                                            
                                                                               
      className={`relative shrink-0 z-10 select-none bg-border-subtle hover:bg-accent active:bg-accent transition ${
        horizontal
          ? "cursor-col-resize w-px before:absolute before:-left-1 before:-right-1 before:inset-y-0 before:content-['']"
          : "cursor-row-resize h-px before:absolute before:-top-1 before:-bottom-1 before:inset-x-0 before:content-['']"
      }`}
    />
  );
}
