#!/usr/bin/env node

import assert from 'node:assert/strict';
import crypto, { generateKeyPairSync, webcrypto } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-runtime-mobile-security-'));
const require = createRequire(import.meta.url);
const source = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8').replace(/\r\n/g, '\n');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function topLevelFunctionSource(relative, name) {
  const text = source(relative);
  const file = ts.createSourceFile(relative, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const found = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(found, `${relative} is missing ${name}`);
  return text.slice(found.getStart(file), found.end);
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error?.message || error}`);
  }
}

async function bundle(entry, outfile, options = {}) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    logLevel: 'silent',
    ...options,
  });
}

await check('RT-01 no-exit staging worker detaches and retry owns a fresh generation', async () => {
  const entry = path.join(ROOT, 'electron', 'updateStagingClient.ts');
  const out = path.join(TEMP, 'update-client.mjs');
  await bundle(entry, out);
  const client = await import(`${pathToFileURL(out).href}?rt01=${Date.now()}`);
  const handles = [];
  const firstListeners = { message: [], exit: [] };
  let forks = 0;
  client.configureUpdateStagingWorker(() => {
    forks += 1;
    const listeners = forks === 1 ? firstListeners : { message: [], exit: [] };
    const handle = {
      postMessage(message) {
        if (message?.t !== 'start') return;
        setTimeout(() => listeners.message.forEach((cb) => cb({ t: 'ack', id: message.id })), 1);
        setTimeout(() => listeners.message.forEach((cb) => cb({
          t: 'progress', id: message.id,
          progress: { phase: 'complete', bytesDone: 1, bytesTotal: 1, filesDone: 1, filesTotal: 1 },
        })), 3);
        if (forks > 1) {
          setTimeout(() => firstListeners.exit.forEach((cb) => cb(91)), 4);
          setTimeout(() => listeners.message.forEach((cb) => cb({
            t: 'result', id: message.id,
            result: { sha256: 'a'.repeat(64), bytesTotal: 1, filesTotal: 1 },
          })), 8);
        }
      },
      on(event, callback) { listeners[event].push(callback); },
      once(event, callback) { listeners[event].push(callback); },
      kill() { return false; },
    };
    handles.push(handle);
    return handle;
  }, 'fixture-worker.mjs', {
    acknowledgementTimeoutMs: 10,
    requestTimeoutMs: 15,
    exitTimeoutMs: 20,
    progressIntervalMs: 50,
  });

  const firstSource = path.join(TEMP, 'rt01-first');
  fs.mkdirSync(firstSource, { recursive: true });
  fs.writeFileSync(path.join(firstSource, 'payload'), 'x');
  const first = await client.hashDirectoryOffMain({ source: firstSource }).then(
    () => ({ ok: true }),
    (error) => ({ ok: false, error }),
  );
  assert.equal(first.ok, false, 'silent first worker resolved');
  assert.equal(first.error?.code, 'UPDATE_STAGING_RESPONSE_TIMEOUT');
  assert.deepEqual(client.getUpdateStagingWorkerState(), {
    running: false,
    pending: 0,
    replacementBlocked: false,
  });

  const result = await client.hashDirectoryOffMain({ source: firstSource });
  assert.equal(result.sha256, 'a'.repeat(64));
  assert.equal(forks, 2, 'retry did not fork one fresh worker');
  assert.equal(client.getUpdateStagingWorkerState().pending, 0);
  await client.disposeUpdateStagingWorker('rt01-complete').catch(() => {});
});

function b64url(value) {
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
}

await check('RT-02 invalid JWT work is single-flight, cooldown-bounded, and fetch-time-bounded', async () => {
  const entry = path.join(ROOT, 'mobile-portal', 'relay', 'src', 'jwt.ts');
  const out = path.join(TEMP, 'jwt.mjs');
  const jwtSource = source('mobile-portal/relay/src/jwt.ts')
    .replace('const JWKS_FETCH_TIMEOUT_MS = 5_000;', 'const JWKS_FETCH_TIMEOUT_MS = 25;');
  const plugin = {
    name: 'jwt-short-timeout',
    setup(builder) {
      builder.onLoad({ filter: /[\\/]jwt\.ts$/ }, () => ({ contents: jwtSource, loader: 'ts' }));
    },
  };
  await bundle(entry, out, { plugins: [plugin] });

  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'fixture-key';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  const future = Math.floor(Date.now() / 1000) + 600;
  const invalid = `${b64url({ alg: 'RS256', kid: 'fixture-key' })}.${b64url({ sub: 'fixture-user', exp: future })}.${b64url('invalid-signature')}`;
  const priorFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      await delay(5);
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const jwt = await import(`${pathToFileURL(out).href}?bounded=${Date.now()}`);
    const attempts = Array.from({ length: 8 }, () => assert.rejects(
      jwt.verifySupabaseJwtClaims(invalid, { SUPABASE_JWKS_URL: 'https://fixture.invalid/jwks-a' }),
      /signature verification failed/,
    ));
    await Promise.all(attempts);
    assert.ok(calls > 0 && calls <= 2, `eight invalid signatures caused ${calls} JWKS fetches`);
    const callsAfterBurst = calls;
    await assert.rejects(
      jwt.verifySupabaseJwtClaims(invalid, { SUPABASE_JWKS_URL: 'https://fixture.invalid/jwks-a' }),
      /signature verification failed/,
    );
    assert.equal(calls, callsAfterBurst, 'a sequential invalid signature bypassed the forced-refresh cooldown');

    let sawAbort = false;
    globalThis.fetch = (_url, options = {}) => new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => {
        sawAbort = true;
        reject(Object.assign(new Error('fixture aborted'), { name: 'AbortError' }));
      }, { once: true });
    });
    const timeoutModule = await import(`${pathToFileURL(out).href}?timeout=${Date.now()}`);
    const outcome = await Promise.race([
      timeoutModule.verifySupabaseJwtClaims(invalid, { SUPABASE_JWKS_URL: 'https://fixture.invalid/jwks-timeout' })
        .then(() => 'resolved', (error) => String(error?.message || error)),
      delay(150).then(() => 'oracle-deadline'),
    ]);
    assert.notEqual(outcome, 'oracle-deadline', 'hung JWKS fetch outlived its application deadline');
    assert.equal(sawAbort, true, 'JWKS timeout did not abort the fetch');
  } finally {
    globalThis.fetch = priorFetch;
  }
});

async function buildXaiHarness(authFile, suffix) {
  const entry = path.join(ROOT, 'electron', 'xaiAuth.ts');
  const out = path.join(TEMP, `xai-${suffix}.mjs`);
  const original = source('electron/xaiAuth.ts');
  const replaced = original.replace(
    /export function xaiAuthFilePath\(\): string \{[\s\S]*?\n\}/,
    `export function xaiAuthFilePath(): string { return ${JSON.stringify(authFile)}; }`,
  );
  assert.notEqual(replaced, original, 'xAI fixture could not isolate the auth file');
  await bundle(entry, out, {
    plugins: [{
      name: 'xai-auth-path',
      setup(builder) {
        builder.onLoad({ filter: /[\\/]xaiAuth\.ts$/ }, () => ({
          contents: replaced,
          loader: 'ts',
          resolveDir: path.dirname(entry),
        }));
      },
    }],
  });
  return import(`${pathToFileURL(out).href}?case=${suffix}-${Date.now()}`);
}

function xaiStore(refreshToken = 'refresh-old', extra = {}) {
  return {
    meta: { version: 1 },
    provider: {
      key: 'access-old',
      refresh_token: refreshToken,
      oidc_client_id: 'client-fixture',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      ...extra,
    },
  };
}

await check('RT-03 xAI refresh serializes, compares current state, merges, and atomically replaces', async () => {
  const authFile = path.join(TEMP, 'grok-auth.json');
  fs.writeFileSync(authFile, JSON.stringify(xaiStore(), null, 2));
  const xai = await buildXaiHarness(authFile, 'rt03');
  const originalFetch = globalThis.fetch;
  try {
    let releaseFetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      await new Promise((resolve) => { releaseFetch = resolve; });
      return new Response(JSON.stringify({ access_token: 'access-merged', refresh_token: 'refresh-merged', expires_in: 3600 }), { status: 200 });
    };
    const mergePending = xai.forceRefreshXaiToken();
    for (let i = 0; i < 20 && !releaseFetch; i += 1) await delay(1);
    assert.equal(typeof releaseFetch, 'function', 'refresh did not reach token endpoint');
    const external = xaiStore('refresh-old', { externalField: 'preserve-me' });
    external.meta.version = 2;
    fs.writeFileSync(authFile, JSON.stringify(external, null, 2));
    releaseFetch();
    assert.equal(await mergePending, 'access-merged');
    const merged = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    assert.equal(merged.meta.version, 2, 'refresh overwrote an unrelated current-state update');
    assert.equal(merged.provider.externalField, 'preserve-me', 'refresh dropped a current credential field');

    fs.writeFileSync(authFile, JSON.stringify(xaiStore(), null, 2));
    calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      await delay(10);
      return new Response(JSON.stringify({ access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 3600 }), { status: 200 });
    };
    const tokens = await Promise.all([xai.forceRefreshXaiToken(), xai.forceRefreshXaiToken()]);
    assert.deepEqual(tokens, ['access-one', 'access-one']);
    assert.equal(calls, 1, 'concurrent refresh callers did not share one rotation');

    fs.writeFileSync(authFile, JSON.stringify(xaiStore(), null, 2));
    let releaseSameRefresh;
    globalThis.fetch = async () => {
      await new Promise((resolve) => { releaseSameRefresh = resolve; });
      return new Response(JSON.stringify({ access_token: 'access-stale-same-refresh', refresh_token: 'refresh-old', expires_in: 3600 }), { status: 200 });
    };
    const sameRefreshPending = xai.forceRefreshXaiToken();
    for (let i = 0; i < 20 && !releaseSameRefresh; i += 1) await delay(1);
    const sameRefreshAuthoritative = xaiStore();
    sameRefreshAuthoritative.provider.key = 'access-external-same-refresh';
    fs.writeFileSync(authFile, JSON.stringify(sameRefreshAuthoritative, null, 2));
    releaseSameRefresh();
    assert.equal(await sameRefreshPending, 'access-external-same-refresh', 'same-refresh-token key update was overwritten');
    assert.equal(JSON.parse(fs.readFileSync(authFile, 'utf8')).provider.key, 'access-external-same-refresh');

    fs.writeFileSync(authFile, JSON.stringify(xaiStore(), null, 2));
    let releaseStale;
    globalThis.fetch = async () => {
      await new Promise((resolve) => { releaseStale = resolve; });
      return new Response(JSON.stringify({ access_token: 'access-stale', refresh_token: 'refresh-stale', expires_in: 3600 }), { status: 200 });
    };
    const stalePending = xai.forceRefreshXaiToken();
    for (let i = 0; i < 20 && !releaseStale; i += 1) await delay(1);
    const authoritative = xaiStore('refresh-external');
    authoritative.provider.key = 'access-external';
    fs.writeFileSync(authFile, JSON.stringify(authoritative, null, 2));
    releaseStale();
    assert.equal(await stalePending, 'access-external', 'stale refresh response defeated newer credential state');
    const final = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    assert.equal(final.provider.refresh_token, 'refresh-external');

    assert.match(source('electron/xaiAuth.ts'), /atomicReplaceFileSync\(/, 'xAI auth persistence is not atomic');
    assert.equal(fs.readdirSync(TEMP).filter((name) => name.startsWith('grok-auth.json.') && name.endsWith('.tmp')).length, 0, 'xAI atomic temp residue remained');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await check('RT-05 PWA has HSTS and a source-restricting CSP with no inline script', () => {
  const headers = source('mobile-portal/web/_headers');
  const html = source('mobile-portal/web/index.html');
  const bootstrapPath = path.join(ROOT, 'mobile-portal', 'web', 'bootstrap.js');
  assert.match(headers, /Strict-Transport-Security:\s*max-age=63072000;\s*includeSubDomains;\s*preload/i);
  const csp = headers.match(/Content-Security-Policy:\s*([^\n]+)/i)?.[1] || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*(?:'unsafe-inline'|'unsafe-eval')/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
                                                                                 
                                                                                
  const connectSrc = csp.match(/connect-src([^;]*)/)?.[1] || '';
  assert.match(connectSrc, /\bhttps:\/\/[A-Za-z0-9.-]+\.supabase\.co\b/, 'connect-src must pin a Supabase origin');
  assert.match(connectSrc, /\bwss:\/\/[A-Za-z0-9.-]+\b/, 'connect-src must pin a wss relay origin');
  assert.doesNotMatch(connectSrc, /\*/, 'connect-src must not wildcard an origin');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2, 'PWA shell lost its bootstrap or app module');
  for (const match of scripts) {
    assert.match(match[1], /\bsrc=/i, 'PWA shell still contains inline executable script');
    assert.equal(match[2].trim(), '', 'PWA script tag still has inline executable text');
  }
  assert.ok(fs.existsSync(bootstrapPath), 'external PWA bootstrap is missing');
  const bootstrap = fs.readFileSync(bootstrapPath, 'utf8');
  const bootstrapHash = crypto.createHash('sha256').update(bootstrap).digest('hex');
  assert.match(html, new RegExp(`/bootstrap\\.js\\?b=${bootstrapHash.slice(0, 12)}["']`), 'PWA bootstrap URL is not content-addressed');
  assert.match(bootstrap, /navigator\.serviceWorker\.register/);
  assert.match(bootstrap, /localStorage\.getItem\(['"]apex\.theme['"]\)/);
  assert.match(bootstrap, /root\.style\.colorScheme\s*=/, 'PWA bootstrap lost the root color scheme needed before first paint');
  assert.doesNotMatch(bootstrap, /\beval\s*\(|new Function\s*\(/);
  assert.match(headers, /\/bootstrap\.js[\s\S]{0,100}Cache-Control:\s*no-cache/);
});

function loadGenerationModule(relative, dependencyStub = {}) {
  const text = source(relative);
  const output = ts.transpileModule(text, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(relative),
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    require(id) {
      if (Object.hasOwn(dependencyStub, id)) return dependencyStub[id];
      throw new Error(`unexpected relay dependency ${id}`);
    },
    crypto: webcrypto,
    TextEncoder,
    URL,
    Request,
    Response,
  }, { filename: `${path.basename(relative)}.generation.cjs` });
  return module.exports;
}

await check('RT-06 revocation generation resists the reproduced 32-bit FNV collision', async () => {
  const worker = loadGenerationModule('mobile-portal/relay/src/worker.ts', {
    './jwt': { verifySupabaseJwtClaims: async () => ({ sub: 'fixture', exp: 9_999_999_999 }) },
    './bridge': { PortalBridge: class PortalBridge {} },
  });
  const bridge = loadGenerationModule('mobile-portal/relay/src/bridge.ts');
  assert.equal(typeof worker.authGenerationForAdminIds, 'function', 'worker has no collision-resistant generation helper');
  assert.equal(typeof bridge.authGenerationForAdminIds, 'function', 'bridge has no collision-resistant generation helper');
  const left = 'd93f62bb-986b19ef-4000-8000-000000087625';
  const right = '48b97740-ac79c968-4000-8000-000000113666';
  const values = await Promise.all([
    worker.authGenerationForAdminIds(left),
    worker.authGenerationForAdminIds(right),
    bridge.authGenerationForAdminIds(left),
    bridge.authGenerationForAdminIds(right),
  ]);
  assert.match(values[0], /^[a-f0-9]{64}$/);
  assert.notEqual(values[0], values[1], 'worker generation preserved the known FNV collision');
  assert.equal(values[0], values[2], 'worker and bridge generation algorithms diverged');
  assert.equal(values[1], values[3], 'worker and bridge generation algorithms diverged');
  assert.doesNotMatch(source('mobile-portal/relay/src/worker.ts'), /Math\.imul\(hash,\s*16777619\)/);
  assert.doesNotMatch(source('mobile-portal/relay/src/bridge.ts'), /Math\.imul\(hash,\s*16777619\)/);
});

function loadRemoteControl() {
  let text = source('electron/remoteControl.ts');
  text = text.replace("import { spawn, ChildProcess } from 'node:child_process';", "const { spawn } = globalThis.__remoteMocks; type ChildProcess = any;");
  text = text.replaceAll('import.meta.url', 'globalThis.__remoteModuleUrl');
  text = text.replace('(function loadPty() {', '(function loadPty() { return;');
  const output = ts.transpileModule(text, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: 'remoteControl.ts',
  }).outputText;
  const module = { exports: {} };
  const children = [];
  const treeKills = [];
  let pid = 4000;
  const spawn = (bin, args = []) => {
    if (String(bin).toLowerCase() === 'taskkill') {
      treeKills.push([...args]);
      const killer = new EventEmitter();
      setTimeout(() => killer.emit('close', 0), 1);
      return killer;
    }
    const child = new EventEmitter();
    child.pid = ++pid;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { write() {} };
    child.kill = (signal) => { child.directSignal = signal; return true; };
    children.push(child);
    return child;
  };
  const sandbox = {
    module,
    exports: module.exports,
    require,
    globalThis: null,
    __remoteMocks: { spawn },
    __remoteModuleUrl: pathToFileURL(path.join(ROOT, 'electron', 'remoteControl.ts')).href,
    process,
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(output, sandbox, { filename: 'remoteControl.guard.cjs' });
  return { remote: module.exports, children, treeKills };
}

await check('RT-08 pipe exit and stop remove records and tree-reap descendants', async () => {
  const fakeBin = path.join(TEMP, 'fake-claude.exe');
  fs.writeFileSync(fakeBin, 'fixture');
  const priorBin = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = fakeBin;
  try {
    const { remote, children, treeKills } = loadRemoteControl();
    const first = await remote.start({ cwd: TEMP });
    assert.equal(remote.listSessions().length, 1);
    children[0].emit('exit', 0);
    await delay(1);
    assert.equal(remote.get(first.id), null, 'pipe exit retained a session record');

    const second = await remote.start({ cwd: TEMP });
    assert.equal(remote.listSessions().length, 1);
    assert.equal(await remote.stop(second.id), true);
    assert.equal(remote.get(second.id), null, 'explicit stop retained a session record');
    if (process.platform === 'win32') {
      assert.equal(treeKills.length, 1, 'Windows stop did not invoke the tree reaper');
      assert.ok(treeKills[0].includes('/T') && treeKills[0].includes('/F'), 'taskkill omitted descendant or force flags');
    }
  } finally {
    if (priorBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = priorBin;
  }
});

function loadMobilePortal() {
  const text = source('electron/mobilePortal.ts')
    .replace('const PAIRING_PROMPT_TIMEOUT_MS = 60_000;', 'const PAIRING_PROMPT_TIMEOUT_MS = 25;')
    .replace('const OUTBOUND_CHUNK_TTL_MS = 5 * 60_000;', 'const OUTBOUND_CHUNK_TTL_MS = 25;');
  const output = ts.transpileModule(text, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: 'mobilePortal.ts',
  }).outputText;
  const module = { exports: {} };
  const statuses = [];
  const logs = [];
  const clientLogs = [];
  let failAtomic = false;
  let dialogHandler = async () => ({ response: 1 });
  const compactSource = source('electron/mobileCompactDedupe.ts');
  const compactOutput = ts.transpileModule(compactSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const compactModule = { exports: {} };
  vm.runInNewContext(compactOutput, { module: compactModule, exports: compactModule.exports });
                                                                               
                                                                                
          
  const rotationOutput = ts.transpileModule(source('electron/relayTokenRotation.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const rotationModule = { exports: {} };
  vm.runInNewContext(rotationOutput, { module: rotationModule, exports: rotationModule.exports, setTimeout, clearTimeout, Date, Buffer, require });
  const localRequire = (id) => {
    if (id === 'electron') return {
      app: { getPath: () => TEMP },
      dialog: { showMessageBox: (options) => dialogHandler(options) },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(value, 'utf8'),
        decryptString: (value) => Buffer.from(value).toString('utf8'),
      },
    };
    if (id === './grokOAuth') return { onGrokOAuthProgress: () => () => {} };
    if (id === './kimiOAuth') return { onKimiOAuthProgress: () => () => {} };
    if (id === './durableFs.js') return {
      atomicReplaceFileSync(file, payload) {
        if (failAtomic) throw new Error('fixture persistence denied');
        fs.writeFileSync(file, payload);
      },
    };
    if (id === './mobileHistoryFragments.js') return {
      chunkMobileHistoryMessages: (messages) => [messages],
      mobileHistoryFallbackHead: (messages) => messages.slice(-30),
    };
    if (id === './mobileCompactDedupe.js') return compactModule.exports;
    if (id === './relayTokenRotation.js') return rotationModule.exports;
    if (id === './mobileSecureFrame.js') return {
      createMobilePairingOffer: () => ({
        requestId: 'request-fixture',
        code: '123456',
        desktopPublicKey: 'D'.repeat(86),
        encryptGrant: (value) => ({ ciphertext: b64url(value), iv: 'i'.repeat(16), tag: 't'.repeat(22) }),
      }),
      normalizeP256PrivateKey(value) {
        const bytes = Buffer.from(value);
        if (bytes.length < 1 || bytes.length > 32) throw new Error('invalid private key');
        return bytes.length === 32 ? bytes : Buffer.concat([Buffer.alloc(32 - bytes.length), bytes]);
      },
      verifyMobilePairingProof: ({ proof }) => proof === 'valid-proof',
      mintMobileRelayTicket: async () => ({
        ticket: 'fixture-ticket', expiresAt: Date.now() + 60_000,
        epoch: 7, desktopDeviceId: 'desktop-fixture', phoneDeviceId: 'phone-fixture',
      }),
      MobileSecureFrameChannel: class MobileSecureFrameChannel {
        open() { return null; }
        seal(frame) { return JSON.stringify(frame); }
      },
    };
    return require(id);
  };
  const sandbox = {
    module,
    exports: module.exports,
    require: localRequire,
    Buffer,
    process,
    console,
    WebSocket: class WebSocket {},
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(output, sandbox, { filename: 'mobilePortal.security.guard.cjs' });
                                                                      
                                                                        
                                           
  const portal = new module.exports.MobilePortal({
    appVersion: 'fixture',
    listSessions: async () => [],
    onStatus(status, info) { statuses.push({ status, ...info }); },
    portalLog(line) { logs.push(String(line)); },
    clientLog(entry) { clientLogs.push(entry); },
  });
  return {
    portal,
    statuses,
    logs,
    clientLogs,
    setFailAtomic(value) { failAtomic = value; },
    setDialog(handler) { dialogHandler = handler; },
  };
}

function pairingTicket() {
  return {
    ticket: 'fixture-ticket', expiresAt: Date.now() + 60_000,
    epoch: 7, desktopDeviceId: 'desktop-fixture', phoneDeviceId: 'phone-fixture',
  };
}

function validPairFrame(overrides = {}) {
  return {
    v: 1,
    t: 'pair.request',
    clientId: 'phone-fixture-01',
    nonce: 'n'.repeat(24),
    clientPublicKey: 'C'.repeat(86),
    deviceSigningPublicKey: 'S'.repeat(86),
    deviceExchangePublicKey: 'E'.repeat(86),
    deviceLabel: 'Fixture phone',
    ...overrides,
  };
}

await check('RT-09 RT-12 RT-15 relay diagnostics stay truthful, isolated, and bounded', async () => {
  const { portal, statuses, logs, clientLogs } = loadMobilePortal();
  const ws = { readyState: 1, sent: [], closeCalls: [], send(value) { this.sent.push(value); }, close(...args) { this.closeCalls.push(args); } };
  portal.ws = ws;
  portal.status = 'live';
  portal.stopped = false;
  portal.connectGeneration = 5;
  await portal.handle({ t: 'toast', level: 'warn', title: 'Dropped update', body: 'frame too large Bearer secret-fixture-token-123456' });
  assert.ok(logs.some((line) => /relay\.toast.*Dropped update.*frame too large/i.test(line)), 'relay toast was not logged');
  assert.ok(clientLogs.some((entry) => entry.level === 'warn' && /Dropped update/.test(entry.message)), 'relay toast did not enter bounded diagnostics');
  assert.ok(logs.every((line) => !line.includes('secret-fixture-token-123456')), 'relay toast persisted an unmasked secret');

  await portal.handle({ t: 'deauth', reason: 'authorization changed' });
  assert.ok(statuses.some((entry) => entry.status === 'error' && /authorization/i.test(String(entry.error))), 'deauth did not surface an error state');
  assert.ok(ws.closeCalls.length > 0, 'deauth did not close the rejected transport');

  statuses.length = 0;
  ws.closeCalls.length = 0;
  portal.ws = ws;
  portal.status = 'live';
  portal.rejectSecureInboundFrame(ws, 5);
  assert.equal(portal.status, 'live', 'one unaddressable bad frame took down the shared relay');
  assert.equal(ws.closeCalls.length, 0, 'one unaddressable bad frame closed the shared relay socket');
  assert.ok(clientLogs.some((entry) => /unidentified secure phone message/i.test(entry.message)),
    'secure-frame rejection did not enter bounded diagnostics');
  assert.match(source('electron/mobilePortal.ts'), /if \(!opened \|\| !opened\.payload[\s\S]{0,220}rejectSecureInboundFrame\(ws, generation, stampedClientId\)/,
    'WebSocket receive path does not route secure-frame failures through sender isolation');
});

await check('RT-10 corrupt and authority-mismatched pairing records are quarantined and re-pair is visible', () => {
  const file = path.join(TEMP, 'mobile-relay-pairing.bin');
  for (const old of fs.readdirSync(TEMP).filter((name) => name.startsWith('mobile-relay-pairing.bin'))) {
    fs.rmSync(path.join(TEMP, old), { force: true });
  }
  const corrupt = Buffer.from('recover-this-corrupt-pairing-record');
  fs.writeFileSync(file, corrupt);
  const { portal, logs } = loadMobilePortal();
  const authority = portal.loadOrCreatePairingAuthority(pairingTicket());
  assert.equal(authority.desktopExchangePrivateKey.length, 32);
  const quarantines = fs.readdirSync(TEMP).filter((name) => /^mobile-relay-pairing\.bin\.(?:corrupt|mismatch)-/.test(name));
  assert.equal(quarantines.length, 1, 'invalid pairing record was overwritten without one quarantine');
  assert.deepEqual(fs.readFileSync(path.join(TEMP, quarantines[0])), corrupt, 'quarantine did not preserve exact bytes');
  assert.match(String(portal.pairingRecoveryNotice || ''), /pair again/i, 're-pair status was not retained for the live UI');
  assert.ok(logs.some((line) => /pairing.*quarantin/i.test(line)), 'pairing recovery was not logged');

  const mismatched = Buffer.from(JSON.stringify({
    version: 3,
    desktopExchangePrivateKey: Buffer.alloc(32, 7).toString('base64url'),
    epoch: 99,
    desktopDeviceId: 'desktop-fixture',
    devices: [],
  }));
  fs.writeFileSync(file, mismatched);
  const mismatchPortal = loadMobilePortal().portal;
  mismatchPortal.loadOrCreatePairingAuthority(pairingTicket());
  const mismatchQuarantine = fs.readdirSync(TEMP).find((name) => /^mobile-relay-pairing\.bin\.mismatch-/.test(name));
  assert.ok(mismatchQuarantine, 'authority mismatch did not create a mismatch quarantine');
  assert.deepEqual(fs.readFileSync(path.join(TEMP, mismatchQuarantine)), mismatched, 'mismatch quarantine did not preserve exact bytes');
});

await check('RT-11 pairing persistence is transactional and failure is denied visibly', async () => {
  const { portal, statuses, setFailAtomic, setDialog } = loadMobilePortal();
  portal.secureTicket = pairingTicket();
  portal.secureEpoch = 7;
  portal.secureDesktopDeviceId = 'desktop-fixture';
  portal.desktopExchangePrivateKey = Buffer.alloc(32, 7);
  portal.authorizedClients = new Map([['phone-existing', {
    deviceSigningPublicKey: 'S'.repeat(86),
    deviceExchangePublicKey: 'E'.repeat(86),
    pairedAt: 1,
  }]]);
  const sent = [];
  portal.sendRawPairingFrame = (frame) => { sent.push(frame); return true; };
  setFailAtomic(true);
  assert.throws(() => portal.authorizeClient('phone-new-0001', 'A'.repeat(86), 'B'.repeat(86)), /persistence denied/);
  assert.deepEqual([...portal.authorizedClients.keys()], ['phone-existing'], 'failed persist mutated live pairing authority');

  setDialog(async () => ({ response: 0 }));
  await portal.handlePairRequest(validPairFrame());
  assert.ok(sent.some((frame) => frame.t === 'pair.denied' && /save|persist|retry/i.test(String(frame.reason))), 'persistence failure did not send bounded denial');
  assert.ok(statuses.some((entry) => entry.status === 'error' && /pairing/i.test(String(entry.error))), 'persistence failure was not visible on desktop');
});

await check('RT-13 unknown and invalid known pairing proofs receive the same bounded denial', () => {
  const { portal } = loadMobilePortal();
  portal.secureEpoch = 7;
  portal.secureDesktopDeviceId = 'desktop-fixture';
  const sent = [];
  portal.sendRawPairingFrame = (frame) => { sent.push(frame); return true; };
  const base = { t: 'pair.prove', clientId: 'phone-unknown-01', nonce: 'n'.repeat(24), proof: 'invalid-proof' };
  portal.handlePairProof(base);
  assert.equal(sent.length, 1, 'unknown device proof received no terminal response');
  const unknownReason = String(sent[0].reason || '');
  assert.equal(sent[0].t, 'pair.denied');
  assert.ok(unknownReason.length > 0 && unknownReason.length <= 80, 'unknown proof denial is missing or unbounded');
  assert.equal(unknownReason, 'device proof was rejected', 'unknown proof denial broke the phone re-pair contract');

  portal.authorizedClients.set('phone-known-0001', {
    deviceSigningPublicKey: 'S'.repeat(86), deviceExchangePublicKey: 'E'.repeat(86), pairedAt: 1,
  });
  portal.handlePairProof({ ...base, clientId: 'phone-known-0001' });
  assert.equal(sent.length, 2);
  assert.equal(String(sent[1].reason || ''), unknownReason, 'denial reveals whether a phone identity exists');
});

await check('RT-14 pairing grants without a code prompt and always releases its lock', async () => {
                                                             
                                                                                     
  const { portal } = loadMobilePortal();
  portal.secureTicket = pairingTicket();
  portal.secureEpoch = 7;
  portal.secureDesktopDeviceId = 'desktop-fixture';
  portal.desktopExchangePrivateKey = Buffer.alloc(32, 7);
  const sent = [];
  portal.sendRawPairingFrame = (frame) => { sent.push(frame); return true; };
  const outcome = await Promise.race([
    portal.handlePairRequest(validPairFrame()).then(() => 'settled'),
    delay(150).then(() => 'oracle-deadline'),
  ]);
  assert.equal(outcome, 'settled', 'pairing did not settle without a prompt');
  assert.equal(portal.pairingPromptClient, null, 'pairing retained the global lock');
  const grant = sent.find((frame) => frame.t === 'pair.grant');
  assert.ok(grant, 'an authenticated phone was not granted automatically');
  assert.ok(grant.ciphertext && grant.iv && grant.tag, 'the grant must stay sealed to the phone key');
  assert.ok(!sent.some((frame) => frame.t === 'pair.denied'), 'an authenticated phone must not be denied');
});

await check('RT-16 secure-frame replay state survives a same-epoch channel rebuild', async () => {
  const entry = path.join(ROOT, 'electron', 'mobileSecureFrame.ts');
  const out = path.join(TEMP, 'mobile-secure-frame.mjs');
  await bundle(entry, out);
  const secure = await import(`${pathToFileURL(out).href}?rt16=${Date.now()}`);
  const ticket = {
    ticket: `${'a'.repeat(64)}.${'b'.repeat(40)}`,
    expiresAt: Date.now() + 60_000,
    epoch: 17,
    desktopDeviceId: 'desktop-fixture-17',
    phoneDeviceId: 'phone-fixture-17',
  };
  const secret = Buffer.alloc(32, 9);
  const acceptedCounters = new Map();
  const phone = new secure.MobileSecureFrameChannel(ticket, 'phone', secret);
  const firstDesktop = new secure.MobileSecureFrameChannel(ticket, 'desktop', secret, acceptedCounters);
  const frame = phone.seal({ t: 'session.delete', id: 'same-effect-1' }, ticket.desktopDeviceId, ticket.phoneDeviceId);
  assert.equal(firstDesktop.open(frame, [ticket.desktopDeviceId])?.payload?.t, 'session.delete');
  const replacementDesktop = new secure.MobileSecureFrameChannel(ticket, 'desktop', secret, acceptedCounters);
  assert.equal(replacementDesktop.open(frame, [ticket.desktopDeviceId]), null,
    'captured secure frame replayed after same-epoch channel rebuild');
});

await check('RT-17 outbound chunk caches expire without later traffic', async () => {
  const { portal } = loadMobilePortal();
  portal.historyChunks.set('oversized-history', { frames: [], bytes: 48 * 1024 * 1024 + 1, ts: Date.now() });
  portal.pruneOutboundChunks();
  assert.equal(portal.historyChunks.size, 0, 'one oversized history entry bypassed the byte cap');
  portal.rememberOutboundChunks(portal.historyChunks, 'history-fixture', [{ t: 'history.chunk', data: 'x' }], 'session-fixture');
  portal.rememberOutboundChunks(portal.mediaChunks, 'media-fixture', [{ t: 'media.chunk', data: 'x' }]);
  assert.equal(portal.historyChunks.size, 1);
  assert.equal(portal.mediaChunks.size, 1);
  await delay(80);
  assert.equal(portal.historyChunks.size, 0, 'expired history chunks stayed resident without new traffic');
  assert.equal(portal.mediaChunks.size, 0, 'expired media chunks stayed resident without new traffic');
  assert.equal(portal.outboundChunkPruneTimer, null, 'empty chunk caches retained a timer');
});

await check('RT-18 relay expiry forces refresh and backoff resets only after pairing', () => {
  const app = source('mobile-portal/web/app.js');
  const refreshFn = topLevelFunctionSource('mobile-portal/web/app.js', 'relayTokenRefreshRequired');
  const sandbox = { result: null };
  vm.runInNewContext(`${refreshFn}; result = [relayTokenRefreshRequired('token expired'), relayTokenRefreshRequired(''), relayTokenRefreshRequired('authorization changed')];`, sandbox);
  assert.deepEqual(Array.from(sandbox.result), [true, true, false]);
  assert.match(app, /this\._forceRefresh\s*\|\|\s*\(expMs/,
    'relay connect does not honor an authoritative forced-refresh latch');
  assert.match(app, /relayTokenRefreshRequired\(reason\)[\s\S]{0,160}relay\._forceRefresh\s*=\s*true/,
    'token-expired deauth does not arm a forced refresh');
  const onOpen = /ws\.onopen\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\n\s*\};/.exec(app)?.[1] || '';
  assert.doesNotMatch(onOpen, /this\.backoff\s*=\s*1000/,
    'an unpaired socket resets reconnect backoff');
  const activatePaired = /_activatePaired\(socket\)\s*\{([\s\S]*?)\n\s*\},/.exec(app)?.[1] || '';
  assert.match(activatePaired, /this\.backoff\s*=\s*1000/,
    'successful pairing does not reset reconnect backoff');
});

await check('RT-19 provider sign-in links are HTTPS-only before window.open', () => {
  const app = source('mobile-portal/web/app.js');
  const safeFn = topLevelFunctionSource('mobile-portal/web/app.js', 'safeProviderAuthUrl');
  const sandbox = { result: null, URL };
  vm.runInNewContext(`${safeFn}; result = [safeProviderAuthUrl('https://example.com/login'), safeProviderAuthUrl('javascript:alert(1)'), safeProviderAuthUrl('data:text/html,x'), safeProviderAuthUrl('http://example.com')];`, sandbox);
  assert.deepEqual(Array.from(sandbox.result), ['https://example.com/login', null, null, null]);
  assert.doesNotMatch(app, /window\.open\(authUrl\s*,/,
    'provider auth still opens an unvalidated raw authUrl');
  assert.ok((app.match(/window\.open\(safeAuthUrl\s*,/g) || []).length >= 2,
    'both provider auth buttons must open the validated URL');
});

await check('RT-20 prod public-readiness runs only in the serial guard lane', () => {
  const schedule = JSON.parse(source('scripts/guard-schedule.json'));
  for (const id of ['check:apex-dev-public-readiness', 'check:apex-prod-public-readiness']) {
    assert.equal(schedule.parallelSafe.includes(id), false, `${id} remains parallelSafe`);
    assert.equal(schedule.serialOnly.includes(id), true, `${id} is not serialOnly`);
  }
});

await check('RT-21 raw relay diagnostics cannot bypass secure_frame_v1', () => {
  const desktop = source('electron/mobilePortal.ts');
  const phone = source('mobile-portal/web/app.js');
  const desktopRaw = desktop.slice(desktop.indexOf('ws.onmessage ='), desktop.indexOf('if (!frame) {', desktop.indexOf('ws.onmessage =')));
  const phoneRaw = phone.slice(phone.indexOf('ws.onmessage ='), phone.indexOf('if (!this._paired)', phone.indexOf('ws.onmessage =')));
  assert.doesNotMatch(desktopRaw, /['"]toast['"]/, 'desktop accepts raw relay toast text');
  assert.doesNotMatch(phoneRaw, /['"]toast['"]/, 'phone accepts raw relay toast text');
  assert.match(desktopRaw, /['"]deauth['"]/, 'desktop lost relay-owned token revocation');
  assert.match(phoneRaw, /['"]deauth['"]/, 'phone lost relay-owned token revocation');
});

await check('RT-22 a pairing proof is consumed once per client and nonce', () => {
  const { portal } = loadMobilePortal();
  portal.secureEpoch = 7;
  portal.secureDesktopDeviceId = 'desktop-fixture';
  portal.authorizedClients.set('phone-known-0002', {
    deviceSigningPublicKey: 'S'.repeat(86), deviceExchangePublicKey: 'E'.repeat(86), pairedAt: 1,
  });
  const sent = [];
  portal.sendRawPairingFrame = (frame) => { sent.push(frame); return true; };
  const proof = { t: 'pair.prove', clientId: 'phone-known-0002', nonce: 'r'.repeat(24), proof: 'valid-proof' };
  portal.handlePairProof(proof);
  assert.equal(sent.at(-1)?.t, 'pair.ready');
  portal.pairedClients.delete('phone-known-0002');
  portal.handlePairProof(proof);
  assert.equal(portal.pairedClients.has('phone-known-0002'), false, 'replayed proof restored paired membership');
  assert.equal(sent.at(-1)?.t, 'pair.denied', 'replayed proof did not receive bounded denial');
});

try {
  if (failures > 0) {
    console.error(`check-runtime-mobile-security-repairs: FAIL (${failures} groups)`);
    process.exitCode = 1;
  } else {
    console.log('check-runtime-mobile-security-repairs: PASS (RT-01, RT-02, RT-03, RT-05, RT-06, RT-08 through RT-22)');
  }
} finally {
  try { fs.rmSync(TEMP, { recursive: true, force: true }); } catch {}
}
