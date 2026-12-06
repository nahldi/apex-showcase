#!/usr/bin/env node
                                                                   
  
                                                                
                                                                         
                                   
  
                                                                            
                                                                              
                                                                               
                                                                         
                                                                               
                                                                          
                                                                                
                                                               
                                                                              
                                               
                                                                                
                                                            
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { AsyncLocalStorage } from 'node:async_hooks';
import requireCrypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const portalSource = read('electron/mobilePortal.ts');
const phoneAppSource = read('mobile-portal/web/app.js');
const secureFrameSource = read('electron/secureFrame.ts');
const mobileSecureFrameSource = read('electron/mobileSecureFrame.ts');

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function matchBrace(source, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`unterminated block at offset ${open}`);
}

                                                                                   
function balancedBlock(source, needle) {
  const start = source.indexOf(needle);
  if (start < 0) throw new Error(`missing source seam: ${needle}`);
  const open = source.indexOf('{', start);
  if (open < 0) throw new Error(`missing opening brace: ${needle}`);
  return source.slice(start, matchBrace(source, open) + 1);
}

                                                                                 
function methodBlock(source, needle) {
  const start = source.indexOf(needle);
  if (start < 0) throw new Error(`missing source seam: ${needle}`);
  let parenDepth = 0;
  let index = start;
  while (index < source.length) {
    const char = source[index];
    if (char === '(') parenDepth += 1;
    else if (char === ')') parenDepth -= 1;
    else if (char === '{' && parenDepth === 0) {
      let back = index - 1;
      while (back >= 0 && /\s/.test(source[back])) back -= 1;
      const previous = source[back];
      if (previous === ':' || previous === '<' || previous === ',' || previous === '|' || previous === '&') {
        index = matchBrace(source, index) + 1;
        continue;
      }
      return source.slice(start, matchBrace(source, index) + 1);
    }
    index += 1;
  }
  throw new Error(`missing declaration body: ${needle}`);
}

function optionalMethodBlock(source, needle) {
  try { return methodBlock(source, needle); }
  catch { return ''; }
}

function compile(source) {
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

function loadModule(source, requireImpl) {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    require: requireImpl,
    Buffer,
    URL,
    fetch,
    AbortSignal,
  }, { filename: 'portal-final-edges.guard.cjs' });
  return module.exports;
}

const secureFrame = loadModule(secureFrameSource, (id) => {
  if (id === 'node:crypto') return requireCrypto;
  throw new Error(`unexpected secure-frame dependency: ${id}`);
});
const mobileSecure = loadModule(mobileSecureFrameSource, (id) => {
  if (id === 'node:crypto') return requireCrypto;
  if (id === './secureFrame.js') return secureFrame;
  throw new Error(`unexpected mobile-secure dependency: ${id}`);
});

class SocketMock {
  constructor(url = '') {
    this.url = String(url);
    this.readyState = 1;
    this.bufferedAmount = 0;
    this.sent = [];
    this.closed = false;
    this.closeCode = null;
  }
  send(value) { this.sent.push(value); }
  close(code, reason) { this.closed = true; this.closeCode = code; this.closeReason = reason; }
}

