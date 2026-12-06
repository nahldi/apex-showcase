                                                                         
                                                                          
                                                                       
                                                                           
                                                                            
                                                                       
                                               
                                   
                                                                           
                                                                              
                                                                               
                                                                             
                                                                           
                                                                           
                                                         
                                                                               
                                                                              
                                                                           
                                                                         
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-rollback-parity: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const chat = read('src/components/ChatPane.tsx');
const sessions = read('src/stores/sessions.ts');

const needMain = (re, m) => { if (!re.test(main)) fail(m); };
const needChat = (re, m) => { if (!re.test(chat)) fail(m); };
const needSessions = (re, m) => { if (!re.test(sessions)) fail(m); };

                                                         
needMain(/async rollbackThread\(threadId: string, numTurns: number, expectTailTurnId\?: string\)/,
  'bridge must expose rollbackThread(threadId, numTurns, expectTailTurnId?)');
needMain(/this\.request\('thread\/rollback', \{ threadId: id, numTurns: n \}/,
  'rollbackThread must call the native thread/rollback method with { threadId, numTurns }');
needMain(/if \(this\.rollbackUnsupported\) return \{ supported: false, ok: false \}/,
  'rollbackThread must short-circuit once thread/rollback is known-unsupported');
needMain(/async rollbackThread\(threadId: string[\s\S]{0,2600}this\.rollbackUnsupported = true/,
  'rollbackThread must flip the unsupported flag on a method-not-found rejection');
needMain(/this\.unarchiveUnsupported = false;\s*\n\s*this\.rollbackUnsupported = false;/,
  'shutdown must reset the rollback capability flag with the other gates');

                                                                        
                                                              
needMain(/this\.request\('thread\/read', \{ threadId: id, includeTurns: true \}[\s\S]{0,1400}rollback tail unverified/,
  'rollbackThread must verify the thread tail via thread/read before rolling back');

                                                                          
needMain(/const rewindTurns = Math\.floor\(Number\(payload\.historyRewoundTurns \|\| 0\)\)/,
  'ensureThread must read the renderer rewind marker');
needMain(/rewindTurns === 1 && payload\.historyRewoundHadReply === true && !tailMutatedExternalState && expectTail[\s\S]{0,300}await this\.rollbackThread\(threadId, 1, expectTail\)/,
  'ensureThread must attempt the verified native rollback ONLY for a single-turn rewind whose tail made no external mutations');
                                                                         
                                                                         
                                                               
needMain(/const tailMutatedExternalState = payload\.historyRewoundHadToolActions === true/,
  'ensureThread must read the renderer tool-actions flag and treat it as an external-mutation marker');
needMain(/replaceForRewind = !rolledBack/,
  'a rewind without a successful native rollback must force a thread rollover');
needMain(/if \(threadId && !replaceForProviderSwitch && !replaceForRewind\) \{/,
  'thread/resume must be gated on the rewind outcome (never resume a thread ahead of the UI)');
needMain(/\(replaceForProviderSwitch \|\| replaceForRewind\) && !payload\.parentCodexThreadId/,
  'a rewind rollover must link the replacement thread via parentCodexThreadId');

                                                                           
needChat(/const rewindTurns = 1 \+ removedTail\.filter\(\(m\) => m\.role === 'user'\)\.length/,
  'commitEditAndResend must count the user turns the edit re-runs');
                                                                            
                                                                                   
needChat(/removeMessagesAfter\(sess\.id, (?:messageId|editingMsgId)\);[\s\S]{0,700}rewindTurns, rewindHadReply/,
  'commitEditAndResend must keep truncate-and-resend and pass the rewind marker');
needChat(/removeMessagesAfter\(sess\.id, lastUserId\);[\s\S]{0,700}rewindTurns: 1, rewindHadReply/,
  'regenerateLast must keep truncate-and-resend and pass a single-turn rewind marker');
needChat(/historyRewoundTurns: opts\?\.rewindTurns \|\| undefined/,
  'the chat payload must carry the rewind marker only for rewound sends');
needChat(/!m\.error && !m\.streaming/,
  'rewindHadReply must require a completed (non-error, non-streaming) local reply');
                                                                            
                                                                         
                                                                                
                                                                       
                                   
needChat(/const rewindHadToolActions = removedTail\.some\(\(m\) =>\s*m\.role === 'assistant' && !!\(m\.toolCalls && m\.toolCalls\.length\)\)/,
  'edit/regenerate must flag completed tool actions in the removed tail');
needChat(/replayUserText: editedText, replayAttachments: editedAttachments/,
  'commitEditAndResend must carry the edited text + attachments as the replay input');
needChat(/replayUserText: retained\.content \|\| '', replayAttachments: retained\.attachments \|\| \[\]/,
  'regenerateLast must carry the retained user text + attachments as the replay input');
needChat(/latestUserText: text \|\| replayText/,
  'the chat payload must fall back to the replay text so a Codex replay turn is never empty');
needChat(/latestAttachments: turnAttachments\.length \? turnAttachments : replayAttachments/,
  'the chat payload must fall back to the replay attachments so a Codex replay turn is never empty');
needChat(/historyRewoundHadToolActions: opts\?\.rewindTurns \? !!opts\?\.rewindHadToolActions : undefined/,
  'the chat payload must carry the tool-actions flag only for rewound sends');

                                                                       
const removeStart = sessions.indexOf('  async removeMessagesAfter(sessionId, messageId) {');
const removeEnd = sessions.indexOf('\n  addMessage(sessionId, msg) {', removeStart);
if (removeStart < 0 || removeEnd <= removeStart) fail('cannot isolate removeMessagesAfter');
const removeBlock = sessions.slice(removeStart, removeEnd);
if (!/removeMessagesAfter: \(sessionId: string, messageId: string\) => Promise<boolean>/.test(sessions)) {
  fail('removeMessagesAfter must expose its durability result to callers');
}
if (!/\.\.\.x\.providerState[\s\S]{0,220}\.\.\.x\.providerState\.openai/.test(removeBlock)) {
  fail('removeMessagesAfter must preserve unrelated provider and OpenAI state');
}
for (const field of ['codexThreadId', 'lastTurnId', 'codexSessionId', 'codexSessionPath', 'updatedAt']) {
  if (!new RegExp(`${field}: undefined`).test(removeBlock)) {
    fail(`removeMessagesAfter must clear persisted OpenAI lineage field ${field}`);
  }
}
if (!/updatedAt: nextSessionStructuralClock\(x\)/.test(removeBlock)
  || !/lastActivityAt: nextSessionActivityClock\(x\)/.test(removeBlock)) {
  fail('lineage invalidation must advance metadata and transcript convergence clocks');
}
if (!/const durable = await forcePersistNow\(sessionId\)/.test(removeBlock)
  || !/if \(!durable\) get\(\)\.persist\(sessionId\)/.test(removeBlock)
  || !/return durable/.test(removeBlock)) {
  fail('removeMessagesAfter must force persistence, retry a failed write, and report durability');
}

const editStart = chat.indexOf('  async function commitEditAndResend(');
const regenerateStart = chat.indexOf('  async function regenerateLast()', editStart);
const mobileStart = chat.indexOf('  // Mobile in-chat controls', regenerateStart);
if (editStart < 0 || regenerateStart <= editStart || mobileStart <= regenerateStart) {
  fail('cannot isolate renderer edit/regenerate handlers');
}
const editBlock = chat.slice(editStart, regenerateStart);
const regenerateBlock = chat.slice(regenerateStart, mobileStart);
for (const [name, block, removeCall] of [
  ['commitEditAndResend', editBlock, /await removeMessagesAfter\(sess\.id, messageId\)/],
  ['regenerateLast', regenerateBlock, /await removeMessagesAfter\(sess\.id, lastUserId\)/],
]) {
  const captureAt = block.indexOf('const rewindProviderState: SessionProviderState | undefined = sess.providerState');
  const removeAt = block.search(removeCall);
  if (captureAt < 0 || removeAt < 0 || captureAt >= removeAt) {
    fail(`${name} must capture old provider state before durable truncation`);
  }
  if (!/const rewindPersisted = await removeMessagesAfter/.test(block)
    || !/if \(!rewindPersisted\) \{[\s\S]{0,420}return false;/.test(block)) {
    fail(`${name} must not replay until the lineage clear is durable`);
  }
  if (!/safeTimeout\(\(\) => sendCoreRef\.current\('', \{[\s\S]{0,80}bgSessionId: sess\.id,[\s\S]{0,260}rewindProviderState,/.test(block)) {
    fail(`${name} must pass old provider state only to its immediate marked replay`);
  }
}
needChat(/providerState: (?:chatroomOn \? undefined : )?fresh\.providerState,\s*\n\s*\.\.\.\(opts\?\.rewindTurns(?: && !chatroomOn)? \? \{ providerState: opts\.rewindProviderState \} : \{\}\)/,
  'marked rewinds must override with captured old state while ordinary sends use the persisted clear');

                                                                               
needChat(/action === 'retry'[\s\S]{0,220}await regenerateLast\(\)/,
  'mobile retry must await the shared crash-safe regenerate path');
needChat(/action === 'regenerate'[\s\S]{0,520}await regenerateLast\(\)/,
  'mobile regenerate must await the shared crash-safe regenerate path');
needChat(/action === 'edit'[\s\S]{0,720}await commitEditAndResend\(\{ messageId, text \}\)/,
  'mobile edit must await the shared crash-safe edit-resend path');

                                                                       
const claudeLoopStart = main.indexOf('async function callClaudeStream');
if (claudeLoopStart < 0) fail('cannot locate callClaudeStream');
if (main.slice(claudeLoopStart).includes('historyRewound')) {
  fail('callClaudeStream must not read the rewind marker (Claude path stays unchanged)');
}

console.log('check-codex-rollback-parity: OK');
