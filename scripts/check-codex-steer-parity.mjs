import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const fail = (m) => { throw new Error(`check-codex-steer-parity: ${m}`); };
const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const chat = fs.readFileSync('src/components/ChatPane.tsx', 'utf8');
const portal = fs.readFileSync('electron/mobilePortal.ts', 'utf8').replace(/\r\n/g, '\n');
const mobile = fs.readFileSync('mobile-portal/web/app.js', 'utf8');

const needMain = (re, m) => { if (!re.test(main)) fail(m); };
const needChat = (re, m) => { if (!re.test(chat)) fail(m); };
const needMobile = (re, m) => { if (!re.test(mobile)) fail(m); };
const noMain = (re, m) => { if (re.test(main)) fail(m); };

                                                                              
                                                                                
                                                                                
                                                                                   
const inspectOpenAiTerminalContract = (sourceText) => {
  const sourceFile = ts.createSourceFile('electron/main.ts', sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let handlerBody = null;
  const visitHandler = (node) => {
    if (ts.isCallExpression(node)
      && node.expression.getText(sourceFile) === 'ipcMain.handle'
      && node.arguments[0]?.getText(sourceFile) === "'claude:chat'"
      && (ts.isArrowFunction(node.arguments[1]) || ts.isFunctionExpression(node.arguments[1]))
      && ts.isBlock(node.arguments[1].body)) {
      handlerBody = node.arguments[1].body;
    }
    ts.forEachChild(node, visitHandler);
  };
  visitHandler(sourceFile);
  if (!handlerBody) return { found: false };

  const outerTryIndex = handlerBody.statements.findIndex((statement) =>
    ts.isTryStatement(statement)
    && statement.tryBlock.getText(sourceFile).includes('codexBridge.chat')
    && statement.catchClause
    && statement.finallyBlock);
  const outerTry = outerTryIndex >= 0 ? handlerBody.statements[outerTryIndex] : null;
  if (!outerTry || !ts.isTryStatement(outerTry)) return { found: false };

  let openAiBranch = null;
  const visitBranch = (node) => {
    if (!openAiBranch
      && ts.isIfStatement(node)
      && node.expression.getText(sourceFile) === "provider === 'openai'"
      && ts.isBlock(node.thenStatement)
      && node.thenStatement.getText(sourceFile).includes('codexBridge.chat')) {
      openAiBranch = node.thenStatement;
    }
    ts.forEachChild(node, visitBranch);
  };
  visitBranch(outerTry.tryBlock);
  if (!openAiBranch) return { found: false };

  let callbackText = '';
  let innerFinalizers = 0;
  const visitOpenAi = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'codexBridge.chat') {
      const callback = node.arguments[1];
      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
        callbackText = callback.body.getText(sourceFile);
      }
    }
    if (ts.isTryStatement(node)
      && node.finallyBlock
      && node.tryBlock.getText(sourceFile).includes('codexBridge.chat')) {
      innerFinalizers++;
    }
    ts.forEachChild(node, visitOpenAi);
  };
  visitOpenAi(openAiBranch);

  const preludeText = handlerBody.statements.slice(0, outerTryIndex).map((statement) => statement.getText(sourceFile)).join('\n');
  const branchText = openAiBranch.getText(sourceFile);
  const catchBlock = outerTry.catchClause?.block;
  const catchText = catchBlock?.getText(sourceFile) ?? '';
  const finallyText = outerTry.finallyBlock?.getText(sourceFile) ?? '';
  const outerErrorEmits = (catchText.match(/safeEmit\('error', visibleError\)/g) || []).length;
  const openAiCatchIf = catchBlock?.statements.find((statement) =>
    ts.isIfStatement(statement) && statement.expression.getText(sourceFile) === 'openAiLiveSessionStarted');
  const openAiCatchThen = openAiCatchIf && ts.isIfStatement(openAiCatchIf) && ts.isBlock(openAiCatchIf.thenStatement)
    ? openAiCatchIf.thenStatement.statements
    : [];
  const openAiCatchFinishIndex = openAiCatchThen.findIndex((statement) =>
    statement.getText(sourceFile) === 'finishOpenAiBeforeTerminal();');
  const openAiCatchMobileErrorIndex = openAiCatchThen.findIndex((statement) =>
    statement.getText(sourceFile).includes('notifyMobileAppError(payload, visibleError)'));
  const nonOpenAiCatchElse = openAiCatchIf && ts.isIfStatement(openAiCatchIf) && openAiCatchIf.elseStatement
    && ts.isBlock(openAiCatchIf.elseStatement)
    ? openAiCatchIf.elseStatement.statements
    : [];
  const nonOpenAiMobileErrorIndex = nonOpenAiCatchElse.findIndex((statement) =>
    statement.getText(sourceFile).includes('notifyMobileAppError(payload, visibleError)'));
  const nonOpenAiCleanupIndex = nonOpenAiCatchElse.findIndex((statement) =>
    statement.getText(sourceFile).includes('flushSteersOnExit()'));
  return {
    found: true,
    handlerScopedFinalizer:
      /let openAiLiveSessionStarted = false;/.test(preludeText)
      && /let openAiLiveSessionFinished = false;/.test(preludeText)
      && /const finishOpenAiBeforeTerminal = \(\) => \{\s*if \(!openAiLiveSessionStarted \|\| openAiLiveSessionFinished\) return;\s*openAiLiveSessionFinished = true;\s*flushSteersOnExit\(\);\s*\};/.test(preludeText),
    startsGateAfterBegin: /beginLiveSessionRequest\(payload, 'openai'\);\s*openAiLiveSessionStarted = true;/.test(branchText),
    callbackErrorBuffered:
      /else if \(k === 'error'\) \{[\s\S]{0,400}hasTerminalError = true;\s*terminalError = d;\s*return;\s*\}/.test(callbackText)
      && !/safeEmit\('error'/.test(callbackText),
    callbackErrorRethrown:
      /if \(hasTerminalError\) throw terminalError;/.test(branchText)
      && /const providerError = hasTerminalError \? terminalError : err;/.test(branchText)
      && /throw providerError;/.test(branchText),
    callbackErrorCheckedBeforeAuthHealthy:
      branchText.indexOf('if (hasTerminalError) throw terminalError;')
        < branchText.indexOf("codexBridge.noteAuthHealthy('inference success')"),
    successFinalizesBeforeDone:
      /finishOpenAiBeforeTerminal\(\);\s*safeEmit\('done', terminalDone \|\| \{ stopReason \}\);/.test(branchText),
    poisonFinalizesBeforeError:
      /finishOpenAiBeforeTerminal\(\);\s*safeEmit\('error', CODEX_POISON_HEAL_REPEAT_MESSAGE\);\s*safeEmit\('done', \{ stopReason: 'error' \}\);/.test(branchText),
    poisonRetryTopology:
      /if \(poisonHealRetries === 0\)[\s\S]{0,2500}continue;[\s\S]{0,500}if \(poisonHealRetries === 1\)[\s\S]{0,2500}continue;/.test(branchText),
    innerFinalizers,
    outerCatchGatedBeforeError:
      catchText.includes('if (openAiLiveSessionStarted)')
      && catchText.indexOf('finishOpenAiBeforeTerminal();') < catchText.indexOf("safeEmit('error', visibleError)"),
    mobileErrorAfterOpenAiFinalization:
      openAiCatchFinishIndex >= 0
      && openAiCatchMobileErrorIndex > openAiCatchFinishIndex,
    nonOpenAiMobileErrorPositionPreserved:
      nonOpenAiMobileErrorIndex >= 0
      && nonOpenAiCleanupIndex > nonOpenAiMobileErrorIndex,
    outerErrorEmits,
    outerFinallyGatedBackstop:
      /finishOpenAiBeforeTerminal\(\);/.test(finallyText)
      && finallyText.indexOf('finishOpenAiBeforeTerminal();') < finallyText.indexOf('pendingSteers.delete(payload.requestId)'),
    hasDropSteers: /dropSteers:\s*true/.test(branchText),
  };
};

