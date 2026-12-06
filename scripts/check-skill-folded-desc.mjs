                                                                                 
                                                                                         
                                                                                        
                                                                                         
                                                                                  
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                                                                              
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                                     
                                                                                       
                                                                                   
                                                                                   
const body = (main.match(/function skillDescriptionFromMarkdown\(readme[\s\S]*?\n\}/) || [''])[0];
need(!!body, 'skillDescriptionFromMarkdown must exist');
need(/lines\.findIndex\(\(l\) => \/\^description:/.test(body), 'must locate the description key line');
need(/\/\^\[>\|\]\[\+-\]\?\$\/\.test\(after\)/.test(body), 'must detect a folded/literal block scalar (>, >-, |, |-)');
                                                                                 
                                                                                 
                                                                               
need(/after === ''/.test(body), 'must also handle an empty description: line whose value is the indented multi-line block');
need(/block\.filter\(Boolean\)\.join\(' '\)/.test(body), 'the block branch must join the indented block into the description');
                                                                                  
                                                                                   
                                     
need(/after\.startsWith\("'"\)/.test(body) && /replace\(\/''\/g,\s*"'"\)/.test(body), 'must handle a single-quoted scalar and unescape ""');
need(/after\.startsWith\('"'\)/.test(body) && /replace\(\/\\\\\(\.\)\/g,\s*'\$1'\)/.test(body), 'must handle a double-quoted scalar and unescape backslashes');

if (fails.length) {
  console.error('check-skill-folded-desc: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-skill-folded-desc: OK');