const flush = async (rounds = 6) => {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

                                                                                      

async function exerciseSecureFrameIsolation() {
  const connectMethod = methodBlock(portalSource, '  private async connect(');
  const rejectMethod = methodBlock(portalSource, '  private rejectSecureInboundFrame(');
  const harnessSource = `
    class Harness {
      stopped = false;
      connectGeneration = 1;
      reconnectTimer = null;
      ws = null;
      relayUrl = 'wss://relay.invalid';
      deviceName = 'Guard Desktop';
      getToken = async () => 'desktop-access-secret';
      backoff = 1000;
      clients = 2;
      lastPresenceAt = 1;
      lastRequestAt = 1;
      status = 'live';
      handled = [];
      statuses = [];
      abortedGenerations = [];
      secureTicket = null;
      secureChannels = new Map();
      secureAcceptedCounters = new Map();
      secureAcceptedEpoch = 0;
      secureAcceptedDesktopDeviceId = '';
      secureDesktopDeviceId = '';
      secureEpoch = 0;
      desktopExchangePrivateKey = null;
      authorizedClients = new Map();
      pairingPromptClient = null;
      pairingRecoveryNotice = null;
      pairedClients = new Set(['phone-tab-a', 'phone-tab-b']);
      consumedPairProofs = new Map();
      uploads = new Map();
      deps = {
        appVersion: '0.0.0-guard',
        portalLog: (line) => { harnessLogSink.portal.push(String(line)); },
        clientLog: (entry) => { harnessLogSink.client.push(entry); },
      };
      transportContext = { run: (_scope, fn) => fn() };
      teardownSocket() {}
      setStatus(status, error) { this.status = status; this.statuses.push([status, error]); }
      scheduleReconnect() {}
      startPing() {}
      stopPing() {}
      abortSideChats(generation) { this.abortedGenerations.push(generation); }
      send() { return true; }
      sendCapabilities() { return Promise.resolve(); }
      pushProvidersState() { return Promise.resolve(); }
      pushUpdateStatus() { return Promise.resolve(); }
      isCurrentSocket(socket, generation) { return !this.stopped && generation === this.connectGeneration && this.ws === socket; }
      handle(frame) { this.handled.push(frame); return Promise.resolve(); }
      surfaceProtocolError() {}
      loadOrCreatePairingAuthority() {
        return {
          desktopExchangePrivateKey: desktopKeyFixture,
          devices: new Map([
            ['phone-tab-a', { deviceSigningPublicKey: devicePublicKeyFixture, deviceExchangePublicKey: devicePublicKeyFixture, pairedAt: 1 }],
            ['phone-tab-b', { deviceSigningPublicKey: devicePublicKeyFixture, deviceExchangePublicKey: devicePublicKeyFixture, pairedAt: 2 }],
          ]),
        };
      }
      clientSecureChannel(clientId) {
        const secret = clientSecrets[clientId];
        return secret ? new MobileSecureFrameChannel(ticketFixture, 'desktop', secret) : null;
      }
      handlePairRequest() { return Promise.resolve(); }
      handlePairProof() {}
      ${rejectMethod}
      ${connectMethod}
    }
    globalThis.__run = async () => { const harness = new Harness(); await harness.connect(1); return harness; };
  `;
  const sockets = [];
  class DesktopSocket extends SocketMock {
    constructor(url) { super(url); sockets.push(this); }
  }
  const secretA = Buffer.alloc(32, 11);
  const secretB = Buffer.alloc(32, 22);
  const ticket = {
    ticket: `${'a'.repeat(64)}.${'b'.repeat(43)}`,
    expiresAt: Date.now() + 30_000,
    epoch: 9,
    desktopDeviceId: 'desktop-guard',
    phoneDeviceId: 'phone-tab-a',
  };
  const logSink = { portal: [], client: [] };
  const context = {
    WebSocket: DesktopSocket,
    encodeURIComponent,
    Promise,
    console,
    Buffer,
    Date,
    JSON,
    String,
    Number,
    mintMobileRelayTicket: async () => ticket,
    MobileSecureFrameChannel: mobileSecure.MobileSecureFrameChannel,
    desktopKeyFixture: Buffer.alloc(32, 29),
    devicePublicKeyFixture: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url'),
    ticketFixture: ticket,
    clientSecrets: { 'phone-tab-a': secretA, 'phone-tab-b': secretB },
    harnessLogSink: logSink,
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(compile(harnessSource)).runInContext(context);
  const harness = await context.__run();
  const socket = sockets[0];
                                                                           
                                                                           
                                                   
  harness.pairedClients.add('phone-tab-a');
  harness.pairedClients.add('phone-tab-b');

                                                                                   
  socket.onmessage({ data: 'this is not a secure envelope' });
  await flush(2);
  const afterGarbage = {
    paired: [...harness.pairedClients].sort(),
    closed: socket.closed,
    handled: harness.handled.length,
  };

                                                                                 
                                                              
  const forged = secureFrame.sealFrame({
    payload: { v: 1, t: 'session.delete', sessionId: 'victim' },
    pairingSecret: Buffer.alloc(32, 99),
    senderDeviceId: 'phone-tab-a',
    receiverDeviceId: 'desktop-guard',
    role: 'phone-to-desktop',
    epoch: 9,
    counter: Date.now() * 1000,
    opId: 'forged-fixture',
    expiresAt: Date.now() + 60_000,
  });
  socket.onmessage({ data: JSON.stringify({ ...forged, clientId: 'phone-tab-a' }) });
  await flush(2);
  const afterForged = {
    paired: [...harness.pairedClients].sort(),
    closed: socket.closed,
    handled: harness.handled.length,
  };

                                                                    
  const authentic = secureFrame.sealFrame({
    payload: { v: 1, t: 'sessions.list' },
    pairingSecret: secretB,
    senderDeviceId: 'phone-tab-b',
    receiverDeviceId: 'desktop-guard',
    role: 'phone-to-desktop',
    epoch: 9,
    counter: Date.now() * 1000,
    opId: 'authentic-fixture',
    expiresAt: Date.now() + 60_000,
  });
  socket.onmessage({ data: JSON.stringify({ ...authentic, clientId: 'phone-tab-b' }) });
  await flush(2);

  return {
    afterGarbage,
    afterForged,
    survivorHandled: harness.handled.filter((frame) => frame.t === 'sessions.list').length,
    portalLogs: logSink.portal,
  };
}

try {
  const result = await exerciseSecureFrameIsolation();
  need(result.afterGarbage.paired.join(',') === 'phone-tab-a,phone-tab-b',
    `G4 an unaddressable bad frame must not unpair anyone: ${JSON.stringify(result.afterGarbage)}`);
  need(result.afterGarbage.closed === false,
    `G4 an unaddressable bad frame must not close the shared relay socket: ${JSON.stringify(result.afterGarbage)}`);
  need(result.afterForged.paired.join(',') === 'phone-tab-b',
    `G4 one invalid secure frame must isolate ONLY its sender: ${JSON.stringify(result.afterForged)}`);
  need(result.afterForged.closed === false,
    `G4 one invalid secure frame must not close the relay every other phone shares: ${JSON.stringify(result.afterForged)}`);
  need(result.afterForged.handled === 0,
    `G4 an unopenable frame must never reach handle(): ${JSON.stringify(result.afterForged)}`);
  need(result.survivorHandled === 1,
    `G4 an untouched paired phone must keep driving the desktop after a sibling is isolated: handled=${result.survivorHandled}`);
  need(result.portalLogs.some((line) => /secure-frame/i.test(line)),
    `G4 the isolation must stay observable in the portal log: ${JSON.stringify(result.portalLogs)}`);
} catch (error) {
  need(false, `G4 secure-frame isolation fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                                       

async function exerciseRelayFanOut() {
  const helpers = [
    methodBlock(portalSource, 'export function compactBufferedMobileDeltas('),
    methodBlock(portalSource, 'export function bufferedDeltasAfterHistoryFence('),
  ].map((piece) => piece.replace(/^export\s+/, ''));
  const methods = [
    methodBlock(portalSource, '  private isCurrentSocket('),
    methodBlock(portalSource, '  private send('),
    methodBlock(portalSource, '  private reply('),
    methodBlock(portalSource, '  private pruneDeltaReplay('),
    methodBlock(portalSource, '  private nextMobileReplayStamp('),
    methodBlock(portalSource, '  private bufferDelta('),
    methodBlock(portalSource, '  private flushBufferedDeltas('),
    methodBlock(portalSource, '  forwardResumedTurn('),
  ];
  const broadcastMethod = optionalMethodBlock(portalSource, '  private broadcast(');
  need(broadcastMethod.length > 0,
    'G3 mobilePortal must expose a broadcast() seam for sends that are not one phone reply');
  const harnessSource = `
    ${helpers.join('\n')}
    class Harness {
      stopped = false;
      enabled = true;
      status = 'live';
      connectGeneration = 1;
      ws = null;
      transportContext = new AsyncLocalStorage();
      pairedClients = new Set(['phone-tab-a', 'phone-tab-b']);
      consumedPairProofs = new Map();
      watched = new Set();
      openingSessions = new Set();
      deltaReplay = new Map();
      mobileReplaySequence = new Map();
      mobileReplayEpoch = new Map();
      clientSecureChannel(clientId) {
        return { seal: (frame, receiver, id) => JSON.stringify({ to: String(id || receiver), frame }) };
      }
      ${methods.join('\n')}
      ${broadcastMethod}
    }
    globalThis.__Harness = Harness;
  `;
  const context = {
    AsyncLocalStorage,
    Buffer,
    JSON,
    Math,
    Number,
    String,
    Date,
    console,
    MAX_WS_BUFFERED_BYTES: 4 * 1024 * 1024,
    DELTA_REPLAY_WINDOW_MS: 2_000,
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(compile(harnessSource)).runInContext(context);

  const socket = new SocketMock('wss://relay.invalid/agent');
  const harness = new context.__Harness();
  harness.ws = socket;
  const wire = () => socket.sent.map((raw) => JSON.parse(raw));
  const recipientsOf = (predicate) => wire().filter((item) => predicate(item.frame)).map((item) => item.to).sort();

                                                                              
  harness.forwardResumedTurn('sess-unwatched', 'start', 'req-resume');
  harness.forwardResumedTurn('sess-unwatched', 'chunk', 'req-resume', 'partial answer');
  harness.forwardResumedTurn('sess-unwatched', 'done', 'req-resume', 'partial answer');
  const bufferedWhileUnwatched = (harness.deltaReplay.get('sess-unwatched') || []).length;
  harness.pruneDeltaReplay(Date.now() + 2_001);
  const bufferedAfterReplayWindow = (harness.deltaReplay.get('sess-unwatched') || []).length;
  const wireBeforeWatch = wire().length;
  harness.watched.add('sess-unwatched');
  harness.flushBufferedDeltas('sess-unwatched', 0, 0);
  const replayed = wire().filter((item) => item.frame.t === 'resumed.turn').map((item) => item.frame);

                                                                              
  socket.sent.length = 0;
  harness.watched.add('sess-live');
  harness.transportContext.run({ generation: 1, socket, clientId: 'phone-tab-a' }, () => {
    harness.reply({ v: 1, t: 'session.open', id: 'req-7' }, 'session.history', { sessionId: 'sess-live' });
    harness.forwardResumedTurn('sess-live', 'chunk', 'req-live', 'mirrored text');
  });

  return {
    bufferedWhileUnwatched,
    bufferedAfterReplayWindow,
    wireBeforeWatch,
    replayedPhases: replayed.map((frame) => String(frame.phase)),
    replayedTurnIds: [...new Set(replayed.map((frame) => String(frame.turnId)))],
    replayedText: replayed.map((frame) => String(frame.text || '')).join(''),
    replyRecipients: recipientsOf((frame) => frame.t === 'session.history'),
    mirrorRecipients: recipientsOf((frame) => frame.t === 'resumed.turn'),
  };
}

try {
  const result = await exerciseRelayFanOut();
  need(result.wireBeforeWatch === 0,
    `G16 an unwatched resumed turn must not be put on the wire: ${JSON.stringify(result)}`);
  need(result.bufferedWhileUnwatched >= 2,
    `G16 an unwatched resumed turn must be buffered, not dropped: buffered=${result.bufferedWhileUnwatched}`);
  need(result.bufferedAfterReplayWindow >= 2,
    `G16 a later watch must survive the short live-delta replay window: buffered=${result.bufferedAfterReplayWindow}`);
  need(result.replayedPhases.includes('start') && result.replayedPhases.includes('done'),
    `G16 a later watch must replay the resumed turn lifecycle: ${JSON.stringify(result.replayedPhases)}`);
  need(result.replayedTurnIds.join(',') === 'req-resume',
    `G16 replayed resumed turns must keep the one stable run id: ${JSON.stringify(result.replayedTurnIds)}`);
  need(result.replayedText.includes('partial answer'),
    `G16 the buffered resumed text must survive the replay: ${JSON.stringify(result.replayedText)}`);
  need(result.replyRecipients.join(',') === 'phone-tab-a',
    `G3 a direct reply must stay bound to its requester: ${JSON.stringify(result.replyRecipients)}`);
  need(result.mirrorRecipients.join(',') === 'phone-tab-a,phone-tab-b',
    `G3 a broadcast-intended mirror sent inside a request context must reach every paired client: ${JSON.stringify(result.mirrorRecipients)}`);
} catch (error) {
  need(false, `G3/G16 relay fan-out fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                                      

function buildControlHarness() {
  const caseNeedles = [
    "      case 'files.list':",
    "      case 'files.read':",
    "      case 'browser.view':",
    "      case 'browser.fullpage':",
    "      case 'browser.tabs':",
    "      case 'browser.tab.activate':",
    "      case 'browser.input':",
    "      case 'session.clear':",
  ];
  const blocks = caseNeedles.map((needle) => balancedBlock(portalSource, needle));
  const methods = [
    methodBlock(portalSource, '  private async validateRelaySession('),
    methodBlock(portalSource, '  private portalActionAccept('),
    methodBlock(portalSource, '  private portalActionReject('),
    methodBlock(portalSource, '  private reply('),
    methodBlock(portalSource, '  private setBrowserView('),
    methodBlock(portalSource, '  private stopBrowserView('),
  ];
  const safeHelper = methodBlock(portalSource, 'function safe<T>(');
  const harnessSource = `
    ${safeHelper}
    class Harness {
      status = 'live';
      browserUnsub = null;
      sent = [];
      calls = { listFiles: [], readFile: [], captureBrowserFull: [], subscribeBrowser: [], getBrowserTabs: [], activateBrowserTab: [], browserInput: [], runChatControl: [] };
      logs = [];
      sessions = [{ id: 'sess-live', updatedAt: 1 }];
      clearResult = { ok: true };
      deps = {
        portalLog: (line) => { this.logs.push(String(line)); },
        listSessions: () => this.sessions,
        listFiles: (p) => { this.calls.listFiles.push(p); return { ok: true, path: p == null ? null : String(p), entries: [] }; },
        readFile: async (p) => { this.calls.readFile.push(p); return { ok: true, path: String(p), kind: 'text', content: 'fixture' }; },
        captureBrowserFull: async (sid) => { this.calls.captureBrowserFull.push(sid); return { dataUrl: 'data:,', width: 1, height: 1 }; },
        subscribeBrowser: (sid) => { this.calls.subscribeBrowser.push(sid); return () => {}; },
        getBrowserTabs: async (sid) => { this.calls.getBrowserTabs.push(sid); return [{ id: 't1', title: 'x', url: 'https://x.invalid', active: true }]; },
        activateBrowserTab: async (sid, tabId) => { this.calls.activateBrowserTab.push([sid, tabId]); return { ok: true, tabs: [] }; },
        browserInput: (sid, ev) => { this.calls.browserInput.push([sid, ev && ev.kind]); },
        runChatControl: async (sid, action) => { this.calls.runChatControl.push([sid, action]); return this.clearResult; },
      };
      send(frame) { this.sent.push(frame); return true; }
      notifyAppError() {}
      ${methods.join('\n')}
      async handle(f) {
        switch (f.t) {
          ${blocks.join('\n')}
          default: return;
        }
      }
    }
    globalThis.__Harness = Harness;
  `;
  const context = {
    Buffer,
    Date,
    Number,
    String,
    JSON,
    Array,
    Promise,
    console,
    sanitizeAppErrorMessage: (value) => String(value == null ? '' : value),
    PORTAL_BOOT_ID: 'guard-boot',
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(compile(harnessSource)).runInContext(context);
  return () => new context.__Harness();
}

async function exerciseSessionScopedControls() {
  const make = buildControlHarness();
  const probes = [
    { t: 'files.list', dep: 'listFiles', extra: { path: 'C:/apex-fixture/workspace' } },
    { t: 'files.read', dep: 'readFile', extra: { path: 'C:/apex-fixture/workspace/notes.txt' } },
    { t: 'browser.view', dep: 'subscribeBrowser', extra: { on: true } },
    { t: 'browser.fullpage', dep: 'captureBrowserFull', extra: {} },
    { t: 'browser.tabs', dep: 'getBrowserTabs', extra: {} },
    { t: 'browser.tab.activate', dep: 'activateBrowserTab', extra: { tabId: 'tab-1' } },
    { t: 'browser.input', dep: 'browserInput', extra: { kind: 'click', x: 1, y: 2 } },
  ];
  const rows = [];
  for (const probe of probes) {
    for (const [label, sessionId] of [['blank', ''], ['unknown', 'sess-ghost'], ['valid', 'sess-live']]) {
      const harness = make();
      const frame = { v: 1, t: probe.t, id: `req-${probe.t}-${label}`, ...probe.extra };
      if (sessionId) frame.sessionId = sessionId;
      await harness.handle(frame);
      await flush();
      rows.push({
        frame: probe.t,
        label,
        depCalls: harness.calls[probe.dep].length,
        depArgs: JSON.stringify(harness.calls[probe.dep]),
        replies: harness.sent.map((sent) => String(sent.t)),
        rejected: harness.sent.some((sent) => sent && (sent.ok === false || typeof sent.error === 'string')),
      });
    }
  }
  return rows;
}

async function exerciseClearReceipt() {
  const make = buildControlHarness();
  const run = async (clearResult) => {
    const harness = make();
    harness.clearResult = clearResult;
    await harness.handle({ v: 1, t: 'session.clear', id: 'req-clear', sessionId: 'sess-live', baseRevision: 7 });
    await flush();
    const result = harness.sent.find((sent) => sent.t === 'session.clear.result');
    return {
      ok: result ? result.ok : undefined,
      historyRevision: result ? result.historyRevision : undefined,
      hasRevisionField: !!result && Object.prototype.hasOwnProperty.call(result, 'historyRevision'),
      controlCalls: harness.calls.runChatControl.length,
    };
  };
  return {
    silent: await run({ ok: true }),
    authoritative: await run({ ok: true, historyRevision: 12 }),
    receipt: await run({ ok: true, revision: 30 }),
    refused: await run({ ok: false, error: 'renderer refused' }),
  };
}

try {
  const rows = await exerciseSessionScopedControls();
  for (const row of rows.filter((item) => item.label !== 'valid')) {
    need(row.depCalls === 0,
      `G5 ${row.frame} with a ${row.label} sessionId must not reach its desktop dependency: ${JSON.stringify(row)}`);
  }
  for (const row of rows.filter((item) => item.label === 'valid')) {
    need(row.depCalls === 1,
      `G5 ${row.frame} with a real session must still reach its dependency exactly once: ${JSON.stringify(row)}`);
  }
  const validList = rows.find((row) => row.frame === 'files.list' && row.label === 'valid');
  need(validList && validList.depArgs.includes('C:/apex-fixture/workspace'),
    `G5 files.list must hand the untouched path to the dependency that owns the root check: ${JSON.stringify(validList)}`);
  const validRead = rows.find((row) => row.frame === 'files.read' && row.label === 'valid');
  need(validRead && validRead.depArgs.includes('C:/apex-fixture/workspace/notes.txt'),
    `G5 files.read must hand the untouched path to the workspace-scoped read boundary: ${JSON.stringify(validRead)}`);
  for (const name of ['files.list', 'files.read', 'browser.fullpage', 'browser.tabs', 'browser.tab.activate']) {
    const blocked = rows.find((row) => row.frame === name && row.label === 'unknown');
    need(blocked && blocked.rejected,
      `G5 ${name} must answer the phone with a rejection instead of silence: ${JSON.stringify(blocked)}`);
  }
} catch (error) {
  need(false, `G5 session-scoped control fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const clear = await exerciseClearReceipt();
  need(clear.silent.ok === true && clear.silent.historyRevision !== 8,
    `G17 session.clear must not invent baseRevision+1: ${JSON.stringify(clear.silent)}`);
  need(clear.silent.hasRevisionField === false,
    `G17 an unreported renderer revision must be omitted, not guessed: ${JSON.stringify(clear.silent)}`);
  need(clear.authoritative.historyRevision === 12,
    `G17 an authoritative renderer revision must be acknowledged verbatim: ${JSON.stringify(clear.authoritative)}`);
  need(clear.receipt.historyRevision === 30,
    `G17 a renderer receipt revision must be acknowledged verbatim: ${JSON.stringify(clear.receipt)}`);
  need(clear.refused.ok === false && clear.refused.hasRevisionField === false,
    `G17 a refused clear must not advance any revision: ${JSON.stringify(clear.refused)}`);
} catch (error) {
  need(false, `G17 session.clear receipt fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

function exercisePhoneFilesRequests() {
  const functions = [
    methodBlock(phoneAppSource, 'function showFiles('),
    methodBlock(phoneAppSource, 'function navigateDir('),
    methodBlock(phoneAppSource, 'function openFile('),
  ];
  const harnessSource = `
    const state = {
      openId: 'sess-live',
      filesPick: false,
      filesPath: null,
      filesParent: null,
      filesEntries: [],
      filesDrivesRoot: true,
      filesLoading: false,
      fileView: null,
    };
    const sent = [];
    const relay = { send: (type, payload) => { sent.push({ type, payload }); return 'request-id'; } };
    function renderFiles() {}
    function joinPath(base, name) { return [base, name].filter(Boolean).join('/'); }
    ${functions.join('\n')}
    globalThis.__run = () => {
      showFiles({});
      navigateDir('C:/apex-fixture/workspace');
      navigateDir(null);
      openFile({ path: 'C:/apex-fixture/workspace/notes.txt', name: 'notes.txt' });
      return sent;
    };
  `;
  const context = { String, Array, Object, console };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(harnessSource).runInContext(context);
  return context.__run();
}

try {
  const sent = exercisePhoneFilesRequests();
  need(sent.length === 4,
    `G5 phone Files fixture must exercise root, directory, parent, and read requests: ${JSON.stringify(sent)}`);
  need(sent.every((item) => item.payload?.sessionId === 'sess-live'),
    `G5 every phone Files request must carry the currently open sessionId: ${JSON.stringify(sent)}`);
} catch (error) {
  need(false, `G5 phone Files session fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                                          

async function exercisePairRequest() {
  const methods = [
    methodBlock(portalSource, '  private sendRawPairingFrame('),
    methodBlock(portalSource, '  private async handlePairRequest('),
  ];
  const harnessSource = `
    class Harness {
      status = 'live';
      pairingPromptClient = null;
      lastPairingPromptAt = 0;
      desktopExchangePrivateKey = desktopKeyFixture;
      secureEpoch = 9;
      secureDesktopDeviceId = 'desktop-guard';
      authorizedClients = new Map();
      authorized = [];
      statuses = [];
      ws = null;
      deps = { portalLog: () => {} };
      setStatus(status, error) { this.statuses.push([status, error]); }
      authorizeClient(clientId) { this.authorized.push(clientId); }
      desktopExchangePublicKey() { return 'A'.repeat(87); }
      ${methods.join('\n')}
    }
    globalThis.__Harness = Harness;
  `;
  const state = { offerThrows: false, dialogs: 0 };
  const context = {
    Buffer,
    Date,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    String,
    Number,
    JSON,
    desktopKeyFixture: Buffer.alloc(32, 5),
    PAIRING_PROMPT_TIMEOUT_MS: 60_000,
    sanitizeAppErrorMessage: (value) => String(value == null ? '' : value),
    createMobilePairingOffer: () => {
      if (state.offerThrows) throw new Error('invalid phone pairing key');
      return {
        requestId: 'offer-1',
        desktopPublicKey: 'B'.repeat(87),
        code: '123456',
        encryptGrant: () => ({ iv: 'iv', ciphertext: 'ct' }),
      };
    },
    dialog: {
      showMessageBox: async () => { state.dialogs += 1; return { response: 1 }; },
    },
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(compile(harnessSource)).runInContext(context);

  const goodClientId = 'phone-tab-a';
  const goodNonce = 'n'.repeat(32);
  const goodKey = 'k'.repeat(96);
  const run = async (frame, mutate = () => {}) => {
    state.offerThrows = false;
    state.dialogs = 0;
    const harness = new context.__Harness();
    const socket = new SocketMock();
    harness.ws = socket;
    mutate(harness);
    let timer = null;
    const deadline = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('pair.request never settled')), 4_000);
    });
    try {
      await Promise.race([harness.handlePairRequest(frame), deadline]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    await flush(2);
    return { frames: socket.sent.map((raw) => JSON.parse(raw)), dialogs: state.dialogs };
  };
  const base = {
    v: 1,
    t: 'pair.request',
    clientId: goodClientId,
    nonce: goodNonce,
    clientPublicKey: goodKey,
    deviceSigningPublicKey: goodKey,
    deviceExchangePublicKey: goodKey,
    deviceLabel: 'Guard Phone',
  };
  return {
    malformedKey: await run({ ...base, clientPublicKey: 'too-short' }),
    missingKeys: await run({ v: 1, t: 'pair.request', clientId: goodClientId, nonce: goodNonce }),
    authorityDown: await run(base, (harness) => { harness.secureEpoch = 0; }),
    offerRejected: await run(base, () => { state.offerThrows = true; }),
    unroutable: await run({ ...base, clientId: 'no' }),
    healthy: await run(base),
  };
}

function deniedContract(result, clientId, nonce) {
  const denials = result.frames.filter((frame) => frame.t === 'pair.denied');
  if (denials.length !== 1) return false;
  const denial = denials[0];
  return denial.clientId === clientId
    && denial.nonce === nonce
    && typeof denial.reason === 'string'
    && denial.reason.length > 0
    && denial.reason.length <= 200
    && denial.reason !== 'device proof was rejected';
}

try {
  const pair = await exercisePairRequest();
  const goodClientId = 'phone-tab-a';
  const goodNonce = 'n'.repeat(32);
  need(deniedContract(pair.malformedKey, goodClientId, goodNonce),
    `G19 a malformed pairing key must answer one bounded pair.denied: ${JSON.stringify(pair.malformedKey)}`);
  need(pair.malformedKey.dialogs === 0,
    `G19 a malformed pair.request must never raise the desktop approval dialog: ${JSON.stringify(pair.malformedKey)}`);
  need(deniedContract(pair.missingKeys, goodClientId, goodNonce),
    `G19 a pair.request with no device keys must answer one bounded pair.denied: ${JSON.stringify(pair.missingKeys)}`);
  need(deniedContract(pair.authorityDown, goodClientId, goodNonce),
    `G19 an unready desktop pairing authority must answer pair.denied: ${JSON.stringify(pair.authorityDown)}`);
  need(deniedContract(pair.offerRejected, goodClientId, goodNonce),
    `G19 a rejected pairing offer must answer pair.denied: ${JSON.stringify(pair.offerRejected)}`);
  need(pair.unroutable.frames.length === 0,
    `G19 an unaddressable pair.request must stay silent rather than answer a forged id: ${JSON.stringify(pair.unroutable)}`);
  need(pair.healthy.frames.some((frame) => frame.t === 'pair.challenge')
    && pair.healthy.frames.some((frame) => frame.t === 'pair.grant')
    && pair.healthy.dialogs === 0,
    `G19 a well-formed pair.request must be challenged and granted with no desktop prompt: ${JSON.stringify(pair.healthy)}`);
} catch (error) {
  need(false, `G19 pair.request fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                                   

const DASH = /[\u2013\u2014]/;
const repairedSeams = [
  ['broadcast()', optionalMethodBlock(portalSource, '  private broadcast(')],
  ['rejectSecureInboundFrame()', optionalMethodBlock(portalSource, '  private rejectSecureInboundFrame(')],
  ['forwardResumedTurn()', optionalMethodBlock(portalSource, '  forwardResumedTurn(')],
  ['handlePairRequest()', optionalMethodBlock(portalSource, '  private async handlePairRequest(')],
  ['validateRelaySession()', optionalMethodBlock(portalSource, '  private async validateRelaySession(')],
  ["case 'files.list'", balancedBlock(portalSource, "      case 'files.list':")],
  ["case 'files.read'", balancedBlock(portalSource, "      case 'files.read':")],
  ["case 'browser.view'", balancedBlock(portalSource, "      case 'browser.view':")],
  ["case 'browser.fullpage'", balancedBlock(portalSource, "      case 'browser.fullpage':")],
  ["case 'browser.tabs'", balancedBlock(portalSource, "      case 'browser.tabs':")],
  ["case 'browser.tab.activate'", balancedBlock(portalSource, "      case 'browser.tab.activate':")],
  ["case 'browser.input'", balancedBlock(portalSource, "      case 'browser.input':")],
  ["case 'session.clear'", balancedBlock(portalSource, "      case 'session.clear':")],
];
for (const [name, block] of repairedSeams) {
  need(!DASH.test(block), `electron/mobilePortal.ts ${name} must contain no en/em dash`);
}
need(!DASH.test(read('scripts/check-mobile-portal-final-edges.mjs')),
  'scripts/check-mobile-portal-final-edges.mjs must contain no en/em dash');
need(!DASH.test(phoneAppSource),
  'mobile-portal/web/app.js must contain no en/em dash');

if (failures) {
  console.error(`check-mobile-portal-final-edges: FAIL (${failures})`);
  process.exit(1);
}
console.log('check-mobile-portal-final-edges: PASS (G3 broadcast fan-out, G4 single-phone isolation, G5 session-scoped deps, G16 resumed-turn replay, G17 honest clear revision, G19 bounded pair denial)');
