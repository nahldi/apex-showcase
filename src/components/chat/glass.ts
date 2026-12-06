                                                                            
                                                                             
                                                                       
                                                                           
                                                                           
                                                                            

import type { CSSProperties } from 'react';

                                                                               
                                                                  
export const GLASS_EDGE =
  'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.06), inset 0 0 0 1px var(--cd-hairline)';

                                                                                 
export const CARD_EDGE: CSSProperties = {
  boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)',
};

                                                                         
export const BAR_TRACK: CSSProperties = {
  background: 'rgb(var(--bg-base-rgb) / 0.85)',
  boxShadow: 'var(--cd-wellin)',
};

   
                                                                               
                                                                             
                                                                            
   
export function barFillStyle(pct: number, rgbVar: string): CSSProperties {
  return {
    width: `${Math.max(0, Math.min(100, pct))}%`,
    background: `linear-gradient(90deg, rgb(var(${rgbVar}) / 0.62), rgb(var(${rgbVar})) 96%)`,
    boxShadow: `0 0 8px rgb(var(${rgbVar}) / 0.40), 0 0 1px rgb(var(${rgbVar}) / 0.85)`,
  };
}

                                                                               
export function fmtCountdown(msLeft: number): string {
  if (!Number.isFinite(msLeft) || msLeft <= 0) return 'now';
  const s = Math.floor(msLeft / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}
