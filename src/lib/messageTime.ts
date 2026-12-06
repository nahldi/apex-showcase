                                                                
  
                                                                              
                                                                             
                                                                             

const ZONE = 'America/Chicago';

                                                                              
const timeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

                                                                                
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dayNameFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

const dayNameWithYearFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function valid(ts: unknown): ts is number {
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0;
}

                                                                         
function dayKey(ts: number): string {
  return dayKeyFmt.format(new Date(ts));
}

                                                                                   
export function formatMessageTime(ts: number | undefined): string {
  if (!valid(ts)) return '';
  try {
    return timeFmt.format(new Date(ts));
  } catch {
    return '';
  }
}

                                                                                  
export function isSameCalendarDay(a: number | undefined, b: number | undefined): boolean {
  if (!valid(a) || !valid(b)) return false;
  try {
    return dayKey(a) === dayKey(b);
  } catch {
    return false;
  }
}

   
                                                                            
                                                                      
   
export function dayLabel(ts: number | undefined, now: number = Date.now()): string {
  if (!valid(ts)) return '';
  try {
    const key = dayKey(ts);
    if (key === dayKey(now)) return 'Today';
    if (key === dayKey(now - 86_400_000)) return 'Yesterday';
    const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
    return (sameYear ? dayNameFmt : dayNameWithYearFmt).format(new Date(ts));
  } catch {
    return '';
  }
}
