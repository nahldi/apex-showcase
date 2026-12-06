import { useState, useRef, useEffect, useLayoutEffect, ReactNode } from 'react';

interface Props {
  label: string;
  side?: 'right' | 'left' | 'top' | 'bottom' | 'bottom-left' | 'bottom-right';
  delay?: number;
  children: ReactNode;
}

   
                                                                             
                                                                               
                                                                            
                                      
   
export function Tooltip({ label, side = 'right', delay = 350, children }: Props) {
  const [show, setShow] = useState(false);
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

                                                                                  
                                                                              
                                                                              
                                                                  
  useEffect(() => {
    if (!show) return;
    const dismiss = () => hide();
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
    };
  }, [show]);

  function place() {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let x = 0;
    let y = 0;
    switch (side) {
      case 'right':
        x = r.right + 8;
        y = r.top + r.height / 2;
        break;
      case 'left':
        x = r.left - 8;
        y = r.top + r.height / 2;
        break;
      case 'top':
        x = r.left + r.width / 2;
        y = r.top - 8;
        break;
      case 'bottom':
        x = r.left + r.width / 2;
        y = r.bottom + 8;
        break;
      case 'bottom-left':
                                                                            
        x = r.right;
        y = r.bottom + 8;
        break;
      case 'bottom-right':
        x = r.left;
        y = r.bottom + 8;
        break;
    }
    setCoords({ x, y });
  }

  function hide() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setShow(false);
  }

  function onEnter() {
    place();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShow(true), delay);
  }

  function onLeave() {
    hide();
  }

                                                                               
                                                                              
                                                                             
                                                                              
  function onPointerDownCapture() {
    hide();
  }

                                                                              
                                                                          
                                                                        
  function onFocus(e: React.FocusEvent) {
    const t = e.target as HTMLElement;
                                                                             
                                                                              
                                              
    try {
      if (t && typeof t.matches === 'function' && !t.matches(':focus-visible')) return;
    } catch {                                                      }
    onEnter();
  }

                                                                          
                                                                         
                                                     
  useLayoutEffect(() => {
    if (!show || !coords || !tipRef.current) return;
    const tip = tipRef.current;
    const r = tip.getBoundingClientRect();
    const margin = 6;
    let nx = coords.x;
    let ny = coords.y;
    if (r.right > window.innerWidth - margin) {
      nx -= r.right - (window.innerWidth - margin);
    }
    if (r.left < margin) {
      nx += margin - r.left;
    }
    if (r.bottom > window.innerHeight - margin) {
      ny -= r.bottom - (window.innerHeight - margin);
    }
    if (r.top < margin) {
      ny += margin - r.top;
    }
    if (nx !== coords.x || ny !== coords.y) setCoords({ x: nx, y: ny });
  }, [show, coords]);

  let transform = '';
  switch (side) {
    case 'right':
      transform = 'translate(0, -50%)';
      break;
    case 'left':
      transform = 'translate(-100%, -50%)';
      break;
    case 'top':
      transform = 'translate(-50%, -100%)';
      break;
    case 'bottom':
      transform = 'translate(-50%, 0)';
      break;
    case 'bottom-left':
      transform = 'translate(-100%, 0)';
      break;
    case 'bottom-right':
      transform = 'translate(0, 0)';
      break;
  }

  return (
    <>
      <span
        ref={wrapRef}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        onPointerDownCapture={onPointerDownCapture}
                                                                             
                                                                             
                                                                              
                                                                          
        onFocusCapture={onFocus}
        onBlurCapture={onLeave}
        className="inline-flex"
      >
        {children}
      </span>
      {show && coords && (
        <div
          ref={tipRef}
          role="tooltip"
          className="fixed z-[100] pointer-events-none px-2.5 py-1.5 rounded-[9px] bg-bg-elevated text-[11px] font-medium text-text-secondary shadow-e3 max-w-xs break-words animate-fade-in"
          style={{ left: coords.x, top: coords.y, transform }}
        >
          {label}
        </div>
      )}
    </>
  );
}
