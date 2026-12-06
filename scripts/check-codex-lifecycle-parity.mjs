                                                                              
                                                                            
                                                      
                                                                        
                                                                    
                                                                              
                                                                            
                                                                               
                                                                               
                                                                           
                                                                             
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-lifecycle-parity: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const sessions = read('src/stores/sessions.ts');

const needMain = (re, m) => { if (!re.test(main)) fail(m); };
const needPreload = (re, m) => { if (!re.test(preload)) fail(m); };
const needSessions = (re, m) => { if (!re.test(sessions)) fail(m); };

                                                                       
needMain(/async archiveThread\(threadId: string\)/,
  'bridge must keep archiveThread (the pattern unarchive mirrors)');
needMain(/async unarchiveThread\(threadId: string\)/,
  'bridge must expose unarchiveThread(threadId) for lifecycle symmetry');
needMain(/this\.request\('thread\/unarchive', \{ threadId: id \}/,
  'unarchiveThread must call the native thread/unarchive JSON-RPC method');

                                                                                
                                                                                
needMain(/if \(this\.unarchiveUnsupported\) return \{ supported: false, ok: false \}/,
  'unarchiveThread must short-circuit once thread/unarchive is known-unsupported');
needMain(/unarchiveThread\(threadId: string\)[\s\S]{0,900}this\.unarchiveUnsupported = true/,
  'unarchiveThread must flip the unsupported flag on a method-not-found rejection');
                                                                               
                                                                                   
needMain(/this\.steerMethodUnsupported = false;\s*\n\s*this\.unarchiveUnsupported = false;/,
  'shutdown must reset the unarchive capability flag with the steer flag');

                                                                               
                                            
needMain(/thread\/resume[\s\S]{0,3000}await this\.unarchiveThread\(threadId\)/,
  'ensureThread resume failure must attempt native unarchive before giving up on the thread');
needMain(/await this\.unarchiveThread\(threadId\)[\s\S]{0,700}return await resumeLease\(\)/,
  'a successful unarchive must retry the resume once');
needMain(/thread\/resume after unarchive failed; starting replacement thread/,
  'a failed post-unarchive resume must fall back to the replacement-thread rollover');
needMain(/thread\/resume failed; starting replacement thread/,
  'the original resume-failure rollover fallback must survive');

                                                                           
needMain(/ipcMain\.handle\('openai:unarchiveThread'/,
  'main must expose the openai:unarchiveThread IPC handler');
needPreload(/unarchiveThread: \(threadId: string\) => ipcRenderer\.invoke\('openai:unarchiveThread', threadId\)/,
  'preload must expose openai.unarchiveThread');
needSessions(/archiveSession\(id, archived\)[\s\S]{0,1600}window\.api\.openai\.unarchiveThread\(codexThreadId\)/,
  'archiveSession restore path (archived=false) must un-archive the Codex thread');
needSessions(/window\.api\.openai\.archiveThread\(codexThreadId\)/,
  'archiveSession archive path must keep archiving the Codex thread');

console.log('check-codex-lifecycle-parity: OK');
