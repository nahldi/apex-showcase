import { useCallback, useEffect, useRef, useState } from 'react';

   
                                                           
  
                                                                                 
                                                                                  
                                                                               
                                                                                  
                                                        
  
                                                                                
                                                                             
                                                                               
                                                                                
                                                                                  
                             
  
                                                                                 
                                                                            
                                                                                 
                                                                                   
                                                                           
  
                                                                                
                                                                              
                                                                                 
   

export interface Point {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

   
                                                                                  
                                                                               
                                                                      
   
export function pointInTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
                                                                           
                                                                  
  const area2 = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (area2 === 0) return false;

                                                                               
                                                                               
                                                                             
  const d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
  const d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
  const d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);

                                                                  
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
                                                                            
  return !(hasNeg && hasPos);
}

   
                                                                                
                                                                                 
                                                                                  
  
                                                                           
                                                                   
   
export function isPointerHeadingToRect(prev: Point, cur: Point, rect: RectLike): boolean {
                                                                                 
                                        
  if (prev.x === cur.x && prev.y === cur.y) return false;

  const { left, top, right, bottom } = rect;

                                                                                  
                                                                                 
                                                                               
                                                                        
  let a: Point;
  let b: Point;
  if (prev.x <= left) {
                                                                                         
    a = { x: left, y: top };
    b = { x: left, y: bottom };
  } else if (prev.x >= right) {
                                                                   
    a = { x: right, y: top };
    b = { x: right, y: bottom };
  } else if (prev.y <= top) {
                                                          
    a = { x: left, y: top };
    b = { x: right, y: top };
  } else if (prev.y >= bottom) {
                                                             
    a = { x: left, y: bottom };
    b = { x: right, y: bottom };
  } else {
                                                                          
    return true;
  }

  return pointInTriangle(cur, prev, a, b);
}

export interface UseSafeHoverOptions {
                                                                                                            
  closeDelay?: number;
                                                              
  openOnEnter?: boolean;
                                                                                   
  onOpenChange?: (open: boolean) => void;
}

export interface SafeHoverHandlers {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export interface UseSafeHover<T extends HTMLElement = HTMLElement> {
                            
  open: boolean;
                                                                        
  setOpen: (open: boolean) => void;
                                                                                             
  panelRef: React.RefObject<T>;
                                         
  triggerProps: SafeHoverHandlers;
                                                                                     
  panelProps: SafeHoverHandlers;
}

   
                                                                 
  
                                  
                                                  
                                                                              
  
                                                                               
                                                                                
                                                                                
                                                                         
   
export function useSafeHover<T extends HTMLElement = HTMLElement>(
  opts: UseSafeHoverOptions = {},
): UseSafeHover<T> {
  const { closeDelay = 280, openOnEnter = true, onOpenChange } = opts;

  const [open, setOpenState] = useState(false);
  const panelRef = useRef<T>(null);

                                                                         
  const lastPointRef = useRef<Point>({ x: 0, y: 0 });
  const prevPointRef = useRef<Point>({ x: 0, y: 0 });
                                                
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
                                                                         
  const closeDelayRef = useRef(closeDelay);
  closeDelayRef.current = closeDelay;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState((cur) => {
      if (cur !== next) onOpenChangeRef.current?.(next);
      return next;
    });
  }, []);

                                                                               
                                                                                 
                                                         
  const armClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(function tick() {
      const panel = panelRef.current;
      if (panel) {
        const rect = panel.getBoundingClientRect();
        const heading = isPointerHeadingToRect(prevPointRef.current, lastPointRef.current, rect);
        if (heading) {
                                                                         
          closeTimerRef.current = setTimeout(tick, closeDelayRef.current);
          return;
        }
      }
      closeTimerRef.current = null;
      setOpen(false);
    }, closeDelayRef.current);
  }, [clearCloseTimer, setOpen]);

                                                                                  
                                                                                  
  useEffect(() => {
    if (!open) return;
    function onMove(e: PointerEvent | MouseEvent) {
      prevPointRef.current = lastPointRef.current;
      lastPointRef.current = { x: e.clientX, y: e.clientY };
    }
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [open]);

                                                              
  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const enter = useCallback(() => {
    clearCloseTimer();
    if (openOnEnter) setOpen(true);
  }, [clearCloseTimer, openOnEnter, setOpen]);

  const leave = useCallback(() => {
    if (open) armClose();
  }, [open, armClose]);

  const handlers: SafeHoverHandlers = { onMouseEnter: enter, onMouseLeave: leave };

  return {
    open,
    setOpen,
    panelRef,
    triggerProps: handlers,
    panelProps: handlers,
  };
}
