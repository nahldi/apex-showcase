#!/usr/bin/env node
                                                                                
                                                                           
                                                                  
                                                                                
                               
                                                                       
                                                                       

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-stuck-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function load() {
  const outfile = join(tmp, 'mod.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'stuckBreaker.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const { makeStuckState, observeToolFailure, checkStuck } = await load();

                          
  const s = makeStuckState();
  const v1 = checkStuck(s, { tool: 'edit_file', errorClass: 'not-found' });
  (v1.break === false && v1.strikes === 1)
    ? ok('SB-01 first failure does not break (strikes 1)') : fail('SB-01 first failure should not break');
  observeToolFailure(s, { tool: 'edit_file', errorClass: 'not-found' });

                                     
  const v2 = checkStuck(s, { tool: 'edit_file', errorClass: 'not-found' });
  (v2.break === true && v2.strikes >= 2 && /edit_file/.test(v2.advisory) && /switch/i.test(v2.advisory))
    ? ok('SB-02 second identical failure breaks with a switch-strategy advisory')
    : fail('SB-02 second identical failure should break: ' + JSON.stringify(v2));

                                                                                  
  const s3 = makeStuckState();
  observeToolFailure(s3, { tool: 'bash', errorClass: 'denied' });
  observeToolFailure(s3, { tool: 'grep', errorClass: 'timeout' });
  const v3 = checkStuck(s3, { tool: 'read_file', errorClass: 'not-found' });
  (v3.break === false)
    ? ok('SB-03 unrelated failures do not trip an unseen signature') : fail('SB-03 unrelated failures tripped the breaker');

                        
  const s4 = makeStuckState();
  for (let i = 0; i < 40; i++) observeToolFailure(s4, { tool: `t${i}`, errorClass: 'e' });
  (s4.recent.length <= 12)
    ? ok('SB-04 recent-window caps at <=12 entries') : fail(`SB-04 window grew to ${s4.recent.length}`);

  if (failures === 0) console.log('check-stuck-breaker: all checks passed');
} catch (e) {
  fail('threw: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
process.exit(failures === 0 ? 0 : 1);
