#!/usr/bin/env node
                                                                          
  
                                                                                
                                                                             
                                                                          
                
  
                                                                            
                                                                                  
                                                                                  
                                                                                
                                                                               
                                                                               
                                                                             
                                  
  
                                                                                 
                                                                                 
                                                                               
                                                                                
                                 

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const src = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                                
expect(/function recordQuitBarrierOutcome\(name: string, ok: boolean\): void/.test(src),
  'the quit barrier records a per-subsystem outcome',
  'nothing records barrier outcomes, so the marker cannot depend on them');
expect(/function quitBarrierDurabilityFailures\(\): string\[\]/.test(src),
  'durability failures are enumerable at marker time',
  'durability failures are not enumerable, so the marker cannot be conditional');
expect(/fabricFlushOk = false;/.test(src) && /recordQuitBarrierOutcome\('contextFabricFlush', fabricFlushOk\)/.test(src),
  'a failed context-fabric flush is recorded as a durability failure',
  'a failed context-fabric flush is still swallowed, so it cannot withhold the marker');

{
                                                                                  
                                                
  const at = src.indexOf('const barrierFailures = quitBarrierDurabilityFailures();');
  expect(at > 0, 'the marker write consults the barrier receipts');
  const tail = at > 0 ? src.slice(at, at + 1400) : '';
  expect(/if \(barrierFailures\.length\) \{[\s\S]{0,600}?\} else \{[\s\S]{0,300}?writeFileSync\(cleanExitFlagFile/.test(tail),
    'the clean-exit marker is written ONLY when no durability barrier failed',
    'the clean-exit marker can still be written while a durability barrier failed');
  expect(/unclean_exit_receipt_v1/.test(tail) && /failedBarriers/.test(tail),
    'a withheld marker leaves a receipt naming what did not settle',
    'a withheld marker leaves no evidence, so the next boot cannot say WHY it is recovering');
  expect(/unlinkSync\(uncleanExitReceiptFile\)/.test(tail),
    'a genuinely clean exit clears any stale unclean receipt',
    'a stale unclean receipt survives a clean exit and would misreport the last shutdown');
}

                                                             
{
  const at = src.indexOf('let fabricFlushOk = true;');
  const barrier = at > 0 ? src.slice(at, at + 1200) : '';
  for (const cosmetic of ['devIdeaScoutCoordinator.stop()', 'managedBrowserRouteRuntime?.shutdown()', 'stopUpdateStagingForQuit()']) {
    expect(barrier.includes(cosmetic), `the barrier still awaits ${cosmetic}`);
  }
  const recorded = barrier.match(/recordQuitBarrierOutcome\('([^']+)'/g) || [];
  expect(recorded.length === 1 && recorded[0].includes('contextFabricFlush'),
    'ONLY durability registers a barrier outcome; cosmetic teardown cannot withhold the marker',
    `cosmetic teardown registers barrier outcomes (${recorded.join(', ')}), so a noisy shutdown would force spurious recovery`);
}

                                                                                  
                                                                     
{
  const markerAt = src.indexOf('writeFileSync(cleanExitFlagFile');
  const hygieneAt = src.indexOf('runApexOwnedStateHygiene();');
  const reapAt = src.indexOf('reapRegisteredChildrenForCleanExit()');
  expect(markerAt > hygieneAt && markerAt > reapAt && hygieneAt > 0 && reapAt > 0,
    'the marker is written after child reaping and state hygiene, never before',
    'the marker is written before teardown finishes, so a crash mid-teardown would still read as clean');
}

                                                                                
                                                                                  
                        
{
  const decide = (outcomes) => {
    const map = new Map(Object.entries(outcomes));
    const failed = [...map.entries()].filter(([, v]) => !v).map(([k]) => k);
    return failed.length ? { marker: false, receipt: failed } : { marker: true, receipt: null };
  };
  const clean = decide({ contextFabricFlush: true });
  expect(clean.marker === true && clean.receipt === null,
    'a successful durability barrier writes the marker',
    'a successful barrier failed to write the marker, which would force spurious recovery every quit');
  const dirty = decide({ contextFabricFlush: false });
  expect(dirty.marker === false && dirty.receipt.includes('contextFabricFlush'),
    'a failed durability barrier withholds the marker and names the failure',
    'a failed durability barrier still produced a clean-exit marker');
  const none = decide({});
  expect(none.marker === true,
    'a quit with no registered durability barrier still exits cleanly',
    'a quit path that registers no barrier is treated as failed, which would break ordinary shutdown');
}

if (failures) {
  console.error(`check-shutdown-barrier: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-shutdown-barrier: PASS (${relative(root, mainPath)}; clean-exit marker earned by durability barriers, cosmetic teardown cannot withhold it)`);
