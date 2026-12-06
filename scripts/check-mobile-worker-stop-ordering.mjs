import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const phone = read('mobile-portal/web/app.js');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');

const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const paramsStart = source.indexOf('(', start);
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
}

function relayHandlerSource(name, nextName) {
  const start = phone.indexOf(`relay.on('${name}', (f) => {`);
  const end = phone.indexOf(`relay.on('${nextName}', (f) => {`, start + 1);
  return start >= 0 && end > start ? phone.slice(start, end).trim() : '';
}

                                                                                  
need(/const pendingWorkerStops = new Map\(\)/.test(phone),
  'phone must track pending worker stops independently of roster row objects');
need(/function requestWorkerStop\(worker\)/.test(phone),
  'phone must route Stop through one idempotent request helper');
need(/if \(pendingWorkerStops\.has\(worker\.agentId\)\) return/.test(phone),
  'repeat Stop taps must no-op while the first request is pending');
need(/if \(worker\.done\) return/.test(phone),
  'a detached or delayed Stop control must no-op after terminal settlement');
need(/requestedAt:\s*Date\.now\(\)/.test(phone)
  && /setTimeout\(\(\) => \{[\s\S]{0,140}relay\.send\('sessions\.list'\)/.test(
    functionSource(phone, 'requestWorkerStop')),
  'lost Stop ACKs must trigger an authoritative roster refresh');
need(/relay\.on\('worker\.action\.result'/.test(phone),
  'phone must reconcile typed worker action acknowledgements');
need(/f\.code === 'worker-not-running'[\s\S]{0,180}f\.code === 'worker-not-found'[\s\S]{0,180}f\.code === 'conflict'[\s\S]{0,180}f\.code === 'not_found'/.test(phone),
  'typed and relay-mapped terminal worker results must settle stale phone rows without a second error');
need(/result\?\.code === 'worker-not-running' \? 'conflict'/.test(portal)
  && /result\?\.code === 'worker-not-found' \? 'not_found'/.test(portal),
  'guard must follow the real relay error-code translation used by the phone');
need(/function reconcileWorkersRoster\(sessionId, workers\)/.test(phone),
  'phone must retire local rows missing from the authoritative live roster');
need(/pendingWorkerStops\.delete\(id\)/.test(phone),
  'terminal or absent roster rows must clear pending Stop state');
need(/disabled:\s*stopping/.test(phone) && /stopping \? 'Stopping' : 'Stop'/.test(phone),
  'Stop control must visibly disable while pending');
need(/const working = state\.streaming \|\| count > 0/.test(phone),
  'worker badge must not stay active from a stale pre-ACK backend count');
need(/job\.termination\?\.kind === 'operator'[\s\S]{0,220}ok:\s*true/.test(main),
  'backend repeated Stop must ACK an already operator-stopped worker idempotently');
need(/this\.reply\(f, 'worker\.action\.result'/.test(portal),
  'relay must continue returning typed worker action results');
need(/reconcileWorkersRoster\(f\.sessionId, f\.workers\)/.test(
  relayHandlerSource('session.updated', 'history.chunk')),
  'session updates must pass authoritative rosters through reconciliation');

                                                                                  
                                                                                 
const stopSheetSource = functionSource(phone, 'openStopSheet');
const stopNowSource = functionSource(phone, 'onStop');
const stopAfterSource = functionSource(phone, 'sendStopAfterTool');
const liveOwnerSource = functionSource(phone, 'isLiveStopOwner');
need(/const ownerSessionId = state\.openId;[\s\S]{0,100}const ownerTurnId = state\.activeTurnId;/.test(stopSheetSource)
  && /onStop\(ownerSessionId, ownerTurnId\)/.test(stopSheetSource)
  && /sendStopAfterTool\(ownerSessionId, ownerTurnId\)/.test(stopSheetSource),
  'Stop sheet actions must capture and pass their opening sessionId + turnId');
need(/const sameSession = String\(state\.openId \|\| ''\) === String\(sid \|\| ''\);/.test(stopNowSource)
  && /if \(!state\.streaming \|\| !sameSession \|\| !sameTurn\)/.test(stopNowSource)
  && /if \(!isLiveStopOwner\(state, sid, turnId\)/.test(stopAfterSource),
  'both Stop actions must no-op and dismiss when their captured owner is stale');
need(/closeStopSheet\(\)/.test(functionSource(phone, 'openChat'))
  && /closeStopSheet\(\)/.test(functionSource(phone, 'setComposerStreaming')),
  'session transitions and terminal composer state must close a stale Stop sheet');
if (liveOwnerSource) {
  try {
    const owner = { openId: 'sA', streaming: true, activeTurnId: 'tA' };
    const isLive = vm.runInNewContext(`(${liveOwnerSource})`, {});
    need(isLive(owner, 'sA', 'tA') === true, 'the opening turn must own its Stop sheet');
    owner.activeTurnId = 'tB';
    need(isLive(owner, 'sA', 'tA') === false, 'open-A -> newer-turn -> tap must no-op');
    owner.openId = 'sB';
    need(isLive(owner, 'sA', 'tB') === false, 'open-A -> session switch -> tap must no-op');
    owner.openId = 'sA'; owner.activeTurnId = 'tA'; owner.streaming = false;
    need(isLive(owner, 'sA', 'tA') === false, 'terminal owner -> tap must no-op');
  } catch (error) {
    failures.push(`Stop-sheet ownership runtime failed: ${error instanceof Error ? error.message : String(error)}`);
  }
} else {
  failures.push('could not extract Stop-sheet ownership seam');
}

need(/function visibleWorkersActive\(session, pendingStops = pendingWorkerStops\)/.test(phone)
  && /const workerCount = busy\.reduce\(\(sum, s\) => sum \+ visibleWorkersActive\(s\), 0\)/.test(phone)
  && /function isWorking\(s\) \{ return !!\(s && \(s\.streaming \|\| visibleWorkersActive\(s\) > 0\)\); \}/.test(phone),
  'header/deck activity must derive roster count minus pending Stops for every session');

const workerSeamNames = [
  'workerSettlementKey',
  'filterSettledWorkers',
  'settleWorkerInSession',
  'visibleWorkersActive',
  'settleWorkerTerminal',
  'reconcileWorkersRosterState',
  'applyWorkerActionResult',
];
const workerSeamSources = Object.fromEntries(workerSeamNames.map((name) => [name, functionSource(phone, name)]));
need(workerSeamNames.every((name) => !!workerSeamSources[name]),
  'worker reconciliation must expose dependency-safe roster and action-result seams');

function workerRuntimeFixture(state, pendingWorkerStops, overrides = {}) {
  const context = vm.createContext({ state, pendingWorkerStops });
  const declarations = workerSeamNames.map((name) => workerSeamSources[name]).join('\n');
  new vm.Script(`const settledWorkerKeys = new Set();
${declarations}
globalThis.__workerSeams = {
  filterSettledWorkers,
  settleWorkerInSession,
  visibleWorkersActive,
  reconcileWorkersRosterState,
  applyWorkerActionResult,
};`).runInContext(context);
  const seams = context.__workerSeams;
  const runtime = {
    state,
    pendingWorkerStops,
    filterSettledWorkers: seams.filterSettledWorkers,
    settleWorkerInSession: seams.settleWorkerInSession,
    agentList: () => state.agentOrder.map((id) => state.agents[id]).filter(Boolean),
    refreshAgentsBadge: () => {},
    fillAgentsSheet: () => {},
    relay: { send: () => true },
    markDesktopAlive: () => {},
    showToast: () => {},
    requestDeckRender: () => {},
    now: () => Date.now(),
    ...overrides,
  };
  return { seams, runtime };
}

if (workerSeamNames.every((name) => !!workerSeamSources[name])) {
  const state = {
    openId: 's1',
    agents: { w1: { agentId: 'w1', phase: 'Stopping', done: false, events: [] } },
    agentOrder: ['w1'],
    sessions: [{ id: 's1', workersActive: 1, workers: [{ id: 'w1' }] }],
  };
  const pendingWorkerStops = new Map([['w1', { sessionId: 's1' }]]);
  try {
    const { seams, runtime } = workerRuntimeFixture(state, pendingWorkerStops);
    const first = seams.reconcileWorkersRosterState(runtime, 's1', []);
    const second = seams.reconcileWorkersRosterState(runtime, 's1', [{ id: 'w1', phase: 'running' }]);
    need(state.agents.w1.done === true && state.agents.w1.phase === 'Stopped',
      'empty authoritative roster must settle a pending local worker');
    need(!pendingWorkerStops.has('w1'),
      'empty authoritative roster must clear pending Stop state');
    need(first.length === 0 && second.length === 0
      && state.sessions[0].workersActive === 0 && state.sessions[0].workers.length === 0,
      'settled worker tombstones must stay monotonic across stale authoritative rosters');
  } catch (error) {
    failures.push(`worker roster reconciliation runtime failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  const retryState = {
    openId: 's1',
    agents: { w2: { agentId: 'w2', phase: 'Stopping', done: false, events: [] } },
    agentOrder: ['w2'],
    sessions: [{ id: 's1', workersActive: 1, workers: [{ id: 'w2' }] }],
  };
  const retryPending = new Map([['w2', {
    sessionId: 's1',
    previousPhase: 'Working',
    requestedAt: Date.now() - 6000,
  }]]);
  try {
    const { seams, runtime } = workerRuntimeFixture(retryState, retryPending);
    seams.reconcileWorkersRosterState(runtime, 's1', [{ id: 'w2', phase: 'running' }]);
    need(!retryPending.has('w2') && retryState.agents.w2.done === false,
      'an authoritative still-running roster must release a stale Stop latch for retry');
  } catch (error) {
    failures.push(`stale Stop retry reconciliation failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const requestStopSource = functionSource(phone, 'requestWorkerStop');
const beginDeliverySource = functionSource(phone, 'beginDeliveryWait');
const settleDeliverySource = functionSource(phone, 'settleDeliveryFrame');
need(!!beginDeliverySource && !!settleDeliverySource,
  'worker Stop guard must execute the real correlated delivery-wait helpers');
if (requestStopSource && beginDeliverySource && settleDeliverySource) {
  const pendingWorkerStops = new Map();
  const worker = { agentId: 'w1', phase: 'Working' };
  let sends = 0;
  const ackedOutbound = [];
  const context = {
    pendingWorkerStops,
    worker,
    state: { openId: 's1' },
    sendWorkerControl: () => { sends += 1; return 'worker-stop-1'; },
    refreshAgentsBadge: () => {},
    fillAgentsSheet: () => {},
    requestDeckRender: () => {},
    relay: {
      send: () => true,
      ackOutbound: (id) => ackedOutbound.push(String(id)),
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    DELIVERY_TIMEOUT_MS: 12_000,
    RELAY_SEND_OVERSIZE: 'oversize',
    RELAY_QUEUE_FULL: 'queue-full',
  };
  try {
    vm.createContext(context);
    const declarations = [
      'const deliveryPending = new Map();',
      beginDeliverySource,
      settleDeliverySource,
      requestStopSource,
      'requestWorkerStop(worker);',
      'requestWorkerStop(worker);',
      'globalThis.__deliveryPending = deliveryPending;',
      'globalThis.__settleDeliveryFrame = settleDeliveryFrame;',
    ].join('\n');
    new vm.Script(declarations).runInContext(context);
    need(sends === 1, 'double Stop must send exactly one worker.stop frame');
    need(worker.phase === 'Stopping' && pendingWorkerStops.has('w1'),
      'first Stop must enter one visible pending state');
    need(context.__deliveryPending.has('worker-stop-1'),
      'worker Stop must register its real correlated delivery wait');

    context.__settleDeliveryFrame({ t: 'send.ack', id: 'worker-stop-1', ok: true });
    context.__settleDeliveryFrame({ t: 'worker.action.result', id: 'different-stop', ok: true });
    need(context.__deliveryPending.has('worker-stop-1') && ackedOutbound.length === 0,
      'wrong frame type or request id must not settle a worker Stop');
    context.__settleDeliveryFrame({ t: 'worker.action.result', id: 'worker-stop-1', ok: true });
    need(!context.__deliveryPending.has('worker-stop-1')
      && ackedOutbound.join(',') === 'worker-stop-1',
      'only the matching worker.action.result may settle the Stop delivery');
  } catch (error) {
    failures.push(`worker Stop request runtime failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const actionResultHandler = relayHandlerSource('worker.action.result', 'session.updated');
need(actionResultHandler.includes('applyWorkerActionResult(workerSettlementRuntime(), f)'),
  'worker.action.result must delegate to the dependency-safe reconciliation seam');
if (workerSeamNames.every((name) => !!workerSeamSources[name])) {
  const state = {
    openId: 's1',
    agents: { w1: { agentId: 'w1', phase: 'Stopping', done: false } },
    agentOrder: ['w1'],
    sessions: [{ id: 's1', workersActive: 1, workers: [{ id: 'w1' }] }],
    _agentsSheetOpen: false,
  };
  const pendingWorkerStops = new Map([['w1', { sessionId: 's1', previousPhase: 'Working' }]]);
  const sent = [];
  const toasts = [];
  try {
    const { seams, runtime } = workerRuntimeFixture(state, pendingWorkerStops, {
      relay: { send(name) { sent.push(name); return true; } },
      showToast: (...args) => toasts.push(args),
    });
    const terminalFrame = { action: 'stop', workerId: 'w1', sessionId: 's1', ok: false, code: 'conflict' };
    seams.applyWorkerActionResult(runtime, terminalFrame);
    seams.applyWorkerActionResult(runtime, terminalFrame);
    need(state.agents.w1.done === true && state.agents.w1.phase === 'Stopped',
      'relay-mapped conflict must settle the phone worker row');
    need(state.sessions[0].workersActive === 0 && state.sessions[0].workers.length === 0,
      'terminal Stop result must remove the worker from the phone session header count');
    need(!pendingWorkerStops.has('w1') && toasts.length === 0 && sent.filter((name) => name === 'sessions.list').length === 2,
      'terminal Stop results must stay idempotent, error-free, and refresh authoritative sessions');

    const rejectedState = {
      openId: 's1',
      agents: { w2: { agentId: 'w2', phase: 'Stopping', done: false } },
      agentOrder: ['w2'],
      sessions: [{ id: 's1', workersActive: 1 }],
      _agentsSheetOpen: false,
    };
    const rejectedPending = new Map([['w2', { sessionId: 's1', previousPhase: 'Working' }]]);
    const rejectedToasts = [];
    const rejected = workerRuntimeFixture(rejectedState, rejectedPending, {
      showToast: (...args) => rejectedToasts.push(args),
    });
    need(rejected.seams.visibleWorkersActive(rejectedState.sessions[0], rejectedPending) === 0,
      'pending Stop interval must hide a count-only worker immediately');
    rejected.seams.applyWorkerActionResult(rejected.runtime, {
      action: 'stop', workerId: 'w2', sessionId: 's1', ok: false, code: 'denied', error: 'no',
    });
    need(rejectedPending.size === 0
      && rejectedState.agents.w2.phase === 'Working'
      && rejected.seams.visibleWorkersActive(rejectedState.sessions[0], rejectedPending) === 1
      && rejectedToasts.length === 1,
      'rejected Stop must exactly restore the derived count and prior row phase');
  } catch (error) {
    failures.push(`worker action-result runtime failed: ${error instanceof Error ? error.message : String(error)}`);
  }
} else {
  failures.push('could not extract worker action-result seam for runtime verification');
}

                                                                                  
                                                                                  
need(/function appendChronologicalUserTurn\(message\)/.test(phone),
  'phone must have one chronological user-turn append helper');
need(/m\._closed = true;[\s\S]{0,180}appendMessage\(message\)/.test(
  functionSource(phone, 'appendChronologicalUserTurn')),
  'chronological append must settle the preceding assistant before adding the user');
need(/function onSteerNow\(\)[\s\S]*?appendChronologicalUserTurn\(localMsg\(/.test(phone),
  'live steer must use the chronological user-turn boundary');
need(/function onSend\(\)[\s\S]*?appendChronologicalUserTurn\(msg\)/.test(phone),
  'fresh send must also settle any stale open assistant before optimistic paint');
need(/appendChronologicalUserTurn\(localMsg\(\{ role: 'user', content: text, steered: true \}\)\);[\s\S]{0,120}appendProvisionalAssistantSegment\(\)/.test(phone),
  'live steer must open its new assistant segment in the same paint');
need(/function flushQueue\(\)[\s\S]*?appendChronologicalUserTurn\(localMsg\(/.test(phone),
  'queued image/text delivery must use the same chronological boundary');
need(/tail\._provisional[\s\S]{0,220}rekeyAssistantMessage\(next, nextAssistantId\)/.test(phone),
  'canonical steer must adopt the provisional assistant instead of duplicating it');

                                                                                   
const appendSource = functionSource(phone, 'appendChronologicalUserTurn');
if (appendSource) {
  const state = { messages: [{ id: 'a1', role: 'assistant', content: 'prior reply', _closed: false }] };
  const context = {
    state,
    appendMessage: (message) => { state.messages.push(message); return message; },
    freezeThinkTime: () => {},
    markCallsDone: () => {},
  };
  try {
    vm.runInNewContext(`(${appendSource})({ id: 'u1', role: 'user', content: 'new note' })`, context);
    need(state.messages.map((message) => message.id).join(',') === 'a1,u1',
      'chronological helper must preserve assistant,user order');
    need(state.messages[0]._closed === true,
      'chronological helper must settle the prior assistant');
  } catch (error) {
    failures.push(`chronological helper runtime failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length) {
  console.error('check-mobile-worker-stop-ordering: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

console.log('check-mobile-worker-stop-ordering: PASS (idempotent Stop, truthful roster, chronological user boundary)');
