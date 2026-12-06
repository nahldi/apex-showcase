                                                                                       
                                                                                        
                                                                                       
                                                                                      
                                                                                         
                
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                                      
const activeListener = app.split('\n').some((ln) => /sendBtn\.addEventListener\('click', onSendBtn\)/.test(ln) && !/^\s*\/\//.test(ln));
need(!activeListener, 'sendBtn must NOT have a standalone click->onSendBtn listener (attachLongPress is the sole tap owner)');
                                                                        
need(/attachLongPress\(sendBtn,[\s\S]{0,300}onSendBtn\)/.test(app), 'attachLongPress must own the send-button tap (onSendBtn) + long-press steer');
                                                          
need(/function onSendBtn\(\)[\s\S]{0,600}_now - \(state\._sendBtnAt \|\| 0\) < 350\) return;/.test(app), 'onSendBtn must swallow a second call within 350ms (double-fire guard)');
need(/state\._sendBtnAt = _now;/.test(app), 'onSendBtn must record the tap time for the re-entry guard');

if (fails.length) {
  console.error('check-mobile-double-send: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-mobile-double-send: OK');
