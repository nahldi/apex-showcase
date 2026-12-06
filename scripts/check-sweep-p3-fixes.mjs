                                                                                          
                                                                                        
                                                                                     
                                                                                         
                                                                                       
                            
                                                                               
                                                                                    
                                 
                                                                                    
                                                                                      
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const app = rd('src/App.tsx');
const sw = rd('src/components/SessionWindow.tsx');
const sessions = rd('src/stores/sessions.ts');
const main = rd('electron/main.ts');
const ed = rd('src/components/CodeEditorPane.tsx');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                             
need(/const localStreaming = !!\(s\.streamingSessions && s\.streamingSessions\[cur\.id\]\)/.test(app), 'App.tsx peer-merge must read the local streaming flag');
need(/mergePeerSessionState\(cur, inc, localStreaming\)/.test(app)
  && /const protectLocalStreaming = localStreaming && !incomingTranscriptClockNewer/.test(sessions)
  && /mergePeerQueueMetadata\(merged, metadataBase === local \? incoming : local\)/.test(sessions), 'App.tsx peer-merge must merge queue metadata in both transcript directions and preserve locally-owned streaming content');
need(/const localStreaming\s*=\s*!!state\.streamingSessions\?\.\[current\.id\]/.test(sw)
  && /mergePeerSessionState\(\s*current,\s*incoming,\s*localStreaming\s*\)/.test(sw), 'SessionWindow.tsx must preserve a locally streaming transcript while still merging peer queue metadata');

                                     
need(/contents\.on\('destroyed', \(\) => \{[\s\S]*?tabUAOverrideByWc\.delete\(contents\.id\);[\s\S]*?phoneViewLayoutStates\.delete\(contents\.id\);/.test(main), 'the webContents destroyed handler must prune tabUAOverrideByWc + phoneViewLayoutStates');

                                                     
need(/if \(t\.dirty\) return t;\n\s*return \{ \.\.\.t, content: fullAfter, dirty: false, lastEdited: info\.ts \};/.test(ed), 'onFileEdit must preserve a dirty tab (keep the operator\'s unsaved edits) instead of clobbering it');
need(/openTabsRef\.current\.some\(\(t\) => t\.path === info\.path && t\.dirty\)/.test(ed), 'onFileEdit must not force-switch to a tab whose unsaved buffer it kept');
need(/openTabsRef\.current = tabs;/.test(ed), 'openTabsRef must be kept fresh for the (register-once) onFileEdit handler');

if (fails.length) {
  console.error('check-sweep-p3-fixes: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-sweep-p3-fixes: OK');
