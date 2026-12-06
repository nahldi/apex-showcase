                                                                           
                                                                             
  
                                                                                 
                                                                                    
                                                                                 
                                                                                   
                                                                             
                                                   
  
                                                                             
                                                                    
                                          
import { useCallback, useState } from 'react';

const KEY = 'apex.expandedBlocks';
const CAP = 1000;                                                                           

let set: Set<string> | null = null;
let order: string[] = [];

function load(): Set<string> {
  if (set) return set;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    order = Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(-CAP) : [];
  } catch {
    order = [];
  }
  set = new Set(order);
  return set;
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(order));
  } catch {
                                                                       
  }
}

export function isExpanded(key: string): boolean {
  if (!key) return false;
  return load().has(key);
}

export function setExpanded(key: string, on: boolean): void {
  if (!key) return;
  const s = load();
  if (on) {
    if (!s.has(key)) {
      s.add(key);
      order.push(key);
      while (order.length > CAP) {
        const drop = order.shift();
        if (drop != null) s.delete(drop);
      }
    }
  } else if (s.has(key)) {
    s.delete(key);
    const i = order.indexOf(key);
    if (i >= 0) order.splice(i, 1);
  }
  persist();
}

                                                                           
                                                                               
                                                                           
                                                                                     
export function usePersistedExpanded(key: string, fallback = false): [boolean, () => void] {
  const [open, setOpen] = useState<boolean>(() => (key ? isExpanded(key) : fallback));
  const toggle = useCallback(() => {
    setOpen((o) => {
      const next = !o;
      if (key) setExpanded(key, next);
      return next;
    });
  }, [key]);
  return [open, toggle];
}
