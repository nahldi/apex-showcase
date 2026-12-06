                                                                          
                                                                               
                                                                            
                                                             
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'electron', 'mobilePortal.ts'), 'utf8');
const COMPACT_DEDUPE_SOURCE = fs.readFileSync(path.join(ROOT, 'electron', 'mobileCompactDedupe.ts'), 'utf8');
const RELAY_ROTATION_SOURCE = fs.readFileSync(path.join(ROOT, 'electron', 'relayTokenRotation.ts'), 'utf8');
const realRequire = createRequire(import.meta.url);
const fixtureTransportEvents = [];

function loadRelayTokenRotation() {
  const compiled = ts.transpileModule(RELAY_ROTATION_SOURCE, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: 'relayTokenRotation.ts',
  }).outputText;
  const moduleBox = { exports: {} };
  vm.runInNewContext(compiled, { module: moduleBox, exports: moduleBox.exports, setTimeout, clearTimeout, Date }, {
    filename: 'relayTokenRotation.upload-bounds.cjs',
  });
  return moduleBox.exports;
}

function loadCompactDedupe() {
  const compiled = ts.transpileModule(COMPACT_DEDUPE_SOURCE, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: 'mobileCompactDedupe.ts',
  }).outputText;
  const moduleBox = { exports: {} };
  vm.runInNewContext(compiled, { module: moduleBox, exports: moduleBox.exports }, {
    filename: 'mobileCompactDedupe.upload-bounds.cjs',
  });
  assert.equal(
    typeof moduleBox.exports.createMobileCompactRequestCache,
    'function',
    'real mobile compact dedupe helper must load',
  );
  return moduleBox.exports;
}

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    fixtureTransportEvents.push(`socket:${url}`);
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    FakeWebSocket.instances.push(this);
  }

  send(value) {
    this.sent.push(JSON.parse(String(value)));
  }

  close() {
    this.readyState = 3;
  }

  message(frame) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

function loadPortal() {
  const compiled = ts.transpileModule(SOURCE, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: 'mobilePortal.ts',
  }).outputText;
  const moduleBox = { exports: {} };
  const localRequire = (id) => {
    if (id === 'node:path' || id === 'node:fs') return { default: realRequire(id) };
    if (id === 'electron') return {
      app: { getPath: () => process.cwd() },
      dialog: { showMessageBox: async () => ({ response: 1 }) },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(value),
        decryptString: (value) => Buffer.from(value).toString('utf8'),
      },
    };
    if (id === './grokOAuth') return { onGrokOAuthProgress: () => () => {} };
    if (id === './kimiOAuth') return { onKimiOAuthProgress: () => () => {} };
    if (id === './durableFs.js') return { atomicReplaceFileSync: () => { fixtureTransportEvents.push('pairing-write'); } };
    if (id === './mobileHistoryFragments.js') {
      return {
        chunkMobileHistoryMessages: (messages) => [messages],
        mobileHistoryFallbackHead: (messages) => messages.slice(-30),
      };
    }
    if (id === './mobileCompactDedupe.js') return loadCompactDedupe();
    if (id === './relayTokenRotation.js') return loadRelayTokenRotation();
    if (id === './mobileSecureFrame.js') {
      return {
        createMobilePairingOffer: () => { throw new Error('not used in upload fixture'); },
        normalizeP256PrivateKey: (value) => {
          const input = Buffer.from(value);
          if (input.length < 1 || input.length > 32) throw new Error('invalid P-256 private key');
          return input.length === 32 ? input : Buffer.concat([Buffer.alloc(32 - input.length), input]);
        },
        verifyMobilePairingProof: () => true,
        mintMobileRelayTicket: async ({ accessToken }) => {
          fixtureTransportEvents.push(`ticket:${accessToken}`);
          return {
            ticket: `fixture.${accessToken}`,
            expiresAt: Date.now() + 30_000,
            epoch: 1,
            desktopDeviceId: 'desktop-fixture',
            phoneDeviceId: 'phone-fixture',
          };
        },
        MobileSecureFrameChannel: class MobileSecureFrameChannel {
          open(value) {
            try { return { payload: JSON.parse(String(value)), senderDeviceId: 'phone-fixture' }; }
            catch { return null; }
          }
          seal(frame) { return JSON.stringify(frame); }
        },
      };
    }
    return realRequire(id);
  };
  const sandbox = {
    module: moduleBox,
    exports: moduleBox.exports,
    require: localRequire,
    Buffer,
    console,
    process,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    WebSocket: FakeWebSocket,
    URL,
  };
  vm.runInNewContext(compiled, sandbox, { filename: 'mobilePortal.upload-bounds.cjs' });
  assert.equal(typeof moduleBox.exports.MobilePortal, 'function', 'MobilePortal must load');
  return moduleBox.exports.MobilePortal;
}

