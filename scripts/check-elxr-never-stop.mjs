                                                                                     
                                                                                    
                                                                                    
                                                                                      
                                                                                      
                                                                                      
                                                         
import fs from 'node:fs';
const fail = (m) => { console.error('check-elxr-never-stop: FAIL - ' + m); process.exit(1); };
const main = fs.readFileSync('electron/main.ts', 'utf8');
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(main) : main.includes(re))) fail(m); };

need(/const elxrWorkMandate = new Set<string>\(\)/, 'elxrWorkMandate Set must exist');
need(/const ELXR_MAX_IDLE_CONTINUES =/, 'ELXR_MAX_IDLE_CONTINUES backoff cap must exist');
                                                                       
need(/if \(saysStop\) \{ elxrWorkMandate\.delete\(turnPayload\.sessionId\)/, 'a stop/pause word must DISARM the mandate');
need(/else \{ elxrWorkMandate\.add\(turnPayload\.sessionId\)/, 'a non-stop operator message must ARM the mandate');
need(/toolScopeForSession\(turnPayload\.sessionId,[\s\S]{0,140}\) === 'elxr'/, 'mandate is scoped to ELXR sessions only');
                                                                                
need(/if \(!hasFreshDurableResults\(sid\) && !elxrWorkMandate\.has\(sid\)\) return;/, 'auto-resume must proceed when the mandate is armed even with no worker results');
need(/KEEP WORKING\. The operator told you to work and has NOT told you to stop/, 'the keep-working continuation prompt must be injected');
need(/Never say "at a clean stopping point"/, 'the keep-working prompt must explicitly forbid "clean stopping point"');
need(/await new Promise\(\(r\) => setTimeout\(r, Math\.min\(60_000, 4_000 \* n\)\)\)/, 'idle continuations must back off (cap 60s)');
need(/if \(n > ELXR_MAX_IDLE_CONTINUES\) \{ elxrIdleContinues\.delete\(sid\); break; \}/, 'must rest after the idle-continue cap (mandate persists)');
                                                   
                                                                        
                                                                                    
                                                                              
need(/if \(turnPayload\.sessionId && !\(turnPayload\.internalResume \|\| turnPayload\.compaction\) && elxrWorkMandate\.has\(turnPayload\.sessionId\)\)/, 'a turn ending while the mandate is armed must schedule a keep-working continuation');
                         
                                                                                 
                                                                               
need(/function operatorHaltSession\(sid: string\): void \{[\s\S]{0,200}elxrWorkMandate\.delete\(sid\); elxrIdleContinues\.delete\(sid\);/, 'operatorHaltSession must disarm the never-stop mandate');
need(/ipcMain\.handle\('claude:cancel',[\s\S]{0,500}resolveRequestSessionId\(requestId, sessionLiveRequest, autoResumeRequestOwners\)[\s\S]{0,120}if \(sid\) operatorHaltSession\(sid\)/, 'claude:cancel (Stop) must halt the resolved session (operatorHaltSession disarms the mandate)');
                                                                                 
                                                                                
need(/stopSession:[\s\S]{0,800}operatorHaltSession\(sid\);/, 'mobile stopSession must halt the session via operatorHaltSession');
need(/function resolveRequestSessionId\([\s\S]{0,700}recentOwners\.get\(requestId\)[\s\S]{0,120}recent\.sessionId/, 'claude:cancel must resolve headless resume request ownership from the bounded owner map');
console.log('check-elxr-never-stop: PASS');
