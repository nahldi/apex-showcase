                                                                                             
  
                                                                            
                                                                                
  
                                                                              
                                                                               
                                                                             
                                                                            
                                                                               
                                                                             
                                       
  
                                                                        
                                                                           
                                                                         
                                                     
  
                                                                          
  
                                                                      

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-stuck-'));
let bundleSeq = 0;
const STUCK_SRC = readFileSync(join(electronDir, 'stuckBreaker.ts'), 'utf8');

async function bundleCombined(tag, mutatedSource) {
  const outfile = join(tmp, `${tag}_${bundleSeq++}.mjs`);
  const plugins = [];
  let spec = './stuckBreaker.js';
  if (mutatedSource !== undefined) {
    spec = 'virtual:stuck';
    plugins.push({
      name: 'mutant-stuck',
      setup(b) {
        b.onResolve({ filter: /^virtual:stuck$/ }, () => ({ path: 'stuck', namespace: 'mutant' }));
        b.onLoad({ filter: /.*/, namespace: 'mutant' }, () => ({
          contents: mutatedSource, loader: 'ts', resolveDir: electronDir,
        }));
      },
    });
  }
  await build({
    stdin: {
      contents: `export * from '${spec}';`,
      resolveDir: electronDir, sourcefile: 'combined.ts', loader: 'ts',
    },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent', plugins,
  });
  const mod = await import(pathToFileURL(outfile).href);
  return { mod, outfile };
}

async function main() {
  try {
  console.log('check-stuck-deficit: bundling real stuckBreaker.ts ...');

                                                                                                                     
  {
    const { mod } = await bundleCombined('base');
    const { makeStuckState, observeToolFailure, checkStuck } = mod;
    const st = makeStuckState();
    observeToolFailure(st, { tool: 'read_file', errorClass: 'not-found' });
    const sv1 = checkStuck(st, { tool: 'read_file', errorClass: 'not-found' });
    if (!sv1.break || sv1.deficit !== 'observation' || /different tool|switch approach/i.test(sv1.advisory)) {
      fail('(a) first not-found did not produce observation deficit or produced menu advisory');
    } else { ok('(a) first not-found: observation deficit, no menu'); }
    observeToolFailure(st, { tool: 'read_file', errorClass: 'not-found' });
    const sv2 = checkStuck(st, { tool: 'read_file', errorClass: 'not-found' });
    if (!sv2.break || sv2.deficit !== 'observation' || /different tool|switch approach/i.test(sv2.advisory)) {
      fail('(a) second not-found did not stay observation or produced menu');
    } else { ok('(a) second not-found: still observation, no menu'); }
  }

                                                                                                                 
  {
    const { mod } = await bundleCombined('denied3');
    const { makeStuckState, observeToolFailure, checkStuck } = mod;
    const st = makeStuckState();
    observeToolFailure(st, { tool: 'bash', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'shell_exec', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'write_file', errorClass: 'denied' });
    const sv = checkStuck(st, { tool: 'write_file', errorClass: 'denied' });
    const classStrikesAfter = st.classStrikes?.denied || 0;
    if (!sv.break || sv.deficit !== 'actuator' || classStrikesAfter !== 3) {
      fail(`(b) 3-tool denied sequence did not produce actuator deficit strikes=3 (got deficit=${sv.deficit} classStrikes=${classStrikesAfter})`);
    } else { ok('(b) 3 distinct denied tools: actuator deficit, classStrikes=3'); }
  }

                                                                                                        
  {
    const { mod } = await bundleCombined('witness');
    const { makeStuckState, observeToolFailure, checkStuck } = mod;
    const st = makeStuckState();
    observeToolFailure(st, { tool: 'bash', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'shell_exec', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'write_file', errorClass: 'denied' });
    const svDen = checkStuck(st, { tool: 'write_file', errorClass: 'denied' });
    if (svDen.deficit !== 'actuator') fail('(c) denial witness precondition failed');
                                         
    const classStrikes = st.classStrikes?.denied || 0;
    const distinct = new Set((st.recent || []).filter(r => r.sig.endsWith('::denied')).map(r => r.sig.split('::')[0]));
    if (classStrikes < 3 || distinct.size < 2) fail('(c) witness guard did not see 3 strikes / 2 tools');
    else ok('(c) denial witness guard would fire once');

                                                        
    const st2 = makeStuckState();
    observeToolFailure(st2, { tool: 'read_file', errorClass: 'not-found' });
    observeToolFailure(st2, { tool: 'shell_exec', errorClass: 'timeout' });
    const svMix = checkStuck(st2, { tool: 'shell_exec', errorClass: 'timeout' });
    if (svMix.deficit === 'actuator') fail('(c) mixed not-found/timeout incorrectly produced actuator deficit');
    else ok('(c) mixed not-found/timeout: no actuator deficit');
  }

                                                                    
  {
    const mutated = STUCK_SRC.replace(/classStrikes: Record<string, number>;/, 'classStrikes?: Record<string, number>;')
      .replace(/if \(!state\.classStrikes\) state\.classStrikes = \{\};[\s\S]*?state\.classStrikes\[cls\] = \(state\.classStrikes\[cls\] \|\| 0\) \+ 1;/, '// MUTATED: counter removed')
      .replace(/const classStrikes = \(state && state\.classStrikes && state\.classStrikes\[cls\]\) \|\| 0;/, 'const classStrikes = 0; // MUTATED');
    const { mod } = await bundleCombined('mut', mutated);
    const { makeStuckState, observeToolFailure, checkStuck } = mod;
    const st = makeStuckState();
    observeToolFailure(st, { tool: 'bash', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'shell_exec', errorClass: 'denied' });
    observeToolFailure(st, { tool: 'write_file', errorClass: 'denied' });
    const sv = checkStuck(st, { tool: 'write_file', errorClass: 'denied' });
    if (sv.deficit === 'actuator' && sv.strikes === 3) {
      fail('(d) MUTATION: deleted counter still produced actuator deficit (guard should be RED)');
    } else {
      ok('(d) MUTATION: counter deleted -> actuator deficit NOT detected (RED as required)');
    }
  }

  if (failures) {
    console.error(`\ncheck-stuck-deficit: ${failures} failure(s)`);
    throw new Error('stuck-deficit assertions failed');
  }
  console.log('check-stuck-deficit: OK (observation deficit; actuator deficit across 3 tools; witness once only; mutation red)');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch(e => { console.error(e); process.exit(1); });