function modelOpenAiExit(contract, kind, pendingSteers = ['keep this']) {
  const events = [];
  let started = false;
  let finished = false;
  let attempts = 0;
  let callbackError = null;
  const rawFinish = () => {
    if (pendingSteers.length) events.push({ kind: 'steer', unconsumed: [...pendingSteers] });
    events.push({ kind: 'finish' });
  };
  const gatedFinish = () => {
    if (!started || finished) return;
    finished = true;
    rawFinish();
  };
  const runBranch = () => {
    started = true;
    while (true) {
      attempts++;
      if (kind === 'callback-error' || kind === 'callback-error-resolve') {
        callbackError = new Error('provider failed');
        if (!contract.callbackErrorBuffered) events.push({ kind: 'error' });
        if (kind === 'callback-error' || contract.callbackErrorRethrown) throw callbackError;
      }
      if (kind === 'sync-throw') throw new Error('sync provider throw');
      if (kind === 'abort') {
        const err = new Error('Cancelled');
        err.name = 'AbortError';
        throw err;
      }
      if (kind === 'poison-retry' && attempts === 1 && contract.poisonRetryTopology) continue;
      if (kind === 'poison-repeat') {
        if (attempts < 3 && contract.poisonRetryTopology) continue;
        if (contract.poisonFinalizesBeforeError) gatedFinish();
        events.push({ kind: 'error' }, { kind: 'done' });
        return;
      }
      if (kind === 'empty' && attempts === 1) continue;
      events.push({ kind: 'chunk', turnId: 'turn-1', msgId: 'assistant-1' });
      events.push({ kind: 'thinking', turnId: 'turn-1', msgId: 'assistant-1' });
      if (contract.successFinalizesBeforeDone) gatedFinish();
      events.push({ kind: 'done' });
      return;
    }
  };

  try {
    try {
      runBranch();
    } finally {
      if (contract.innerFinalizers > 0) gatedFinish();
    }
  } catch {
    const shouldNotifyMobile = kind !== 'abort';
    if (shouldNotifyMobile && !contract.mobileErrorAfterOpenAiFinalization) events.push({ kind: 'mobile-error' });
    if (contract.outerCatchGatedBeforeError) gatedFinish();
    else rawFinish();
    if (shouldNotifyMobile && contract.mobileErrorAfterOpenAiFinalization) events.push({ kind: 'mobile-error' });
    for (let i = 0; i < contract.outerErrorEmits; i++) events.push({ kind: 'error' });
  } finally {
    if (contract.outerFinallyGatedBackstop) gatedFinish();
  }
  return { events, attempts };
}

