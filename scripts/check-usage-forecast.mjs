#!/usr/bin/env node
                                                                         
                                                                           
                                                                             
                                                                             
                                                                    
  
                        
                                                                                                 
                                                                                
                                                                              
                                                                                      
                                                                                      
                                                                              
                                                                    

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');             

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => (cond ? ok(m) : fail(m));

const tmp = mkdtempSync(join(tmpdir(), 'apex-usageforecast-'));

async function bundleImport(mutate) {
  let entry = join(root, 'src', 'lib', 'usageForecast.ts');
  if (mutate) {
    const src = read(entry);
    const patched = mutate(src);
    if (patched === src) throw new Error('mutation did not change the source');
    entry = join(root, 'src', 'lib', `__usageForecast_neg_${Math.random().toString(36).slice(2)}.ts`);
    writeFileSync(entry, patched, 'utf8');
  }
  const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
  try {
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  } finally {
    if (mutate) { try { rmSync(entry, { force: true }); } catch {} }
  }
  return import(pathToFileURL(outfile).href);
}

const H = 3_600_000;                  
const T0 = 1_700_000_000_000;                              
const near = (a, b, tol) => Math.abs(a - b) <= tol;

try {
  const mod = await bundleImport();
  if (typeof mod.forecastWindow !== 'function') throw new Error('export missing: forecastWindow');
  ok('bundled src/lib/usageForecast.ts and imported forecastWindow');

                                                                                                                                                                                                              
  {
    const f = mod.forecastWindow([], T0);
    expect(f.confidence === 'none', 'UF-1 empty -> confidence none');
    expect(f.hitAtMs === null, 'UF-1 empty -> hitAtMs null');
    expect(f.etaMs === null, 'UF-1 empty -> etaMs null');
    expect(f.burnPctPerHour === 0, 'UF-1 empty -> burnPctPerHour 0');
    expect(f.label === 'not enough data yet', 'UF-1 empty -> label "not enough data yet"');
                                                             
    expect(mod.forecastWindow(null, T0).label === 'not enough data yet', 'UF-1 null samples -> safe');
    expect(mod.forecastWindow([{ ts: NaN, usedPct: 5, resetAt: null }], T0).confidence === 'none', 'UF-1 NaN ts filtered -> none');
  }

                                                                                                                       
  {
    const resetFar = T0 + 100 * H;
    const samples = [
      { ts: T0, usedPct: 10, resetAt: resetFar },
      { ts: T0 + 1.5 * H, usedPct: 20, resetAt: resetFar },
      { ts: T0 + 3 * H, usedPct: 30, resetAt: resetFar },
    ];
    const now = T0 + 3 * H;                              
    const f = mod.forecastWindow(samples, now);
                                               
    expect(near(f.burnPctPerHour, 20 / 3, 0.05), `UF-2 burn ~6.67/hr (got ${f.burnPctPerHour.toFixed(3)})`);
    expect(typeof f.hitAtMs === 'number' && f.hitAtMs > now, 'UF-2 hitAtMs in the future');
    expect(f.etaMs > 0, `UF-2 etaMs > 0 (got ${f.etaMs})`);
    expect(f.willHitBeforeReset === true, 'UF-2 willHitBeforeReset true (reset far)');
                                    
    expect(near(f.hitAtMs, now + 10.5 * H, 5 * 60_000), `UF-2 hitAtMs ~+10.5h (got +${((f.hitAtMs - now) / H).toFixed(2)}h)`);
    expect(/on pace to hit the limit/.test(f.label), `UF-2 label "on pace..." (got "${f.label}")`);
  }

                                                                                                         
  {
    const resetEarly = T0 + 4 * H;                                                 
    const samples = [
      { ts: T0, usedPct: 10, resetAt: resetEarly },
      { ts: T0 + 1.5 * H, usedPct: 20, resetAt: resetEarly },
      { ts: T0 + 3 * H, usedPct: 30, resetAt: resetEarly },
    ];
    const now = T0 + 3 * H;
    const f = mod.forecastWindow(samples, now);
    expect(f.willHitBeforeReset === false, 'UF-3 willHitBeforeReset false (reset first)');
    expect(f.hitAtMs !== null && f.hitAtMs > f.resetAtMs, 'UF-3 hitAtMs is after resetAtMs');
    expect(/reset/.test(f.label), `UF-3 label mentions reset (got "${f.label}")`);
  }

                                                                                                                                                                                              
  {
    const samples = [
      { ts: T0, usedPct: 50, resetAt: null },
      { ts: T0 + 1 * H, usedPct: 50, resetAt: null },
      { ts: T0 + 2 * H, usedPct: 50, resetAt: null },
    ];
    const f = mod.forecastWindow(samples, T0 + 2 * H);
    expect(f.burnPctPerHour === 0, 'UF-4 flat -> burnPctPerHour 0');
    expect(f.hitAtMs === null, 'UF-4 flat -> hitAtMs null');
    expect(f.confidence === 'none', 'UF-4 flat -> confidence none');
    expect(/steady/.test(f.label), `UF-4 flat -> label "steady..." (got "${f.label}")`);
  }

                                                                                     
  {
                                                                                   
    const samples = [
      { ts: T0 + 0 * H, usedPct: 10, resetAt: null },
      { ts: T0 + 1 * H, usedPct: 40, resetAt: null },
      { ts: T0 + 2 * H, usedPct: 80, resetAt: null },
      { ts: T0 + 3 * H, usedPct: 5, resetAt: null },                          
      { ts: T0 + 4 * H, usedPct: 15, resetAt: null },
      { ts: T0 + 5 * H, usedPct: 25, resetAt: null },
    ];
    const f = mod.forecastWindow(samples, T0 + 5 * H);
                                                                   
    expect(near(f.burnPctPerHour, 10, 0.2), `UF-5 burn ~+10/hr from tail only (got ${f.burnPctPerHour.toFixed(3)})`);
    expect(f.burnPctPerHour < 20, 'UF-5 pre-reset +35/hr slope did NOT leak into the forecast');
    expect(f.usedPct === 25, 'UF-5 usedPct is the latest tail value (25)');
  }

                                                                                                                                                                            
  {
    const samples = [
      { ts: T0, usedPct: 80, resetAt: null },
      { ts: T0 + 1 * H, usedPct: 90, resetAt: null },
      { ts: T0 + 2 * H, usedPct: 100, resetAt: null },
    ];
    const f = mod.forecastWindow(samples, T0 + 2 * H);
    expect(f.etaMs === 0, 'UF-6 usedPct 100 -> etaMs 0');
    expect(f.label === 'limit reached', `UF-6 usedPct 100 -> label "limit reached" (got "${f.label}")`);
    expect(f.hitAtMs !== null, 'UF-6 usedPct 100 -> hitAtMs set (already hit)');
  }

                                                                                                                             
                                                                                
                                                                                  
                                                                             
                                                        
  {
    const anchor = 'const RESET_DROP_PCT = 5;';
    const negMod = await bundleImport((src) => {
      if (!src.includes(anchor)) throw new Error(`negative-test anchor "${anchor}" not found — refusing to pass silently`);
      return src.replace(anchor, 'const RESET_DROP_PCT = 100000;');
    });
    const samples = [
      { ts: T0 + 0 * H, usedPct: 10, resetAt: null },
      { ts: T0 + 1 * H, usedPct: 40, resetAt: null },
      { ts: T0 + 2 * H, usedPct: 80, resetAt: null },
      { ts: T0 + 3 * H, usedPct: 5, resetAt: null },
      { ts: T0 + 4 * H, usedPct: 15, resetAt: null },
      { ts: T0 + 5 * H, usedPct: 25, resetAt: null },
    ];
    const clean = mod.forecastWindow(samples, T0 + 5 * H).burnPctPerHour;
    const polluted = negMod.forecastWindow(samples, T0 + 5 * H).burnPctPerHour;
    if (near(clean, polluted, 1)) {
      fail(`negative test USELESS: disabling reset detection did not change the slope (clean ${clean.toFixed(3)} vs polluted ${polluted.toFixed(3)})`);
    } else {
      ok(`negative test: disabling reset detection shifts slope ${clean.toFixed(2)} -> ${polluted.toFixed(2)} — epoch isolation is load-bearing`);
    }
  }

  if (failures > 0) throw new Error(`${failures} assertion(s) failed`);
  console.log('check:usage-forecast OK');
} catch (e) {
  console.error('check:usage-forecast FAILED:', e.message);
  process.exit(1);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
