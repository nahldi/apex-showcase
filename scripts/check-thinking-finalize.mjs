                                                                           
  
                                                                       
                                                                          
                                                                             
                                                                             
              
                                                                               
                                                                                   
                                                                     
                                                                         
                                                                                
  
                                                              
                                                                          
                                                            
                                                                             
                                                                           
                                                          
                                                                       
                                                                           
                                                                                
                                                                               
                                                                            
                                                                             
                                                                            
                                                        

import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failed = 1;
  }
}

const main = read('electron/main.ts');
const chat = read('src/components/ChatPane.tsx');
const thinkingRow = read('src/components/chat/ThinkingRow.tsx');

                                                                                                       
const retryBlock = main.match(
  /const attempt = args\._streamRetry \?\? 0;[\s\S]{0,1200}?return callClaudeStream\(\{ \.\.\.args, _streamRetry: attempt \+ 1 \}\);/,
);
assert(retryBlock, 'main: mid-stream retry block (args._streamRetry → recursion) must exist');
assert(
  retryBlock && /emit\('reset', null\);[\s\S]{0,600}?emit\('chunk', midStreamRetryNotice\(/.test(retryBlock[0]),
  "main: mid-stream retry must emit('chunk', midStreamRetryNotice(...)) right after emit('reset') — a retry may never be a silent skip",
);
const notice = main.match(/function midStreamRetryNotice\([\s\S]{0,600}?\n\}/);
assert(notice, 'main: midStreamRetryNotice helper must exist');
assert(
  notice && /[Rr]econnected/.test(notice[0]) && /retrying/i.test(notice[0]),
  'main: midStreamRetryNotice must produce a human-visible "reconnected … retrying" marker',
);

                                                                                     
const onReset = chat.match(/window\.api\.claude\.onReset\(reqId,[\s\S]*?\n {4}\}\)\);/);
assert(onReset, 'ChatPane: onReset handler must exist');
assert(
  onReset && /rollbackToRoundBase\(\)/.test(onReset[0]),
  'ChatPane: onReset must call rollbackToRoundBase() (round-scoped rollback)',
);
assert(
  onReset && !/resetMessageStream\(/.test(onReset[0]),
  'ChatPane: onReset must NOT call resetMessageStream (whole-bubble wipe loses prior rounds + thinking + the reasoning clock)',
);

                                                                                                                           
const rollback = chat.match(/const rollbackToRoundBase = async \(\) => \{[\s\S]*?\n {4}\};/);
assert(rollback, 'ChatPane: rollbackToRoundBase must exist');
assert(
  rollback && /content: roundBase\.content/.test(rollback[0]),
  'ChatPane: rollback must restore content to the round base (prior rounds survive)',
);
assert(
  rollback && !/thinking\s*:\s*''/.test(rollback[0]) && !/thinkingStartedAt\s*:\s*undefined/.test(rollback[0]) && !/thinkingMs\s*:\s*undefined/.test(rollback[0]),
  'ChatPane: rollback must PRESERVE thinking + thinkingStartedAt/thinkingMs (a retry may never lose the reasoning block or restart the clock)',
);

                                                                                                                  
                                                                              
                                                                              
                                                                        
                                                                            
                                                                             
const baseInit = chat.match(/let roundBase\s*:[\s\S]*?=\s*\{[^}]*\};/);
assert(baseInit, 'ChatPane: roundBase declaration must exist');
assert(
  baseInit && /thinking:\s*''/.test(baseInit[0]),
  'ChatPane: roundBase init must include a thinking snapshot field',
);
const capture = chat.match(/const captureRoundBase = \(\) => \{[\s\S]*?\n {4}\};/);
assert(capture, 'ChatPane: captureRoundBase must exist');
assert(
  capture && /thinking:\s*durableBase \? String\(m\.thinking \|\| ''\)\.slice\(0, durableBase\.thinkingLength\) : ''/.test(capture[0]),
  'ChatPane: captureRoundBase must snapshot the settled thinking (rollback anchor)',
);
assert(
  rollback && /thinking:\s*roundBase\.thinking/.test(rollback[0]),
  'ChatPane: rollback must restore thinking to the ROUND base (drop the aborted round\'s partial thinking; keep settled rounds)',
);
                                                                            
                                                                               
const baseReinits = chat.match(/roundBase = \{[^}]*\}/g) || [];
assert(baseReinits.length >= 2, 'ChatPane: expected roundBase re-anchor sites (captureRoundBase + steer fresh segment)');
for (const r of baseReinits) {
  assert(/thinking\s*:/.test(r), `ChatPane: every roundBase (re)assignment must include thinking — found one without: ${r.slice(0, 80)}…`);
}

                                                                                           
                                                                              
                                                                              
                                                                             
                                                                           
                                                    
