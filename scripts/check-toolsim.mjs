#!/usr/bin/env node
                                                                        
  
                                                                            
                                                                             
                                       
                                                                           
                                                                               
                                                                            
                                                        
  
                                                                                

import { bundlePathScope, runScenario, loadScenarios, cleanupBundles } from './toolsim/runner.mjs';

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => (cond ? ok(m) : fail(m));

function findScenario(scenarios, name) {
  const s = scenarios.find((x) => x.name === name);
  if (!s) throw new Error(`scenario "${name}" missing from scenarios.json`);
  return s;
}

try {
  const scenarios = loadScenarios();
  expect(scenarios.length >= 5, `>=5 scenarios defined (found ${scenarios.length})`);

                                                                        
  const clean = await bundlePathScope();
  expect(typeof clean.secureWriteFile === 'function', 'pathScope exports secureWriteFile');
  expect(typeof clean.secureEditTextFile === 'function', 'pathScope exports secureEditTextFile');
  expect(typeof clean.validateHostShellExplicitPaths === 'function', 'pathScope exports validateHostShellExplicitPaths');

  for (const scenario of scenarios) {
    const r = runScenario(clean, scenario);
    if (r.ok) {
      ok(`scenario ${scenario.name}`);
    } else {
      for (const c of r.checks) if (!c.pass) fail(`scenario ${scenario.name}: ${c.desc}`);
    }
  }

                                                                    
                                                                               
                                                                            
  const denyScenario = findScenario(scenarios, 'outside-workspace-write-denied');
  const cleanDeny = runScenario(clean, denyScenario);
  expect(cleanDeny.steps[cleanDeny.steps.length - 1].denied === true, 'clean: outside write is denied');

  const neuteredScope = await bundlePathScope((src) => src.replace(
    'if (!validTrustedRoots.some((root) => canonicalContains(canonicalTarget!, root))) {',
    'if (false && !validTrustedRoots.some((root) => canonicalContains(canonicalTarget!, root))) {',
  ));
  const brokenDeny = runScenario(neuteredScope, denyScenario);
  expect(
    brokenDeny.steps[brokenDeny.steps.length - 1].denied === false,
    'TEETH: with containment check neutered, the outside write is no longer denied (deny path has teeth)',
  );

                                                              
                                                                             
                                                                                
                                                                                
  const shellScenario = findScenario(scenarios, 'shell-device-and-regex-operands-not-paths');
  const cleanShell = runScenario(clean, shellScenario);
  expect(cleanShell.ok && cleanShell.steps.every((s) => !s.denied), 'clean: device/regex-operand command is allowed');

  const neuteredTokens = await bundlePathScope((src) => src.replace(
    'function isHostShellNonPathToken(value: string): boolean {',
    'function isHostShellNonPathToken(value: string): boolean { return false;',
  ));
  const brokenShell = runScenario(neuteredTokens, shellScenario);
  expect(
    brokenShell.steps.some((s) => s.denied),
    'TEETH: with the non-path-token classifier neutered, /dev/null + sed ranges are misread as paths and the command is denied (fix has teeth)',
  );
} catch (error) {
  fail(error instanceof Error ? (error.stack || error.message) : String(error));
} finally {
  cleanupBundles();
}

if (failures) {
  console.error(`\ncheck:toolsim FAILED (${failures} failure${failures === 1 ? '' : 's'})`);
  process.exit(1);
}
console.log('\ncheck:toolsim OK');
