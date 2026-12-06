                                                                        
                                                                           
                                   
  
                                        
                                                                             
                                                                              
                                                                  
                                                                            
                                                                               
                              
  
                                               
                                                                             
                                                                               
                                                                             
                                                                                
                                               
                                                           
                                                                                  
                                                                              
                                                                              
                                                                                
                                                                        
                                                                               

export type DragAxis = 'x' | 'y';

                                                                          
                                                                            
interface ActiveDrag {
  cleanup: () => void;
}

let active: ActiveDrag | null = null;

                                                                   
export function isPaneDragging(): boolean {
  return active !== null;
}

   
                                                                              
                                                                               
                                                  
   
export function cancelPaneDrag(): void {
  active?.cleanup();
}

interface StartOpts {
  axis: DragAxis;
     
                                                                           
                                                               
     
  onMove: (ev: MouseEvent) => void;
                                                                     
  onEnd?: () => void;
}

   
                                                                        
                                                                                
                                                                                  
                              
   
export function startPaneDrag(opts: StartOpts): void {
  if (active) return;                                             
  if (typeof document === 'undefined') return;

  const { axis, onMove, onEnd } = opts;
  const body = document.body;

                                                                             
  body.classList.add('cab-dragging');
  body.classList.add(axis === 'x' ? 'cab-dragging-col' : 'cab-dragging-row');

                                                                              
                                                                               
  let latest: MouseEvent | null = null;
  let rafId = 0;
  const flush = () => {
    rafId = 0;
    if (!latest) return;
    const ev = latest;
    latest = null;
    try {
      onMove(ev);
    } catch {}
  };
  const handleMove = (ev: MouseEvent) => {
    latest = ev;
    if (!rafId) rafId = requestAnimationFrame(flush);
  };

  const handleUp = () => end();
                                                                           
                                                                                 
                                                     
  const handleLeave = (ev: MouseEvent) => {
                                                                          
                                                                            
    if ((ev as MouseEvent).relatedTarget === null) end();
  };
  const handleBlur = () => end();
  const handleKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') end();
  };

  function end() {
    if (active !== current) return;                              
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    latest = null;
    document.removeEventListener('mousemove', handleMove);
    document.removeEventListener('mouseup', handleUp);
    document.documentElement.removeEventListener('mouseleave', handleLeave);
    window.removeEventListener('blur', handleBlur);
    window.removeEventListener('keydown', handleKey, true);
    body.classList.remove('cab-dragging', 'cab-dragging-col', 'cab-dragging-row');
    active = null;
    try {
      onEnd?.();
    } catch {}
  }

  const current: ActiveDrag = { cleanup: end };
  active = current;

  document.addEventListener('mousemove', handleMove);
  document.addEventListener('mouseup', handleUp);
                                                                           
  document.documentElement.addEventListener('mouseleave', handleLeave);
  window.addEventListener('blur', handleBlur);
                                                                 
  window.addEventListener('keydown', handleKey, true);
}
