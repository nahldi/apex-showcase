                                                                        
  
                                                                           
                                                                               
                                                                  
  
                                                                              
                                                                             
                                                                           
                                                                                

export interface UsageSample {
  ts: number;                          
  usedPct: number;                                     
  resetAt: number | null;                                                  
}

export interface WindowForecast {
  usedPct: number;                                    
  burnPctPerHour: number;                                            
  hitAtMs: number | null;                                                                              
  resetAtMs: number | null;                          
  etaMs: number | null;                                                  
  willHitBeforeReset: boolean;                                                                          
  confidence: 'high' | 'low' | 'none';
  label: string;                 
}

const HOUR_MS = 3_600_000;
                                                                   
const FLAT_EPS = 0.01;
                                                                          
const RESET_DROP_PCT = 5;
                                                                  
const MIN_SPAN_MS = 10 * 60_000;

                                                        
function emptyForecast(
  usedPct: number,
  resetAtMs: number | null,
  label: string,
): WindowForecast {
  return {
    usedPct,
    burnPctPerHour: 0,
    hitAtMs: null,
    resetAtMs,
    etaMs: null,
    willHitBeforeReset: false,
    confidence: 'none',
    label,
  };
}

   
                                                                         
                                                                        
                                                                          
                                          
   
function currentEpoch(sorted: UsageSample[]): UsageSample[] {
  let start = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (!prev || !cur) continue;
    const dropped = cur.usedPct < prev.usedPct - RESET_DROP_PCT;
    const resetAdvanced =
      prev.resetAt != null && cur.resetAt != null && cur.resetAt > prev.resetAt;
    if (dropped || resetAdvanced) start = i;
  }
  return sorted.slice(start);
}

   
                                                                             
                                                                              
                                                                            
   
function slopePctPerHour(epoch: UsageSample[]): number {
  const n = epoch.length;
  if (n < 2) return 0;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of epoch) {
    xs.push(s.ts / HOUR_MS);
    ys.push(s.usedPct);
  }
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i]!;
    my += ys[i]!;
  }
  mx /= n;
  my /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx;
    num += dx * (ys[i]! - my);
    den += dx * dx;
  }
  if (den === 0 || !Number.isFinite(den) || !Number.isFinite(num)) return 0;
  const slope = num / den;
  return Number.isFinite(slope) ? slope : 0;
}

                                                                  
function formatEta(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60_000));
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

                                                                       
export function formatHitEta(hitAtMs: number | null, now: number): string {
  if (hitAtMs == null || !Number.isFinite(hitAtMs) || !Number.isFinite(now)) return '';
  const hit = new Date(hitAtMs);
  const current = new Date(now);
  if (Number.isNaN(hit.getTime()) || Number.isNaN(current.getTime())) return '';

  const deltaMs = Math.max(0, hitAtMs - now);
  if (deltaMs < HOUR_MS) return `~in ${Math.max(0, Math.round(deltaMs / 60_000))}m`;

  const hours = hit.getHours();
  const minutes = String(hit.getMinutes()).padStart(2, '0');
  const time = `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
  const sameDay =
    hit.getFullYear() === current.getFullYear()
    && hit.getMonth() === current.getMonth()
    && hit.getDate() === current.getDate();
  if (sameDay) return `~today ${time}`;

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `~${weekdays[hit.getDay()]} ${time}`;
}

function confidenceOf(
  epoch: UsageSample[],
  slope: number,
): 'high' | 'low' | 'none' {
  if (epoch.length < 2) return 'none';
  if (slope <= FLAT_EPS) return 'none';                    
  const first = epoch[0]!;
  const last = epoch[epoch.length - 1]!;
  const span = last.ts - first.ts;
  if (epoch.length <= 3 || span < MIN_SPAN_MS) return 'low';
  return 'high';
}

   
                                                                          
                                                                               
   
export function forecastWindow(
  samples: UsageSample[],
  now: number,
): WindowForecast {
  if (!Array.isArray(samples) || samples.length === 0) {
    return emptyForecast(0, null, 'not enough data yet');
  }

                                                              
  const clean = samples.filter(
    (s) =>
      s &&
      typeof s.ts === 'number' &&
      Number.isFinite(s.ts) &&
      typeof s.usedPct === 'number' &&
      Number.isFinite(s.usedPct),
  );
  if (clean.length === 0) {
    return emptyForecast(0, null, 'not enough data yet');
  }
  const sorted = [...clean].sort((a, b) => a.ts - b.ts);

  const epoch = currentEpoch(sorted);
  const latest = epoch[epoch.length - 1]!;
  const usedPct = latest.usedPct;
  const latestTs = latest.ts;
  const resetAtMs = latest.resetAt ?? null;

  const slope = slopePctPerHour(epoch);
  const burnPctPerHour = slope > FLAT_EPS ? slope : 0;
  const confidence = confidenceOf(epoch, slope);

                                                                                                                                                                                
  if (usedPct >= 100) {
    const hitAtMs = latestTs;
    return {
      usedPct,
      burnPctPerHour,
      hitAtMs,
      resetAtMs,
      etaMs: 0,
      willHitBeforeReset: resetAtMs == null || hitAtMs < resetAtMs,
      confidence,
      label: 'limit reached',
    };
  }

                                                                                                                                                                                  
  if (epoch.length < 2) {
    return emptyForecast(usedPct, resetAtMs, 'not enough data yet');
  }

                                                                                                                                                                                                
  if (burnPctPerHour === 0) {
    return {
      usedPct,
      burnPctPerHour: 0,
      hitAtMs: null,
      resetAtMs,
      etaMs: null,
      willHitBeforeReset: false,
      confidence: 'none',
      label: 'steady — not on track to hit the limit',
    };
  }

                                                                                                                                                                                                                  
  const hoursToHit = (100 - usedPct) / burnPctPerHour;
  const hitAtMs = latestTs + hoursToHit * HOUR_MS;
  const etaMs = Math.max(0, hitAtMs - now);
  const willHitBeforeReset = resetAtMs == null || hitAtMs < resetAtMs;

  let label: string;
  if (willHitBeforeReset) {
    label = `on pace to hit the limit in ~${formatEta(etaMs)}`;
  } else {
    const hoursUntilReset = Math.max(0, (resetAtMs! - latestTs) / HOUR_MS);
    const pctAtReset = Math.min(
      100,
      Math.round(usedPct + burnPctPerHour * hoursUntilReset),
    );
    label = `resets before you hit the limit (~${pctAtReset}% at reset)`;
  }

  return {
    usedPct,
    burnPctPerHour,
    hitAtMs,
    resetAtMs,
    etaMs,
    willHitBeforeReset,
    confidence,
    label,
  };
}
