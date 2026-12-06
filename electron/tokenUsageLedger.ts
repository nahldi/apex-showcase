                                                                              
                                                                             
                                                        
  
                                                                             
                                                                           
                                                                             
                                       
  
                                                                
                                                          
                                                            
                                                                                
                                                                          
                                                                           
                                                                 
                                                                             
                                                                       
  
                                      
                                                                    
                                                                       
                                                                         
                                                                       

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { recordAppError } from './errorLog.js';

const FILE_NAME = 'token-usage.json';
const MAX_DAYS = 400;                                                   
const WRITE_DEBOUNCE_MS = 1500;
const DAILY_WINDOW = 90;                                

export interface TokenTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
  thinking: number;
  total: number;
}

export interface TokenUsageStats {
  today: TokenTotals;
  week: TokenTotals;
  month: TokenTotals;
  lifetime: TokenTotals;
  byProvider: Record<string, TokenTotals>;
  daily: Array<{ date: string; input: number; output: number; total: number }>;
}

interface DayBucket {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
  thinking: number;
  byProvider: Record<string, { input: number; output: number; cacheRead: number; cacheCreate: number; thinking: number }>;
}

interface LedgerFile {
  version: 1;
  days: Record<string, DayBucket>;
}

// ---------------------------------------------------------------------------
                                                                               

let overrideDir: string | null = null;

export function setTokenUsageDir(d: string): void {
  if (typeof d === 'string' && d.trim() && d !== overrideDir) {
    overrideDir = d;
    ledger = null;                                        
  }
}

function resolveDir(): string {
  if (overrideDir) return overrideDir;
  const env = process.env.APEX_USER_DATA_DIR;
  if (env && env.trim()) return env;
  return path.join(os.tmpdir(), 'apex-token-usage');
}

function filePath(): string {
  return path.join(resolveDir(), FILE_NAME);
}

// ---------------------------------------------------------------------------
                                                  

let ledger: LedgerFile | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;

function emptyBucket(): DayBucket {
  return { input: 0, output: 0, cacheRead: 0, cacheCreate: 0, thinking: 0, byProvider: {} };
}

function zeroTotals(): TokenTotals {
  return { input: 0, output: 0, cacheRead: 0, cacheCreate: 0, thinking: 0, total: 0 };
}