const MobilePortal = loadPortal();
const UPLOAD_LIMIT = 48 * 1024 * 1024;
const BUFFERED_UPLOAD_LIMIT = 64 * 1024 * 1024;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

                                                                                 
                                                                       
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 1));

async function waitForSocketCount(count, diagnostic = '') {
  for (let i = 0; i < 100 && FakeWebSocket.instances.length < count; i += 1) await nextTurn();
  assert.equal(
    FakeWebSocket.instances.length,
    count,
    `expected ${count} fixture socket(s)${diagnostic ? `; ${diagnostic}` : ''}`,
  );
}

function makePortal(extraDeps = {}) {
  const sent = [];
  const logs = [];
  const portal = new MobilePortal({
    appVersion: 'test',
    onStatus() {},
    portalLog(line) { logs.push(line); },
    ...extraDeps,
  });
  portal.send = (frame) => {
    sent.push(frame);
    return true;
  };
  return { portal, sent, logs };
}

function captureConnectTasks(portal) {
  const tasks = [];
  const realConnect = portal.connect.bind(portal);
  portal.connect = (...args) => {
    const task = realConnect(...args);
    tasks.push(task);
    return task;
  };
  return tasks;
}

const chunk = (uploadId, idx, total, data = 'x') => ({
  v: 1,
  t: 'att.chunk',
  id: `req-${uploadId}-${idx}`,
  uploadId,
  idx,
  total,
  data,
});

console.log('check-mobile-upload-bounds: allocation and metadata');
{
  const { portal, sent } = makePortal();
  await assert.doesNotReject(
    () => portal.handle(chunk('huge-total', 0, 2 ** 32)),
    'attacker-sized totals must be rejected before Array allocation',
  );
  assert.equal(portal.uploads.size, 0, 'huge total must not allocate upload state');
  assert(sent.some((frame) => frame.t === 'protocol.error'), 'huge total must surface a protocol error');

  sent.length = 0;
  await portal.handle(chunk('out-of-range', 2, 2));
  assert.equal(portal.uploads.has('out-of-range'), false, 'out-of-range index must not allocate state');
  assert(sent.some((frame) => frame.t === 'protocol.error'), 'out-of-range index must be rejected explicitly');

  await portal.handle(chunk('out-of-range-target', 0, 2, 'target'));
  await portal.handle(chunk('out-of-range-survivor', 0, 2, 'survivor'));
  await portal.handle(chunk('out-of-range-target', 2, 2, 'invalid'));
  assert.equal(portal.uploads.has('out-of-range-target'), false, 'out-of-range input must invalidate its existing upload');
  assert.equal(portal.uploads.has('out-of-range-survivor'), true, 'out-of-range input must preserve unrelated uploads');

  await portal.handle(chunk('metadata', 0, 2, 'first'));
  assert.equal(portal.uploads.has('metadata'), true, 'valid first chunk must create bounded state');
  await portal.handle(chunk('metadata', 1, 3, 'changed-total'));
  assert.equal(portal.uploads.has('metadata'), false, 'changed total must invalidate the upload');

  await portal.handle(chunk('duplicate', 0, 2, 'first'));
  await portal.handle(chunk('duplicate', 0, 2, 'first'));
  assert.equal(portal.uploads.has('duplicate'), false, 'duplicate index must invalidate the upload');

  await portal.handle(chunk('ref-mismatch', 0, 1, 'complete'));
  const mismatch = portal.reassembleAttachments([
    { name: 'image.png', mime: 'image/png', uploadId: 'ref-mismatch', chunks: 2 },
  ]);
  assert.equal(mismatch.incomplete, true, 'message reference chunk metadata must match buffered state');
  assert.equal(mismatch.atts.length, 0, 'metadata mismatch must never forward an attachment');
}

console.log('check-mobile-upload-bounds: byte caps');
{
  const { portal } = makePortal();
  await portal.handle(chunk('byte-overflow', 0, 2, 'a'));
  const state = portal.uploads.get('byte-overflow');
  assert(state, 'byte-overflow fixture must create initial state');
                                                                              
                                                                              
                                                                        
  state.bytes = UPLOAD_LIMIT - 2;
  await portal.handle(chunk('byte-overflow', 1, 2, '\u{1F4A5}'));
  assert.equal(portal.uploads.has('byte-overflow'), false, 'aggregate UTF-8 byte overflow must drop the upload');

  const oversizedSlice = 'x'.repeat(640 * 1024 + 1);
  await portal.handle(chunk('oversized-slice', 0, 1, oversizedSlice));
  assert.equal(portal.uploads.has('oversized-slice'), false, 'one oversized slice must be rejected before buffering');

  await portal.handle(chunk('global-a', 0, 2, 'a'));
  await portal.handle(chunk('global-b', 0, 2, 'b'));
  const globalA = portal.uploads.get('global-a');
  const globalB = portal.uploads.get('global-b');
  assert(globalA && globalB, 'global cap fixture must create two independent uploads');
                                                                          
                                                  
  globalA.bytes = BUFFERED_UPLOAD_LIMIT / 2;
  globalB.bytes = BUFFERED_UPLOAD_LIMIT / 2;
  await portal.handle(chunk('global-b', 1, 2, 'x'));
  assert.equal(portal.uploads.has('global-b'), false, '64 MiB cross-upload overflow must drop the growing upload');
  assert.equal(portal.uploads.has('global-a'), true, 'global overflow must preserve the unrelated upload');
}

