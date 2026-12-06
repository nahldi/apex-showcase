import { useRef, useState } from 'react';
import type { DropEdge } from '../lib/paneTree';

interface Props {
                                                       
  active: boolean;
                                                                  
  onDropSession: (sessionId: string, edge: DropEdge) => void;
}

   
                                                                            
                                                                         
                                                                         
                                                                           
                                                                
   
                                                                            
                                                                              
const HYSTERESIS_PX = 16;

export function SplitDropZones({ active, onDropSession }: Props) {
  const [edge, setEdge] = useState<DropEdge | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
                                                                               
                                                       
  const lastEdgeRef = useRef<DropEdge | null>(null);

  function computeEdge(e: React.DragEvent): DropEdge | null {
    const el = rootRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const cx = x / r.width;
    const cy = y / r.height;
                                                                                
                                                                                    
                                                                                    



    const outer = (v: number) => v < 0.28 || v > 0.72;
    const innerBoth = cx > 0.4 && cx < 0.6 && cy > 0.4 && cy < 0.6;
    if (lastEdgeRef.current === null) {
                                                                             
      if (!(outer(cx) || outer(cy))) return null;
    } else if (innerBoth) {
                                                                                   
      lastEdgeRef.current = null;
      return null;
    }
                                                                                 
    const dist: Record<DropEdge, number> = {
      top: y,
      bottom: r.height - y,
      left: x,
      right: r.width - x,
    };
    let candidate: DropEdge = 'top';
    for (const k of ['bottom', 'left', 'right'] as DropEdge[]) {
      if (dist[k] < dist[candidate]) candidate = k;
    }
                                                                                 
    const current = lastEdgeRef.current;
    if (current && current !== candidate && dist[candidate] > dist[current] - HYSTERESIS_PX) {
      return current;
    }
    lastEdgeRef.current = candidate;
    return candidate;
  }

  function onDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const next = computeEdge(e);
    if (next !== edge) setEdge(next);
  }

  function onDragLeave(e: React.DragEvent) {
                                                                        
                                                                       
                               
    const root = rootRef.current;
    if (!root) return;
    const t = e.relatedTarget as Node | null;
    if (!t || !root.contains(t)) {
      lastEdgeRef.current = null;
      setEdge(null);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const id = e.dataTransfer.getData('application/x-cab-session');
    const dropEdge = computeEdge(e);
    lastEdgeRef.current = null;
    setEdge(null);
                                                                          
    if (id && dropEdge) onDropSession(id, dropEdge);
  }

  if (!active) return null;

                                                               
  const halfStyle: React.CSSProperties =
    edge === 'top'
      ? { left: 0, right: 0, top: 0, height: '50%' }
      : edge === 'bottom'
      ? { left: 0, right: 0, bottom: 0, height: '50%' }
      : edge === 'left'
      ? { left: 0, top: 0, bottom: 0, width: '50%' }
      : edge === 'right'
      ? { right: 0, top: 0, bottom: 0, width: '50%' }
      : {};

  return (
    <div
      ref={rootRef}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="absolute inset-0 z-40"
                                                                           
                                                    
    >
      {                                                                         
                                                                                 
                                                                                
                                                                         
                                                  }
      {!edge && (
        <div className="absolute inset-1.5 rounded-lg border-2 border-dashed border-accent/45 bg-accent/[0.06] flex items-center justify-center pointer-events-none transition-opacity duration-150">
          <div className="px-3 py-1.5 rounded-md bg-bg-elevated/95 border border-accent/40 text-[11px] font-semibold uppercase tracking-wider text-accent/90 shadow-xl">
            Drop to split
          </div>
        </div>
      )}
      {edge && (
        <>
          {                                                                    
                                                                                 
                                    }
          <div className="absolute inset-1.5 rounded-lg border-2 border-dashed border-accent/30 pointer-events-none" />
          <div
            className="absolute bg-accent/25 border-2 border-accent rounded-md transition-opacity duration-100 pointer-events-none"
            style={halfStyle}
          />
          {                                                               }
          <div
            className="absolute flex items-center justify-center pointer-events-none"
            style={halfStyle}
          >
            <div className="px-3 py-1.5 rounded-md bg-bg-elevated border border-accent text-[11px] font-semibold uppercase tracking-wider text-accent shadow-e3">
              Drop {edge}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