{
  const captureThinking = !!(capture && /thinking:\s*durableBase \? String\(m\.thinking \|\| ''\)\.slice\(0, durableBase\.thinkingLength\) : ''/.test(capture[0]));
  const rb = rollback ? rollback[0] : '';
  let thinkingMode = 'preserve';
  if (/thinking:\s*roundBase\.thinking/.test(rb)) thinkingMode = 'base';
  else if (/thinking:\s*''/.test(rb)) thinkingMode = 'empty';
  else if (/thinking:\s*undefined/.test(rb)) thinkingMode = 'undef';
  const startedAtCleared = /thinkingStartedAt\s*:\s*undefined/.test(rb);
  const contentFromBase = /content:\s*roundBase\.content/.test(rb);

  const msg = { content: '', thinking: '', thinkingStartedAt: 1234 };
  let base = { content: '', thinking: baseInit && /thinking:\s*''/.test(baseInit[0]) ? '' : undefined };
                                                                              
  msg.thinking = (msg.thinking ?? '') + 'R1think|';
  msg.content += 'R1prose|';
  base = { content: msg.content, thinking: captureThinking ? msg.thinking : undefined };
                                                                            
  msg.thinking = (msg.thinking ?? '') + 'R2aborted';
  msg.content += 'R2aborted';
  msg.content = contentFromBase ? base.content : msg.content;
  if (thinkingMode === 'base') msg.thinking = base.thinking;
  else if (thinkingMode === 'empty') msg.thinking = '';
  else if (thinkingMode === 'undef') msg.thinking = undefined;
  if (startedAtCleared) msg.thinkingStartedAt = undefined;
  assert(
    msg.content === 'R1prose|',
    `state-transition: after a round-2 retry the prose must be exactly round 1's (got ${JSON.stringify(msg.content)})`,
  );
  assert(
    msg.thinking === 'R1think|',
    `state-transition: after a round-2 retry the thinking must be EXACTLY round 1's settled thinking — no aborted partial, no ''/undefined corruption (got ${JSON.stringify(msg.thinking)})`,
  );
  assert(
    msg.thinkingStartedAt === 1234,
    'state-transition: a retry must not clear thinkingStartedAt (the reasoning clock stays continuous)',
  );
                                                                    
  msg.thinking = (msg.thinking ?? '') + 'R2think|';
  msg.content += 'R2prose|';
  assert(
    msg.thinking === 'R1think|R2think|',
    `state-transition: re-streamed thinking must append to the settled base with no duplication (got ${JSON.stringify(msg.thinking)})`,
  );
}

                                                                                                                                                        
const cleanup = chat.match(/function cleanup\(\) \{[\s\S]*?\n {4}\}/);
assert(cleanup, 'ChatPane: cleanup() must exist');
assert(
  cleanup && /\.streaming/.test(cleanup[0]) && /finalizeMessage\(sId, assistantId\)/.test(cleanup[0]),
  'ChatPane: cleanup() must finalize a still-streaming message (freeze thinkingMs + clear streaming) so NO teardown path can leave a running timer / blinking cursor',
);

                                                                                                   
function terminalStreamProblems(source) {
  const helperStart = source.indexOf('async function finishTerminalStream(');
  const helperEnd = source.indexOf('const failClosedStreamDurability', helperStart);
  if (helperStart < 0 || helperEnd < 0) return ['shared terminal helper bounded section missing'];
  const helper = source.slice(helperStart, helperEnd);
  const finalizeAt = helper.indexOf('finalizeMessage(sId, assistantId, patch)');
  const streamingAt = helper.indexOf('setSessionStreaming(sId, false)');
  const cleanupAt = helper.indexOf('finally { cleanup(); }');
  const problems = [];
  if (finalizeAt < 0) problems.push('terminal helper does not forward its patch to finalizeMessage');
  if (streamingAt < 0) problems.push('terminal helper does not clear session streaming');
  if (cleanupAt < 0) problems.push('terminal helper does not run cleanup');
  if (finalizeAt >= 0 && cleanupAt >= 0 && finalizeAt >= cleanupAt) problems.push('terminal helper cleans up before finalizing');
  if (streamingAt >= 0 && cleanupAt >= 0 && streamingAt >= cleanupAt) problems.push('terminal helper cleans up before clearing session streaming');
  return problems;
}
function streamingOnDoneProblems(source) {
  const doneStart = source.indexOf('offFns.push(window.api.claude.onDone(reqId');
  const doneEnd = source.indexOf('offFns.push(window.api.claude.onError(reqId', doneStart);
  if (doneStart < 0 || doneEnd < 0) return ['streaming onDone bounded section missing'];
  const done = source.slice(doneStart, doneEnd);
  const chunkAt = done.indexOf('if (chunkBuffer)');
  const thinkAt = done.indexOf('if (thinkBuffer)');
  const terminalAt = done.indexOf('finishTerminalStream();');
  const problems = [];
  if (chunkAt < 0) problems.push('onDone does not flush chunkBuffer');
  if (thinkAt < 0) problems.push('onDone does not flush thinkBuffer');
  if (terminalAt < 0) problems.push('onDone does not enter the shared terminal helper');
  if (chunkAt >= 0 && terminalAt >= 0 && chunkAt >= terminalAt) problems.push('onDone finalizes before chunkBuffer flush');
  if (thinkAt >= 0 && terminalAt >= 0 && thinkAt >= terminalAt) problems.push('onDone finalizes before thinkBuffer flush');
  if (!/finally\s*\{\s*await\s+finishTerminalStream\(\);\s*\}/.test(done)) problems.push('onDone terminal helper is not awaited inside finally');
  return problems;
}
const terminalIssues = terminalStreamProblems(chat);
assert(terminalIssues.length === 0, `ChatPane: shared terminal helper contract failed: ${terminalIssues.join('; ')}`);
const streamOnDoneIssues = streamingOnDoneProblems(chat);
assert(streamOnDoneIssues.length === 0, `ChatPane: streaming onDone contract failed: ${streamOnDoneIssues.join('; ')}`);