console.log('check-mobile-upload-bounds: expiry and concurrency');
{
  const { portal } = makePortal();
  await portal.handle(chunk('expired', 0, 1, 'done'));
  portal.uploads.get('expired').ts = Date.now() - 120_001;
  const expired = portal.reassembleAttachments([
    { name: 'expired.png', mime: 'image/png', uploadId: 'expired', chunks: 1 },
  ]);
  assert.equal(expired.incomplete, true, 'expired complete state must not be consumed later');
  assert.equal(expired.atts.length, 0, 'expired state must not forward data');

  for (let i = 0; i < 17; i += 1) {
    await portal.handle(chunk(`concurrent-${i}`, 0, 2, 'x'));
  }
  assert.equal(portal.uploads.size, 16, 'concurrent upload state must stop at the hard cap');
  assert.equal(portal.uploads.has('concurrent-16'), false, 'the over-cap upload must not allocate state');
}

async function connectPortal() {
  FakeWebSocket.instances.length = 0;
  fixtureTransportEvents.length = 0;
  const logs = [];
  const portal = new MobilePortal({
    appVersion: 'test',
    onStatus() {},
    portalLog(line) { logs.push(line); },
  });
  const connectTasks = captureConnectTasks(portal);
  portal.enable({
    relayUrl: 'wss://relay.example.test',
    getToken: async () => 'fixture-token',
  });
  await connectTasks.at(-1);
  await waitForSocketCount(1);
                                                                           
                                                                             
  portal.pairedClients.add('phone-fixture');
  portal.authorizedClients.set('phone-fixture', {
    deviceSigningPublicKey: 'fixture-public-key',
    deviceExchangePublicKey: 'fixture-public-key',
    pairedAt: Date.now(),
  });
  portal.clientSecureChannel = () => ({
    open(value) {
      try { return { payload: JSON.parse(String(value)), senderDeviceId: 'phone-fixture' }; }
      catch { return null; }
    },
    seal(frame) { return JSON.stringify(frame); },
  });
  return { portal, socket: FakeWebSocket.instances[0], logs, connectTasks };
}

console.log('check-mobile-upload-bounds: overlapping connect generations');
{
  FakeWebSocket.instances.length = 0;
  const firstToken = deferred();
  const secondToken = deferred();
  const connectStatuses = [];
  const portal = new MobilePortal({
    appVersion: 'test',
    onStatus(status, info) { connectStatuses.push({ status, error: info?.error }); },
  });
  const connectTasks = captureConnectTasks(portal);
  portal.enable({ relayUrl: 'wss://old.example.test', getToken: () => firstToken.promise });
  portal.enable({ relayUrl: 'wss://new.example.test', getToken: () => secondToken.promise });
  secondToken.resolve('new-token');
  await connectTasks[1];
  await waitForSocketCount(1, `statuses=${JSON.stringify(connectStatuses)} events=${JSON.stringify(fixtureTransportEvents)}`);
  assert(FakeWebSocket.instances[0].url.includes('new-token'), 'latest token await must own the socket');
  firstToken.resolve('old-token');
  await connectTasks[0];
  assert.equal(FakeWebSocket.instances.length, 1, 'stale token completion must not create a second live socket');
  portal.disable();
}

