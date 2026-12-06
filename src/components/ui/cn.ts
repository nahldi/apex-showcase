                                                                            
                                                                                
                                                             
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

                                                                                     
                                                                                    
                                                                           
                                                                                   
                                                                                 
                                                                               
export const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cd-acfocus)]';
export const focusRingInset =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--cd-acfocus)]';