const mutantDoneStart = chat.indexOf('offFns.push(window.api.claude.onDone(reqId');
const mutantThinkAt = chat.indexOf('if (thinkBuffer) {', mutantDoneStart);
const droppedThinkingMutant = mutantThinkAt < 0
  ? chat
  : chat.slice(0, mutantThinkAt) + 'if (droppedThinkBuffer) {' + chat.slice(mutantThinkAt + 'if (thinkBuffer) {'.length);
assert(
  droppedThinkingMutant !== chat && streamingOnDoneProblems(droppedThinkingMutant).length > 0,
  'negative self-test: dropped trailing thinkBuffer mutant escaped',
);
const mutantFinishAt = chat.indexOf('finishTerminalStream();', mutantDoneStart);
let finishBeforeThinkingMutant = chat;
if (mutantThinkAt >= 0 && mutantFinishAt > mutantThinkAt) {
  finishBeforeThinkingMutant =
    chat.slice(0, mutantFinishAt)
    + 'finishTerminalStreamMoved();'
    + chat.slice(mutantFinishAt + 'finishTerminalStream();'.length);
  const movedThinkAt = finishBeforeThinkingMutant.indexOf('if (thinkBuffer) {', mutantDoneStart);
  finishBeforeThinkingMutant =
    finishBeforeThinkingMutant.slice(0, movedThinkAt)
    + 'finishTerminalStream();\n        '
    + finishBeforeThinkingMutant.slice(movedThinkAt);
}
assert(
  finishBeforeThinkingMutant !== chat && streamingOnDoneProblems(finishBeforeThinkingMutant).length > 0,
  'negative self-test: finalize-before-thinkBuffer mutant escaped',
);
const missingTerminalCleanupMutant = chat.replace('finally { cleanup(); }', 'finally { /* cleanup removed */ }');
assert(
  missingTerminalCleanupMutant !== chat && terminalStreamProblems(missingTerminalCleanupMutant).length > 0,
  'negative self-test: shared terminal cleanup mutant escaped',
);

                                                                                                                                                  
const onToolResult = chat.match(/window\.api\.claude\.onToolResult\(reqId,[\s\S]*?\n {4}\}\)\);/);
assert(onToolResult, 'ChatPane: onToolResult handler must exist');
assert(
  onToolResult && /captureRoundBase\(\)/.test(onToolResult[0]),
  'ChatPane: onToolResult must captureRoundBase() (settled rounds are the rollback anchor a retry may never wipe)',
);

                                                                                     
assert(
  /streaming\b/.test(thinkingRow) && /thinkingMs/.test(thinkingRow),
  'ThinkingRow: live label must be gated on streaming and the frozen label on thinkingMs',
);

                                                                                           
                                                                              
                                                                               
                                                                           
                    
assert(
  notice && notice[0].includes('⟲ Reconnected'),
  "main: midStreamRetryNotice must carry the stable '⟲ Reconnected' anchor the renderer strip pattern keys on",
);
const stripReDecl = chat.match(/const RECONNECT_NOTICE_RE = \/(.*)\/([a-z]*);/);
assert(stripReDecl, 'ChatPane: RECONNECT_NOTICE_RE must exist (reconnect notices are display-only)');
assert(
  /function stripReconnectNotices\(/.test(chat),
  'ChatPane: stripReconnectNotices helper must exist',
);
const apiBlock = chat.match(/const apiMessages = providerProjectionMessages[\s\S]*?\.filter\(\(m\) => \{[\s\S]*?\}\);/);
assert(apiBlock, 'ChatPane: apiMessages composition block must exist');
assert(
  apiBlock && /stripReconnectNotices\(/.test(apiBlock[0]),
  'ChatPane: apiMessages must strip reconnect notices from assistant content (the marker must never reach a provider)',
);
                                                                            
                                                                           
                                                                   
{
  const noticeBody = main.match(/function midStreamRetryNotice\(reason: string, attempt: number\): string \{([\s\S]*?)\n\}/);
  assert(noticeBody, 'main: midStreamRetryNotice body must be extractable');
  if (noticeBody && stripReDecl) {
    let mkNotice = null;
    try { mkNotice = new Function('reason', 'attempt', noticeBody[1]); } catch {                     }
    assert(mkNotice, 'main: midStreamRetryNotice body must be plain evaluable JS');
    if (mkNotice) {
      let re = null;
      try { re = new RegExp(stripReDecl[1], stripReDecl[2]); } catch {                     }
      assert(re, 'ChatPane: RECONNECT_NOTICE_RE must be a valid regex');
      if (re) {
        const sample = 'earlier prose.' + mkNotice('Overloaded (server) error', 2) + 'retried answer.';
        const stripped = sample.replace(re, '\n\n');
        assert(
          !stripped.includes('⟲'),
          'ChatPane: RECONNECT_NOTICE_RE must erase a real notice built by main\'s midStreamRetryNotice (incl. parens in the reason)',
        );
        assert(
          stripped.includes('earlier prose.') && stripped.includes('retried answer.'),
          'ChatPane: stripping the reconnect notice must keep the surrounding prose intact',
        );
      }
    }
  }
}

                                                                                      
                                                                               
                                                                        
                                                                           
                                                                             
                                                                
assert(
  /invokeResult = await window\.api\.claude\.chat\(\{/.test(chat),
  'ChatPane: the claude.chat invoke result must be captured (not fire-and-forget)',
);
assert(
  /catch \(\w+\) \{[^}]*?invokeResult = \{ ok: false/.test(chat),
  'ChatPane: a rejected claude.chat invoke must be converted to an ok:false result (no unhandled-rejection path may strand the stream)',
);
function invokeFailureProblems(source) {
  const failureStart = source.indexOf('if (invokeResult?.ok === false && !cleanedUp)');
  const failureEnd = source.indexOf('return true;', failureStart);
  if (failureStart < 0 || failureEnd < 0) return ['ok:false bounded section missing'];
  const failure = source.slice(failureStart, failureEnd);
  const problems = [];
  if (!failure.includes('queueDrain.notifyTurnEnded(sId)')) problems.push('ok:false does not end queue bookkeeping');
  if (!failure.includes("finishTerminalStream({ error: invokeResult.error || 'Request failed before streaming started.' })")) {
    problems.push('ok:false does not pass its error patch to the shared terminal helper');
  }
  return problems;
}
const invokeProblems = invokeFailureProblems(chat);
assert(invokeProblems.length === 0, `ChatPane: ok:false terminal contract failed: ${invokeProblems.join('; ')}`);

const droppedInvokeErrorMutant = chat.replace(
  "finishTerminalStream({ error: invokeResult.error || 'Request failed before streaming started.' });",
  'finishTerminalStream();',
);
assert(
  droppedInvokeErrorMutant !== chat && invokeFailureProblems(droppedInvokeErrorMutant).length > 0,
  'negative self-test: ok:false error-patch mutant escaped',
);

                                                                                       
                                                                         
                                                                         
                                                                 
{
  const handlerStart = main.indexOf("ipcMain.handle('claude:chat'");
  assert(handlerStart !== -1, "main: ipcMain.handle('claude:chat') must exist");
  if (handlerStart !== -1) {
    const handler = main.slice(handlerStart, handlerStart + 30000);
    const iVal = handler.indexOf('Array.isArray(payload.messages)');
    const iReg = handler.indexOf('activeStreams.set(payload.requestId');
    assert(iVal !== -1, 'main: claude:chat must validate payload.messages');
    assert(iReg !== -1, 'main: claude:chat must register the AbortController in activeStreams');
    assert(
      iVal !== -1 && iReg !== -1 && iVal < iReg,
      'main: claude:chat messages validation must run BEFORE activeStreams.set — an ok:false return after registration strands a live renderer stream and leaks the AbortController',
    );
  }
}

if (!failed) {
  console.log('Thinking-finalize + mid-stream-retry contract OK');
}
process.exit(failed);
