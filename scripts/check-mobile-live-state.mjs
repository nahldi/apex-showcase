                                             
  
                                                                               
                                                                           
                                                                             
                                                                       
                                                                                     
                                                                                       
import fs from 'node:fs';

const src = fs.readFileSync('mobile-portal/web/app.js', 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

function extractFunction(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  const signatureEnd = src.indexOf(') {', start);
  let i = signatureEnd >= 0 ? src.indexOf('{', signatureEnd) : src.indexOf('{', start), depth = 0;
  let quote = '', escaped = false, lineComment = false, blockComment = false;
  for (; i < src.length; i++) {
    const ch = src[i], next = src[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`unterminated function ${name}`);
}

                                                                             
                                                                                
                                                                             
const createAssistantMessageIndex = new Function(
  `${extractFunction('createAssistantMessageIndex')}\nreturn createAssistantMessageIndex;`,
)();
function indexedMessages(state) {
  const index = createAssistantMessageIndex();
  index.rebuild(state.messages);
  return {
    replaceMessages(messages) {
      state.messages = Array.isArray(messages) ? messages : [];
      index.rebuild(state.messages);
      return state.messages;
    },
    appendMessage(message) {
      state.messages.push(message);
      index.append(message);
      return message;
    },
    removeMessageAt(position) {
      if (position < 0 || position >= state.messages.length) return null;
      const removed = state.messages.splice(position, 1)[0] || null;
      if (removed) index.remove(removed);
      return removed;
    },
    assistantMessageById(id) { return index.get(id); },
    rekeyAssistantMessage(message, nextId) {
      const previousId = message.id;
      message.id = nextId;
      index.rekey(message, previousId);
    },
  };
}

function extractRelayHandler(name, nextMarker) {
                                                  
  const marker = `relay.on('${name}', (f) => {`;
  let start = src.indexOf(marker);
  if (start < 0) {
                                                                                             
                                                                                           
                                                                                             
                                             
    const bind = src.match(new RegExp(`relay\\.on\\('${name.replace(/\./g, '\\.')}',\\s*([A-Za-z0-9_]+)\\s*\\)`));
    if (bind) {
      const fnStart = src.indexOf(`function ${bind[1]}(`);
      if (fnStart >= 0) start = fnStart;
    }
  }
  if (start < 0) throw new Error(`missing relay handler ${name}`);
  const end = src.indexOf(nextMarker, start);
  if (end < 0) throw new Error(`cannot bound relay handler ${name}`);
  return src.slice(start, end).trim();
}

function makeRelay() {
  return {
    handlers: {}, status: 'online', sent: [],
    on(name, fn) { this.handlers[name] = fn; },
    send(name, payload) { this.sent.push({ name, payload }); return true; },
  };
}

function sessionUpdatedHarness(state) {
  const relay = makeRelay();
  const handlerSrc = extractRelayHandler('session.updated', "// One slice of a chunked full-history delivery");
  const liveHelpers = [
    'const SESSION_FIELD_WIRE = {};',
    'const sessionFieldPending = new Map();',
    extractFunction('sessionFieldKey'),
    extractFunction('settleLegacySessionFieldUpdate'),
    extractFunction('shouldApplyLiveFrame'),
    extractFunction('applySessionLiveMeta'),
    extractFunction('noteMobileReplaySequence'),
  ].join('\n');
  const noop = () => {};
  const applySessionThinkingStart = (startedAt) => {
    if (startedAt == null || !state.streaming) return;
    const last = state.messages[state.messages.length - 1];
    if (last && last.role === 'assistant' && !last._closed && last.thinkingMs == null) {
      last.thinkingStartedAt = Math.min(last.thinkingStartedAt ?? Infinity, Number(startedAt));
    }
  };
  const markTurnFinalized = (turnId) => {
    if (turnId == null) return;
    state.finalizedTurnIds.add(turnId);
    if (state.activeTurnId === turnId) state.activeTurnId = null;
  };
  const isFinalizedTurn = (turnId) => turnId != null && state.finalizedTurnIds.has(turnId);
  const freezeThinkTime = (m) => {
    if (!m || m.thinkingMs != null) return;
    const start = m.thinkingStartedAt ?? m._thinkStart;
    if (start) m.thinkingMs = Math.max(0, Date.now() - start);
  };
  const fn = new Function(
    'relay', 'state', 'markDesktopAlive', 'requestDeckRender', 'flushQueueFor', 'canonicalEffort',
    'updateChatHeaderChips', 'refreshAgentsBadge', 'applySessionThinkingStart', 'markTurnFinalized',
    'isFinalizedTurn', 'freezeThinkTime', 'markCallsDone', 'cacheOpenMessages', 'setComposerStreaming',
    'clearStuckWatchdog', 'flushQueue',
    `${liveHelpers}\n${handlerSrc}\nreturn relay.handlers['session.updated'];`,
  )(relay, state, noop, noop, noop, (x) => x, noop, noop, applySessionThinkingStart,
    markTurnFinalized, isFinalizedTurn, freezeThinkTime, noop, noop, noop, noop, noop);
  return { fn, relay };
}

function historyHarness(state) {
  const relay = makeRelay();
  const handlerSrc = extractRelayHandler('session.history', "relay.on('delta', (f) => {");
  const liveHelpers = [
    extractFunction('shouldApplyLiveFrame'),
    extractFunction('applySessionLiveMeta'),
    extractFunction('noteMobileReplaySequence'),
  ].join('\n');
  const noop = () => {};
  const markTurnFinalized = (turnId) => {
    if (turnId == null) return;
    state.finalizedTurnIds.add(turnId);
    if (state.activeTurnId === turnId) state.activeTurnId = null;
  };
  const freezeThinkTime = (m) => {
    if (!m || m.thinkingMs != null) return;
    const start = m.thinkingStartedAt ?? m._thinkStart;
    if (start) m.thinkingMs = Math.max(0, Date.now() - start);
  };
  const hasPendingTurn = () => {
    if (state.streaming) return true;
    const last = state.messages[state.messages.length - 1];
    return !!(last && (last._local || (last.role === 'assistant' && !last._closed)));
  };
  const { replaceMessages } = indexedMessages(state);
  const fn = new Function(
    'relay', 'state', 'localStorage', 'markDesktopAlive', 'markSeen', 'clearTimeout', 'settleComposerPendingFromHistory',
    'normMsg', 'reconcileHistory', 'cacheOpenMessages', 'markSnapshotSettledForSeed', 'overlaySnapshotTail',
    'canonicalEffort', 'contextWindowForModel', 'isFinalizedTurn', 'setComposerStreaming',
    'applySessionThinkingStart', 'markTurnFinalized', 'freezeThinkTime', 'markCallsDone', 'hasPendingTurn',
    'updateChatHeaderChips', 'renderThread', 'reconcileWorkersRoster', 'replaceMessages',
    `${liveHelpers}\n${handlerSrc}\nreturn relay.handlers['session.history'];`,
  )(relay, state, { getItem: () => null, removeItem: () => {} }, noop, noop, noop, noop, (m) => ({ ...m, toolCalls: m.toolCalls || [] }),
    (local) => local, noop, (snap) => snap, () => false, (x) => x, () => 200000,
    (id) => id != null && state.finalizedTurnIds.has(id), noop, noop, markTurnFinalized,
    freezeThinkTime, noop, hasPendingTurn, noop, noop, noop, replaceMessages);
  return fn;
}

function baseState(openId = 's1') {
  return {
    openId,
    sessions: [{ id: 's1', streaming: false }],
    messages: [],
    streaming: false,
    activeTurnId: null,
    finalizedTurnIds: new Set(),
    histComplete: {},
    historyRevision: {},
    msgCache: {},
    _lastDeltaTs: {},
    _lastDeltaSequence: {},
    _histChunks: {},
    _pendingWhole: null,
    _histLoading: false,
    screen: 'chat',
  };
}

const LIVE_START = Date.now() - 2_000;

                                                                                
                                                                                     
{
  const state = baseState('other');
  const { fn } = sessionUpdatedHarness(state);
  fn({ sessionId: 's1', streaming: true, turnId: 'turn-1', thinkingStartedAt: LIVE_START });
  const meta = state.sessions[0];
  check(meta.turnId === 'turn-1', `background live metadata lost turnId (got ${String(meta.turnId)})`);
  check(meta.thinkingStartedAt === LIVE_START, `background live metadata lost thinkingStartedAt (got ${String(meta.thinkingStartedAt)})`);
  state.streaming = false; state.activeTurnId = null;
  state.messages = [{ id: 'a1', role: 'assistant', content: '', _closed: true, thinkingMs: null, toolCalls: [] }];
  const { assistantMessageById } = indexedMessages(state);
  const restore = new Function('state', 'isFinalizedTurn', 'assistantMessageById',
    `${extractFunction('plausibleThinkingStart')}\n${extractFunction('newestAssistantIndexByTimestamp')}\n${extractFunction('credibleActiveAssistantId')}\n${extractFunction('enforceActiveAssistantIdentity')}\n${extractFunction('shouldApplyLiveFrame')}\n${extractFunction('adoptThinkingStartedAt')}\n${extractFunction('restoreOpenLiveState')}\nreturn restoreOpenLiveState;`,
  )(state, (id) => id != null && state.finalizedTurnIds.has(id), assistantMessageById);
  restore({ ...meta, assistantId: 'a1' }, null);
  check(state.streaming === true && state.activeTurnId === 'turn-1',
    'navigation/open did not restore the authoritative active turn identity');
  check(state.messages[0]._closed !== true && state.messages[0].thinkingStartedAt === LIVE_START,
    `navigation/open did not restore the authoritative thinking epoch: ${JSON.stringify(state.messages[0])} meta=${JSON.stringify(meta)}`);
}

                                                                                  
                                                          
{
  const state = baseState();
  state.messages = [{ id: 'a1', role: 'assistant', content: '', _closed: false, thinkingStartedAt: LIVE_START, thinkingMs: null, toolCalls: [] }];
  const { fn } = sessionUpdatedHarness(state);
  fn({ sessionId: 's1', streaming: true, turnId: 'turn-1', thinkingStartedAt: LIVE_START });
  fn({ sessionId: 's1', streaming: false, turnId: 'turn-1' });
  fn({ sessionId: 's1', streaming: true, turnId: 'turn-1', thinkingStartedAt: LIVE_START });
  check(state.streaming === false, 'stale streaming:true revived a finalized turn');
  check(state.messages[0]._closed === true, 'terminal response did not stay closed');
  check(state.messages[0].thinkingMs != null, 'terminal response left an unfrozen thinking clock');
}

                                                                                  
                                                                         
{
  const state = baseState();
  state.streaming = true;
  state.activeTurnId = 'turn-new';
  state.messages = [{ id: 'a-new', role: 'assistant', content: '', _closed: false, thinkingStartedAt: LIVE_START, thinkingMs: null, toolCalls: [] }];
  const fn = historyHarness(state);
  fn({ sessionId: 's1', messages: [], partial: true, meta: { streaming: false } });
  check(state.activeTurnId === 'turn-new', 'id-less stale history discarded the newer active turn id');
  check(state.messages[0]._closed === false, 'id-less stale history closed the newer live assistant');
  check(state.messages[0].thinkingMs == null, 'id-less stale history froze the newer live thinking clock');
}

                                                                                     
{
  const store = new Map();
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const state = baseState();
  state.streaming = true; state.activeTurnId = 'turn-1';
  state.messages = [{ id: 'a1', role: 'assistant', content: '', _closed: false, thinkingStartedAt: LIVE_START, thinkingMs: null, toolCalls: [] }];
  const persist = new Function('state', 'localStorage', 'healRunawayRepetition', `const THREAD_LS_KEY = 'apex.openThread';\n${extractFunction('persistOpenThread')}\nreturn persistOpenThread;`)(state, localStorage, (x) => x);
  persist();
  const raw = JSON.parse(store.get('apex.openThread'));
  check(raw.msgs[0].closed === false, `persisted live assistant lost closed=false (got ${String(raw.msgs[0].closed)})`);
  check(raw.live && raw.live.turnId === 'turn-1' && raw.live.thinkingStartedAt === LIVE_START,
    'persisted live state lost its turn/request id or authoritative reasoning epoch');
  const normMsg = new Function(
    'healRunawayRepetition',
    `${extractFunction('plausibleThinkingStart')}\n${extractFunction('normalizeAssistantRoundBase')}\n${extractFunction('normMsg')}\nreturn normMsg;`,
  )((x) => x);
  const load = new Function('localStorage', 'normMsg', `const THREAD_LS_KEY = 'apex.openThread';\n${extractFunction('loadPersistedThread')}\nreturn loadPersistedThread;`)(localStorage, normMsg);
  const restored = load('s1');
  check(restored && restored[0].thinkingStartedAt === LIVE_START, `cold reload lost authoritative thinkingStartedAt: ${JSON.stringify(restored)}`);
  check(restored && restored[0]._closed === false, `cold reload converted a live assistant into settled history: ${JSON.stringify(restored)}`);
}

                                                                                
                                                              
{
  const state = baseState();
  state.streaming = true;
  state.messages = [{ id: 'a1', role: 'assistant', content: '', _closed: false, thinkingMs: null }];
  const ensureThinkTicker = () => { throw new Error('ticker must not arm without a reasoning epoch'); };
  const adoptThinkingStartedAt = () => { throw new Error('adopt must not run without a reasoning epoch'); };
  const apply = new Function('state', 'adoptThinkingStartedAt', 'ensureThinkTicker',
    `${extractFunction('applySessionThinkingStart')}\nreturn applySessionThinkingStart;`,
  )(state, adoptThinkingStartedAt, ensureThinkTicker);
  apply(null);
  check(state.messages[0].thinkingStartedAt == null && state.messages[0]._thinkStart == null,
    'streaming without reasoning evidence invented a thinking clock');
}

                                                                            
                                                                                
{
  const buildApplyDelta = (state) => {
    const noop = () => {};
    const { assistantMessageById, appendMessage, rekeyAssistantMessage } = indexedMessages(state);
    const freezeThinkTime = (m) => {
      if (!m || m.thinkingMs != null) return;
      const start = m.thinkingStartedAt ?? m._thinkStart;
      if (start) m.thinkingMs = Math.max(0, Date.now() - start);
    };
    const adoptThinkingStartedAt = new Function('state',
      `${extractFunction('plausibleThinkingStart')}\n${extractFunction('adoptThinkingStartedAt')}\nreturn adoptThinkingStartedAt;`)(state);
    return new Function(
      'state', 'isFinalizedTurn', 'clearStuckWatchdog', 'normMsg', 'freezeThinkTime', 'healRunawayRepetition',
      'adoptThinkingStartedAt', 'ensureThinkTicker', 'updateChatContextMeter', 'markCallsDone', 'armStuckWatchdog',
      'markTurnFinalized', 'cacheOpenMessages', 'setComposerStreaming', 'refreshRateLimitBanner', 'haptic',
      'showToast', 'clearRateLimit', 'flushQueue', 'renderThreadIncremental',
      'assistantMessageById', 'appendMessage', 'rekeyAssistantMessage', 'markPendingWholeSuperseded',
      'rollbackAssistantToRoundBase',
      `${extractFunction('applyDelta')}\nreturn applyDelta;`,
    )(state, () => false, noop, (m) => ({ thinking: '', thinkingMs: null, toolCalls: [], ...m }), freezeThinkTime, (x) => x,
      adoptThinkingStartedAt, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop, noop,
      assistantMessageById, appendMessage, rekeyAssistantMessage, noop, noop);
  };

  const timed = baseState();
  timed.streaming = true; timed.activeTurnId = 'turn-1';
  timed.messages = [{ id: 'a1', role: 'assistant', content: 'partial', thinking: 'reason', _closed: false,
    thinkingStartedAt: LIVE_START, _thinkStart: LIVE_START, thinkingMs: null, toolCalls: [] }];
  const applyTimed = buildApplyDelta(timed);
  applyTimed({ sessionId: 's1', kind: 'reset', turnId: 'turn-1', msgId: 'a1' });
  applyTimed({ sessionId: 's1', kind: 'thinking', turnId: 'turn-1', msgId: 'a1', text: 'retry reasoning' });
  check(timed.messages[0].thinkingStartedAt === LIVE_START && timed.messages[0]._thinkStart === LIVE_START,
    'same-assistant reset/retry discarded the authoritative reasoning epoch');

  const untimed = baseState();
  untimed.streaming = true; untimed.activeTurnId = 'turn-old';
  untimed.messages = [{ id: 'a-old', role: 'assistant', content: '', thinking: '', _closed: false,
    thinkingStartedAt: null, _thinkStart: null, thinkingMs: null, toolCalls: [] }];
  const applyUntimed = buildApplyDelta(untimed);
  applyUntimed({ sessionId: 's1', kind: 'thinking', turnId: 'turn-old', msgId: 'a-old', text: 'legacy reasoning' });
  check(untimed.messages[0].thinkingStartedAt == null && untimed.messages[0]._thinkStart == null,
    'epoch-less thinking delta invented a local Date.now clock');
}

                                                                              
                                                                          
                                                                               
                                                  
{
  const state = baseState();
  state.desktop = 'online'; state.streaming = true; state.activeTurnId = 'turn-1'; state.pendingAtts = [];
  state.messages = [{ id: 'a1', role: 'assistant', content: 'before ', _closed: false, thinking: '', thinkingMs: 10, toolCalls: [] }];
  const composerInput = { value: 'change direction', disabled: false };
  let payload = null;
  const acked = [];
  const relay = { ackOutbound: (id) => acked.push(id) };
  const { appendMessage } = indexedMessages(state);
  const steerRuntime = new Function(
    'state', 'composerInput', 'relay', 'showToast', 'haptic', 'autoGrow',
    'renderAttChips', 'updateSendEnabled', 'renderQueueChips', 'sendMessageFrame', 'localMsg',
    'setComposerStreaming', 'renderThreadIncremental', 'appendMessage',
    'freezeThinkTime', 'markCallsDone', 'normMsg', 'setTimeout', 'clearTimeout',
    `const DELIVERY_TIMEOUT_MS = 10000;
const RELAY_SEND_OVERSIZE = 'oversize';
const RELAY_QUEUE_FULL = 'queue-full';
const deliveryPending = new Map();
${extractFunction('beginDeliveryWait')}
${extractFunction('settleDeliveryFrame')}
${extractFunction('appendChronologicalUserTurn')}
${extractFunction('appendProvisionalAssistantSegment')}
${extractFunction('sendLiveSteer')}
${extractFunction('onSteerNow')}
return { onSteerNow, settleDeliveryFrame };`,
  )(state, composerInput, relay, () => {}, () => {}, () => {}, () => {}, () => {}, () => {},
    (p) => { payload = p; return 'send-1'; }, (m) => ({ id: 'u-steer', _local: true, ...m }), () => {}, () => {}, appendMessage,
    () => {}, () => {}, (m) => ({ id: 'a-provisional', thinking: '', thinkingMs: null, toolCalls: [], ...m }),
    setTimeout, clearTimeout);
  steerRuntime.onSteerNow();
  check(payload && payload.mode === 'steer' && payload.turnId === 'turn-1' && payload.liveRequestId === 'turn-1',
    'text steer did not retain turnId/liveRequestId');
  check(state.messages.length === 1 && composerInput.value === 'change direction',
    'text steer changed chronology before the desktop ACK');
  steerRuntime.settleDeliveryFrame({ t: 'send.ack', id: 'wrong-send', ok: true, accepted: true });
  check(state.messages.length === 1, 'uncorrelated send.ack accepted the text steer');
  steerRuntime.settleDeliveryFrame({ t: 'send.ack', id: 'send-1', deliveryId: 'send-1', ok: true, accepted: true });
  check(state.messages.length === 3 && state.messages[1].steered === true && state.messages[2]._provisional === true,
    'correlated send.ack did not append the steered user + provisional assistant chronology');
  check(acked.includes('send-1') && state._steerDelivery === null,
    'correlated send.ack did not retire the real steer delivery');
  check(state.activeTurnId === 'turn-1' && state.streaming === true, 'text steer ended or replaced the live request');

  const freezeThinkTime = (m) => {
    if (!m || m.thinkingMs != null) return;
    const start = m.thinkingStartedAt ?? m._thinkStart;
    if (start) m.thinkingMs = Math.max(0, 5000 - start);
  };
  const deltaMessages = indexedMessages(state);
  const applyDelta = new Function(
    'state', 'isFinalizedTurn', 'clearStuckWatchdog', 'normMsg', 'freezeThinkTime', 'healRunawayRepetition',
    'adoptThinkingStartedAt', 'ensureThinkTicker', 'updateChatContextMeter', 'markCallsDone', 'armStuckWatchdog',
    'markTurnFinalized', 'cacheOpenMessages', 'setComposerStreaming', 'refreshRateLimitBanner', 'haptic',
    'showToast', 'clearRateLimit', 'flushQueue', 'renderThreadIncremental',
    'assistantMessageById', 'appendMessage', 'rekeyAssistantMessage', 'markPendingWholeSuperseded',
    'rollbackAssistantToRoundBase',
    `${extractFunction('applyDelta')}\nreturn applyDelta;`,
  )(state, () => false, () => {}, (m) => ({ thinking: '', thinkingMs: null, toolCalls: [], ...m }), freezeThinkTime, (x) => x,
    new Function('state', `${extractFunction('plausibleThinkingStart')}\n${extractFunction('adoptThinkingStartedAt')}\nreturn adoptThinkingStartedAt;`)(state),
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {},
    () => {}, () => {}, () => {}, deltaMessages.assistantMessageById,
    deltaMessages.appendMessage, deltaMessages.rekeyAssistantMessage, () => {}, () => {});
  applyDelta({ sessionId: 's1', kind: 'steer', turnId: 'turn-1', msgId: 'a2', assistantMessageId: 'a2', injected: true, text: 'change direction' });
  check(state.messages[0]._closed === true && state.messages[0].thinkingMs != null,
    'injected steer left the pre-steer assistant/timer live');
  check(state.messages[1].role === 'user' && state.messages[1].steered === true,
    'injected steer lost or reordered the steered user row');
  check(state.messages[2] && state.messages[2].role === 'assistant' && state.messages[2].id === 'a2' && state.messages[2]._closed === false,
    'injected steer did not open the new canonical assistant segment');
  check(state.messages.filter((m) => m.role === 'user' && m.steered).length === 1,
    'injected steer duplicated the optimistic user row');
  applyDelta({ sessionId: 's1', kind: 'thinking', turnId: 'turn-1', msgId: 'a2', thinkingStartedAt: 2000, text: '' });
  applyDelta({ sessionId: 's1', kind: 'chunk', turnId: 'turn-1', msgId: 'a2', text: 'after' });
  check(state.messages[2].content === 'after', `post-steer delta missed new assistant (got ${state.messages[2].content})`);
  check(state.messages[2].thinkingStartedAt === 2000,
    `post-steer timer did not use the new authoritative epoch (got ${state.messages[2].thinkingStartedAt})`);
  const settledThinkingMs = state.messages[2].thinkingMs;
  applyDelta({ sessionId: 's1', kind: 'steer', turnId: 'turn-1', msgId: 'a2', assistantMessageId: 'a2', injected: true, text: 'change direction' });
  check(state.messages[2].content === 'after' && state.messages[2].thinkingStartedAt === 2000 && state.messages[2].thinkingMs === settledThinkingMs,
    'replayed injected-steer frame erased already-streamed content or authoritative timer state');
  check(state.messages.filter((m) => m.role === 'assistant').length === 2,
    'steer did not preserve desktop assistant-segment chronology');
  check(/function openQueueChipSheet\(q\)[\s\S]*?sendLiveSteer\(q\.text, atts,/.test(src)
    && /function sendLiveSteer\([\s\S]*?mode: 'steer',[\s\S]{0,220}?liveRequestId: state\.activeTurnId/.test(src),
    'queued-chip Steer now omitted the active turn/request identity');
}

                                                                                  
                                                                      
{
  const state = baseState();
  state.desktop = 'online'; state.streaming = true; state.activeTurnId = 'turn-1';
  state.queue = [{ id: 'q1', text: 'next', atts: [] }];
  state.queuesBySession = {}; state.messages = [];
  const relay = makeRelay();
  const stop = new Function('state', 'relay', 'haptic', 'clearStuckWatchdog', 'setComposerStreaming',
    'markTurnFinalized', 'freezeThinkTime', 'markCallsDone', 'cacheOpenMessages',
    'renderThreadIncremental', 'updateChatHeaderChips', 'refreshAgentsBadge', 'requestDeckRender',
    'RELAY_SEND_OVERSIZE', 'RELAY_QUEUE_FULL', 'showToast',
    'setSheetLocked', 'beginDeliveryWait', 'closeStopSheet', 'commitStoppedTurn',
    `${extractFunction('onStop')}\nreturn onStop;`,
  )(state, relay, () => {}, () => {}, () => {}, (id) => { state.activeTurnId = state.activeTurnId === id ? null : state.activeTurnId; },
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {}, () => {},
    'oversize', 'queue-full', () => {},
    () => {}, (_id, opts) => opts.onAck(), () => {}, (_sid, turnId) => {
      state.streaming = false;
      state._stopTs = Date.now();
      if (state.activeTurnId === turnId) state.activeTurnId = null;
    });
  stop();
  check(state.streaming === false, 'Stop left the local working state active');
  check(state.activeTurnId == null, 'Stop left the active turn identity open');
  check(state.queue.length === 1, 'Stop deleted queued next-turn work');
  check(relay.sent.length === 1 && relay.sent[0].name === 'session.stop', 'Stop did not send exactly one session.stop frame');

  let sends = 0;
  const flush = new Function(
    'state', 'relay', 'sendMessageFrame', 'renderQueueChips', 'localMsg', 'setComposerStreaming', 'renderThread',
    `${extractFunction('flushQueue')}\nreturn flushQueue;`,
  )(state, relay, () => { sends++; return true; }, () => {}, (m) => m, () => {}, () => {});
  flush();
  check(sends === 0 && state.queue.length === 1, 'Stop auto-flushed or removed queued work during the stop-suppression window');
}

                                                                          
                                                                                   
{
  const state = baseState();
  state.streaming = true; state.activeTurnId = 'turn-new';
  state.finalizedTurnIds.add('turn-old');
  state.messages = [
    { id: 'a-old', role: 'assistant', content: 'old', _closed: true, thinkingMs: 5, toolCalls: [] },
    { id: 'a-new', role: 'assistant', content: '', _closed: false, thinkingStartedAt: LIVE_START, thinkingMs: null, toolCalls: [] },
  ];
  const noop = () => {};
  const markTurnFinalized = (id) => {
    if (id == null) return;
    state.finalizedTurnIds.add(id);
    if (state.activeTurnId === id) state.activeTurnId = null;
  };
  const deltaMessages = indexedMessages(state);
  const applyDelta = new Function(
    'state', 'isFinalizedTurn', 'clearStuckWatchdog', 'normMsg', 'freezeThinkTime', 'healRunawayRepetition',
    'adoptThinkingStartedAt', 'ensureThinkTicker', 'updateChatContextMeter', 'markCallsDone', 'armStuckWatchdog',
    'markTurnFinalized', 'cacheOpenMessages', 'setComposerStreaming', 'refreshRateLimitBanner', 'haptic',
    'showToast', 'clearRateLimit', 'flushQueue', 'renderThreadIncremental',
    'assistantMessageById', 'appendMessage', 'rekeyAssistantMessage', 'markPendingWholeSuperseded',
    'rollbackAssistantToRoundBase',
    `${extractFunction('applyDelta')}\nreturn applyDelta;`,
  )(state, (id) => id != null && state.finalizedTurnIds.has(id), noop,
    (m) => ({ thinking: '', thinkingMs: null, toolCalls: [], ...m }), noop, (x) => x,
    noop, noop, noop, noop, noop, markTurnFinalized, noop, noop, noop, noop, noop, noop, noop, noop,
    deltaMessages.assistantMessageById, deltaMessages.appendMessage, deltaMessages.rekeyAssistantMessage,
    noop, noop);
  applyDelta({ sessionId: 's1', kind: 'done', turnId: 'turn-old', msgId: 'a-old' });
  check(state.streaming === true && state.activeTurnId === 'turn-new',
    'late done from an older finalized turn stopped the newer live turn');
  check(state.messages[1]._closed === false && state.messages[1].thinkingMs == null,
    'late done from an older finalized turn settled the newer assistant');

  state.activeTurnId = null;                                                             
  const { fn } = sessionUpdatedHarness(state);
  fn({ sessionId: 's1', streaming: false, turnId: 'turn-old' });
  check(state.streaming === true,
    'old finalized terminal rewound the optimistic pre-ack live window');
}

                                                                               
                                                                               
{
  const state = baseState();
  state.sessions[0].streaming = true;
  state.streaming = true;
  state.activeTurnId = null;
  state._composerSendPending = { id: 'send-new' };
  state.messages = [
    { id: 'u-new', role: 'user', content: 'fresh send', _local: true, _closed: true, toolCalls: [] },
    { id: 'a-new', role: 'assistant', content: 'new live', _closed: false, thinkingStartedAt: 2000, thinkingMs: null, toolCalls: [] },
  ];
  const fn = historyHarness(state);
  fn({
    sessionId: 's1', messages: [], partial: true,
    meta: { streaming: false, lastTurnId: 'turn-old', lastAssistantId: 'a-old' },
  });
  check(state.streaming === true && state.activeTurnId == null,
    'stale idle history ended the anonymous optimistic live window');
  check(state.messages[1]._closed === false && state.messages[1].thinkingMs == null,
    'stale idle history settled the new optimistic assistant');
  check(state.sessions[0].streaming === true,
    'stale idle history rewound the sessions-deck live metadata');
}

                                                                              
                                                                                    
{
  const state = baseState();
  state.historyRevision.s1 = 5;
  state.messages = [{ id: 'old', role: 'assistant', content: 'keep until newer tombstone', _closed: true, toolCalls: [] }];
  state.msgCache.s1 = state.messages.slice();
  const fn = historyHarness(state);
  fn({ sessionId: 's1', messages: [], complete: true, partial: false, tombstone: true, historyRevision: 4 });
  check(state.messages.length === 1 && state.historyRevision.s1 === 5,
    'stale history tombstone erased a newer transcript revision');
  fn({ sessionId: 's1', messages: [], complete: true, partial: false, tombstone: true, historyRevision: 6 });
  check(state.messages.length === 0 && state.msgCache.s1.length === 0,
    'newer history tombstone did not clear live and cached transcript rows');
  check(state.histComplete.s1 === true && state.historyRevision.s1 === 6,
    'newer history tombstone did not advance the complete revision state');
}

check(/function setComposerStreaming\(on\)[\s\S]*?else \{[\s\S]{0,220}?\/\/ Terminal state is synchronous\.[\s\S]{0,220}?stopThinkTicker\(\)/.test(src),
  'terminal composer state does not stop the reasoning ticker synchronously');
check(!/if \(isWorking\(meta\)\) \{ state\.streaming = true; \}/.test(src),
  'workersActive still fakes a main-turn streaming/Stop state on open');

if (failures.length) {
  console.error(`check-mobile-live-state: FAIL (${failures.length})`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

console.log('check-mobile-live-state: OK (10 deterministic live-state traces)');
