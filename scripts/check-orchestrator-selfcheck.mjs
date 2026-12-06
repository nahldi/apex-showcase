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

const tmp = mkdtempSync(join(tmpdir(), 'apex-orchselfcheck-'));

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'orchestratorSelfCheck.ts');
  if (mutate) {
                                                                               
                                    
    const src = read(entry);
    const patched = mutate(src);
    if (patched === src) throw new Error('mutation did not change the source');
    entry = join(root, 'electron', `__orchSelfCheck_neg_${Math.random().toString(36).slice(2)}.ts`);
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

   
                                                                               
                                                                              
                                                                           
   
function runCorpus(mod, { quiet } = {}) {
  const local = [];
  const note = (m) => { if (!quiet) ok(m); };
  const expect = (cond, m) => { if (cond) note(m); else local.push(m); };
  const v = (selfMutations, workersSpawned, workerMessages, tier) =>
    mod.evaluateWorkBalance({ selfMutations, workersSpawned, workerMessages, tier });

                                                                   
  expect(v(50, 0, 0, 'other').nudge === false, "OS-01 tier 'other' selfMutations:50 -> nudge false");

                                                                                      
  expect(v(1, 0, 0, 'ultracode').nudge === false, 'OS-02 {1,0,0,ultracode} -> nudge false');
  expect(v(1, 0, 0, 'ascend').nudge === false, 'OS-02 {1,0,0,ascend} -> nudge false');

                                                                                     
  expect(v(2, 0, 0, 'ultracode').severity === 'soft', 'OS-03 {2,0,0,ultracode} -> soft');
  expect(v(2, 0, 0, 'ascend').severity === 'soft', 'OS-03 {2,0,0,ascend} -> soft');

                                                                                     
  expect(v(3, 0, 0, 'ultracode').severity === 'hard', 'OS-04 {3,0,0,ultracode} -> hard');
  expect(v(3, 0, 0, 'ascend').severity === 'hard', 'OS-04 {3,0,0,ascend} -> hard');
  expect(v(9, 0, 0, 'ultracode').severity === 'hard', 'OS-04 {9,0,0,ultracode} -> hard');

                                                                   
  const hard = v(3, 0, 0, 'ultracode');
  expect(
    hard.text.includes('no "load-bearing seam" or "one core file" exception'),
    'OS-05 hard text rejects the "load-bearing seam" / "one core file" rationalization'
  );
  expect(
    hard.text.includes('spawn a worker with the exact anchors and verify its diff'),
    'OS-05 hard text orders: stop editing, spawn a worker with exact anchors, verify its diff'
  );
  expect(
    /process violation/i.test(hard.text),
    'OS-05 hard text frames self-editing at this tier as a process violation, not a preference'
  );

                                                              
  expect(v(3, 0, 0, 'ultracode').text.includes('3'), "OS-06 hard text includes '3' when N=3");
  expect(v(7, 0, 0, 'ultracode').text.includes('7'), "OS-06 hard text includes '7' when N=7");

                                                       
  expect(v(20, 3, 0, 'ultracode').nudge === false, 'OS-07 {20,3,0,ultracode} -> nudge false (properly delegated)');

                                                              
  expect(v(8, 1, 0, 'ultracode').severity === 'hard', 'OS-08 {8,1,0,ultracode} -> hard (1 spawn does not buy 8 solo edits)');

                                                                                              
  const hole = v(100, 2, 0, 'ultracode');
  expect(hole.nudge === true && hole.severity === 'soft', 'OS-09 {100,2,0,ultracode} -> soft nudge (delegation no longer silences forever)');
  const edge = v(18, 2, 0, 'ultracode');
  expect(edge.nudge === true && edge.severity === 'soft', 'OS-09 {18,2,0,ultracode} -> soft nudge (18 >= 12 and 18 >= 6*3)');

  return local;
}

try {
                                                              
  const mod = await bundleImport();
  if (typeof mod.evaluateWorkBalance !== 'function') throw new Error('export missing: evaluateWorkBalance');
  if (mod.ORCHESTRATOR_SELFCHECK_VERSION !== 1) throw new Error('ORCHESTRATOR_SELFCHECK_VERSION !== 1');
  ok('bundled electron/orchestratorSelfCheck.ts and imported evaluateWorkBalance (VERSION 1)');

                                                                    
  const posFails = runCorpus(mod);
  for (const m of posFails) fail(m);

                                                                        
                                                                             
                                                          
  {
    const anchor = 'n >= 3';
    const negMod = await bundleImport((src) => {
      if (!src.includes(anchor)) throw new Error(`negative-test anchor "${anchor}" not found in orchestratorSelfCheck.ts — refusing to pass silently`);
      return src.replace(anchor, 'n >= 9999');
    });
                                                                              
                                                                                
                                                                              
                     
    const negVerdict = negMod.evaluateWorkBalance({ selfMutations: 3, workersSpawned: 0, workerMessages: 0, tier: 'ultracode' });
    if (negVerdict.severity === 'hard') fail('negative test USELESS: raising the n >= 3 hard threshold to 9999 did NOT disable the {3,0,0} HARD nudge');
    else ok(`negative test: {3,0,0,ultracode} is no longer 'hard' after mutation (now '${negVerdict.severity}')`);
    const negFails = runCorpus(negMod, { quiet: true });
    if (negFails.length > 0) ok(`negative test: mutated n >= 3 threshold correctly flips the corpus (${negFails.length} assertion(s) flipped) — threshold is load-bearing`);
    else fail('negative test USELESS: mutating the n >= 3 hard threshold did not trip any corpus assertion');
  }

  if (failures > 0) throw new Error(`${failures} assertion(s) failed`);
  console.log('check:orchestrator-selfcheck OK');
} catch (e) {
  console.error('check:orchestrator-selfcheck FAILED:', e.message);
  process.exit(1);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
