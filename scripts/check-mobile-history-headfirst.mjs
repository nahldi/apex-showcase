                                                                                       
                                                                                           
                                                                                 
                                                                                        
                                                                 
                                                                                           
                                                                                          
                                                                                 
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = fs.readFileSync(path.join(root, 'electron', 'mobilePortal.ts'), 'utf8').replace(/\r\n/g, '\n');
const phone = fs.readFileSync(path.join(root, 'mobile-portal', 'web', 'app.js'), 'utf8').replace(/\r\n/g, '\n');

let failed = 0;
const need = (cond, msg) => { if (!cond) { console.error(`FAIL: ${msg}`); failed++; } };

                                                                                                         
const chunkBranch = desktop.match(/if \(chunks && chunks\.length > 1\) \{[\s\S]*?\n {8}\} else \{/);
need(!!chunkBranch, 'desktop: chunked history branch present');
if (chunkBranch) {
  const b = chunkBranch[0];
  const replyIdx = b.indexOf("this.reply(f, 'session.history'");
  const loopIdx = b.indexOf("t: 'history.chunk'");
  need(replyIdx !== -1, 'desktop: chunked branch sends a session.history reply');
  need(loopIdx !== -1, 'desktop: chunked branch sends history.chunk frames');
  need(replyIdx !== -1 && loopIdx !== -1 && replyIdx < loopIdx,
    'desktop: session.history HEAD reply must be sent BEFORE the history.chunk loop (HEAD-first)');
}

                                                                                          
need(/_pendingWhole:\s*null/.test(phone), 'phone: state carries _pendingWhole');
                                                                                               
need(/function applySessionHistory\(f\)\s*\{/.test(phone), 'phone: session.history apply is a named function applySessionHistory');
need(/relay\.on\('session\.history',\s*applySessionHistory\)/.test(phone), 'phone: session.history bound to applySessionHistory');
                                                                                                
need(/state\._pendingWhole\s*=\s*\{\s*histId:\s*f\.histId,\s*want,\s*frame:\s*f,\s*superseded:\s*false\s*\}/.test(phone),
  'phone: session.history stashes _pendingWhole when its chunks are not yet complete');
                                                                                       
const chunkHandler = phone.match(/relay\.on\('history\.chunk'[\s\S]*?\n\}\);/);
need(!!chunkHandler, 'phone: history.chunk handler present');
if (chunkHandler) {
  const h = chunkHandler[0];
  need(/state\._pendingWhole/.test(h), 'phone: history.chunk consults _pendingWhole');
  need(/const completedFrame = historyFrameAfterLiveReplay\(pending, whole\);[\s\S]{0,80}?if \(completedFrame\) applySessionHistory\(completedFrame\)/.test(h),
    'phone: history.chunk re-applies only a non-superseded whole conversation on completion');
  need(/function historyFrameAfterLiveReplay\(pending, messages\)[\s\S]{0,260}?histId:\s*undefined,[\s\S]{0,80}?histChunks:\s*undefined/.test(phone),
    'phone: the replay-fenced re-apply adopts the inline whole set without stale chunk references');
}
                                                                         
need(/state\._pendingWhole\s*=\s*null;/.test(phone.match(/state\._histChunks\s*=\s*\{\};[\s\S]{0,80}/)?.[0] || ''),
  'phone: _pendingWhole cleared on session open/switch (alongside _histChunks reset)');

if (failed) { console.error(`\ncheck-mobile-history-headfirst: ${failed} check(s) failed.`); process.exit(1); }
console.log('check-mobile-history-headfirst: PASS (desktop HEAD-first + phone pending-whole re-apply)');
