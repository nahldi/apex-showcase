                                                                                    
                                                                                
                                                                       
                                                                            
                

const fmts = new Map<string, Intl.DateTimeFormat>();

function getFmt(key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = fmts.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, opts);
    fmts.set(key, f);
  }
  return f;
}

                                                                             
                                                                             
                                                                           
                                                                             
                                                                
function toValidDate(ts: number | Date): Date | null {
  const d = ts instanceof Date ? ts : new Date(ts);
  return d instanceof Date && Number.isFinite(d.getTime()) ? d : null;
}

                                                                             
export function formatDateTime(ts: number | Date): string {
  const d = toValidDate(ts);
  if (!d) return '-';
  return getFmt('dateTime', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

                                                                                                               
export function formatTimeShort(ts: number | Date): string {
  const d = toValidDate(ts);
  if (!d) return '-';
  return getFmt('timeShort', { hour: '2-digit', minute: '2-digit' }).format(d);
}

                                         
export function formatTimeWithSeconds(ts: number | Date): string {
  const d = toValidDate(ts);
  if (!d) return '-';
  return getFmt('timeSec', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d);
}

                                    
export function formatDateShort(ts: number | Date): string {
  const d = toValidDate(ts);
  if (!d) return '-';
  return getFmt('dateShort', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(d);
}
