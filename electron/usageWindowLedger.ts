                                                                               
                                                                               
                                                                            
                    

  
                                                                                
                                                               

import fs from 'node:fs';
import path from 'node:path';

export interface WindowSample {
  ts: number;                                 
  usedPct: number;                                
  resetAt: number | null;                                        
}

                                                                           
interface LedgerFile {
  version: 1;
  samples: Record<string, WindowSample[]>;
}

const MAX_SAMPLES_PER_KEY = 240;                                              
const SAMPLE_TTL_MS = 14 * 24 * 60 * 60 * 1000;                                   
const MIN_SAMPLE_GAP_MS = 60 * 1000;                                         
const MIN_PCT_DELTA = 0.4;                                                             

let ledgerDir: string | null = null;
let cache: LedgerFile | null = null;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function filePath(): string | null {
  if (!ledgerDir) return null;
  return path.join(ledgerDir, 'usage-windows.json');
}

                                                                
export function setUsageWindowDir(dir: string): void {
  try {
    if (!dir) return;
    ledgerDir = dir;
    cache = null;                                      
  } catch {
                
  }
}

function emptyLedger(): LedgerFile {
  return { version: 1, samples: {} };
}

function load(): LedgerFile {
  if (cache) return cache;
  const fp = filePath();
  if (!fp) {
    cache = emptyLedger();
    return cache;
  }
  try {
    const raw = fs.readFileSync(fp, 'utf-8');
    const parsed = JSON.parse(raw) as LedgerFile;
    if (parsed && parsed.samples && typeof parsed.samples === 'object') {
                                                       
      const clean: Record<string, WindowSample[]> = {};
      for (const [key, arr] of Object.entries(parsed.samples)) {
        if (!Array.isArray(arr)) continue;
        clean[key] = arr
          .filter(
            (s) =>
              s &&
              Number.isFinite((s as WindowSample).ts) &&
              Number.isFinite((s as WindowSample).usedPct),
          )
          .map((s) => ({
            ts: Number((s as WindowSample).ts),
            usedPct: Number((s as WindowSample).usedPct),
            resetAt:
              (s as WindowSample).resetAt == null
                ? null
                : Number((s as WindowSample).resetAt),
          }));
      }
      cache = { version: 1, samples: clean };
      return cache;
    }
  } catch {
                                    
  }
  cache = emptyLedger();
  return cache;
}

function scheduleFlush(): void {
  dirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushUsageWindows();
  }, 4000);
                                                              
  try {
    (flushTimer as unknown as { unref?: () => void }).unref?.();
  } catch {
                
  }
}

                                                           
export function flushUsageWindows(): void {
  try {
    if (!dirty || !cache) return;
    const fp = filePath();
    if (!fp) return;
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const tmp = fp + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cache), 'utf-8');
    fs.renameSync(tmp, fp);
    dirty = false;
  } catch {
                     
  }
}

function prune(arr: WindowSample[], now: number): WindowSample[] {
  const floor = now - SAMPLE_TTL_MS;
  let out = arr.filter((s) => s.ts >= floor);
  if (out.length > MAX_SAMPLES_PER_KEY) out = out.slice(out.length - MAX_SAMPLES_PER_KEY);
  return out;
}

   
                                                                              
                                                                                 
                                                                                  
                                                 
   
export function recordWindowSamples(
  windows: Array<{ key: string; usedPct: number; resetAt: number | null }> | null | undefined,
  now: number = Date.now(),
): void {
  try {
    if (!Array.isArray(windows) || windows.length === 0) return;
    const led = load();
    let changed = false;
    for (const w of windows) {
      if (!w || typeof w.key !== 'string' || !Number.isFinite(w.usedPct)) continue;
      const key = w.key;
      const usedPct = Math.max(0, Math.min(100, Number(w.usedPct)));
      const resetAt = w.resetAt == null ? null : Number(w.resetAt);
      const arr = (led.samples[key] ||= []);
      const last = arr[arr.length - 1];
      if (last) {
        const gap = now - last.ts;
        const pctMoved = Math.abs(usedPct - last.usedPct) >= MIN_PCT_DELTA;
        const resetMoved = (last.resetAt ?? -1) !== (resetAt ?? -1);
        if (gap < MIN_SAMPLE_GAP_MS && !pctMoved && !resetMoved) continue;
      }
      arr.push({ ts: now, usedPct, resetAt });
      led.samples[key] = prune(arr, now);
      changed = true;
    }
    if (changed) scheduleFlush();
  } catch {
                
  }
}

                                                                    
export function getWindowSamples(key: string): WindowSample[] {
  try {
    const led = load();
    return Array.isArray(led.samples[key]) ? led.samples[key].slice() : [];
  } catch {
    return [];
  }
}

                                                      
export function getWindowKeys(): string[] {
  try {
    return Object.keys(load().samples);
  } catch {
    return [];
  }
}

                                                           
export function clearWindowSamples(): void {
  try {
    cache = emptyLedger();
    dirty = true;
    flushUsageWindows();
  } catch {
                
  }
}
