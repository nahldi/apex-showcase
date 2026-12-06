                                                                             
  
                                                                                
                                                                               
                                                                         
                                                                            
                                                                                  
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };

const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');

                                                                               
const fnStart = main.indexOf('function workspaceBootstrapTemplate');
if (fnStart === -1) {
  console.error('FAIL: workspaceBootstrapTemplate not found in electron/main.ts');
  process.exit(1);
}
                                                                             
                                                             
const nextFn = main.indexOf('\nfunction ', fnStart + 1);
const tpl = nextFn === -1 ? main.slice(fnStart) : main.slice(fnStart, nextFn);

                                                                               
const REQUIRED = [
  'Writing system (how every agent here writes',                   
  'Voice is a muscle, not a word-ban list',                         
  'Active voice, not passive',                             
  'Successfully',                                                              
  'what changed, what failed',                                           
  'Never trade code correctness',                                              
];

for (const phrase of REQUIRED) {
  if (!tpl.includes(phrase)) {
    fail(`workspaceBootstrapTemplate is missing the Writing-system phrase: '${phrase}'`);
  }
}

if (process.exitCode) process.exit(1);
console.log('OK: writing-system block present in workspace bootstrap template');
