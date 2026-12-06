#!/usr/bin/env node
                                                                          
                                                                   
                                                              
                                                                        
                                                                              
                                                       
  
                                                                             
                                                                            
                                                 
                                                                           
                                                             
                                                                               
                                                                        
                                                                            
                                                                               
                  
                                                                              
                                                                        
                                                                              
                                                                           
                                                                      
  
                                                          
                              

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src', 'lib', 'toolTranscript.ts');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');

const FRAG = '</parameter>"}';

const tmp = mkdtempSync(join(tmpdir(), 'apex-streamrunaway-'));
try {
  const outfile = join(tmp, 'toolTranscript.mjs');
  await build({ entryPoints: [src], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  const { findRunawayRepetition, healRunawayRepetition } = mod;
  if (typeof findRunawayRepetition !== 'function') fail('findRunawayRepetition not exported');
  if (typeof healRunawayRepetition !== 'function') fail('healRunawayRepetition not exported');

                                                                            
                                                  
  function streamSim(chunks) {
    let acc = '';
    for (let i = 0; i < chunks.length; i++) {
      acc += chunks[i];
      const hit = findRunawayRepetition(acc);
      if (hit) return { hit, final: acc.slice(0, hit.start).replace(/\s+$/, ''), chunksConsumed: i + 1 };
    }
    return { hit: null, final: acc, chunksConsumed: chunks.length };
  }

                                                                              
  {
    const prose = 'Let me check the build output for you.';
    const full = prose + FRAG.repeat(283);
                                                                            
    const chunks = [];
    for (let i = 0; i < full.length; i += 7) chunks.push(full.slice(i, i + 7));
    const { hit, final, chunksConsumed } = streamSim(chunks);
    if (!hit) fail('283-fragment pattern never tripped the detector');
    else {
      ok(`283-fragment pattern tripped (reason=${hit.reason}, count=${hit.count}, after ${chunksConsumed}/${chunks.length} chunks)`);
      if (hit.count < 3) fail(`tag trip count ${hit.count} < 3`);
      if (chunksConsumed >= chunks.length) fail('detector only tripped after the ENTIRE runaway streamed (should stop early)');
      else ok('stream stopped early (reader would be cancelled)');
      if (final.includes('</parameter>')) fail('truncated content still contains runaway fragments');
      else ok('truncation removed every runaway fragment');
      if (final !== prose) fail(`truncated content mangled the legit prose: ${JSON.stringify(final.slice(-60))}`);
      else ok('legit prose preserved exactly');
    }
  }

                                                              
  {
    const prose = 'Result below.\n';
    const full = prose + FRAG.repeat(6);
    let tripped = 0;
    for (let size = 1; size <= FRAG.length + 3; size++) {
      const chunks = [];
      for (let i = 0; i < full.length; i += size) chunks.push(full.slice(i, i + size));
      const { hit, final } = streamSim(chunks);
      if (hit && !final.includes('</parameter>') && final.trim() === prose.trim()) tripped++;
    }
    if (tripped !== FRAG.length + 3) fail(`chunk-split coverage: only ${tripped}/${FRAG.length + 3} split sizes tripped cleanly`);
    else ok(`trips + truncates cleanly at every chunk-split size 1..${FRAG.length + 3} through the unit`);
                                                        
    const bare = streamSim(['code ', '</parameter>', '</para', 'meter></par', 'ameter></parameter>']);
    if (!bare.hit) fail("bare '</parameter>' run (no quote-brace) did not trip");
    else ok("bare '</parameter>' run trips too");
  }

                                                                               
  {
    const one = 'In the XML tool format, each argument ends with </parameter> on its own line, like this example shows.';
    const two = 'Compare <parameter name="a">1</parameter> with <parameter name="b">2</parameter> - both close the same way and that is expected.';
    if (findRunawayRepetition(one) !== null) fail('ONE literal tag tripped the detector');
    else ok('one literal tag does not trip');
    if (findRunawayRepetition(two) !== null) fail('TWO literal tags tripped the detector');
    else ok('two literal tags do not trip');
    if (healRunawayRepetition(one) !== one) fail('healer mangled a single legit tag mention');
    else ok('healer preserves one legit tag');
    if (healRunawayRepetition(two) !== two) fail('healer mangled two legit tag mentions');
    else ok('healer preserves two legit tags');
  }

                                                                            
  {
    const prose = 'The answer is 42.\n';
    const runaway = prose + 'let me verify that. '.repeat(20);
    const hit = findRunawayRepetition(runaway);
    if (!hit) fail('generic 20x repeated phrase suffix not detected');
    else ok(`generic repeated suffix detected (reason=${hit.reason}, count=${hit.count})`);
    const healed = healRunawayRepetition(runaway);
    if (healed.length >= runaway.length) fail('healer did not truncate the generic repeated suffix');
    else if (!healed.startsWith(prose)) fail('healer damaged the prose before the generic runaway');
    else if ((healed.match(/let me verify that\. /g) || []).length > 1) fail('healer left more than one copy of the repeated unit');
    else ok('healer collapsed the generic repeated suffix to one copy');
                                                                                   
    const divider = 'Section done.\n' + '-'.repeat(40) + '\n';
    if (findRunawayRepetition('Section done.\n' + '-'.repeat(40)) !== null) fail('40-char divider tripped the detector');
    else ok('single-char divider (< 256 span) does not trip');
    if (healRunawayRepetition(divider) !== divider) fail('healer mangled a markdown divider');
    else ok('healer preserves a markdown divider');
                                                                   
    if (findRunawayRepetition('x' + 'a'.repeat(300)) === null) fail('300-char single-char wall did not trip the span rule');
    else ok('256+ span single-char wall trips');
  }

                                                                          
  {
    const main = read('electron/main.ts');
    const tdIdx = main.indexOf("ev.delta?.type === 'text_delta'");
    const tdSlice = tdIdx >= 0 ? main.slice(tdIdx, tdIdx + 2200) : '';
    if (!/findRunawayRepetition\(st\.text/.test(tdSlice)) fail('main.ts text_delta path does not run findRunawayRepetition on the accumulation');
    else ok('main.ts detector wired into text_delta');
    const detIdx = tdSlice.indexOf('findRunawayRepetition');
    const emitIdx = tdSlice.indexOf("emit('chunk', ev.delta.text)");
    if (!(detIdx >= 0 && emitIdx > detIdx)) fail("main.ts must check the detector BEFORE emit('chunk')");
    else ok('detector runs before the chunk is emitted');
    if (!tdSlice.includes("stopReason = 'runaway_repetition'")) fail("main.ts trip does not set stopReason 'runaway_repetition'");
    else ok("stopReason 'runaway_repetition' set on trip");
    if (!main.includes('if (runawayTripped !== null) break;')) fail('main.ts read loop does not break out on a runaway trip');
    else ok('read loop breaks on trip (finally cancels the reader)');
    if (!/from '\.\.\/src\/lib\/toolTranscript'/.test(main)) fail('main.ts does not import the shared detector');
    else ok('main.ts imports the shared detector');

    const portal = read('electron/mobilePortal.ts');
    if (!/kind === 'reset'/.test(portal)) fail("mobilePortal.ts still swallows the 'reset' delta (mobile keeps stale partial output)");
    else ok("mobilePortal forwards 'reset' to the phone");

    const app = read('mobile-portal/web/app.js');
    if (!/function healRunawayRepetition\(/.test(app)) fail('app.js missing the mirrored healer');
    else ok('app.js has the mirrored healer');
    if (!/case 'reset':/.test(app)) fail("app.js applyDelta has no 'reset' case");
    else ok("app.js handles the 'reset' delta");
    const resetIdx = app.indexOf("case 'reset':");
    const resetSlice = app.slice(resetIdx, resetIdx + 900);
    if (!/f\.msgId/.test(resetSlice)) fail("app.js 'reset' does not route by msgId (must clear ONLY the matching bubble)");
    else ok("app.js 'reset' clears only the matching msgId bubble");
    const chunkIdx = app.indexOf("case 'chunk':");
    if (!/healRunawayRepetition/.test(app.slice(chunkIdx, chunkIdx + 1200))) fail('app.js live chunk path does not heal');
    else ok('app.js heals live chunks');
    const persistIdx = app.indexOf('function persistOpenThread');
    if (!/healRunawayRepetition/.test(app.slice(persistIdx, persistIdx + 1800))) fail('app.js localStorage persist does not heal');
    else ok('app.js heals before localStorage persist');
    const normIdx = app.indexOf('function normMsg');
    if (!/healRunawayRepetition/.test(app.slice(normIdx, normIdx + 2400))) fail('app.js normMsg does not heal');
    else ok('app.js normMsg heals');

    const store = read('src/stores/sessions.ts');
    if (!/healRunawayRepetition/.test(store)) fail('sessions.ts does not import/use the healer');
    else ok('sessions.ts uses the healer');
    const appendIdx = store.indexOf('appendToMessage(');
    if (!/healRunawayRepetition/.test(store.slice(appendIdx, appendIdx + 2600))) fail('sessions.ts appendToMessage (pre-persist) does not heal');
    else ok('sessions.ts heals on the streaming append/persist path');
    const loadIdx = store.indexOf('async load()');
    if (!/healRunawayRepetition/.test(store.slice(loadIdx, loadIdx + 6000))) fail('sessions.ts load() migration does not heal polluted history');
    else ok('sessions.ts load-migration heals already-polluted history');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-stream-runaway: ${failures} failure(s)`);
  process.exit(1);
}
console.log('\ncheck-stream-runaway: all assertions passed');
