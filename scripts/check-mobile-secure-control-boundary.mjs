import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appSource = fs.readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8').replace(/\r\n/g, '\n');
const bridgeSource = fs.readFileSync(path.join(root, 'mobile-portal/relay/src/bridge.ts'), 'utf8').replace(/\r\n/g, '\n');
const workerSource = fs.readFileSync(path.join(root, 'mobile-portal/relay/src/worker.ts'), 'utf8').replace(/\r\n/g, '\n');
const desktopSource = fs.readFileSync(path.join(root, 'electron/mobilePortal.ts'), 'utf8').replace(/\r\n/g, '\n');
const secureFrameSource = fs.readFileSync(path.join(root, 'electron/secureFrame.ts'), 'utf8').replace(/\r\n/g, '\n');
const mobileSecureFrameSource = fs.readFileSync(path.join(root, 'electron/mobileSecureFrame.ts'), 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function balancedBlock(source, needle) {
  const start = source.indexOf(needle);
  if (start < 0) throw new Error(`missing source seam: ${needle}`);
  const open = source.indexOf('{', start);
  if (open < 0) throw new Error(`missing opening brace: ${needle}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated source seam: ${needle}`);
}

function makeStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
  };
}

function makeIndexedDb(seedRecord = null) {
  const values = new Map();
  if (seedRecord) values.set(String(seedRecord.id), seedRecord);
  const asyncRequest = (operation) => {
    const request = {};
    queueMicrotask(() => {
      try {
        request.result = operation();
        request.onsuccess?.();
      } catch (error) {
        request.error = error;
        request.onerror?.();
      }
    });
    return request;
  };
  const objectStore = {
    get(id) { return asyncRequest(() => values.get(String(id))); },
    put(record) { return asyncRequest(() => { values.set(String(record.id), record); return record.id; }); },
    delete(id) { return asyncRequest(() => values.delete(String(id))); },
  };
  const db = {
    objectStoreNames: { contains(name) { return name === 'keys'; } },
    createObjectStore() { return objectStore; },
    transaction() { return { objectStore() { return objectStore; } }; },
  };
  return {
    values,
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = db;
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function evaluateClientInstanceId(storage, serial) {
  const start = appSource.indexOf('const clientInstanceId = (() => {');
  const end = appSource.indexOf('\n})();', start);
  if (start < 0 || end < 0) throw new Error('clientInstanceId seam missing');
  const declaration = appSource.slice(start, end + '\n})();'.length);
  const crypto = {
    randomUUID: () => `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
    getRandomValues: (bytes) => { bytes.fill(serial & 255); return bytes; },
  };
  const context = { crypto, sessionStorage: storage, localStorage: storage };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(`${declaration}\nglobalThis.__clientInstanceId = clientInstanceId;`).runInContext(context);
  return context.__clientInstanceId;
}

function stableClientIdentityContract(result) {
  return typeof result.first === 'string'
    && result.first.length >= 8
    && result.first === result.reload
    && result.separate !== result.first;
}

function loadWorkerModule(source) {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    require(id) {
      if (id === './jwt') return { verifySupabaseJwtClaims: async () => ({ sub: 'fixture', exp: 9_999_999_999 }) };
      if (id === './bridge') return { PortalBridge: class PortalBridge {} };
      throw new Error(`unexpected worker dependency: ${id}`);
    },
    URL,
    Request,
    Response,
  }, { filename: 'worker-role-boundary.guard.cjs' });
  return module.exports;
}

const worker = loadWorkerModule(workerSource);
need(worker.ticketRoleAllowedForOrigin('https://portal.example.com', 'client') === true,
  'the allowed phone origin must mint only a client ticket');
need(worker.ticketRoleAllowedForOrigin('https://portal.example.com', 'agent') === false,
  'an authenticated browser origin must not mint an agent ticket');
need(worker.ticketRoleAllowedForOrigin('', 'agent') === true,
  'the native desktop request must mint only an agent ticket');
need(worker.ticketRoleAllowedForOrigin('', 'client') === false,
  'an originless native caller must not mint a phone ticket');
const roleMutant = loadWorkerModule(workerSource.replace(
  "return origin ? role === 'client' : role === 'agent';",
  'return role === \'agent\' || role === \'client\';',
));
need(roleMutant.ticketRoleAllowedForOrigin('https://portal.example.com', 'agent') !== false,
  'ticket-role separation mutation must be observed and rejected');

const tabStorage = makeStorage();
const identityResult = {
  first: evaluateClientInstanceId(tabStorage, 1),
  reload: evaluateClientInstanceId(tabStorage, 2),
  separate: evaluateClientInstanceId(makeStorage(), 3),
};
need(stableClientIdentityContract(identityResult),
  'a phone tab reload must reuse its client identity while a separate tab gets a different identity');
const identityGood = { first: 'phone-tab-a', reload: 'phone-tab-a', separate: 'phone-tab-b' };
need(!stableClientIdentityContract({ ...identityGood, reload: 'phone-tab-stale' }),
  'client identity reload mutation must be rejected');
need(!stableClientIdentityContract({ ...identityGood, separate: identityGood.first }),
  'client identity tab-collision mutation must be rejected');

class SocketMock {
  constructor(url = '') {
    this.url = String(url);
    this.readyState = 0;
    this.sent = [];
    this.closed = false;
    this.attachment = {};
    this.tags = [];
  }
  send(value) { this.sent.push(value); }
  close(code, reason) { this.closed = true; this.closeCode = code; this.closeReason = reason; }
  serializeAttachment(value) { this.attachment = { ...value }; }
  deserializeAttachment() { return this.attachment; }
}

class ResponseMock {
  constructor(body = null, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.webSocket = init.webSocket;
  }
}

async function exerciseBridgeAdmission(source = bridgeSource) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    URL,
    Request,
    Response: ResponseMock,
    TextEncoder,
    Date,
    console,
    crypto: requireCrypto.webcrypto,
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    WebSocketPair: class WebSocketPair {
      constructor() { return { 0: new SocketMock(), 1: new SocketMock() }; }
    },
  };
  vm.runInNewContext(output, context, { filename: 'bridge.guard.cjs' });
  const PortalBridge = module.exports.PortalBridge;
  const sockets = [];
  const values = new Map();
  const state = {
    storage: {
      async setAlarm() {},
      async get(key) { return values.get(String(key)); },
      async put(key, value) { values.set(String(key), value); },
      async delete(key) { return values.delete(String(key)); },
    },
    acceptWebSocket(socket, tags) { socket.tags = [...tags]; sockets.push(socket); },
    getWebSockets(tag) { return sockets.filter((socket) => !socket.closed && socket.tags.includes(tag)); },
  };
  const bridge = new PortalBridge(state, { APEX_ADMIN_USER_IDS: 'admin', APEX_DEVICE_KEYS: 'device' });
  await bridge.fetch(new Request('https://relay.invalid/?role=agent&device=desktop'));
  const agent = sockets.find((socket) => socket.attachment.role === 'agent');
  const responses = [];
  for (let index = 0; index < 8; index += 1) {
    responses.push(await bridge.fetch(new Request(`https://relay.invalid/?role=client&clientId=phone-tab-${index}`)));
    const admitted = [...sockets].reverse().find((socket) => socket.attachment.clientId === `phone-tab-${index}`);
    admitted.attachment.paired = true;
  }
  const original = sockets.find((socket) => socket.attachment.clientId === 'phone-tab-0');
  const replacement = await bridge.fetch(new Request('https://relay.invalid/?role=client&clientId=phone-tab-0'));
  const pending = [...sockets].reverse().find((socket) => socket.attachment.clientId === 'phone-tab-0' && socket !== original);
  const originalClosedBeforeProof = Boolean(original?.closed);
  const activeBeforeProof = state.getWebSockets('client').length;
  const agentFramesBeforeHostile = agent.sent.length;
  await bridge.webSocketMessage(pending, JSON.stringify({ v: 1, t: 'session.delete', sessionId: 'victim' }));
  const pendingApplicationForwarded = agent.sent.slice(agentFramesBeforeHostile).some((message) => {
    try { return JSON.parse(String(message)).t === 'session.delete'; }
    catch { return false; }
  });
  await bridge.webSocketMessage(agent, JSON.stringify({
    v: 1,
    t: 'pair.ready',
    clientId: 'phone-tab-0',
    nonce: pending.attachment.pairingNonce,
  }));
  return {
    initialStatuses: responses.map((response) => response.status),
    replacementStatus: replacement.status,
    originalClosed: originalClosedBeforeProof,
    activeClients: activeBeforeProof,
    originalClosedAfterProof: Boolean(original?.closed),
    activeClientsAfterProof: state.getWebSockets('client').length,
    replacementPaired: pending.attachment.paired === true,
    pendingApplicationForwarded,
  };
}

async function exerciseTicketReplay() {
  const output = ts.transpileModule(bridgeSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const values = new Map();
  let transactionTail = Promise.resolve();
  const storage = {
    async setAlarm() {},
    async get(key) { return values.get(String(key)); },
    async put(key, value) { values.set(String(key), value); },
    async delete(key) { return values.delete(String(key)); },
    async transaction(callback) {
      const previous = transactionTail;
      let release;
      transactionTail = new Promise((resolve) => { release = resolve; });
      await previous;
      try { return await callback(storage); }
      finally { release(); }
    },
  };
  const state = {
    storage,
    acceptWebSocket() {},
    getWebSockets() { return []; },
  };
  const context = {
    module,
    exports: module.exports,
    URL,
    Request,
    Response,
    TextEncoder,
    Date,
    console,
    crypto: requireCrypto.webcrypto,
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    WebSocketPair: class {},
  };
  vm.runInNewContext(output, context, { filename: 'bridge-ticket.guard.cjs' });
  const bridge = new module.exports.PortalBridge(state, { APEX_ADMIN_USER_IDS: 'admin', APEX_DEVICE_KEYS: 'device' });
  const minted = await bridge.fetch(new Request('https://bridge.invalid/_ticket/mint', {
    method: 'POST',
    body: JSON.stringify({ role: 'client', clientId: 'phone-tab-stable', socketExp: 9999999999 }),
  }));
  const payload = await minted.json();
  const disclosedSecret = Buffer.from(String(payload.pairingSecret || ''), 'base64url');
  let forgedControlAccepted = false;
  if (disclosedSecret.length === 32) {
    const secure = loadSecureFrameModule();
    const forged = secure.sealFrame({
      payload: { v: 1, t: 'session.delete', sessionId: 'victim' },
      pairingSecret: disclosedSecret,
      senderDeviceId: String(payload.phoneDeviceId || 'phone-tab-stable'),
      receiverDeviceId: String(payload.desktopDeviceId || 'desktop-guard'),
      role: 'phone-to-desktop',
      epoch: Number(payload.epoch || 1),
      counter: 1,
      opId: 'unpaired-forgery',
      expiresAt: Date.now() + 60_000,
    });
    forgedControlAccepted = secure.verifyFrame({
      frame: forged,
      pairingSecret: disclosedSecret,
      expectedReceiverDeviceId: String(payload.desktopDeviceId || 'desktop-guard'),
      expectedRole: 'phone-to-desktop',
      peer: { epoch: Number(payload.epoch || 1), lastCounter: 0 },
      now: Date.now(),
    }).ok === true;
  }
  const consume = () => bridge.fetch(new Request('https://bridge.invalid/_ticket/consume', {
    method: 'POST',
    body: JSON.stringify({ ticket: payload.ticket }),
  }));
  const consumeStatuses = (await Promise.all([consume(), consume()]))
    .map((response) => response.status)
    .sort((left, right) => left - right);
  return {
    minted: minted.status,
    consumeStatuses,
    mintFields: Object.keys(payload).sort(),
    deviceAuthorityDisclosed: disclosedSecret.length === 32,
    forgedControlAccepted,
  };
}

function replacementAdmissionContract(result) {
  return result.initialStatuses.length === 8
    && result.initialStatuses.every((status) => status === 101)
    && result.replacementStatus === 101
    && result.originalClosed === false
    && result.activeClients === 9
    && result.originalClosedAfterProof === true
    && result.activeClientsAfterProof === 8
    && result.replacementPaired === true
    && result.pendingApplicationForwarded === false;
}

let bridgeResult = null;
try {
  bridgeResult = await exerciseBridgeAdmission();
  need(replacementAdmissionContract(bridgeResult),
    `a replacement must remain pending until proof, then atomically supersede its matching phone: ${JSON.stringify(bridgeResult)}`);
  need(bridgeResult.originalClosed === false,
    `an unproved storage clone must not displace the live phone socket: ${JSON.stringify(bridgeResult)}`);
} catch (error) {
  need(false, `relay bridge admission fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}
const admissionGood = {
  initialStatuses: Array(8).fill(101), replacementStatus: 101,
  originalClosed: false, activeClients: 9,
  originalClosedAfterProof: true, activeClientsAfterProof: 8, replacementPaired: true,
  pendingApplicationForwarded: false,
};
need(!replacementAdmissionContract({ ...admissionGood, replacementStatus: 429 }),
  'client-cap rejection mutation must be rejected');
need(!replacementAdmissionContract({ ...admissionGood, originalClosed: true, activeClients: 8 }),
  'unproved replacement displacement mutation must be rejected');
need(!replacementAdmissionContract({ ...admissionGood, originalClosedAfterProof: false, activeClientsAfterProof: 9 }),
  'proved replacement promotion mutation must be rejected');
try {
  const unprovedForwardMutant = bridgeSource.replace(
    'if ((!clientAttachment.paired || clientAttachment.needsProof === true) && !pairingFrame) return;',
    'if (false && (!clientAttachment.paired || clientAttachment.needsProof === true) && !pairingFrame) return;',
  );
  const mutantAdmission = await exerciseBridgeAdmission(unprovedForwardMutant);
  need(unprovedForwardMutant !== bridgeSource && mutantAdmission.pendingApplicationForwarded === true,
    'unproved replacement application-forward mutation must be observed and rejected');
} catch (error) {
  need(false, `relay pending-proof mutation fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const ticketReplay = await exerciseTicketReplay();
  need(ticketReplay.minted === 200 && ticketReplay.consumeStatuses.join(',') === '200,401',
    `simultaneous relay ticket consumes must have exactly one winner: ${JSON.stringify(ticketReplay)}`);
  need(ticketReplay.deviceAuthorityDisclosed === false && ticketReplay.forgedControlAccepted === false,
    `an authenticated but unpaired client must not receive device authority or forge accepted control: ${JSON.stringify(ticketReplay)}`);
  need(ticketReplay.mintFields.join(',') === 'desktopDeviceId,epoch,expiresAt,phoneDeviceId,ticket',
    `relay ticket mint must expose only transport admission and public channel metadata: ${ticketReplay.mintFields.join(',')}`);
} catch (error) {
  need(false, `relay ticket replay fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

function normalizedPrivateKeyContract(source = mobileSecureFrameSource) {
  const desktop = loadMobileSecureFrameModule(loadSecureFrameModule(), source);
  const shortScalar = Buffer.alloc(31, 7);
  const normalized = desktop.normalizeP256PrivateKey(shortScalar);
  return normalized.length === 32
    && normalized[0] === 0
    && Buffer.from(normalized.subarray(1)).equals(shortScalar);
}

try {
  need(normalizedPrivateKeyContract(),
    'a valid short P-256 scalar must persist as a fixed-width 32-byte desktop key');
  const scalarPaddingMutant = mobileSecureFrameSource.replace(
    'value.copy(normalized, 32 - value.length);',
    'value.copy(normalized, 0);',
  );
  need(scalarPaddingMutant !== mobileSecureFrameSource && !normalizedPrivateKeyContract(scalarPaddingMutant),
    'P-256 scalar left-padding mutation must be observed and rejected');
} catch (error) {
  need(false, `desktop private-key persistence fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

async function exerciseExplicitDevicePairing(
  source = appSource,
  desktopSecureSource = mobileSecureFrameSource,
  exerciseMalformed = true,
) {
  const secureStart = source.indexOf("const SECURE_FRAME_SCHEMA = 'secure_frame_v1';");
  const secureEnd = source.indexOf('\nconst relay = {', secureStart);
  if (secureStart < 0 || secureEnd < 0) throw new Error('phone pairing seam missing');
  const storage = makeStorage();
  const createPhoneContext = (clientId, localStorage, indexedDB = makeIndexedDb()) => {
    const context = {
      crypto: requireCrypto.webcrypto,
      TextEncoder,
      TextDecoder,
      btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
      atob(value) {
        const encoded = String(value || '');
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
          throw new Error('invalid base64');
        }
        return Buffer.from(encoded, 'base64').toString('binary');
      },
      localStorage,
      indexedDB,
      navigator: { userAgent: 'Guard Phone' },
    };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(`
      const clientInstanceId = ${JSON.stringify(clientId)};
      ${source.slice(secureStart, secureEnd)}
      globalThis.__mobile = mobileSecureFrame;
    `).runInContext(context);
    return context;
  };
  const phoneDb = makeIndexedDb();
  const context = createPhoneContext('phone-tab-stable', storage, phoneDb);
  const ticket = {
    ticket: `${'a'.repeat(64)}.${'b'.repeat(43)}`,
    expiresAt: Date.now() + 30_000,
    epoch: 41,
    desktopDeviceId: 'desktop-pairing-guard',
    phoneDeviceId: 'phone-tab-stable',
  };
  const authorityStorageKey = `apex.mobileRelayPairing.v3.${ticket.phoneDeviceId}`;
  const initiallyPaired = await context.__mobile.configure(ticket);
  await context.__mobile.beginPairing('device-key-seed');
  const seededDeviceKeys = phoneDb.values.get('device-v1');
  const seededSigningPublicKey = Buffer.from(
    await requireCrypto.webcrypto.subtle.exportKey('raw', seededDeviceKeys.signPublicKey),
  ).toString('base64url');
  const seededExchangePublicKey = Buffer.from(
    await requireCrypto.webcrypto.subtle.exportKey('raw', seededDeviceKeys.exchangePublicKey),
  ).toString('base64url');
  let corruptGrantCleared = true;
  if (exerciseMalformed) {
    const malformedRecords = [
      '{not-json',
      JSON.stringify({ version: 2, epoch: ticket.epoch, desktopDeviceId: ticket.desktopDeviceId, phoneDeviceId: ticket.phoneDeviceId }),
      JSON.stringify({
        version: 3,
        epoch: ticket.epoch,
        desktopDeviceId: ticket.desktopDeviceId,
        phoneDeviceId: ticket.phoneDeviceId,
        desktopExchangePublicKey: 'not-valid-base64!',
        deviceSigningPublicKey: 'also-invalid',
        deviceExchangePublicKey: 'also-invalid',
      }),
      JSON.stringify({
        version: 3,
        epoch: ticket.epoch,
        desktopDeviceId: ticket.desktopDeviceId,
        phoneDeviceId: ticket.phoneDeviceId,
        desktopExchangePublicKey: 'A'.repeat(87),
        deviceSigningPublicKey: seededSigningPublicKey,
        deviceExchangePublicKey: seededExchangePublicKey,
      }),
    ];
    for (const record of malformedRecords) {
      storage.setItem(authorityStorageKey, record);
      const accepted = await context.__mobile.configure(ticket);
      corruptGrantCleared = corruptGrantCleared
        && accepted === false
        && storage.getItem(authorityStorageKey) === null;
    }
  }
  const nonce = 'socket-specific-nonce-guard';
  const request = await context.__mobile.beginPairing(nonce);
  const secure = loadSecureFrameModule();
  const desktop = loadMobileSecureFrameModule(secure, desktopSecureSource);
  const offer = desktop.createMobilePairingOffer(request.clientPublicKey);
  const phoneCode = await context.__mobile.acceptPairChallenge({
    requestId: offer.requestId,
    desktopPublicKey: offer.desktopPublicKey,
  });
  const desktopExchange = requireCrypto.createECDH('prime256v1');
  desktopExchange.generateKeys();
  await context.__mobile.acceptPairGrant({
    requestId: offer.requestId,
    ...offer.encryptGrant({
      epoch: ticket.epoch,
      desktopDeviceId: ticket.desktopDeviceId,
      phoneDeviceId: ticket.phoneDeviceId,
      desktopExchangePublicKey: desktopExchange.getPublicKey().toString('base64url'),
    }),
  });
  const proof = await context.__mobile.pairingProof(nonce);
  const proofInput = {
    deviceSigningPublicKey: request.deviceSigningPublicKey,
    nonce,
    clientId: ticket.phoneDeviceId,
    epoch: ticket.epoch,
    desktopDeviceId: ticket.desktopDeviceId,
    proof,
  };
  const persistedPaired = await context.__mobile.configure(ticket);
  const savedGrant = storage.getItem(authorityStorageKey);
  const savedMetadata = JSON.parse(savedGrant);
  const storageIsPublicMetadataOnly = !Object.keys(savedMetadata).some((key) => /secret|private/i.test(key));
  const sameIdentityCloneStorage = makeStorage();
  sameIdentityCloneStorage.setItem(authorityStorageKey, savedGrant);
  const sameIdentityCloneDb = makeIndexedDb();
  const sameIdentityClone = createPhoneContext(ticket.phoneDeviceId, sameIdentityCloneStorage, sameIdentityCloneDb);
  const sameIdentityStorageCloneAccepted = await sameIdentityClone.__mobile.configure(ticket);
  let sameIdentityCloneRequiresApproval = false;
  let clonedProofAccepted = false;
  if (!sameIdentityStorageCloneAccepted) {
    const cloneNonce = 'clone-storage-nonce';
    const cloneRequest = await sameIdentityClone.__mobile.beginPairing(cloneNonce);
    sameIdentityCloneRequiresApproval = cloneRequest?.t === 'pair.request';
    const cloneKeys = sameIdentityCloneDb.values.get('device-v1');
    const cloneProof = new Uint8Array(await requireCrypto.webcrypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      cloneKeys.signPrivateKey,
      new TextEncoder().encode(JSON.stringify([
        'apex/mobile-device-proof/v2', cloneNonce,
        ticket.phoneDeviceId, ticket.epoch, ticket.desktopDeviceId,
      ])),
    ));
    clonedProofAccepted = desktop.verifyMobilePairingProof({
      ...proofInput,
      nonce: cloneNonce,
      proof: Buffer.from(cloneProof).toString('base64url'),
    });
  }
  const cloneTicket = { ...ticket, phoneDeviceId: 'phone-tab-clone' };
  const directCloneStorage = makeStorage();
  directCloneStorage.setItem(authorityStorageKey, savedGrant);
  const directClone = createPhoneContext(cloneTicket.phoneDeviceId, directCloneStorage);
  const copiedGrantAccepted = await directClone.__mobile.configure(cloneTicket);
  const rewrittenCloneStorage = makeStorage();
  rewrittenCloneStorage.setItem(`apex.mobileRelayPairing.v3.${cloneTicket.phoneDeviceId}`, JSON.stringify({
    ...JSON.parse(savedGrant),
    phoneDeviceId: cloneTicket.phoneDeviceId,
  }));
  const rewrittenClone = createPhoneContext(cloneTicket.phoneDeviceId, rewrittenCloneStorage);
  const rewrittenGrantAcceptedLocally = await rewrittenClone.__mobile.configure(cloneTicket);
  return {
    initiallyPaired,
    corruptGrantCleared,
    codesMatch: phoneCode === offer.code,
    proofAccepted: desktop.verifyMobilePairingProof(proofInput),
    replayOnReplacementAccepted: desktop.verifyMobilePairingProof({ ...proofInput, nonce: 'replacement-socket-nonce' }),
    persistedPaired,
    storageIsPublicMetadataOnly,
    sameIdentityStorageCloneAccepted,
    sameIdentityCloneRequiresApproval,
    copiedGrantAccepted,
    rewrittenGrantAcceptedLocally,
    clonedProofAccepted,
  };
}

try {
  const paired = await exerciseExplicitDevicePairing();
  need(paired.initiallyPaired === false && paired.corruptGrantCleared && paired.codesMatch && paired.proofAccepted
      && paired.replayOnReplacementAccepted === false && paired.persistedPaired
      && paired.storageIsPublicMetadataOnly
      && paired.sameIdentityStorageCloneAccepted === false && paired.sameIdentityCloneRequiresApproval
      && paired.copiedGrantAccepted === false && paired.rewrittenGrantAcceptedLocally === false
      && paired.clonedProofAccepted === false,
    `desktop-approved asymmetric pairing must persist while copied web storage has no device possession: ${JSON.stringify(paired)}`);
  const corruptGrantMutant = appSource.replace(
    "try { stored = JSON.parse(localStorage.getItem(authorityStorageKey) || 'null'); } catch {}",
    "stored = JSON.parse(localStorage.getItem(authorityStorageKey) || 'null');",
  );
  let mutantRejected = false;
  try { await exerciseExplicitDevicePairing(corruptGrantMutant); }
  catch { mutantRejected = true; }
  need(corruptGrantMutant !== appSource && mutantRejected,
    'malformed persisted pairing grant recovery mutation must be rejected');
  const cloneableStorageMutant = appSource
    .replace('const deviceKeys = await mobileDeviceKeyStore.load(false);', 'const deviceKeys = await mobileDeviceKeyStore.load(true);')
    .replace(
      `if (!deviceKeys
          || await mobileDevicePublicKey(deviceKeys.signPublicKey) !== stored.deviceSigningPublicKey
          || await mobileDevicePublicKey(deviceKeys.exchangePublicKey) !== stored.deviceExchangePublicKey) {`,
      'if (false) {',
    );
  const cloneableStorage = await exerciseExplicitDevicePairing(cloneableStorageMutant, mobileSecureFrameSource, false);
  need(cloneableStorageMutant !== appSource && cloneableStorage.sameIdentityStorageCloneAccepted === true,
    'storage-only device-possession mutation must be observed and rejected');
} catch (error) {
  need(false, `explicit mobile device pairing fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

function executeCompactRequest(sendResult) {
  const fn = balancedBlock(appSource, 'function requestSessionCompact()');
  const toasts = [];
  const context = {
    RELAY_SEND_OVERSIZE: 'oversize',
    RELAY_QUEUE_FULL: 'queue-full',
    state: {
      openId: 'session-1',
      streaming: false,
      desktop: 'online',
      _compactPending: null,
      _compactRetryId: null,
      _compactError: '',
      _compactPendingTimer: null,
    },
    relay: { send: () => sendResult },
    toasts,
    showToast: (...args) => { toasts.push(args); },
    updateChatCompactButton() {},
    clearTimeout() {},
    setTimeout() { return 1; },
  };
  vm.createContext(context);
  new vm.Script(`${fn}\nglobalThis.__result = requestSessionCompact();`).runInContext(context);
  return {
    returned: context.__result,
    pending: context.state._compactPending,
    retryId: context.state._compactRetryId,
    error: context.state._compactError,
  };
}

function refusedCompactContract(result) {
  return result.returned === false
    && !result.pending
    && !result.retryId
    && typeof result.error === 'string'
    && result.error.length > 0;
}

for (const sentinel of ['oversize', 'queue-full']) {
  try {
    const result = executeCompactRequest(sentinel);
    need(refusedCompactContract(result),
      `session.compact must refuse the ${sentinel} transport sentinel without creating pending state: ${JSON.stringify(result)}`);
  } catch (error) {
    need(false, `session.compact ${sentinel} fixture failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const compactGood = { returned: false, pending: null, retryId: null, error: 'not queued' };
need(!refusedCompactContract({ ...compactGood, returned: true, pending: 'oversize', retryId: 'oversize', error: '' }),
  'compact oversize acceptance mutation must be rejected');
need(!refusedCompactContract({ ...compactGood, returned: true, pending: 'queue-full', retryId: 'queue-full', error: '' }),
  'compact queue-full acceptance mutation must be rejected');

async function secureSendOrderContract(source) {
  const method = balancedBlock(source, '  _putOnWire(');
  const sent = [];
  const socket = { readyState: 1, send(value) { sent.push(value); }, close() {} };
  const context = {
    Promise,
    socket,
    mobileSecureFrame: {
      async seal(frame) {
        await new Promise((resolve) => setTimeout(resolve, frame.id === 'first' ? 20 : 0));
        return frame.id;
      },
    },
    diagError() {},
  };
  vm.createContext(context);
  new vm.Script(`
    const relay = { ws: socket, _paired: true, ${method} };
    relay._putOnWire({ t: 'message.send', id: 'first' }, socket);
    relay._putOnWire({ t: 'message.send', id: 'second' }, socket);
    globalThis.__relay = relay;
  `).runInContext(context);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return sent.join(',') === 'first,second';
}

try {
  need(await secureSendOrderContract(appSource),
    'concurrent Web Crypto seals must preserve counter and wire order');
  const orderingMutant = appSource.replace(
    'const previous = this._secureSendChain || Promise.resolve();',
    'const previous = Promise.resolve();',
  );
  need(orderingMutant !== appSource && !(await secureSendOrderContract(orderingMutant)),
    'secure send serialization mutation must be rejected');
} catch (error) {
  need(false, `secure send ordering fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

async function executePhoneDial(source = appSource) {
  const dial = balancedBlock(source, '  _dial()');
  const secureStart = source.indexOf("const SECURE_FRAME_SCHEMA = 'secure_frame_v1';");
  const secureEnd = source.indexOf('\nconst relay = {', secureStart);
  if (secureStart < 0 || secureEnd < 0) throw new Error('phone secure-frame seam missing');
  const secureHelpers = source.slice(secureStart, secureEnd);
  const sockets = [];
  class PhoneSocket extends SocketMock {
    constructor(url) { super(url); sockets.push(this); }
  }
  const secure = loadSecureFrameModule();
  const signing = await requireCrypto.webcrypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'],
  );
  const exchange = await requireCrypto.webcrypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'],
  );
  const phoneDb = makeIndexedDb({
    id: 'device-v1',
    signPrivateKey: signing.privateKey,
    signPublicKey: signing.publicKey,
    exchangePrivateKey: exchange.privateKey,
    exchangePublicKey: exchange.publicKey,
  });
  const deviceSigningPublicKey = Buffer.from(await requireCrypto.webcrypto.subtle.exportKey('raw', signing.publicKey)).toString('base64url');
  const deviceExchangePublicKey = Buffer.from(await requireCrypto.webcrypto.subtle.exportKey('raw', exchange.publicKey)).toString('base64url');
  const desktopExchange = requireCrypto.createECDH('prime256v1');
  desktopExchange.generateKeys();
  const desktopExchangePublicKey = desktopExchange.getPublicKey().toString('base64url');
  const shared = desktopExchange.computeSecret(Buffer.from(deviceExchangePublicKey, 'base64url'));
  const secret = requireCrypto.createHmac('sha256', shared)
    .update(JSON.stringify(['apex/mobile-device-channel/v2', 'phone-tab-stable', 4, 'desktop-guard']), 'utf8')
    .digest();
  const errors = [];
  const ticket = {
    ticket: `${'a'.repeat(64)}.${'b'.repeat(43)}`,
    expiresAt: Date.now() + 30_000,
    epoch: 4,
    desktopDeviceId: 'desktop-guard',
    phoneDeviceId: 'phone-tab-stable',
  };
  const phoneStorage = makeStorage();
  phoneStorage.setItem('apex.mobileRelayPairing.v3.phone-tab-stable', JSON.stringify({
    version: 3,
    epoch: 4,
    desktopDeviceId: 'desktop-guard',
    phoneDeviceId: 'phone-tab-stable',
    desktopExchangePublicKey,
    deviceSigningPublicKey,
    deviceExchangePublicKey,
  }));
  const context = {
    state: { session: { access_token: 'phone-access-secret' }, openId: null, _sessionCreate: null, queuesBySession: {} },
    RELAY_URL: 'wss://relay.invalid',
    WebSocket: PhoneSocket,
    URL,
    fetch: async (_url, init) => {
      if (init?.headers?.Authorization !== 'Bearer phone-access-secret') throw new Error('ticket bearer missing');
      return { ok: true, status: 200, async json() { return ticket; } };
    },
    crypto: requireCrypto.webcrypto,
    TextEncoder,
    TextDecoder,
    AbortController,
    setTimeout,
    clearTimeout,
    btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
    atob: (value) => Buffer.from(value, 'base64').toString('binary'),
    localStorage: phoneStorage,
    indexedDB: phoneDb,
    encodeURIComponent,
    diagLog() {},
    diagError(...args) { errors.push(args.map(String).join(' ')); },
    diagPostBestEffort() {},
    showToast() {},
    navigator: { onLine: true },
  };
  vm.createContext(context);
  new vm.Script(`
    const clientInstanceId = 'phone-tab-stable';
    ${secureHelpers}
    const relay = {
      ws: null,
      clientId: 'phone-tab-stable',
      backoff: 1000,
      _refreshing: false,
      dispatches: [],
      setStatus() {},
      scheduleReconnect() {},
      startPing() {},
      send() {},
      _flushOutbound() {},
      dispatch(frame) { this.dispatches.push(frame); },
      ${dial}
    };
    globalThis.__dial = relay._dial();
    globalThis.__relay = relay;
  `).runInContext(context);
  await context.__dial;
  context.__relay._paired = true;
  const socket = sockets[0];
  socket.onmessage({ data: JSON.stringify({ v: 1, t: 'session.delete', sessionId: 'victim' }) });
  await Promise.resolve();
  const authentic = secure.sealFrame({
    payload: { v: 1, t: 'sessions.list', sessions: [] },
    pairingSecret: secret,
    senderDeviceId: 'desktop-guard',
    receiverDeviceId: 'phone-tab-stable',
    role: 'desktop-to-phone',
    epoch: 4,
    counter: Date.now() * 1000,
    opId: 'desktop-fixture',
    expiresAt: Date.now() + 60_000,
  });
  socket.onmessage({ data: JSON.stringify(authentic) });
  socket.onmessage({ data: JSON.stringify(authentic) });
  for (let attempt = 0; attempt < 20 && !context.__relay.dispatches.some((frame) => frame.t === 'sessions.list'); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return {
    url: socket.url,
    rawDispatches: context.__relay.dispatches.filter((frame) => frame.t === 'session.delete').length,
    authenticDispatches: context.__relay.dispatches.filter((frame) => frame.t === 'sessions.list').length,
    errors,
  };
}

async function executeDesktopConnect() {
  const connectMethod = balancedBlock(desktopSource, '  private async connect(');
  const rejectSecureInboundFrameMethod = balancedBlock(desktopSource, '  private rejectSecureInboundFrame(');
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
      clients = 0;
      lastPresenceAt = null;
      lastRequestAt = null;
      handled = [];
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
      pairedClients = new Set(['phone-tab-stable']);
      consumedPairProofs = new Map();
      deps = {};
      transportContext = { run: (_scope, fn) => fn() };
      teardownSocket() {}
      setStatus() {}
      scheduleReconnect() {}
      startPing() {}
      stopPing() {}
      abortSideChats() {}
      send() { return true; }
      sendCapabilities() { return Promise.resolve(); }
      pushProvidersState() { return Promise.resolve(); }
      pushUpdateStatus() { return Promise.resolve(); }
      isCurrentSocket(socket, generation) { return !this.stopped && generation === this.connectGeneration && this.ws === socket; }
      handle(frame) { this.handled.push(frame); return Promise.resolve(); }
      surfaceProtocolError() {}
      loadOrCreatePairingAuthority() {
        return {
          desktopExchangePrivateKey: desktopExchangePrivateKeyFixture,
          devices: new Map([['phone-tab-stable', {
            deviceSigningPublicKey: devicePublicKeyFixture,
            deviceExchangePublicKey: devicePublicKeyFixture,
            pairedAt: Date.now(),
          }]]),
        };
      }
      clientSecureChannel(clientId) {
        return clientId === 'phone-tab-stable'
          ? new MobileSecureFrameChannel(ticketFixture, 'desktop', deviceSecretFixture)
          : null;
      }
      handlePairRequest() { return Promise.resolve(); }
      handlePairProof() {}
      ${rejectSecureInboundFrameMethod}
      ${connectMethod}
    }
    globalThis.__runDesktop = async () => {
      const harness = new Harness();
      await harness.connect(1);
      return harness;
    };
  `;
  const output = ts.transpileModule(harnessSource, {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const sockets = [];
  class DesktopSocket extends SocketMock {
    constructor(url) { super(url); sockets.push(this); }
  }
  const secure = loadSecureFrameModule();
  const mobileSecure = loadMobileSecureFrameModule(secure);
  const secret = Buffer.alloc(32, 7);
  const ticket = {
    ticket: `${'a'.repeat(64)}.${'b'.repeat(43)}`,
    expiresAt: Date.now() + 30_000,
    pairingSecret: secret.toString('base64url'),
    epoch: 4,
    desktopDeviceId: 'desktop-guard',
    phoneDeviceId: 'phone-tab-stable',
  };
  const context = {
    WebSocket: DesktopSocket,
    encodeURIComponent,
    Promise,
    console,
    mintMobileRelayTicket: async () => ticket,
    MobileSecureFrameChannel: mobileSecure.MobileSecureFrameChannel,
    desktopExchangePrivateKeyFixture: Buffer.alloc(32, 29),
    devicePublicKeyFixture: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url'),
    deviceSecretFixture: secret,
    ticketFixture: ticket,
    Buffer,
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(output).runInContext(context);
  const harness = await context.__runDesktop();
  harness.pairedClients.add('phone-tab-stable');
  const socket = sockets[0];
  socket.onmessage({ data: JSON.stringify({ v: 1, t: 'session.delete', sessionId: 'victim' }) });
  await Promise.resolve();
  harness.pairedClients.add('phone-tab-stable');
  const authentic = secure.sealFrame({
    payload: { v: 1, t: 'sessions.list' },
    pairingSecret: secret,
    senderDeviceId: 'phone-tab-stable',
    receiverDeviceId: 'desktop-guard',
    role: 'phone-to-desktop',
    epoch: 4,
    counter: Date.now() * 1000,
    opId: 'phone-fixture',
    expiresAt: Date.now() + 60_000,
  });
  socket.onmessage({ data: JSON.stringify(authentic) });
  await Promise.resolve();
  return {
    url: socket.url,
    rawHandles: harness.handled.filter((frame) => frame.t === 'session.delete').length,
    authenticHandles: harness.handled.filter((frame) => frame.t === 'sessions.list').length,
  };
}

function credentialFreeSocketUrl(url, fixtureSecret) {
  if (!url || String(url).includes(fixtureSecret)) return false;
  const parsed = new URL(url);
  return !['token', 'access_token', 'key'].some((name) => parsed.searchParams.has(name));
}

let phoneTransport = null;
let desktopTransport = null;
try {
  phoneTransport = await executePhoneDial();
  need(credentialFreeSocketUrl(phoneTransport.url, 'phone-access-secret'),
    `phone WebSocket URL must use a one-time relay ticket, not the Supabase access token: ${phoneTransport.url}`);
} catch (error) {
  need(false, `phone transport fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}
try {
  desktopTransport = await executeDesktopConnect();
  need(credentialFreeSocketUrl(desktopTransport.url, 'desktop-access-secret'),
    `desktop WebSocket URL must use a one-time relay ticket, not the access token: ${desktopTransport.url}`);
} catch (error) {
  need(false, `desktop transport fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}
const ticketUrl = 'wss://relay.invalid/client?ticket=one-time-fixture';
need(credentialFreeSocketUrl(ticketUrl, 'fixture-secret'), 'one-time ticket fixture must satisfy the credential-free URL contract');
need(!credentialFreeSocketUrl(`${ticketUrl}&token=fixture-secret`, 'fixture-secret'),
  'phone access-token query mutation must be rejected');
need(!credentialFreeSocketUrl('wss://relay.invalid/agent/desktop-access-secret', 'desktop-access-secret'),
  'desktop access-token path mutation must be rejected');

function loadSecureFrameModule() {
  const output = ts.transpileModule(secureFrameSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require(specifier) {
      if (specifier === 'node:crypto') return requireCrypto;
      throw new Error(`unexpected secure-frame dependency: ${specifier}`);
    },
    Buffer,
  };
  vm.runInNewContext(output, context, { filename: 'secureFrame.guard.cjs' });
  return module.exports;
}

function loadMobileSecureFrameModule(secure, source = mobileSecureFrameSource) {
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require(specifier) {
      if (specifier === 'node:crypto') return requireCrypto;
      if (specifier === './secureFrame.js') return secure;
      throw new Error(`unexpected mobile-secure dependency: ${specifier}`);
    },
    Buffer,
    URL,
    fetch,
    AbortSignal,
  };
  vm.runInNewContext(output, context, { filename: 'mobileSecureFrame.guard.cjs' });
  return module.exports;
}

import requireCrypto from 'node:crypto';

try {
  const secure = loadSecureFrameModule();
  const secret = Buffer.alloc(32, 7);
  const peer = { epoch: 4, lastCounter: 0 };
  const frame = secure.sealFrame({
    payload: { v: 1, t: 'session.delete', sessionId: 'fixture' },
    pairingSecret: secret,
    senderDeviceId: 'phone-a',
    receiverDeviceId: 'desktop-a',
    role: 'phone-to-desktop',
    epoch: 4,
    counter: 1,
    opId: 'delete-fixture',
    expiresAt: Date.now() + 60_000,
  });
  const opened = secure.verifyFrame({
    frame,
    pairingSecret: secret,
    expectedReceiverDeviceId: 'desktop-a',
    expectedRole: 'phone-to-desktop',
    peer,
    now: Date.now(),
  });
  need(opened.ok === true && opened.payload?.t === 'session.delete',
    'secure_frame_v1 primitive must open an authentic directional frame');
  const replayPeer = secure.acceptCounter(peer, 1);
  need(secure.verifyFrame({ frame, pairingSecret: secret, expectedReceiverDeviceId: 'desktop-a', expectedRole: 'phone-to-desktop', peer: replayPeer, now: Date.now() }).reason === 'replayed_counter',
    'secure_frame_v1 replay mutation must be rejected');
  need(secure.verifyFrame({ frame, pairingSecret: secret, expectedReceiverDeviceId: 'desktop-a', expectedRole: 'desktop-to-phone', peer, now: Date.now() }).reason === 'role_mismatch',
    'secure_frame_v1 direction mutation must be rejected');
  const tampered = { ...frame, ciphertext: `${frame.ciphertext.slice(0, -2)}AA` };
  need(secure.verifyFrame({ frame: tampered, pairingSecret: secret, expectedReceiverDeviceId: 'desktop-a', expectedRole: 'phone-to-desktop', peer, now: Date.now() }).ok === false,
    'secure_frame_v1 ciphertext mutation must be rejected');
} catch (error) {
  need(false, `secure_frame_v1 primitive fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

need(phoneTransport?.rawDispatches === 0,
  'phone transport must authenticate and open secure_frame_v1 before a payload can reach dispatch');
need(desktopTransport?.rawHandles === 0,
  'desktop transport must authenticate and open secure_frame_v1 before a payload can reach handle');
need(phoneTransport?.authenticDispatches === 1,
  `phone transport must dispatch one authentic desktop-to-phone secure_frame_v1 payload: ${JSON.stringify(phoneTransport)}`);
need(desktopTransport?.authenticHandles === 1,
  'desktop transport must handle one authentic phone-to-desktop secure_frame_v1 payload');
try {
  const receiveOrderingMutant = appSource.replace(
    'const previous = this._secureReceiveChain || Promise.resolve();',
    'const previous = Promise.resolve();',
  );
  const mutatedPhone = await executePhoneDial(receiveOrderingMutant);
  need(receiveOrderingMutant !== appSource && mutatedPhone.authenticDispatches !== 1,
    'concurrent secure-frame replay mutation must be rejected');
} catch (error) {
  need(false, `secure receive serialization mutation fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}
need(!/let f; try \{ f = JSON\.parse\(ev\.data\); \} catch \{ return; \}/.test(appSource),
  'phone transport must not parse an unauthenticated raw relay payload');
need(!/frame = JSON\.parse\(typeof ev\.data === 'string' \? ev\.data : ''\)/.test(desktopSource),
  'desktop transport must not parse an unauthenticated raw relay payload');
need(/secure_frame_v1/.test(appSource), 'phone transport must integrate secure_frame_v1');
need(/secure_frame_v1/.test(desktopSource), 'desktop transport must integrate secure_frame_v1');

                                                                                   
                                                                                  
                                                                  
const upgradeStart = workerSource.indexOf('if (url.pathname === "/agent" || url.pathname === "/client")');
const upgradeEnd = workerSource.indexOf('return bad(404, "not found")', upgradeStart);
const upgradeBlock = upgradeStart >= 0 && upgradeEnd > upgradeStart ? workerSource.slice(upgradeStart, upgradeEnd) : '';
need(upgradeBlock.length > 0, 'relay WebSocket upgrade seam must remain discoverable');
need(!/searchParams\.get\("token"\)/.test(upgradeBlock),
  'relay WebSocket upgrade must consume a one-time ticket instead of a reusable access token');

if (failures) {
  console.error(`check-mobile-secure-control-boundary: FAIL (${failures})`);
  process.exit(1);
}
console.log('check-mobile-secure-control-boundary: PASS (stable clients, truthful compact failure, ticketed sockets, secure frames)');
