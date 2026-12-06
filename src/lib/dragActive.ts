                                                                         
                                                                             
                                                                             
                                                   
  
                                                  
                                                                              
                                                                          
                                                                           
                                                                                
                                                      
                                                                       
                                                                               
                                                 
                                                                              
                                                                               
                                                                           

import { useEffect, useState } from 'react';

let dragActive = false;
const subscribers = new Set<(v: boolean) => void>();
let watchdog: ReturnType<typeof setTimeout> | null = null;

function clearWatchdog() {
  if (watchdog) {
    clearTimeout(watchdog);
    watchdog = null;
  }
}

function armWatchdog() {
  clearWatchdog();
                                                                                
                                                                             
                                                                                 
                                                                                 
                                                                              
  watchdog = setTimeout(() => {
    if (dragActive) setDragActive(false);
  }, 1200);
}

function setDragActive(v: boolean) {
  if (dragActive === v) return;
  dragActive = v;
  if (typeof document !== 'undefined') {
                                                                
    document.body.classList.toggle('cab-session-dragging', v);
  }
  if (v) armWatchdog();
  else clearWatchdog();
  for (const fn of subscribers) {
    try { fn(v); } catch {}
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('dragstart', (e: DragEvent) => {
    if (e.dataTransfer?.types?.includes('application/x-cab-session')) {
      setDragActive(true);
    }
  });
                         
  document.addEventListener('dragend', () => setDragActive(false));
  document.addEventListener('drop', () => setDragActive(false));
                                                                                
                                                                          
                                                          
  document.addEventListener('dragover', () => {
    if (dragActive) armWatchdog();
  });
                                                                       
  document.addEventListener('mouseup', () => {
    if (dragActive) setDragActive(false);
  });
  window.addEventListener('blur', () => {
    if (dragActive) setDragActive(false);
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (dragActive && e.key === 'Escape') setDragActive(false);
    },
    true,
  );
}

export function useDragActive(): boolean {
  const [v, setV] = useState(dragActive);
  useEffect(() => {
    subscribers.add(setV);
    setV(dragActive);                                     
    return () => {
      subscribers.delete(setV);
    };
  }, []);
  return v;
}