const contractProblems = (sourceText) => {
  const contract = inspectOpenAiTerminalContract(sourceText);
  const problems = [];
  if (!contract.found) return ['claude:chat outer try/OpenAI branch topology not found'];
  if (!contract.handlerScopedFinalizer) problems.push('OpenAI finalizer is not handler-scoped and gated');
  if (!contract.startsGateAfterBegin) problems.push('OpenAI finalizer gate is not armed after beginLiveSessionRequest');
  if (!contract.callbackErrorBuffered) problems.push('Codex callback error is emitted immediately instead of buffered');
  if (!contract.callbackErrorRethrown) problems.push('buffered callback error can be swallowed');
  if (!contract.callbackErrorCheckedBeforeAuthHealthy) problems.push('callback error marks Codex auth healthy before it is rethrown');
  if (!contract.successFinalizesBeforeDone || !contract.poisonFinalizesBeforeError) problems.push('branch terminal event can precede finalization');
  if (!contract.poisonRetryTopology) problems.push('poison heal retry/repeat topology changed');
  if (contract.innerFinalizers !== 0) problems.push('codexBridge.chat remains wrapped by a branch-local finally');
  if (!contract.outerCatchGatedBeforeError) problems.push('outer catch does not run the shared finalizer before canonical error');
  if (!contract.mobileErrorAfterOpenAiFinalization) problems.push('OpenAI mobile app.error can precede finalization');
  if (!contract.nonOpenAiMobileErrorPositionPreserved) problems.push('non-OpenAI mobile error ordering changed');
  if (contract.outerErrorEmits !== 1) problems.push('outer catch must emit the canonical error exactly once');
  if (!contract.outerFinallyGatedBackstop) problems.push('outer finally lacks the gated OpenAI cleanup backstop');
  if (contract.hasDropSteers) problems.push('normal OpenAI exit still drops steers');

  for (const kind of ['success', 'empty', 'poison-retry', 'poison-repeat', 'callback-error', 'callback-error-resolve', 'sync-throw', 'abort']) {
    const result = modelOpenAiExit(contract, kind);
    const firstTerminal = result.events.findIndex((event) => event.kind === 'done' || event.kind === 'error');
    const steer = result.events.findIndex((event) => event.kind === 'steer');
    const finishCount = result.events.filter((event) => event.kind === 'finish').length;
    const doneCount = result.events.filter((event) => event.kind === 'done').length;
    const errorCount = result.events.filter((event) => event.kind === 'error').length;
    const mobileError = result.events.findIndex((event) => event.kind === 'mobile-error');
    const mobileErrorCount = result.events.filter((event) => event.kind === 'mobile-error').length;
    if (finishCount !== 1) problems.push(`${kind}: finalization/bookkeeping count is ${finishCount}, expected 1`);
    if (steer < 0 || steer >= firstTerminal) problems.push(`${kind}: steer does not precede the first terminal event`);
    const wantsDone = kind === 'success' || kind === 'empty' || kind === 'poison-retry' || kind === 'poison-repeat';
    const wantsError = kind === 'poison-repeat' || kind === 'callback-error' || kind === 'callback-error-resolve' || kind === 'sync-throw' || kind === 'abort';
    if (doneCount !== (wantsDone ? 1 : 0)) problems.push(`${kind}: done count is ${doneCount}`);
    if (errorCount !== (wantsError ? 1 : 0)) problems.push(`${kind}: error count is ${errorCount}`);
    const wantsMobileError = kind === 'callback-error' || kind === 'callback-error-resolve' || kind === 'sync-throw';
    if (mobileErrorCount !== (wantsMobileError ? 1 : 0)) {
      problems.push(`${kind}: mobile app.error count is ${mobileErrorCount}`);
    } else if (wantsMobileError && (mobileError < 0 || steer >= mobileError)) {
      problems.push(`${kind}: mobile app.error does not follow finalization`);
    }
    if (kind === 'empty' && result.attempts !== 2) problems.push('empty: retry count changed');
    if (kind === 'poison-retry' && result.attempts !== 2) problems.push('poison-retry: retry count changed');
    if (kind === 'poison-repeat' && result.attempts !== 3) problems.push('poison-repeat: retry count changed');
  }
  return [...new Set(problems)];
};

