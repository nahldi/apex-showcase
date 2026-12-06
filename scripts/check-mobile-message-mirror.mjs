                                                                              
                                                                             
                                                                                  
                                                    
                                                                               
                                                       





import fs from 'node:fs';

const fail = (m) => { console.error(`check-mobile-message-mirror: FAIL — ${m}`); process.exit(1); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (src, re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const main = read('electron/main.ts');
const portal = read('electron/mobilePortal.ts');
const app = read('mobile-portal/web/app.js');
const chat = read('src/components/ChatPane.tsx');
const types = read('src/types.ts');
const preload = read('electron/preload.ts');

                                                                   
need(chat, /userMessageId:\s*userId,/, 'ChatPane claude.chat payload must carry userMessageId: userId');

                                                               
need(types, /userMessageId\?:\s*string;/, 'types.ts claude.chat payload must declare userMessageId?');
need(main, /userMessageId\?:\s*string;/, 'main.ts ChatPayload must declare userMessageId?');

                                                                                     
                                                            
                                                                                
                                                                          
                                                                                    
                                                                
need(main, /const internalTurn = turnPayload\.internalResume \|\| turnPayload\.compaction;/,
  'the mirror gate must derive internalTurn from internalResume (and compaction)');
need(main, /if \(turnPayload\.userMessageId && !internalTurn\) \{[\s\S]{0,400}mobilePortal\?\.forwardUserMessage\(/,
  'beginLiveSessionRequest must mirror the user message (gated on userMessageId && !internalTurn)');
need(main, /forwardUserMessage\(turnPayload\.sessionId, \{[\s\S]{0,260}id: turnPayload\.userMessageId/,
  'forwardUserMessage call must pass the canonical user message id');

                                                                                                          
need(portal, /forwardUserMessage\(/, 'mobilePortal must define forwardUserMessage');
need(portal, /forwardUserMessage\([\s\S]{0,400}!this\.watched\.has\(sessionId\)\) return;/,
  'forwardUserMessage must no-op unless a phone has the session open (watched gate)');
need(portal, /t: 'message\.user', sessionId, id: msg\.id, text,/,
  "forwardUserMessage must send a {t:'message.user', id, text} frame");
no(portal, /forwardUserMessage\([\s\S]{0,500}\bdata:\s*[a-z]/i,
  'forwardUserMessage must stay lightweight (no base64 image bytes in the live mirror frame)');

                                                                                        
                                                                                      
need(app, /relay\.on\('message\.user', \(f\) => \{/, 'phone must handle the message.user frame');
need(app, /m\.role === 'user' && m\.id === f\.id\)\) return;/,
  'message.user must dedup: skip if a message with the canonical id already exists');
need(app, /!m\._local \|\| m\._mirrored \|\| m\.id === f\.id\) continue;/,
  'message.user adopt loop must skip non-local, already-claimed (_mirrored), or same-id messages');
need(app, /adopt\.id = f\.id; adopt\._mirrored = true;/,
  'message.user must ADOPT the canonical id onto the optimistic copy and CLAIM it (_mirrored) for 1:1 binding');
need(app, /appendChronologicalUserTurn\(normMsg\(\{\s*id: f\.id,\s*role: 'user'/,
  'message.user must append a fresh canonical user turn chronologically when there is no optimistic copy to adopt');

                                                                                         
                                                                                          
need(app, /const fullerHead = \(snap, loc\) => \{[\s\S]{0,900}if \(typeof snap !== 'string' \|\| !snap\) return loc;/,
  'fullerHead must restore the local content when the snapshot row content is empty');
need(app, /const fullerTail = \(snap, loc\) => \{[\s\S]{0,200}if \(typeof snap !== 'string' \|\| !snap\) return loc;/,
  'fullerTail must restore the local thinking when the snapshot row thinking is empty');

                                                                             
                                                                    

need(main, /ipcMain\.handle\('mobile-portal:forward-user-message'/,
  'main must expose the mobile-portal:forward-user-message fast-path IPC');
need(main, /mobile-portal:forward-user-message'[\s\S]{0,260}mobilePortal\?\.forwardUserMessage\(/,
  'the fast-path IPC must call mobilePortal.forwardUserMessage');
need(preload, /forwardUserMessage:[\s\S]{0,320}'mobile-portal:forward-user-message'/,
  'preload must expose mobilePortal.forwardUserMessage');
function instantMirrorProblems(source) {
  const sendStart = source.indexOf('async function sendCore(');
  const sendEnd = source.indexOf('async function buildAugmentedSystem(', sendStart);
  if (sendStart < 0 || sendEnd < 0) return ['sendCore bounded section missing'];
  const sendCore = source.slice(sendStart, sendEnd);
  const addAnchor = 'addMessage(s.id, stampQueueReceipt(userMsg));';
  const mirrorAnchor = 'window.api.mobilePortal?.forwardUserMessage?.(s.id, {';
  const heavyAnchor = 'const augmentedSystem = await buildAugmentedSystem(';
  const addAt = sendCore.indexOf(addAnchor);
  const mirrorAt = sendCore.indexOf(mirrorAnchor);
  const heavyAt = sendCore.indexOf(heavyAnchor);
  const problems = [];
  if (addAt < 0) problems.push('canonical user-message creation missing');
  if (mirrorAt < 0) problems.push('instant phone mirror missing');
  if (heavyAt < 0) problems.push('heavy turn-build boundary missing');
  if (addAt >= 0 && mirrorAt >= 0 && addAt >= mirrorAt) problems.push('phone mirror can run before the user message exists');
  if (mirrorAt >= 0 && heavyAt >= 0 && mirrorAt >= heavyAt) problems.push('phone mirror can run after heavy turn construction');
  return problems;
}
const instantMirrorIssues = instantMirrorProblems(chat);
if (instantMirrorIssues.length) fail(instantMirrorIssues.join('; '));

const addAnchor = 'addMessage(s.id, stampQueueReceipt(userMsg));';
const missingMessageMutant = chat.replace(addAnchor, 'addMessage(s.id, userMsg);');
if (missingMessageMutant === chat || instantMirrorProblems(missingMessageMutant).length === 0) {
  fail('negative self-test: canonical message-creation mutant escaped');
}
const mirrorAnchor = 'window.api.mobilePortal?.forwardUserMessage?.(s.id, {';
const heavyAnchor = 'const augmentedSystem = await buildAugmentedSystem(fresh, text);';
const mutantSendStart = chat.indexOf('async function sendCore(');
const mutantMirrorAt = chat.indexOf(mirrorAnchor, mutantSendStart);
const mirrorTryStart = chat.lastIndexOf('      try {', mutantMirrorAt);
const mirrorEndAnchor = '      } catch { /* portal not enabled / not signed in: no-op */ }';
const mirrorTryEndAt = chat.indexOf(mirrorEndAnchor, mutantMirrorAt);
let mirrorAfterHeavyMutant = chat;
if (mirrorTryStart >= 0 && mirrorTryEndAt >= 0) {
  const mirrorBlockEnd = mirrorTryEndAt + mirrorEndAnchor.length;
  const mirrorBlock = chat.slice(mirrorTryStart, mirrorBlockEnd);
  mirrorAfterHeavyMutant = chat.slice(0, mirrorTryStart) + chat.slice(mirrorBlockEnd);
  const mutantHeavyAt = mirrorAfterHeavyMutant.indexOf(heavyAnchor, mutantSendStart);
  const heavyLineEnd = mirrorAfterHeavyMutant.indexOf('\n', mutantHeavyAt) + 1;
  mirrorAfterHeavyMutant =
    mirrorAfterHeavyMutant.slice(0, heavyLineEnd)
    + mirrorBlock
    + '\n'
    + mirrorAfterHeavyMutant.slice(heavyLineEnd);
}
if (mirrorAfterHeavyMutant === chat || instantMirrorProblems(mirrorAfterHeavyMutant).length === 0) {
  fail('negative self-test: phone mirror-after-heavy-build mutant escaped');
}

console.log('check-mobile-message-mirror: PASS');
