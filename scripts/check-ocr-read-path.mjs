                                                                              
                                                                                     
                                                                                
                                                                                  
                                                                            
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                     
const m = main.match(/if \(name === 'ocr_read'\) \{[\s\S]*?\n {4}\}/);
need(!!m, "ocr_read handler must exist");
const body = m ? m[0] : '';

                                                                                
need(/resolveAgentPath\(String\(input\.path\)\)/.test(body), 'ocr_read must resolve the path via resolveAgentPath (relative -> workspace, absolute allowed)');
need(/assertAgentReadAccess\(abs\)/.test(body) && /const assertAgentReadAccess = \(p: string\): string \| null => isPathProtected\(p, 'read'\);/.test(main), "ocr_read must gate via assertAgentReadAccess(abs) (isPathProtected read-trust) so reads bypass workspace confinement but protected dirs stay blocked");
                                                                                
                                                                               
need(!/return `error: path escapes the workspace/.test(body), 'ocr_read must NOT return "path escapes the workspace" for an out-of-workspace image');
need(!/baseWithSep/.test(body), 'ocr_read must not use the old workspace-prefix confinement (baseWithSep)');

if (fails.length) {
  console.error('check-ocr-read-path: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-ocr-read-path: OK');
