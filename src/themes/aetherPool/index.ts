                                                                                                                                                                  
  
                                                                         
                                                                                
                                                                             
                                                                                  
                                                
  
                                                                              
                                                                           
                                                         

import type { ThemeVariant } from '../../stores/sessions';
import type { ThemeMode } from '../../types';

                                                                          
export const AETHER_POOL_ID = 'liquid' as const;

                                                                               
export const AETHER_POOL_CARD = {
  id: AETHER_POOL_ID,
  label: 'Aether Pool',
  hint: 'Fluid redesign',
                                                              
  swatch: [
    'var(--pool-card-depth)',
    'var(--pool-card-surface)',
    'var(--pool-card-lens)',
  ] as [string, string, string],
};

   
                                                                              
                                                                            
                                                                             
                                             
   
export function isAetherPoolActive(variant: ThemeVariant, theme: ThemeMode): boolean {
  if (variant !== AETHER_POOL_ID) return false;
  if (theme === 'light') return false;
  if (theme === 'dark') return true;
                                                                        
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return true;
  }
}
