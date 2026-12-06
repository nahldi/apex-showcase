                                                                          
                                                                                
                                                                                     
                                                                                   
                                                                                  
                                                                                   
                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:memory-context-engineering FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');

                                                                                  
if (!/name:\s*'memory_core'/.test(main)) fail('main.ts missing the memory_core tool definition');
const def = (main.match(/name:\s*'memory_core',[\s\S]*?input_schema:[\s\S]*?\n {4}\},/) || [''])[0];
for (const a of ['read', 'append', 'replace', 'evict', 'search']) {
  if (!new RegExp(`'${a}'`).test(def)) fail(`memory_core schema must offer the '${a}' action`);
}
if (!/if \(name === 'memory_core'\)/.test(main)) fail('main.ts missing the memory_core dispatcher');
const memoryCoreStart = main.indexOf("if (name === 'memory_core')");
const projectScopeStart = main.indexOf('const ws = readSessionWorkspaceDir(sessionId)', memoryCoreStart);
const memoryCoreEnd = main.indexOf("if (name === 'memory_put')", projectScopeStart);
                                                                            
                                                                           
const disp = memoryCoreStart >= 0 && projectScopeStart > memoryCoreStart && memoryCoreEnd > projectScopeStart
  ? main.slice(projectScopeStart, memoryCoreEnd)
  : '';
if (!/readCoreMemory\(ws\)/.test(disp)) fail('memory_core read must call readCoreMemory');
if (!/appendProjectMemoryLine\(ws,/.test(disp)) fail('memory_core append must use the shared appendProjectMemoryLine writer');
if (!/editCoreMemory\(\s*ws,\s*action/.test(disp)) fail('memory_core replace/evict must call editCoreMemory');
if (!/looksSecret\(text\)/.test(disp)) fail('memory_core append must reject secret-looking text');
if (!/isTransientClaim\(text\)/.test(disp)) fail('memory_core append must reject transient claims');
const appender = (main.match(/function appendProjectMemoryLine\([\s\S]*?\n\}/) || [''])[0];
if (!/appended\.length > CORE_MEMORY_CAP_CHARS/.test(appender)
  || !/appended\.length > TOPIC_MEMORY_CAP_CHARS/.test(appender)) {
  fail('memory_core append must enforce the owning core/topic file cap');
}

                                             
if (!/const CORE_MEMORY_CAP_CHARS = \d+/.test(main)) fail('CORE_MEMORY_CAP_CHARS cap must exist');
if (!/function readCoreMemory\(ws: string\)/.test(main)) fail('readCoreMemory helper must exist');
if (!/function editCoreMemory\(/.test(main)) fail('editCoreMemory helper must exist');
const edit = (main.match(/function editCoreMemory\([\s\S]*?\n\}\n/) || [''])[0];
if (!/writeCoreMemoryDurableSync\(file, next\)/.test(edit)) fail('editCoreMemory must use the strict durable core-memory writer');
const durable = (main.match(/function writeCoreMemoryDurableSync\([\s\S]*?\n\}\n/) || [''])[0];
const pathScopeSrc = fs.readFileSync(path.join(root, 'electron/pathScope.ts'), 'utf8');
const boundWriter = (pathScopeSrc.match(/function writeBoundFile\([\s\S]*?\n\}\n/) || [''])[0];
if (!/secureWriteWorkspaceApexFile\(storage, storage\.memoryPath, payload\)/.test(durable) || !/fs\.fsyncSync\(fd\)/.test(boundWriter)) {
  fail('strict core-memory writer must fsync durably through the shared secure .apex writer');
}
if (!/matches \$\{hits\.length\} entries/.test(edit)) fail('editCoreMemory must refuse an ambiguous (multi-match) selector');

                                                                                  
if (!/function clearStaleToolResults\(/.test(main)) fail('clearStaleToolResults helper must exist');
const clr = (main.match(/function clearStaleToolResults\([\s\S]*?\n\}\n/) || [''])[0];
if (!/keepRecent/.test(clr)) fail('clearStaleToolResults must keep the most-recent results (keepRecent)');
if (!/looksError/.test(clr)) fail('clearStaleToolResults must NEVER clear errors (looksError skip)');
if (!/hasMedia\(blk\.content\)/.test(clr)) fail('clearStaleToolResults must skip media (handled by pruneOldScreenshots)');
if (!/chars >= minChars/.test(clr)) fail('clearStaleToolResults must only clear LARGE results (minChars)');
if (!/tool result cleared to save context/.test(clr)) fail('clearStaleToolResults must replace the body with a marker that keeps the call record');
if (!/const out = msgs\.slice\(\)/.test(clr)) fail('clearStaleToolResults must be NON-MUTATING (operate on a slice)');
if (!/refs\.length <= keepRecent\) return msgs/.test(clr)) fail('clearStaleToolResults must no-op when there is nothing old to clear');
                                                                               
                                                                                  
                                                                                    
const prune = (main.match(/function pruneOldScreenshots\(msgs: any\[\], keep: number\): any\[\] \{[\s\S]*?\n\}/) || [''])[0];
if (!/if \(msgs\[mi\]\?\.role === 'user'\) \{ lastUserIdx = mi; break; \}/.test(prune)
  || !/const prunable = refs\.filter\(\(r\) => r\.mi !== lastUserIdx\)/.test(prune)) {
  fail('media retention must protect every attachment in the current user turn');
}
                                                                               
                                                                               
                                                                            
                                                                       
if (!/const trimmedForWire = clearStaleToolResults\(pruneOldScreenshots\(bodyMessages, 2\)\)/.test(main)
  || !/body\.messages = normalizeAnthropicReplayMessages\(\s*repairToolFlow\(trimmedForWire\)/.test(main)) {
  fail('clearStaleToolResults must feed repairToolFlow after the keep-2 media prune, then Anthropic replay normalization');
}
const retained = (main.match(/function pruneRetainedMessages\(messages: any\[\]\): any\[\] \{[\s\S]*?\n\}/) || [''])[0];
if (!/approxMessagesBytes\(out\) > 32 \* 1024 \* 1024/.test(retained)
  || !/pruneOldScreenshots\(out, 1\)[\s\S]*?keepRecent: 2, minChars: 1000/.test(retained)) {
  fail('retained context must keep the current 32MB aggressive backstop');
}

                                           
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(fs.readFileSync(path.join(root, 'scripts/check-memory-context-engineering.mjs'), 'utf8'))) fail('this guard contains an em/en dash');
console.log('check:memory-context-engineering OK');
