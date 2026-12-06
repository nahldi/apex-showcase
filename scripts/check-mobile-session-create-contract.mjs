import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const testMixedVersions = !process.argv.includes('--new-only');
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const portalSource = read('electron/mobilePortal.ts');
const compactDedupeSource = read('electron/mobileCompactDedupe.ts');
const mainSource = read('electron/main.ts');
const appSource = read('src/App.tsx');
const preloadSource = read('electron/preload.ts');
const typesSource = read('src/types.ts');
const phoneSource = read('mobile-portal/web/app.js');
const storeHelperPath = path.join(root, 'src/lib/portalSessionCreate.ts');
const storeHelperSource = fs.existsSync(storeHelperPath) ? read('src/lib/portalSessionCreate.ts') : '';

function extractBalanced(source, start, open = '{', close = '}') {
  const brace = source.indexOf(open, start);
  assert.notEqual(brace, -1, `missing ${open} after offset ${start}`);
  let depth = 0;
  for (let i = brace; i < source.length; i += 1) {
    if (source[i] === open) depth += 1;
    else if (source[i] === close && --depth === 0) return source.slice(start, i + 1);
  }
  assert.fail(`unbalanced ${open}${close} after offset ${start}`);
}

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing function ${name}`);
  return extractBalanced(source, start);
}

function callbackSource(source, anchor, arg = 'f') {
  const start = source.indexOf(anchor);
  assert.notEqual(start, -1, `missing callback ${anchor}`);
  const arrow = source.indexOf(`(${arg}) =>`, start);
  assert.notEqual(arrow, -1, `missing callback arrow for ${anchor}`);
  const body = extractBalanced(source, arrow);
  return `globalThis.__callback = ${body};`;
}

                                                                                
const compiled = ts.transpileModule(portalSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  fileName: 'mobilePortal.ts',
}).outputText;
const moduleBox = { exports: {} };
function loadCompactDedupe() {
  const compiledHelper = ts.transpileModule(compactDedupeSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: 'mobileCompactDedupe.ts',
  }).outputText;
  const helperBox = { exports: {} };
  vm.runInNewContext(compiledHelper, { module: helperBox, exports: helperBox.exports }, {
    filename: 'mobileCompactDedupe.session-create.cjs',
  });
  assert.equal(
    typeof helperBox.exports.createMobileCompactRequestCache,
    'function',
    'real mobile compact dedupe helper must load',
  );
  return helperBox.exports;
}
                                                                               
                                                                           
                                                                                   
let relayTokenRotationExports = null;
function loadRelayTokenRotation() {
  if (relayTokenRotationExports) return relayTokenRotationExports;
  const compiled = ts.transpileModule(read("electron/relayTokenRotation.ts"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const box = { exports: {} };
  vm.runInNewContext(compiled, { module: box, exports: box.exports, setTimeout, clearTimeout, Date, Buffer }, {
    filename: "relayTokenRotation.session-create.cjs",
  });
  assert.equal(typeof box.exports.RelayTokenRotation, "function", "real relay token rotation must load");
  relayTokenRotationExports = box.exports;
  return relayTokenRotationExports;
}
                                                                                 
                                                                                 
const portalRequire = (id) => {
  if (id === './grokOAuth') return { onGrokOAuthProgress: () => () => {} };
  if (id === './kimiOAuth') return { onKimiOAuthProgress: () => () => {} };
  if (id === './durableFs.js') return { atomicReplaceFileSync: () => {} };
  if (id === './relayTokenRotation.js') return loadRelayTokenRotation();
  if (id === './mobileHistoryFragments.js') {
    return {
      chunkMobileHistoryMessages: (messages) => [messages],
      mobileHistoryFallbackHead: (messages) => messages.slice(-30),
    };
  }
  if (id === './mobileCompactDedupe.js') return loadCompactDedupe();
  if (id === './mobileSecureFrame.js') {
    return {
      mintMobileRelayTicket: async ({ accessToken }) => ({
        ticket: `fixture.${accessToken}`,
        expiresAt: Date.now() + 30_000,
        pairingSecret: 'fixture-secret',
        epoch: 1,
        desktopDeviceId: 'desktop-fixture',
        phoneDeviceId: 'phone-fixture',
      }),
      MobileSecureFrameChannel: class MobileSecureFrameChannel {
        open(value) {
          try { return { payload: JSON.parse(String(value)), senderDeviceId: 'phone-fixture' }; }
          catch { return null; }
        }
        seal(frame) { return JSON.stringify(frame); }
      },
    };
  }
  return require(id);
};
const sandbox = {
  module: moduleBox,
  exports: moduleBox.exports,
  require: portalRequire,
  Buffer,
  TextEncoder,
  TextDecoder,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  console,
  WebSocket: globalThis.WebSocket,
};
vm.runInNewContext(compiled, sandbox, { filename: 'mobilePortal.compiled.cjs' });
const { MobilePortal } = moduleBox.exports;
assert.equal(typeof MobilePortal, 'function', 'MobilePortal must load for executable contract test');

function makePortal(newSession, principalRef = { value: 'principal-a@example.test' }) {
  const sent = [];
  const portal = new MobilePortal({ newSession, getPrincipal: () => principalRef.value, appVersion: 'test', onStatus() {} });
  portal.send = (frame) => sent.push(frame);
  return { portal, sent };
}

let creates = 0;
const good = makePortal(async (opts) => {
  creates += 1;
  await Promise.resolve();
  assert.equal(opts.model, 'gpt-5.6-sol');
  assert.equal(opts.effort, 'ascend');
  return { ok: true, sessionId: 'local_contract' };
});
const request = { v: 1, t: 'session.new', id: 'phone-7', createId: 'create-stable-7', model: 'gpt-5.6-sol', effort: 'ascend' };
await Promise.all([good.portal.handle(request), good.portal.handle(request)]);
assert.equal(creates, 1, 'duplicate createId must execute renderer creation exactly once');
assert.equal(good.sent.length, 2, 'each duplicate request receives a correlated reply');
for (const reply of good.sent) {
  assert.equal(reply.t, 'session.created');
  assert.equal(reply.id, 'phone-7', 'phone frame id must be preserved');
  assert.equal(reply.createId, 'create-stable-7', 'stable idempotency key must be preserved');
  assert.equal(reply.ok, true);
  assert.equal(reply.sessionId, 'local_contract');
}

                                                                           
                                                                               
                                     
if (testMixedVersions) {
  let legacyCreates = 0;
  const legacyPhone = makePortal(async () => ({ ok: true, sessionId: `local_legacy_${++legacyCreates}` }));
  await legacyPhone.portal.handle({ v: 1, t: 'session.new', model: 'gpt-5.6-sol', effort: 'fast' });
  assert.equal(legacyCreates, 1, 'new desktop must accept one-shot creates from the shipped PWA');
  assert.equal(legacyPhone.sent[0]?.ok, true, 'legacy PWA must receive a successful create reply');
  assert.equal(legacyPhone.sent[0]?.sessionId, 'local_legacy_1');
  assert.equal(legacyPhone.sent[0]?.createId, undefined, 'legacy reply must remain id-less');
}

const failed = makePortal(async () => ({ ok: false, error: 'renderer create timeout' }));
await failed.portal.handle({ v: 1, t: 'session.new', id: 'phone-8', createId: 'create-fail-8' });
assert.deepEqual(
  JSON.parse(JSON.stringify(failed.sent[0])),
  { v: 1, t: 'session.created', id: 'phone-8', createId: 'create-fail-8', ok: false, error: 'renderer create timeout' },
  'renderer timeout must become an explicit correlated failure',
);

                                                                             
let retryCalls = 0;
const retryable = makePortal(async () => {
  retryCalls += 1;
  return retryCalls === 1
    ? { ok: false, error: 'renderer create timed out', retryable: true }
    : { ok: true, sessionId: 'local_after_late_create' };
});
await retryable.portal.handle({ v: 1, t: 'session.new', id: 'phone-r1', createId: 'create-retryable-0001' });
await retryable.portal.handle({ v: 1, t: 'session.new', id: 'phone-r2', createId: 'create-retryable-0001' });
assert.equal(retryCalls, 2, 'ambiguous timeout must retry the renderer with the same stable key');
assert.equal(retryable.sent[1]?.sessionId, 'local_after_late_create');

                                                                               
                                                            
let principalCalls = 0;
const principal = { value: 'principal-a@example.test' };
const scoped = makePortal(async () => ({ ok: true, sessionId: `local_principal_${++principalCalls}` }), principal);
await scoped.portal.handle({ v: 1, t: 'session.new', id: 'pa', createId: 'create-principal-0001' });
principal.value = 'principal-b@example.test';
await scoped.portal.handle({ v: 1, t: 'session.new', id: 'pb', createId: 'create-principal-0001' });
assert.equal(principalCalls, 2, 'create cache must be scoped to authenticated principal');
assert.notEqual(scoped.sent[0]?.sessionId, scoped.sent[1]?.sessionId);

                                                                               
let invalidCalls = 0;
const invalid = makePortal(async () => ({ ok: true, sessionId: `bad_${++invalidCalls}` }));
await invalid.portal.handle({ v: 1, t: 'session.new', id: 'bad', createId: 'x'.repeat(512) });
assert.equal(invalidCalls, 0, 'oversized createId must never reach renderer creation');
assert.equal(invalid.sent[0]?.ok, false);

                                                                               
                                                                              
invalid.portal.clients = 3;
invalid.portal.lastPresenceAt = Date.now();
invalid.portal.teardownSocket();
assert.equal(invalid.portal.clients, 0, 'teardown must zero cached client count');
assert.equal(invalid.portal.lastPresenceAt, null, 'teardown must require fresh presence generation');

                                                                              
                                       
const bounded = makePortal(async () => ({ ok: true, sessionId: 'bounded' }));
for (let i = 0; i < 256; i += 1) {
  bounded.portal.sessionCreates.set(`principal-a@example.test\0create-bound-${String(i).padStart(4, '0')}`, {
    createdAt: Date.now() - i,
    settled: true,
    promise: Promise.resolve({ ok: true, sessionId: `old_${i}` }),
  });
}
await bounded.portal.handle({ v: 1, t: 'session.new', id: 'bound', createId: 'create-bound-new1' });
assert.ok(bounded.portal.sessionCreates.size <= 256, 'idempotency cache must remain bounded at 256');

                                                                                
                                                                                 
assert.ok(storeHelperSource, 'renderer/store idempotency helper must exist');
const helperCompiled = ts.transpileModule(storeHelperSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  fileName: 'portalSessionCreate.ts',
}).outputText;
const helperBox = { exports: {} };
vm.runInNewContext(helperCompiled, { module: helperBox, exports: helperBox.exports }, { filename: 'portalSessionCreate.compiled.cjs' });
const { createPortalSession } = helperBox.exports;
assert.equal(typeof createPortalSession, 'function');
const rows = [];
let storeCreates = 0;
let durableWrites = 0;
const fakeStore = {
  getSessions: () => rows,
  newSession: (model, opts) => {
    const row = { id: `local_store_${++storeCreates}`, model, ...opts };
    rows.push(row);
    return row;
  },
  persistNow: async () => { durableWrites += 1; return true; },
};
const storeReq = { createId: 'create-store-late1', principalHash: 'a'.repeat(32), model: 'gpt-5.6-sol', effort: 'ascend', workspaceDir: 'C:\\work' };
const storeFirst = await createPortalSession(fakeStore, storeReq);
const storeRetry = await createPortalSession(fakeStore, storeReq);
assert.equal(storeCreates, 1, 'renderer/store retry must not create a second persisted session');
assert.equal(storeFirst.sessionId, storeRetry.sessionId);
const otherPrincipal = await createPortalSession(fakeStore, { ...storeReq, principalHash: 'b'.repeat(32) });
assert.equal(storeCreates, 2, 'same createId under another principal is a distinct request');
assert.notEqual(otherPrincipal.sessionId, storeFirst.sessionId);
assert.equal(durableWrites, 3, 'every success/reuse receipt must await a durable store flush before ack');

let failDurability = true;
const retryRows = [];
let retryStoreCreates = 0;
const durabilityStore = {
  getSessions: () => retryRows,
  newSession: (model, opts) => {
    const row = { id: `local_durable_${++retryStoreCreates}`, model, ...opts };
    retryRows.push(row);
    return row;
  },
  persistNow: async () => !failDurability,
};
const failedDurability = await createPortalSession(durabilityStore, storeReq);
assert.equal(failedDurability.ok, false, 'failed disk flush must never acknowledge session.created success');
assert.equal(failedDurability.retryable, true, 'failed disk flush must keep the stable createId retryable');
failDurability = false;
const recoveredDurability = await createPortalSession(durabilityStore, storeReq);
assert.equal(recoveredDurability.ok, true, 'same-key retry must durably recover the in-memory receipt');
assert.equal(retryStoreCreates, 1, 'durability retry must not create a second session row');

                                                                              
const pwaState = {
  _sessionCreate: {
    createId: 'create-pwa-retry01', payload: { model: 'gpt-5.6-sol' },
    button: { isConnected: true, disabled: false, innerHTML: '', appendChild() {}, textContent: '' },
    frameId: null, timer: null, originOpenId: null,
  },
  openId: null,
};
const pwaSent = []; const pwaToasts = []; const pwaOpened = [];
const pwaSandbox = {
  state: pwaState,
  relay: { send: (t, payload, withId) => { pwaSent.push({ t, payload, withId }); return `c${pwaSent.length}`; } },
  showToast: (...args) => pwaToasts.push(args),
  openChat: (id) => pwaOpened.push(id), closeSheet() {},
  el: () => ({}), clearTimeout() {}, setTimeout: () => 7,
  crypto: { randomUUID: () => 'uuid' }, Math, Date,
};
vm.createContext(pwaSandbox);
for (const name of ['setSessionCreateBusy', 'restoreSessionCreateButton', 'clearPendingSessionCreate', 'sendPendingSessionCreate']) {
  vm.runInContext(functionSource(phoneSource, name), pwaSandbox);
}
for (const name of ['pendingSessionCreateSelection', 'blockPendingSessionCreateChange']) {
  vm.runInContext(functionSource(phoneSource, name), pwaSandbox);
}
pwaState._sessionCreate.payload = { model: 'gpt-5.6-sol', effort: 'ascend', workspaceDir: 'C:\\original' };
const lockedSelection = pwaSandbox.pendingSessionCreateSelection();
assert.equal(lockedSelection.model, 'gpt-5.6-sol');
assert.equal(lockedSelection.effort, 'ascend');
assert.equal(lockedSelection.workspaceDir, 'C:\\original');
assert.equal(pwaSandbox.blockPendingSessionCreateChange(), true, 'pending create must lock competing session choices');
pwaState._sessionCreate.payload = { model: 'gpt-5.6-sol' };
pwaSandbox.sendPendingSessionCreate(true);
assert.equal(pwaSent[0]?.payload?.createId, 'create-pwa-retry01', 'reconnect retry must preserve stable createId');
assert.equal(pwaSent[0]?.withId, true);
vm.runInContext(callbackSource(phoneSource, "relay.on('session.created'"), pwaSandbox);
pwaSandbox.__callback({ v: 1, t: 'session.created', sessionId: 'quick_app_without_create_id', ok: true });
assert.equal(pwaState._sessionCreate?.createId, 'create-pwa-retry01', 'unrelated quick-open ack must not settle normal create');
assert.equal(pwaOpened.length, 0, 'unrelated quick-open ack must not yank the screen');
                                                                               
                                                                             
                                                             
if (testMixedVersions) {
  const legacyDesktopFrameId = pwaState._sessionCreate.frameId;
  pwaSandbox.__callback({ v: 1, t: 'session.created', id: legacyDesktopFrameId, sessionId: 'legacy_desktop_success', ok: true });
  assert.equal(pwaState._sessionCreate, null, 'new PWA must settle a frame-correlated shipped-desktop success');
  assert.deepEqual(pwaOpened, ['legacy_desktop_success']);
  pwaOpened.length = 0;
  pwaState._sessionCreate = {
    createId: 'create-pwa-retry01', payload: { model: 'gpt-5.6-sol' },
    button: { isConnected: true, disabled: false, innerHTML: '', appendChild() {}, textContent: '' },
    frameId: null, timer: null, originOpenId: null,
  };
  pwaSandbox.sendPendingSessionCreate(true);
}
pwaSandbox.__callback({ v: 1, t: 'session.created', createId: 'create-pwa-retry01', ok: false, retryable: true, error: 'renderer timeout' });
assert.equal(pwaState._sessionCreate?.createId, 'create-pwa-retry01', 'ambiguous timeout must retain stable key');
pwaState._sessionCreate.button.isConnected = false;
pwaSandbox.__callback({ v: 1, t: 'session.created', createId: 'create-pwa-retry01', sessionId: 'late_success', ok: true });
assert.equal(pwaOpened.length, 0, 'late ack after sheet navigation must not yank the screen');

const onopenStart = phoneSource.indexOf('ws.onopen = () =>');
const onopenBody = extractBalanced(phoneSource, onopenStart);
const pairedStart = phoneSource.indexOf('  _activatePaired(socket) {');
const pairedBody = extractBalanced(phoneSource, pairedStart);
assert.doesNotMatch(onopenBody, /sendPendingSessionCreate\(true\)/, 'transport admission alone must not resend a pending create');
assert.match(phoneSource, /frame\.t === 'pair\.ready'[\s\S]*?this\._activatePaired\(socket\)/, 'device proof must activate the paired transport');
assert.match(pairedBody, /sendPendingSessionCreate\(true\)/, 'paired transport activation must resend the same pending create');
assert.match(phoneSource, /account\.switch\.result[\s\S]*?clearPendingSessionCreate\(/, 'account switch must clear pending create');
assert.match(phoneSource, /relay\.on\('deauth'[\s\S]*?clearPendingSessionCreate\(/, 'hard deauth must clear pending create');
assert.match(phoneSource, /async function doLogout\([\s\S]*?clearPendingSessionCreate\(/, 'logout must clear pending create');

assert.match(mainSource, /newSession:\s*async\s*\(opts:[\s\S]*?await portalRendererRequest\('newSession',\s*\{[\s\S]*?createId,[\s\S]*?principalHash,[\s\S]*?\},\s*[\d_]+\)/, 'main must await the correlated renderer create request with a sanitized principal-scoped key');
assert.match(mainSource, /createHash\('sha256'\)[\s\S]*?principalHash[\s\S]*?portalRendererRequest\('newSession'/, 'main must scope renderer create key to authenticated principal');
assert.match(mainSource, /renderer create (?:timed out|failed)/, 'main must surface an explicit renderer create error');
assert.match(appSource, /kind === 'newSession'[\s\S]*?createPortalSession\(/, 'renderer must use persisted store-owned idempotency helper');
assert.match(appSource, /await createPortalSession\([\s\S]*?persistNow:\s*forcePersistNow/, 'renderer must await durable persistence before replying to main');
assert.match(mainSource, /if \(!sessionId\)[\s\S]*?r\?\.retryable === true[\s\S]*?retryable:\s*true/, 'main must preserve renderer durability retryability');
assert.doesNotMatch(appSource, /onRemoteNewSession/, 'legacy fire-and-forget renderer create path must be removed');
assert.doesNotMatch(preloadSource, /onRemoteNewSession/, 'legacy preload create listener must be removed');
assert.doesNotMatch(typesSource, /onRemoteNewSession/, 'legacy renderer API type must be removed');
assert.match(phoneSource, /relay\.send\('session\.new',[\s\S]*?,\s*true\)/, 'phone create request must carry a reply correlation id');
assert.match(phoneSource, /createId/, 'phone must use a stable create id across retries');
assert.match(phoneSource, /session\.created[\s\S]*?f\.ok === false[\s\S]*?showToast/, 'phone must visibly recover from a create failure');
assert.match(portalSource, /lastPresenceAt/, 'portal status must expose presence freshness');
assert.match(portalSource, /teardownSocket\(\)[\s\S]*?this\.clients = 0;[\s\S]*?this\.lastPresenceAt = null;/, 'direct socket teardown must clear presence generation');

console.log('mobile session create contract: OK (ack + idempotency + failure + presence freshness)');