needMain(/function beginLiveSessionRequest\(/,
  'main must use a provider-neutral live-session helper before Claude or Codex streaming starts');
needMain(/function finishLiveSessionRequest\(/,
  'main must use a provider-neutral live-session cleanup helper after Claude or Codex streaming ends');
needMain(/if \(provider === 'openai'\)[\s\S]{0,400}beginLiveSessionRequest\(payload, 'openai'\)/,
  'Codex/OpenAI branch must mark sessionLiveRequest + mobile streaming true before codexBridge.chat');
const sourceProblems = contractProblems(main);
if (sourceProblems.length) fail(sourceProblems.join('; '));
                                                                             
                                                                               
                                                                      
needMain(/codexBridge\.isActiveRequest\(requestId\)[\s\S]{0,700}codexBridge\.steerActiveTurn\(requestId, text/,
  'claude:steer must attempt the NATIVE Codex live steer (steerActiveTurn) for a live Codex request');
needMain(/codexBridge\.steerActiveTurn\(requestId, text[\s\S]{0,400}codex_queue_only/,
  'claude:steer must keep the codex_queue_only queue fallback right after the native steer attempt');
needMain(/async steerActiveTurn\(/,
  'CodexAppServerBridge must expose the native steerActiveTurn method');
                                                                            
                                                                           
                                                                               
                                                                          
needMain(/this\.request\('turn\/steer', \{ threadId, expectedTurnId: turnId, input: \[item\] \}/,
  'bridge steer must call turn/steer with the codex 0.144.1 schema {threadId, expectedTurnId, input:[item]}');
noMain(/this\.request\('turn\/steer', \{ threadId, turnId/,
  'bridge steer must NOT send the old pre-0.144.1 turn/steer shape (turnId instead of expectedTurnId)');
                                                                                
                                                                         
                                                               
noMain(/this\.request\('thread\/inject_items'[\s\S]{0,200}finishNativeSteer/,
  'thread/inject_items ack must never be treated as an accepted live steer (queue fallback instead)');
needMain(/if \(this\.steerMethodUnsupported\) \{\s*return \{ supported: false, accepted: false \};/,
  'bridge must capability-cache an unsupported turn/steer (queue fallback thereafter)');
needMain(/const accepted = enqueueSteer\(requestId, text, assistantMessageId, mode\)/,
  'claude:steer must keep the enqueueSteer live-inject path for non-Codex requests');
noMain(/if \(provider === 'openai'\) \{\s*await codexBridge\.chat\(payload, \(k, d\) => safeEmit\(k, d\), ac\);[\s\S]{0,120}return \{ ok: true \};\s*\}/,
  'old Codex branch returned before live request bookkeeping');
needMain(/function filterToolsForSessionScope</,
  'Claude and Codex must share one session-scope tool filter');
function codexDynamicToolScopeProblems(sourceText) {
  const sourceFile = ts.createSourceFile('electron/main.ts', sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let catalogMethod = null;
  const findCatalogMethod = (node) => {
    if (ts.isMethodDeclaration(node) && node.name.getText(sourceFile) === 'dynamicToolCatalogForPayload') {
      catalogMethod = node;
      return;
    }
    ts.forEachChild(node, findCatalogMethod);
  };
  findCatalogMethod(sourceFile);
  if (!catalogMethod) return ['dynamicToolCatalogForPayload method missing'];

  let scopeCall = null;
  const findScopeCall = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'filterToolsForSessionScope') {
      scopeCall = node;
      return;
    }
    ts.forEachChild(node, findScopeCall);
  };
  findScopeCall(catalogMethod);
  if (!scopeCall) return ['session-scope filter call missing from Codex dynamic-tool catalog'];

  const args = scopeCall.arguments;
  const problems = [];
  if (!args[0]?.getText(sourceFile).includes('TOOL_DEFS')) problems.push('scope filter does not receive TOOL_DEFS');
  if (args[1]?.getText(sourceFile) !== 'payload.sessionId') problems.push('scope filter does not receive payload.sessionId');
  if (args[2]?.getText(sourceFile) !== 'payload.cwd') problems.push('scope filter does not receive payload.cwd');
  const options = args[3];
  if (!options || !ts.isObjectLiteralExpression(options)) {
    problems.push('scope filter lacks the authoritative appView options object');
  } else {
    const optionValues = new Map(options.properties
      .filter(ts.isPropertyAssignment)
      .map((property) => [property.name.getText(sourceFile), property.initializer.getText(sourceFile)]));
    if (optionValues.get('appViewHint') !== 'payload.appView') problems.push('scope filter does not use payload.appView');
    if (optionValues.get('authoritative') !== 'true') problems.push('scope filter is not authoritative');
  }
  const methodText = catalogMethod.getText(sourceFile);
  if (!/const scopedTools = filterMainOrchestratorOnlyTools\(\s*filterToolsForSessionScope\(/.test(methodText)) {
    problems.push('session-scoped tools are not the input to the Codex offer filter');
  }
  if (!/return buildCodexDynamicToolCatalog\(offerable, CODEX_EAGER_DYNAMIC_TOOL_NAMES\)/.test(methodText)) {
    problems.push('scoped offerable tools do not reach the Codex catalog builder');
  }
  return problems;
}
const scopeProblems = codexDynamicToolScopeProblems(main);
if (scopeProblems.length) fail(scopeProblems.join('; '));

const catalogStart = main.indexOf('private dynamicToolCatalogForPayload(');
const scopeOptions = ', { appViewHint: payload.appView, authoritative: true }';
const scopeOptionsAt = main.indexOf(scopeOptions, catalogStart);
const missingScopeOptionsMutant = scopeOptionsAt < 0
  ? main
  : main.slice(0, scopeOptionsAt) + main.slice(scopeOptionsAt + scopeOptions.length);
if (missingScopeOptionsMutant === main || codexDynamicToolScopeProblems(missingScopeOptionsMutant).length === 0) {
  fail('negative self-test: missing authoritative appView scope mutant escaped');
}
const nonAuthoritativeMutant = scopeOptionsAt < 0
  ? main
  : main.slice(0, scopeOptionsAt)
    + ', { appViewHint: payload.appView, authoritative: false }'
    + main.slice(scopeOptionsAt + scopeOptions.length);
if (nonAuthoritativeMutant === main || codexDynamicToolScopeProblems(nonAuthoritativeMutant).length === 0) {
  fail('negative self-test: non-authoritative Codex tool-scope mutant escaped');
}
needMain(/if \(!toolAllowedForScope\(name, sessionScope,\s*isApexDevWorkspacePath\(wsForScope\)\)\)[\s\S]{0,260}only available inside/,
  'runTool must reject scoped tools at execution time as defense in depth');

needChat(/res\?\.error === 'codex_queue_only'/,
  'desktop steer path must handle Codex queue-only responses intentionally');
needChat(/Live steer was not available for this Codex turn/,
  'desktop steer toast must explain the queue fallback when native Codex steer is unavailable');
needChat(/provider:\s*payloadProvider/,
  'chat payload provider must match the freshly selected model provider, not a stale render');
needMobile(/function normProvider\(provider, id\)[\s\S]{0,180}p === 'codex' \|\| p === 'openai'/,
  'mobile must normalize the desktop openai provider into the Codex capability family');
const mobileSteer = mobile.slice(mobile.indexOf('function onSteerNow()'), mobile.indexOf('// Called on the `done` delta'));
needMobile(/function onSteerNow\(\)/, 'mobile must expose the live steer action');
const sharedSteerStart = mobile.indexOf('function sendLiveSteer(');
const sharedSteerEnd = mobile.indexOf('// Send the currently-typed text as an immediate steer', sharedSteerStart);
const deliveryStart = mobile.indexOf('const deliveryPending = new Map();');
const deliveryEnd = mobile.indexOf("relay.on('delivery.ack'", deliveryStart);
if (sharedSteerStart < 0 || sharedSteerEnd < 0 || deliveryStart < 0 || deliveryEnd < 0) {
  fail('mobile shared steer/delivery helpers must remain extractable');
}
try {
  const sent = [];
  const acked = [];
  const retained = new Set(['delivery-1']);
  const context = {
    state: { openId: 'session-1', activeTurnId: 'live-request-1' },
    DELIVERY_TIMEOUT_MS: 12_000,
    RELAY_SEND_OVERSIZE: 'oversize',
    RELAY_QUEUE_FULL: 'queue-full',
    sendMessageFrame(payload) { sent.push(payload); return 'delivery-1'; },
    relay: { ackOutbound(id) { retained.delete(String(id)); } },
    showToast() {},
    setTimeout: () => 1,
    clearTimeout() {},
    globalThis: {},
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(`${mobile.slice(deliveryStart, deliveryEnd)}
    ${mobile.slice(sharedSteerStart, sharedSteerEnd)}
    globalThis.__sendLiveSteer = sendLiveSteer;
    globalThis.__settleDeliveryFrame = settleDeliveryFrame;
  `).runInContext(context);
  const deliveryId = context.__sendLiveSteer('keep going', [], { onAck: (frame) => acked.push(frame.id) });
  if (deliveryId !== 'delivery-1'
      || sent.length !== 1
      || sent[0].mode !== 'steer'
      || sent[0].turnId !== 'live-request-1'
      || sent[0].liveRequestId !== 'live-request-1') {
    fail('shared mobile steer must carry the authoritative live request identity');
  }
  context.__settleDeliveryFrame({ t: 'worker.action.result', id: deliveryId, ok: true });
  context.__settleDeliveryFrame({ t: 'send.ack', id: 'other-delivery', ok: true, accepted: true });
  if (acked.length !== 0 || !retained.has(deliveryId)) {
    fail('non-matching ACKs must not settle the shared steer delivery');
  }
  context.__settleDeliveryFrame({ t: 'send.ack', id: deliveryId, ok: true, accepted: true });
  if (acked.join(',') !== deliveryId || retained.has(deliveryId)) {
    fail('the correlated send.ack must settle the shared steer delivery exactly once');
  }
} catch (error) {
  fail(`shared mobile steer runtime failed: ${error instanceof Error ? error.message : String(error)}`);
}
needMobile(/if \(atts\.length\) \{[\s\S]{0,260}state\.queue\.push\(/,
  'mobile attachment-bearing steer must stay queued because media cannot enter a live Codex turn');

                                                                           
                                                                              
needMain(/method === 'item\/agentMessage\/delta'[\s\S]{0,180}active\.emit\('chunk', delta\)/,
  'Codex agent-message notifications must emit chunk immediately');
needMain(/method === 'item\/reasoning\/summaryTextDelta'[\s\S]{0,220}active\.emit\('thinking', String\(params\.delta \|\| ''\)\)/,
  'Codex reasoning notifications must emit thinking immediately');
needMain(/const mobileAssistantId = currentAssistantId\.get\(payload\.requestId\);[\s\S]{0,900}forwardDelta\(payload\.sessionId, kind, portalData, payload\.requestId, mobileAssistantId\)/,
  'safeEmit must stamp live phone deltas with the request turnId and canonical assistant msgId');
if (!/const turnId = turnIdArg \|\| this\.liveTurn\.get\(sessionId\);/.test(portal)
  || !/const msgId = msgIdArg;/.test(portal)
  || !/let payload: Frame = \{[\s\S]{0,220}?t: 'delta',[\s\S]{0,220}?\.\.\.\(turnId \? \{ turnId \} : \{\}\),[\s\S]{0,80}?\.\.\.\(msgId \? \{ msgId \} : \{\}\),[\s\S]{0,40}?\};/.test(portal)
  || !/if \(kind === 'chunk' \|\| kind === 'thinking'\)/.test(portal)) {
  fail('MobilePortal.forwardDelta must preserve explicit turn/message identity for chunk and thinking');
}
if (!/function ensureAssistant\(\)[\s\S]*assistantMessageById\(f\.msgId\)/.test(mobile)
  || !/case 'chunk':[\s\S]{0,520}const a = ensureAssistant\(\);/.test(mobile)
  || !/case 'thinking':[\s\S]{0,180}const a = ensureAssistant\(\);/.test(mobile)) {
  fail('mobile applyDelta must route chunk and thinking through the canonical msgId bubble');
}

const liveIdentity = modelOpenAiExit(inspectOpenAiTerminalContract(main), 'success').events
  .filter((event) => event.kind === 'chunk' || event.kind === 'thinking')
  .map((event) => `${event.turnId}:${event.msgId}`);
if (JSON.stringify(liveIdentity) !== JSON.stringify(['turn-1:assistant-1', 'turn-1:assistant-1'])) {
  fail('chunk and thinking must retain identical turn/message identity');
}

                                                                                
                                                                          
const immediateErrorMutant = main.replace(
  /else if \(k === 'error'\) \{[\s\S]{0,400}?hasTerminalError = true;\n\s*terminalError = d;\n\s*return;\n\s*\}/,
  "else if (k === 'error') {\n                safeEmit('error', d);\n                return;\n              }",
);
if (immediateErrorMutant === main || contractProblems(immediateErrorMutant).length === 0) {
  fail('negative self-test: immediate callback error emission mutant escaped');
}
const duplicateOuterErrorMutant = main.replace(
  "    safeEmit('error', visibleError);\n    return { ok: false, error: visibleError };",
  "    safeEmit('error', visibleError);\n    safeEmit('error', visibleError);\n    return { ok: false, error: visibleError };",
);
if (duplicateOuterErrorMutant === main || contractProblems(duplicateOuterErrorMutant).length === 0) {
  fail('negative self-test: duplicate outer error emission mutant escaped');
}
const mobileErrorBeforeFinalizerMutant = main.replace(
  "      finishOpenAiBeforeTerminal();\n      if (shouldNotifyMobileError) notifyMobileAppError(payload, visibleError);",
  "      if (shouldNotifyMobileError) notifyMobileAppError(payload, visibleError);\n      finishOpenAiBeforeTerminal();",
);
if (mobileErrorBeforeFinalizerMutant === main || contractProblems(mobileErrorBeforeFinalizerMutant).length === 0) {
  fail('negative self-test: OpenAI mobile app.error-before-finalizer mutant escaped');
}

console.log('check-codex-steer-parity: OK');
