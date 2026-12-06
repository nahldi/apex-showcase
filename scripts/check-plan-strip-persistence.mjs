                                                                            
                    
  
                                                                                
                                                                            
                                                                               
                                                                         
                                                                                
                                                                        
                          
  
                          
                                                                                  
                                                                         
                                                                           
                                                                                
                                                                               
                                           
                                                        
                                                                                 
                                                               
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

let checks = 0;
const ok = () => { checks++; };
const fail = (msg) => { console.error(`check-plan-strip-persistence: FAIL — ${msg}`); process.exit(1); };

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const pkg = JSON.parse(read('package.json'));

function objectBlock(src, key) {
  const m = src.match(new RegExp(`\\b${key}:\\s*\\{`));
  if (!m) return '';
  let i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i + 1, j); }
  }
  return '';
}

                                                                                
function handlerBody(src, channel) {
  const m = src.match(new RegExp(`ipcMain\\.handle\\(\\s*['"]${channel}['"]`));
  if (!m) return '';
  let i = src.indexOf('{', m.index);
  if (i < 0) return '';
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i + 1, j); }
  }
  return '';
}

                                          
const getBody = handlerBody(main, 'agent:getTodos');
const clearBody = handlerBody(main, 'agent:clearTodos');
if (!getBody) fail("main.ts must register ipcMain.handle('agent:getTodos', ...)");
ok();
if (!clearBody) fail("main.ts must register ipcMain.handle('agent:clearTodos', ...)");
ok();

                                                               
if (!/lastTodos\.get\(/.test(getBody)) fail('agent:getTodos must read from lastTodos');
ok();
if (!/lastTodos\.delete\(/.test(clearBody)) fail('agent:clearTodos must delete from lastTodos');
ok();

                                                                               
                                                                   
if (/todoKeyFor\(/.test(getBody)) {
  fail('agent:getTodos must use the bare session id (not todoKeyFor) so a sub-agent plan never leaks into the operator strip');
}
ok();

                                                                             
{
  const block = objectBlock(preload, 'agent');
  if (!block) fail('preload.ts: agent bridge surface block not found');
  ok();
  if (!/getTodos:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]agent:getTodos['"]/.test(block)) {
    fail("preload agent.getTodos must invoke 'agent:getTodos'");
  }
  ok();
  if (!/clearTodos:\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]agent:clearTodos['"]/.test(block)) {
    fail("preload agent.clearTodos must invoke 'agent:clearTodos'");
  }
  ok();
}

                                                  
{
  const block = objectBlock(types, 'agent');
  if (!block) fail('src/types.ts: agent surface block not found');
  ok();
  if (!/getTodos\s*:/.test(block)) fail('src/types.ts: agent.getTodos must be declared');
  ok();
  if (!/clearTodos\s*:/.test(block)) fail('src/types.ts: agent.clearTodos must be declared');
  ok();
}

                                                             
if (!/window\.api\.agent\s*\.?\s*\n?\s*\.getTodos\(/.test(chat) && !/window\.api\.agent\.getTodos\(/.test(chat.replace(/\s+/g, ' '))) {
  fail('ChatPane must re-hydrate the plan strip via window.api.agent.getTodos(...)');
}
ok();
if (!/window\.api\.agent\.clearTodos\(/.test(chat.replace(/\s+/g, ' '))) {
  fail('ChatPane must clear the main-process plan at turn-start via window.api.agent.clearTodos(...)');
}
ok();
                                                                            
                                                                             
if (!/\[targetId\]/.test(chat)) {
  fail('ChatPane plan re-hydration must depend on targetId (per-session)');
}
ok();

                                      
if (pkg.scripts?.['check:plan-strip-persistence'] !== 'node scripts/check-plan-strip-persistence.mjs') {
  fail('package.json must register check:plan-strip-persistence');
}
ok();

console.log(`check-plan-strip-persistence: OK (${checks} checks; plan strip survives session switch via main-process lastTodos re-hydration)`);
