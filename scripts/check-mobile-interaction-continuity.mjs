                                                                                       
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appPath = path.join(root, 'mobile-portal/web/app.js');
const app = fs.readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(path.join(root, 'mobile-portal/web/styles.css'), 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const need = (condition, message) => {
  if (!condition) { console.error('FAIL:', message); fails += 1; }
};
const between = (source, start, end, label) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  need(from >= 0 && to > from, label + ' section must exist');
  return from >= 0 && to > from ? source.slice(from, to) : '';
};
const functionSource = (source, name) => {
  const functionStart = source.indexOf(`function ${name}(`);
  if (functionStart < 0) return '';
  const start = source.slice(Math.max(0, functionStart - 6), functionStart) === 'async '
    ? functionStart - 6
    : functionStart;
  const paramsStart = source.indexOf('(', functionStart);
  let paramsDepth = 0;
  let bodyStart = -1;
  for (let index = paramsStart; index < source.length; index += 1) {
    if (source[index] === '(') paramsDepth += 1;
    else if (source[index] === ')' && --paramsDepth === 0) {
      bodyStart = source.indexOf('{', index + 1);
      break;
    }
  }
  if (bodyStart < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; index += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  return '';
};

const syntax = spawnSync(process.execPath, ['--check', appPath], { cwd: root, encoding: 'utf8' });
need(syntax.status === 0, 'mobile app.js syntax check failed: ' + (syntax.stderr || syntax.stdout || '').trim());

                                                                                        
const longPress = between(app, 'function attachLongPress', '// Per-session settings sheet', 'long-press');
need(longPress.includes("'pointerup'") && longPress.includes("'pointercancel'"),
  'long-press controls must use pointer release/cancel');
need(/if \(!cancelled && !moved && !longFired\) onTap\(\)/.test(longPress),
  'normal taps must fire directly on pointer release');
need(longPress.includes('armClickSuppression()') && longPress.includes('e.stopPropagation()'),
  'the synthetic click after a touch release must be suppressed');
try {
  const timers = new Map();
  let timerId = 0;
  const context = {
    window: { PointerEvent: function PointerEvent() {} },
    haptic: () => {},
    setTimeout: (fn) => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: (id) => timers.delete(id),
    globalThis: {},
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(longPress + '\nglobalThis.__attachLongPress = attachLongPress;').runInContext(context);
  const fakeNode = () => {
    const listeners = {};
    return {
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      emit(type, event = {}) { for (const fn of listeners[type] || []) fn(event); },
    };
  };
  const event = (extra = {}) => ({
    button: 0, pointerId: 7, clientX: 10, clientY: 10, detail: 1,
    preventDefault() {}, stopPropagation() {}, ...extra,
  });
  let taps = 0;
  const tapNode = fakeNode();
  context.__attachLongPress(tapNode, () => {}, () => { taps += 1; });
  tapNode.emit('pointerdown', event());
  tapNode.emit('pointerup', event());
  tapNode.emit('click', event());
  need(taps === 1, 'a touch tap must settle exactly once without waiting for click');

  let cancelledTaps = 0;
  const cancelNode = fakeNode();
  context.__attachLongPress(cancelNode, () => {}, () => { cancelledTaps += 1; });
  cancelNode.emit('pointerdown', event());
  cancelNode.emit('pointercancel', event());
  cancelNode.emit('click', event());
  need(cancelledTaps === 0, 'a cancelled touch must not activate');

  let keyboardTaps = 0;
  const keyboardNode = fakeNode();
  context.__attachLongPress(keyboardNode, () => {}, () => { keyboardTaps += 1; });
  keyboardNode.emit('click', event({ detail: 0 }));
  need(keyboardTaps === 1, 'keyboard click must retain activation parity');
} catch (error) {
  need(false, 'touch fixture failed: ' + (error instanceof Error ? error.message : String(error)));
}

                                                                                  
const userMirror = between(app, "relay.on('message.user'", "// Agent ask_user", 'message.user');
need(userMirror.includes('appendChronologicalUserTurn(normMsg({'),
  'desktop-mirrored user messages must preserve chronology');
const queueSheet = between(app, 'function appendAcceptedQueuedMessage', '/* ============================ shared option pickers', 'queued actions');
need(queueSheet.includes('appendChronologicalUserTurn(localMsg({'),
  'accepted queued sends must use the chronological append helper');
need(queueSheet.includes("if (mode === 'steer') appendProvisionalAssistantSegment()"),
  'a queued steer must open a fresh assistant segment below the user turn');
need((queueSheet.match(/appendAcceptedQueuedMessage\(/g) || []).length >= 3,
  'both queued steer and Send now ACK paths must share the chronology helper');
need(!queueSheet.includes('appendMessage(localMsg({'),
  'queued ACK paths must not append a user below an open assistant without settlement');
need(queueSheet.includes('disabled: !canSteerNow') && queueSheet.includes('qAtts().length'),
  'image/idle queue chips must not offer an invalid mid-turn steer');
need((queueSheet.match(/sendLiveSteer\(/g) || []).length >= 2,
  'queued steer actions must delegate to the shared live-steer helper');

const sharedSteerSource = functionSource(app, 'sendLiveSteer');
need(!!sharedSteerSource, 'shared live-steer helper must be importable by the guard');
if (sharedSteerSource) {
  const sent = [];
  const waits = [];
  const context = {
    state: { openId: 'session-1', activeTurnId: 'active-turn-1' },
    sendMessageFrame(payload) { sent.push(payload); return 'delivery-1'; },
    beginDeliveryWait(id, options) { waits.push({ id, options }); return true; },
    showToast() {},
    globalThis: {},
  };
  context.globalThis = context;
  try {
    vm.createContext(context);
    new vm.Script(`${sharedSteerSource}
      globalThis.__sendLiveSteer = sendLiveSteer;
    `).runInContext(context);
    const id = context.__sendLiveSteer('queued steer', [], {});
    need(id === 'delivery-1'
      && sent.length === 1
      && sent[0].mode === 'steer'
      && sent[0].turnId === 'active-turn-1'
      && sent[0].liveRequestId === 'active-turn-1',
    'queued steer must bind both identity fields to the active turn');
    need(waits.length === 1 && waits[0].id === id && waits[0].options.ackTypes.join(',') === 'send.ack',
      'queued steer must wait for the correlated send.ack');
  } catch (error) {
    need(false, 'queued steer runtime failed: ' + (error instanceof Error ? error.message : String(error)));
  }
}

                                                                                    
const stop = between(app, 'function commitStoppedTurn', '/* ---- local send queue', 'Stop');
const commitStoppedTurnSource = functionSource(app, 'commitStoppedTurn');
need(!!commitStoppedTurnSource, 'Stop result helper must be importable by the guard');
if (commitStoppedTurnSource) {
  const message = { id: 'assistant-1', role: 'assistant', content: 'partial', _closed: false };
  const session = { id: 'session-1', streaming: true, turnId: 'turn-1', thinkingStartedAt: 10 };
  const state = {
    openId: 'session-1',
    activeTurnId: 'turn-1',
    streaming: true,
    messages: [message],
    sessions: [session],
  };
  const paints = [];
  const context = {
    state,
    Date,
    clearStuckWatchdog: () => {},
    markTurnFinalized: (id) => paints.push('final:' + id),
    freezeThinkTime: () => paints.push('freeze'),
    markCallsDone: () => paints.push('tools'),
    setComposerStreaming: (value) => paints.push('composer:' + value),
    renderThreadIncremental: (value) => paints.push('thread:' + value.id),
    updateChatHeaderChips: () => paints.push('header'),
    refreshAgentsBadge: () => paints.push('agents'),
    requestDeckRender: () => paints.push('deck'),
    cacheOpenMessages: () => paints.push('cache'),
    globalThis: {},
  };
  context.globalThis = context;
  try {
    vm.createContext(context);
    new vm.Script(`${commitStoppedTurnSource}
      globalThis.__commitStoppedTurn = commitStoppedTurn;
    `).runInContext(context);
    context.__commitStoppedTurn('session-1', 'turn-1');
    need(message._closed === true && message._stopped === true,
      'Stop result must close and mark the visible assistant immediately');
    need(state.streaming === false && state.activeTurnId === null
      && session.streaming === false && session.turnId === null,
    'Stop result must settle phone and session live state immediately');
    need(paints.includes('thread:assistant-1') && paints.includes('header') && paints.includes('composer:false'),
      'Stop result must repaint transcript, header, and composer in the same call');
  } catch (error) {
    need(false, 'Stop result runtime failed: ' + (error instanceof Error ? error.message : String(error)));
  }
}

                                                                                                
const workers = between(app, 'const settledWorkerKeys', 'function applyWorkflow', 'worker settlement');
need(workers.includes('if (settledWorkerKeys.has(key)) return false'),
  'worker settlement must be idempotent');
need(workers.includes('filterSettledWorkers'), 'stale worker roster entries must be filtered');
const workflow = between(app, 'function applyWorkflow', 'function agentList', 'workflow');
need(workflow.includes('settleWorkerInSession(sessionId, id)'),
  'workflow done must settle its session roster');
const workerResult = between(app, "relay.on('worker.action.result'", "relay.on('session.updated'", 'worker stop result');
need(workerResult.includes('applyWorkerActionResult(workerSettlementRuntime(), f)'),
  'terminal Stop ACKs must enter the dependency-safe reconciliation seam');
const workerAction = between(app, 'function applyWorkerActionResult', 'function applyWorkflow', 'worker action seam');
need(workerAction.includes("settleWorkerTerminal(runtime, f.sessionId || runtime.state.openId, id, 'Stopped')"),
  'terminal Stop ACKs must share idempotent worker settlement');
const sessionList = between(app, "relay.on('sessions.list.result'", "relay.on('session.created'", 'session list');
need(sessionList.includes('filterSettledWorkers(s.id, s.workers)'),
  'session list must not revive settled workers');
const sessionUpdated = between(app, "relay.on('session.updated'", "relay.on('session.history'", 'session updates');
need(sessionUpdated.includes('reconcileWorkersRoster(f.sessionId, f.workers)'),
  'live session patches must pass authoritative rosters through reconciliation');
const rosterReconciliation = between(app, 'function reconcileWorkersRosterState', 'function reconcileWorkersRoster', 'roster reconciliation seam');
need((rosterReconciliation.match(/runtime\.filterSettledWorkers\(sessionId, workers\)/g) || []).length >= 2,
  'roster reconciliation must filter stale tombstones before and after terminal settlement');
try {
  const context = {
    state: { sessions: [
      { id: 's', workersActive: 2, workers: [{ id: 'a' }, { id: 'b' }] },
      { id: 'legacy', workersActive: 2 },
    ] },
    globalThis: {},
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(workers + `
    globalThis.__settle = settleWorkerInSession;
    globalThis.__filter = filterSettledWorkers;
    globalThis.__rearm = rearmWorkerSettlement;
  `).runInContext(context);
  need(context.__settle('s', 'a') === true, 'first worker settlement must mutate the roster');
  need(context.__settle('s', 'a') === false, 'duplicate worker settlement must be a no-op');
  need(context.state.sessions[0].workersActive === 1 && context.state.sessions[0].workers.length === 1,
    'worker roster/count must settle exactly once');
  need(context.__filter('s', [{ id: 'a' }, { id: 'b' }]).length === 1,
    'a stale roster snapshot must not revive a settled worker');
  context.__rearm('s', 'a');
  need(context.__filter('s', [{ id: 'a' }, { id: 'b' }]).length === 2,
    'an explicit spawn must re-arm a reused worker id');
  context.__settle('legacy', 'x');
  context.__settle('legacy', 'x');
  need(context.state.sessions[1].workersActive === 1,
    'count-only legacy settlement must also be idempotent');
} catch (error) {
  need(false, 'worker settlement fixture failed: ' + (error instanceof Error ? error.message : String(error)));
}

                                                                                   
const bootSource = functionSource(app, 'boot');
need(!!bootSource, 'auth boot helper must be importable by the guard');
if (bootSource) {
  const state = { session: { stale: true }, bootError: '' };
  let loginPaints = 0;
  let chatPaints = 0;
  const context = {
    state,
    supabase: {
      auth: {
        async getSession() { throw new Error('storage unavailable'); },
        onAuthStateChange() {},
      },
    },
    relay: { connect() {} },
    showChats: () => { chatPaints += 1; },
    showLogin: () => { loginPaints += 1; },
    diagLog() {},
    doLogout() {},
                                                                               
                                                                               
                                                                     
    loadOutbox() { context.__outboxLoaded = true; },
    globalThis: {},
  };
  context.globalThis = context;
  try {
    vm.createContext(context);
    await new vm.Script(`(async () => {
      ${bootSource}
      await boot();
    })()`).runInContext(context);
    need(state.session === null && loginPaints === 1 && chatPaints === 0,
      'failed auth restore must paint the login screen, never a blank/chat screen');
    need(state.bootError.includes('Couldn’t restore sign-in'),
      'failed auth restore must retain a visible recovery error');
    need(context.__outboxLoaded === true,
      'queued phone work must be restored even when sign-in restore fails');
  } catch (error) {
    need(false, 'auth boot runtime failed: ' + (error instanceof Error ? error.message : String(error)));
  }
}
const auth = between(app, 'async function boot()', 'function clearUserScopedMobileState', 'auth boot and login');
need(auth.includes("onErr(message)"), 'rejected sign-in promises must restore the form');

                                                                                         
const sheets = between(app, 'function openSheetNode', '// iOS-native drag-to-dismiss', 'sheets');
need(sheets.includes("role: 'dialog'") && sheets.includes("'aria-modal': 'true'"),
  'bottom sheets must expose dialog semantics');
need(sheets.includes("sheet.setAttribute('aria-labelledby'") && sheets.includes('_sheetReturnFocus'),
  'bottom sheets must label themselves and restore focus');
const reduced = between(css, '@media (prefers-reduced-motion: reduce) {\n  .row-tile .dot,', '/* ==========================================================================', 'final reduced motion');
for (const selector of ['.cursor', '.spin', '.agents-pulse', '.ask-banner-dot', '.chat-id-dot.busy', '.tool-chip.busy .ic']) {
  need(reduced.includes(selector), selector + ' must stop under reduced motion');
}
const chatState = between(app, 'function chatStateMark', 'function phoneMotionPhase', 'chat state');
need(chatState.includes("return liquidGlassStatus(phase, 'compact'") && !chatState.includes("el('span'"),
  'chat bubbles must delegate to the one shared status object');
const composerState = between(css, '/* One quiet physical composer.', 'button:focus-visible', 'composer state');
need(!/animation\s*:/.test(composerState), 'composer state must not use radar/particle animation');
const liquidLayer = between(css, '/* P3 LIQUID GLASS STATUS: BEGIN */', '/* P3 LIQUID GLASS STATUS: END */', 'liquid status layer');
need(!/\.composer\s*,\s*\.composer\s+\*/.test(liquidLayer), 'composer must not globally freeze descendant interaction feedback');
need(/\.composer \.comp-row[\s\S]*?transition:[^;]*border-color[^;]*box-shadow/.test(liquidLayer)
  && /\.composer \.comp-send[\s\S]*?transition:[^;]*transform/.test(liquidLayer),
  'composer must keep restrained focus and press transitions');

if (fails) {
  console.error('check-mobile-interaction-continuity: FAIL (' + fails + ')');
  process.exit(1);
}
console.log('check-mobile-interaction-continuity: PASS (touch, chronology, stop, workers, boot, sheets, motion)');
