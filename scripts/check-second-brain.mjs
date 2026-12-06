#!/usr/bin/env node
                                                             
                                                                       
                                                                             
                                                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const fail = (m) => { console.error(`check-second-brain: FAIL - ${m}`); process.exit(1); };

                                           
if (!/## Second Brain \(compounding knowledge vault\)/.test(main))
  fail('workspace bootstrap template must include the Second Brain section');
if (!/\.apex\/brain\//.test(main))
  fail('template must reference the .apex/brain/ location');

                                                                               
  
                                                                              
                                                                           
                                                                             
                                                                            
                                                                       
                                                                  
const helperIdx = main.indexOf('function secondBrainExists(');
if (helperIdx < 0)
  fail('a secondBrainExists(brainDir) probe helper must exist');
const helperEnd = main.indexOf('\n}', helperIdx);
if (helperEnd < 0) fail('could not bound the secondBrainExists body');
const helper = main.slice(helperIdx, helperEnd);
                                                                           
if (!/'SCHEMA\.md'/.test(helper))
  fail('secondBrainExists must still recognize .apex/brain/SCHEMA.md as a brain marker');
                                                                           
                                                                            
                                                                            
                                                                        
                                                                     
const lstats = (helper.match(/lstatSync\(/g) || []).length;
const symChecks = (helper.match(/isSymbolicLink\(\)/g) || []).length;
if (lstats < 3)
  fail(`secondBrainExists must lstat the brain root, its markers and wiki/ (found ${lstats} lstat probes)`);
if (symChecks < lstats)
  fail(`every lstat probe in secondBrainExists must be symlink-checked (${symChecks} symlink checks for ${lstats} probes)`);
if (/[^l]statSync\(/.test(helper))
  fail('secondBrainExists must use lstatSync only - statSync follows symlinks');
                                                                                 
if (!/if \(secondBrainExists\(brainDir\)\)/.test(main))
  fail('the subagent system-prompt composer must gate on secondBrainExists(brainDir)');
if (!/<second_brain path=/.test(main))
  fail('subagent system prompt must inject a <second_brain> pointer block');
                                                                                    
const callIdx = main.indexOf('if (secondBrainExists(brainDir))');
const near = main.slice(callIdx, callIdx + 1200);
if (/writeFileSync|secureWrite|fs\.mkdir/.test(near))
  fail('brain injection must be READ-ONLY (no writes in the injector)');

                                                                               
                                                                             
                                                        
const chatPane = fs.readFileSync(path.join(root, 'src', 'components', 'ChatPane.tsx'), 'utf8');
if (!/\/\.apex\/brain\/SCHEMA\.md/.test(chatPane))
  fail('ChatPane.tsx must probe /.apex/brain/SCHEMA.md for the interactive session');
if (!/# Second brain \(\.apex\/brain\//.test(chatPane))
  fail('ChatPane.tsx must inject a "# Second brain (.apex/brain/" block into the interactive system prompt');
                                                                                        
const memIdx = chatPane.indexOf('/.apex/MEMORY.md');
const brainIdx = chatPane.indexOf('/.apex/brain/SCHEMA.md');
if (memIdx < 0 || brainIdx < 0 || Math.abs(brainIdx - memIdx) > 4000)
  fail('ChatPane brain injection must sit near the .apex/MEMORY.md project-memory injection');

console.log('check-second-brain: OK (template teaches it + subagents AND the interactive session inherit a read-only pointer)');
