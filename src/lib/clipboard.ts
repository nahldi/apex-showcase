                                                      
  
                                                                               
                                                                                
                                                                                   
                                                                              
                                                                             
                                                                              
                                                              
  
                                                                                 
                               
export async function copyText(text: string): Promise<boolean> {
  const s = String(text ?? '');

                                                                      
  try {
    const api = (window as unknown as { api?: { clipboard?: { writeText?: (t: string) => Promise<boolean> } } }).api;
    if (api?.clipboard?.writeText) {
      const written = await api.clipboard.writeText(s);
      if (written === true) return true;
    }
  } catch {
                      
  }

                                                                               
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(s);
      return true;
    }
  } catch {
                      
  }

                                                                                   
  let ta: HTMLTextAreaElement | null = null;
  let appended = false;
  const prevActive = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null;
  try {
    ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    appended = true;
    ta.focus();
    ta.select();
    return document.execCommand('copy');
  } catch {
                 
  } finally {
    if (appended && ta) {
      try { document.body.removeChild(ta); } catch {              }
    }
    try { prevActive?.focus?.(); } catch {              }
  }

  return false;
}