function sanitizeNum(v: unknown): number {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function load(): LedgerFile {
  if (ledger) return ledger;
  try {
    const raw = fs.readFileSync(filePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.days && typeof parsed.days === 'object') {
      const days: Record<string, DayBucket> = {};
      for (const [date, b] of Object.entries(parsed.days as Record<string, any>)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !b || typeof b !== 'object') continue;
        const bucket = emptyBucket();
        bucket.input = sanitizeNum(b.input);
        bucket.output = sanitizeNum(b.output);
        bucket.cacheRead = sanitizeNum(b.cacheRead);
        bucket.cacheCreate = sanitizeNum(b.cacheCreate);
        bucket.thinking = sanitizeNum(b.thinking);
        if (b.byProvider && typeof b.byProvider === 'object') {
          for (const [prov, p] of Object.entries(b.byProvider as Record<string, any>)) {
            if (!prov || !p || typeof p !== 'object') continue;
            bucket.byProvider[prov] = {
              input: sanitizeNum(p.input),
              output: sanitizeNum(p.output),
              cacheRead: sanitizeNum(p.cacheRead),
              cacheCreate: sanitizeNum(p.cacheCreate),
              thinking: sanitizeNum(p.thinking),
            };
          }
        }
        days[date] = bucket;
      }
      ledger = { version: 1, days };
      return ledger;
    }
  } catch {
                                              
  }
  ledger = { version: 1, days: {} };
  return ledger;
}

                                                                           
function writeNow(): void {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (!ledger) return;
  let tmp = '';
  try {
                                                              
    const dates = Object.keys(ledger.days).sort();
    if (dates.length > MAX_DAYS) {
      for (const d of dates.slice(0, dates.length - MAX_DAYS)) delete ledger.days[d];
    }
    const dir = resolveDir();
    fs.mkdirSync(dir, { recursive: true });
    const fp = filePath();
    tmp = fp + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(ledger), 'utf8');
    fs.renameSync(tmp, fp);
    tmp = '';
  } catch (error) {
    try { if (tmp) fs.rmSync(tmp, { force: true }); } catch {}
                                                                               
                                                                                
    recordAppError({
      kind: 'token-usage-persist',
      severity: 'error',
      tool: 'usage:stats',
      message: 'Token usage totals could not be written; in-memory totals were retained for the next flush.',
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

function scheduleWrite(): void {
  if (writeTimer) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    writeNow();
  }, WRITE_DEBOUNCE_MS);
                                                     
  if (typeof (writeTimer as any)?.unref === 'function') (writeTimer as any).unref();
}

                                                                               
export function flushTokenUsage(): void {
  writeNow();
}

// ---------------------------------------------------------------------------
                                                                   

function localDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

                                                               
function inferProvider(model?: string): string {
  const m = (model || '').toLowerCase();
  if (m.startsWith('claude')) return 'claude';
  if (m.startsWith('gpt') || m.includes('codex')) return 'openai';
  if (m.startsWith('grok')) return 'xai';
  if (m.startsWith('kimi')) return 'moonshot';
  return 'other';
}

// ---------------------------------------------------------------------------
             

export interface TurnTokenEntry {
  provider?: string;
  model?: string;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheCreate?: number;
  thinking?: number;
                                                                                    
  isSubagent?: boolean;
  ts?: number;
}

   
                                                                  
                                                                        
                                               
   
export function recordTurnTokens(entry: TurnTokenEntry): void {
  try {
    if (!entry || typeof entry !== 'object') return;
    const input = sanitizeNum(entry.input);
    const output = sanitizeNum(entry.output);
    const cacheRead = sanitizeNum(entry.cacheRead);
    const cacheCreate = sanitizeNum(entry.cacheCreate);
    const thinking = sanitizeNum(entry.thinking);
    if (input + output + cacheRead + cacheCreate + thinking === 0) return;

    const ts = typeof entry.ts === 'number' && Number.isFinite(entry.ts) && entry.ts > 0 ? entry.ts : Date.now();
    const key = localDateKey(ts);
    const led = load();
    const day = (led.days[key] ||= emptyBucket());
    day.input += input;
    day.output += output;
    day.cacheRead += cacheRead;
    day.cacheCreate += cacheCreate;
    day.thinking += thinking;

    const provider =
      typeof entry.provider === 'string' && entry.provider.trim()
        ? entry.provider.trim().toLowerCase()
        : inferProvider(entry.model);
    const p = (day.byProvider[provider] ||= { input: 0, output: 0, cacheRead: 0, cacheCreate: 0, thinking: 0 });
    p.input += input;
    p.output += output;
    p.cacheRead += cacheRead;
    p.cacheCreate += cacheCreate;
    p.thinking += thinking;

    scheduleWrite();
  } catch {
                                          
  }
}

function addBucket(t: TokenTotals, b: DayBucket): void {
  t.input += b.input;
  t.output += b.output;
  t.cacheRead += b.cacheRead;
  t.cacheCreate += b.cacheCreate;
  t.thinking += b.thinking;
  t.total += b.input + b.output + b.cacheRead + b.cacheCreate + b.thinking;
}

   
                                                                        
                                                                         
                                                                  
   
export function getTokenStats(now?: number): TokenUsageStats {
  const stats: TokenUsageStats = {
    today: zeroTotals(),
    week: zeroTotals(),
    month: zeroTotals(),
    lifetime: zeroTotals(),
    byProvider: {},
    daily: [],
  };
  try {
    const nowTs = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
    const todayKey = localDateKey(nowTs);
    const monthPrefix = todayKey.slice(0, 7);             
    const weekKeys = new Set<string>();
    for (let i = 0; i < 7; i++) weekKeys.add(localDateKey(nowTs - i * 24 * 60 * 60 * 1000));
    const dailyFloor = localDateKey(nowTs - (DAILY_WINDOW - 1) * 24 * 60 * 60 * 1000);

    const led = load();
    for (const date of Object.keys(led.days).sort()) {
      const b = led.days[date];
      addBucket(stats.lifetime, b);
      if (date === todayKey) addBucket(stats.today, b);
      if (weekKeys.has(date)) addBucket(stats.week, b);
      if (date.startsWith(monthPrefix)) addBucket(stats.month, b);
      for (const [prov, p] of Object.entries(b.byProvider)) {
        const t = (stats.byProvider[prov] ||= zeroTotals());
        t.input += p.input;
        t.output += p.output;
        t.cacheRead += p.cacheRead;
        t.cacheCreate += p.cacheCreate;
        t.thinking += p.thinking;
        t.total += p.input + p.output + p.cacheRead + p.cacheCreate + p.thinking;
      }
      if (date >= dailyFloor && date <= todayKey) {
        stats.daily.push({
          date,
          input: b.input,
          output: b.output,
          total: b.input + b.output + b.cacheRead + b.cacheCreate + b.thinking,
        });
      }
    }
  } catch {
                       
  }
  return stats;
}

                                                                  
export function clearTokenStats(): void {
  try {
    if (writeTimer) {
      clearTimeout(writeTimer);
      writeTimer = null;
    }
    ledger = { version: 1, days: {} };
    fs.rmSync(filePath(), { force: true });
  } catch {
                
  }
}