console.log('check-mobile-upload-bounds: stale socket isolation');
{
  const { portal, socket: oldSocket, connectTasks } = await connectPortal();
  const staleMessage = oldSocket.onmessage;
  const staleError = oldSocket.onerror;
  const staleClose = oldSocket.onclose;
  assert.equal(typeof staleMessage, 'function', 'old socket message callback must be captured');
  assert.equal(typeof staleError, 'function', 'old socket error callback must be captured');
  assert.equal(typeof staleClose, 'function', 'old socket close callback must be captured');

  portal.enable({ relayUrl: 'wss://relay.example.test', getToken: async () => 'replacement-token' });
  await connectTasks.at(-1);
  await waitForSocketCount(2);
  const replacement = FakeWebSocket.instances[1];
  await portal.handle(chunk('generation-splice', 0, 2, 'NEW'));
  const currentUpload = portal.uploads.get('generation-splice');
  assert(currentUpload, 'replacement socket fixture must have current upload state');

  staleMessage({ data: JSON.stringify(chunk('generation-splice', 1, 2, 'OLD')) });
  await nextTurn();
  assert.equal(currentUpload.received, 1, 'stale socket chunk must not splice into current upload state');
  assert.equal(currentUpload.parts[1], undefined, 'stale socket data must not enter the current chunk array');

  staleError({});
  assert.equal(portal.uploads.has('generation-splice'), true, 'stale socket error must preserve current upload state');
  staleClose({});
  assert.equal(portal.ws, replacement, 'stale socket close must preserve the replacement socket');
  assert.equal(portal.uploads.has('generation-splice'), true, 'stale socket close must preserve current upload state');

  portal.disable();
  assert.equal(portal.uploads.size, 0, 'disable must clear live upload state on the current socket');
}

console.log('check-mobile-upload-bounds: transport generation cleanup');
{
  const { portal, socket } = await connectPortal();
  await portal.handle(chunk('socket-error', 0, 2, 'x'));
  assert.equal(portal.uploads.size, 1, 'error cleanup fixture must start with upload state');
  socket.onerror?.({});
  assert.equal(portal.uploads.size, 0, 'socket error must clear upload state');

  await portal.handle(chunk('reconnect', 0, 2, 'x'));
  await portal.connect();
  assert.equal(portal.uploads.size, 0, 'reconnect teardown must clear prior-generation upload state');
  const replacement = FakeWebSocket.instances.at(-1);

  await portal.handle(chunk('socket-close', 0, 2, 'x'));
  replacement.onclose?.({});
  assert.equal(portal.uploads.size, 0, 'socket close must clear upload state');
  portal.disable();
}

console.log('check-mobile-upload-bounds: stale async rejection isolation');
{
  const { portal, socket: oldSocket, connectTasks } = await connectPortal();
  const pending = deferred();
  const pendingReply = deferred();
  portal.handle = async (frame) => {
    if (frame.t === 'fixture.stale.reply') {
      await pendingReply.promise;
      portal.reply(frame, 'fixture.stale.reply.result', { ok: true });
      return;
    }
    await pending.promise;
  };
  oldSocket.message({ v: 1, t: 'fixture.stale.reject', id: 'stale-request' });
  oldSocket.message({ v: 1, t: 'fixture.stale.reply', id: 'stale-reply' });
  await nextTurn();

  portal.enable({ relayUrl: 'wss://relay.example.test', getToken: async () => 'fresh-token' });
  await connectTasks.at(-1);
  await waitForSocketCount(2);
  const replacement = FakeWebSocket.instances[1];
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    pending.reject(new Error('old socket handler failed late'));
    pendingReply.resolve();
    await nextTurn();
    await nextTurn();
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.equal(unhandled.length, 0, 'stale async handler rejection must remain caught');
  assert.equal(
    replacement.sent.some((frame) => frame.id === 'stale-request'),
    false,
    'stale async rejection must not reply through the replacement socket',
  );
  assert.equal(
    replacement.sent.some((frame) => frame.id === 'stale-reply'),
    false,
    'stale async success must not reply through the replacement socket',
  );
  portal.disable();
}

console.log('check-mobile-upload-bounds: async onmessage rejection sink');
{
  const { portal, socket, logs } = await connectPortal();
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    let calls = 0;
    portal.handle = async () => {
      calls += 1;
      if (calls === 1) throw new Error('fixture async handler rejection');
      throw { toString() { throw new Error('hostile rejection formatter'); } };
    };
    socket.message({ v: 1, t: 'fixture.reject', id: 'fixture-request' });
    socket.message({ v: 1, t: 'fixture.reject.hostile', id: 'fixture-hostile' });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.equal(unhandled.length, 0, 'onmessage must never leak a rejected handle promise');
  assert(
    socket.sent.some((frame) => frame.t === 'protocol.error' && frame.id === 'fixture-request'),
    'async rejection must emit a correlated protocol.error frame',
  );
  assert(
    socket.sent.some((frame) => frame.t === 'protocol.error' && frame.id === 'fixture-hostile'),
    'the rejection sink itself must remain no-throw for hostile rejection values',
  );
  assert(
    socket.sent.some((frame) => frame.t === 'toast' && frame.title === 'Mobile protocol error'),
    'async rejection must be visible on current phone clients',
  );
  assert(logs.some((line) => line.includes('protocol.error frame=fixture.reject')), 'async rejection must be logged');
  portal.disable();
}

console.log('check-mobile-upload-bounds: OK');
