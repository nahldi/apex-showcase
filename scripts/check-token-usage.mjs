#!/usr/bin/env node
                                                                             
                                                                     
                     
                                                                                          
                                                                      
                                                           
                                                                                  
                                                                
                                                                            
                                                   
                                                                        
                         
                                                                               
                                                                   
                                                           

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-tokenusage-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function load(tag) {
  const outfile = join(tmp, `mod-${tag}.mjs`);
  await build({
    entryPoints: [join(root, 'electron', 'tokenUsageLedger.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
                                                                    
  return import(pathToFileURL(outfile).href + `?t=${tag}-${Date.now()}`);
}

const DAY = 24 * 60 * 60 * 1000;
                                                              
const key = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  const mod = await load('a');
  const { recordTurnTokens, getTokenStats, clearTokenStats, setTokenUsageDir, flushTokenUsage } = mod;
  const dataDir = join(tmp, 'userData');
  setTokenUsageDir(dataDir);

                                                                             
                                                                     
  const now = new Date(2026, 5, 15, 12, 0, 0).getTime();                    

                                                        
  recordTurnTokens({ provider: 'claude', input: 100, output: 50, cacheRead: 10, cacheCreate: 5, thinking: 20, ts: now });
  recordTurnTokens({ provider: 'claude', input: 25, output: 25, ts: now + 1000 });
  let s = getTokenStats(now);
  (s.today.input === 125 && s.today.output === 75 && s.today.cacheRead === 10 &&
   s.today.cacheCreate === 5 && s.today.thinking === 20 && s.today.total === 235)
    ? ok('TU-01 today accumulates input/output/cache/thinking')
    : fail(`TU-01 today wrong: ${JSON.stringify(s.today)}`);

                                        
  recordTurnTokens({ provider: 'openai', input: 1000, output: 500, ts: now - DAY });                        
  recordTurnTokens({ provider: 'openai', input: 10000, output: 5000, ts: now - 10 * DAY });              
  recordTurnTokens({ provider: 'xai', input: 100000, output: 50000, ts: now - 40 * DAY });                 
  s = getTokenStats(now);
  (s.week.input === 125 + 1000 && s.week.output === 75 + 500)
    ? ok('TU-02a week = last 7 local days incl today')
    : fail(`TU-02a week wrong: ${JSON.stringify(s.week)}`);
  (s.month.input === 125 + 1000 + 10000 && s.month.output === 75 + 500 + 5000)
    ? ok('TU-02b month = current calendar month')
    : fail(`TU-02b month wrong: ${JSON.stringify(s.month)}`);
  (s.lifetime.input === 125 + 1000 + 10000 + 100000 && s.lifetime.output === 75 + 500 + 5000 + 50000 &&
   s.lifetime.total === s.lifetime.input + s.lifetime.output + 10 + 5 + 20)
    ? ok('TU-02c lifetime = everything')
    : fail(`TU-02c lifetime wrong: ${JSON.stringify(s.lifetime)}`);

                                             
  recordTurnTokens({ provider: 'claude', input: -500, output: NaN, cacheRead: Infinity, thinking: 'lots', ts: now });
  recordTurnTokens(null);
  recordTurnTokens({ ts: now });                           
  const s2 = getTokenStats(now);
  (s2.today.total === s.today.total && s2.lifetime.total === s.lifetime.total)
    ? ok('TU-03 negative/NaN/Infinity/non-number ignored, never throws')
    : fail(`TU-03 garbage leaked into totals: ${JSON.stringify(s2.today)}`);

                                                                      
  recordTurnTokens({ model: 'kimi-k3', input: 7, output: 3, ts: now });                   
  s = getTokenStats(now);
  (s.byProvider.claude?.input === 125 && s.byProvider.openai?.input === 11000 &&
   s.byProvider.xai?.total === 150000 && s.byProvider.moonshot?.total === 10)
    ? ok('TU-04 byProvider splits lifetime per provider (model inference works)')
    : fail(`TU-04 byProvider wrong: ${JSON.stringify(s.byProvider)}`);

                                                                  
  const daily = new Map(s.daily.map((d) => [d.date, d]));
  const dToday = daily.get(key(now));
  (dToday && dToday.input === 132 && dToday.output === 78 &&
   daily.get(key(now - DAY))?.total === 1500 && daily.get(key(now - 40 * DAY))?.total === 150000 &&
   s.daily.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date)))
    ? ok('TU-05 daily array covers recorded days with correct totals')
    : fail(`TU-05 daily wrong: ${JSON.stringify(s.daily)}`);

                                                                            
  flushTokenUsage();
  const fp = join(dataDir, 'token-usage.json');
  if (!existsSync(fp)) fail('TU-06a token-usage.json not written by flush');
  else {
    const onDisk = JSON.parse(readFileSync(fp, 'utf8'));
    (onDisk.version === 1 && onDisk.days && typeof onDisk.days === 'object')
      ? ok('TU-06a file shape {version:1, days:{...}}')
      : fail('TU-06a bad file shape: ' + JSON.stringify(onDisk).slice(0, 200));
    const fresh = await load('b');
    fresh.setTokenUsageDir(dataDir);
    const rs = fresh.getTokenStats(now);
    (rs.lifetime.total === s.lifetime.total && rs.today.input === s.today.input)
      ? ok('TU-06b fresh instance reads identical stats back from disk')
      : fail(`TU-06b reload mismatch: ${rs.lifetime.total} != ${s.lifetime.total}`);
  }

                                          
  clearTokenStats();
  const cleared = getTokenStats(now);
  (cleared.lifetime.total === 0 && cleared.daily.length === 0 && Object.keys(cleared.byProvider).length === 0)
    ? ok('TU-07a clearTokenStats zeroes stats')
    : fail(`TU-07a stats survived clear: ${JSON.stringify(cleared.lifetime)}`);
  !existsSync(fp) ? ok('TU-07b ledger file removed') : fail('TU-07b token-usage.json still on disk after clear');

                                                            
  const shape = getTokenStats();
  const totalsOk = (t) => t && ['input', 'output', 'cacheRead', 'cacheCreate', 'thinking', 'total']
    .every((k) => Number.isFinite(t[k]));
  (totalsOk(shape.today) && totalsOk(shape.week) && totalsOk(shape.month) && totalsOk(shape.lifetime) &&
   shape.byProvider && typeof shape.byProvider === 'object' && Array.isArray(shape.daily))
    ? ok('TU-08 getTokenStats shape stable (all keys finite, daily is array)')
    : fail('TU-08 shape broken: ' + JSON.stringify(shape).slice(0, 200));

                                    
  const preload = readFileSync(join(root, 'electron', 'preload.ts'), 'utf8');
  (preload.includes(`ipcRenderer.invoke('usage:stats')`) && preload.includes(`ipcRenderer.invoke('usage:clear')`))
    ? ok('TU-09 preload exposes usage:stats + usage:clear')
    : fail('TU-09 preload missing usage:stats / usage:clear invoke');

  const settings = readFileSync(join(root, 'src', 'components', 'SettingsPage.tsx'), 'utf8');
  (settings.includes('<UsageStatsPanel') && /import\s*\{\s*UsageStatsPanel\s*\}\s*from\s*'\.\/UsageStatsPanel'/.test(settings))
    ? ok('TU-10 SettingsPage imports + renders UsageStatsPanel')
    : fail('TU-10 SettingsPage does not mount UsageStatsPanel');

  const types = readFileSync(join(root, 'src', 'types.ts'), 'utf8');
  (types.includes('stats: () => Promise<TokenUsageStats>') && /usage:\s*\{[\s\S]{0,400}clear: \(\) => Promise<boolean>/.test(types))
    ? ok('TU-11 window.api.usage.stats/clear typed in src/types.ts')
    : fail('TU-11 src/types.ts missing usage.stats/clear types');
} catch (e) {
  fail('guard crashed: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {              }
}

if (failures) {
  console.error(`check-token-usage: ${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('check-token-usage: all checks pass');
