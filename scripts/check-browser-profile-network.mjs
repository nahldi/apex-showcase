#!/usr/bin/env node

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const normalized = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const results = [];
const mustMatch = (source, pattern, message) => {
  if (!pattern.test(source)) throw new Error(message);
};
const mustNotMatch = (source, pattern, message) => {
  if (pattern.test(source)) throw new Error(message);
};

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, message });
    console.error(`FAIL ${name}: ${message}`);
  }
}

function fakeSession(options = {}) {
  const calls = [];
  const session = {
    async setProxy(config) { calls.push(['setProxy', structuredClone(config)]); },
    async closeAllConnections() { calls.push(['closeAllConnections']); },
    async clearHostResolverCache() { calls.push(['clearHostResolverCache']); },
    async resolveProxy(url) {
      calls.push(['resolveProxy', url]);
      return options.resolveProxy ?? 'PROXY proxy.example.test:8443';
    },
    async fetch(url, init) {
      calls.push(['fetch', url, { redirect: init?.redirect, cache: init?.cache, hasSignal: !!init?.signal }]);
      if (options.fetchError) throw options.fetchError;
      return { ok: options.fetchOk ?? true, status: options.fetchStatus ?? 204 };
    },
  };
  return { session, calls };
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address());
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function requestViaHttp(options, signal) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(options, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode ?? 0,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.once('error', reject);
    if (signal) {
      const abort = () => req.destroy(new Error('request aborted'));
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    }
    req.end();
  });
}

function routeWiringSources() {
  return {
    main: normalized('electron/main.ts'),
    preload: normalized('electron/preload.ts'),
    types: normalized('src/types.ts'),
    sessionsBar: normalized('src/components/SessionsBar.tsx'),
    app: normalized('src/App.tsx'),
    modal: normalized('src/components/BrowserRouteModal.tsx'),
  };
}

function routeWiringFailures(source) {
  const failures = [];
  const requirePattern = (name, text, pattern) => {
    if (!pattern.test(text)) failures.push(name);
  };
  requirePattern('managed runtime import', source.main, /from ['"]\.\/managedBrowserRouteRuntime(?:\.js)?['"]/);
  requirePattern('authoritative default partition', source.main, /const BROWSER_PARTITION = DEFAULT_MANAGED_BROWSER_PARTITION;/);
  requirePattern('route snapshot IPC', source.main, /ipcMain\.handle\('browser:route:snapshot'/);
  requirePattern('route assign IPC', source.main, /ipcMain\.handle\('browser:route:assign'/);
  requirePattern('route disable IPC', source.main, /ipcMain\.handle\('browser:route:disable'/);
  requirePattern('WebRTC leak policy', source.main, /setWebRTCIPHandlingPolicy\(policy\)/);
  requirePattern('per-partition admission', source.main, /browserRouteAdmissionByPartition/);
  requirePattern('profile session admission attachment', source.main, /attachNetCaptureForSession\(sess, identity\.partition\)/);
  requirePattern('isolated background boot restore', source.main, /void setupManagedBrowserRoutes\(\)\.catch\([\s\S]{0,500}fail-closed boot restore failed/);
  if (/await setupManagedBrowserRoutes\(\);[\s\S]{0,300}app\.quit\(\);/.test(source.main)) {
    failures.push('route outage owns app lifecycle');
  }
  requirePattern('preload managed assign', source.preload, /browser:route:assign/);
  requirePattern('preload profile binding', source.preload, /bindVisibleTab:[\s\S]{0,180}browser:route:profiles/);
  requirePattern('renderer route types', source.types, /route:\s*\{[\s\S]{0,900}bindVisibleTab/);
  requirePattern('top bar VPN control', source.sessionsBar, /Browser VPN/);
  requirePattern('top bar opens route modal', source.sessionsBar, /BrowserRoutePill onOpen=\{props\.onOpenBrowserRoute\}/);
  requirePattern('route modal mounted', source.app, /<BrowserRouteModal[\s\S]{0,240}client=\{window\.api\.browser\.route\}/);
  requirePattern('global scope disclosed', source.modal, /Global covers all agent browsers/);
  requirePattern('failure stays blocked', source.modal, /Traffic stays stopped/);
  const setupAt = source.main.indexOf('void setupManagedBrowserRoutes().catch');
  const sessionSetupAt = source.main.indexOf('hardenBrowserSession();', setupAt);
  const extensionBootAt = source.main.indexOf('await loadAllBrowserExtensions();', setupAt);
  if (setupAt < 0 || sessionSetupAt < 0 || extensionBootAt < 0
    || setupAt > sessionSetupAt || setupAt > extensionBootAt) failures.push('route restored before browser and extension startup');
  return failures;
}

const moduleRel = 'electron/browserNetworkController.ts';
let network = null;
let dispose = null;

await check('N1 browser network controller module loads', async () => {
  assert.equal(existsSync(path.join(root, moduleRel)), true, `missing ${moduleRel}`);
  const loaded = await bundleImport(moduleRel);
  network = loaded.module;
  dispose = loaded.dispose;
  assert.equal(network.BROWSER_ROUTE_SCHEMA_VERSION, 'browser_route_v1');
  assert.equal(network.DEFAULT_BROWSER_PROFILE_ID, 'default-shared');
  assert.equal(network.DEFAULT_BROWSER_PARTITION, 'persist:cab-browser');
  assert.equal(network.STRICT_WEBRTC_POLICY, 'disable_non_proxied_udp');
  assert.equal(typeof network.validateBrowserRouteConfig, 'function');
  assert.equal(typeof network.createBrowserNetworkController, 'function');
});

if (network) {
  const goodConfig = {
    schemaVersion: 'browser_route_v1',
    mode: 'fixed_proxy',
    proxyUrl: 'https://proxy.example.test:8443',
    strict: true,
  };

  await check('N2 route input is fixed-only, credential-free, and canonical', () => {
    const value = network.validateBrowserRouteConfig(goodConfig);
    assert.equal(value.ok, true);
    assert.deepEqual(value.config, goodConfig);
    for (const protocol of ['http', 'https', 'socks4', 'socks5']) {
      assert.equal(network.validateBrowserRouteConfig({
        ...goodConfig,
        proxyUrl: `${protocol}://proxy.example.test:8443`,
      }).ok, true, `${protocol} must match the renderer's supported-protocol contract`);
    }
    for (const bad of [
      { ...goodConfig, mode: 'pac_script' },
      { ...goodConfig, mode: 'system' },
      { ...goodConfig, mode: 'direct' },
      { ...goodConfig, strict: false },
      { ...goodConfig, proxyUrl: 'https://user:secret@proxy.example.test:8443' },
      { ...goodConfig, proxyUrl: 'file:///tmp/proxy' },
      { ...goodConfig, proxyUrl: 'https://proxy.example.test:0' },
      { ...goodConfig, sessionId: 'must-not-exist' },
      { ...goodConfig, agentId: 'must-not-exist' },
    ]) assert.equal(network.validateBrowserRouteConfig(bad).ok, false, JSON.stringify(bad));
  });

  await check('N3 strict transition blocks first and verifies the exact Session', async () => {
    const { session, calls } = fakeSession();
    const states = [];
    const persisted = [];
    const webRtc = [];
    const admissions = [];
    const timeline = [];
    const baseSetProxy = session.setProxy.bind(session);
    session.setProxy = async (config) => {
      timeline.push(`proxy:${config.proxyRules || config.mode}`);
      return baseSetProxy(config);
    };
    const controller = network.createBrowserNetworkController({
      session,
      healthUrl: 'https://route-check.example.test/health',
      timeoutMs: 250,
      persistState: async (state) => { persisted.push(structuredClone(state)); },
      publishState: (state) => { states.push(structuredClone(state)); },
      applyWebRtcPolicy: async (policy) => { webRtc.push(policy); timeline.push(`webrtc:${policy}`); },
      setRequestAdmissionBlocked: async (blocked, allowedUrl) => {
        admissions.push({ blocked, allowedUrl });
        timeline.push(`admission:${blocked ? 'blocked' : 'open'}`);
      },
    });
    const receipt = await controller.apply(goodConfig, 0);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.state.status, 'active');
    assert.equal(receipt.state.epoch, 1);
    assert.deepEqual(states.map((state) => state.status), ['blocked', 'applying', 'verifying', 'active']);
    assert.deepEqual(webRtc, ['disable_non_proxied_udp']);
    assert.equal(timeline[0], 'admission:blocked', 'request admission must close before the proxy transition');
    assert.match(timeline[1], /^proxy:.*127\.0\.0\.1:9/, 'blackhole proxy must follow request admission');
    assert.equal(admissions.at(-1).blocked, false, 'request admission opens only after verification');
    assert.match(admissions.find((entry) => entry.allowedUrl)?.allowedUrl || '', /__apex_route_verify=/,
      'only the nonce-bearing health request may pass during verification');
    assert.equal(persisted.at(-1).status, 'active');
    assert.equal(JSON.stringify(receipt).includes('secret'), false);

    const names = calls.map((call) => call[0]);
    assert.deepEqual(names, [
      'setProxy', 'closeAllConnections', 'clearHostResolverCache',
      'setProxy', 'closeAllConnections', 'clearHostResolverCache',
      'resolveProxy', 'fetch',
    ]);
    assert.equal(calls[0][1].mode, 'fixed_servers');
    assert.match(calls[0][1].proxyRules, /127\.0\.0\.1/);
    assert.equal(calls[3][1].mode, 'fixed_servers');
    assert.match(calls[3][1].proxyRules, /proxy\.example\.test:8443/);
    assert.equal(calls[7][2].redirect, 'error');
    assert.equal(calls[7][2].cache, 'no-store');
    assert.equal(calls[7][2].hasSignal, true);
  });

  await check('N4 managed prepare keeps admission blocked until broker activation', async () => {
    const { session } = fakeSession();
    const admissions = [];
    const timeline = [];
    const controller = network.createBrowserNetworkController({
      session,
      healthUrl: 'https://route-check.example.test/health',
      timeoutMs: 250,
      persistState: async () => {},
      publishState: (state) => { timeline.push(`state:${state.status}`); },
      applyWebRtcPolicy: async () => {},
      setRequestAdmissionBlocked: async (blocked, allowedUrl) => {
        admissions.push({ blocked, allowedUrl });
        timeline.push(`admission:${blocked ? 'blocked' : 'open'}`);
      },
    });
    const prepared = await controller.apply(goodConfig, 0, { holdAdmission: true });
    assert.equal(prepared.ok, true);
    assert.equal(prepared.state.status, 'verifying');
    assert.equal(admissions.some((entry) => entry.blocked === false), false,
      'gateway health alone must never open browser admission');
    assert.equal(timeline.includes('state:active'), false,
      'gateway health alone must never publish Active');
    const activated = await controller.activate(prepared.state.epoch);
    assert.equal(activated.ok, true);
    assert.equal(activated.state.status, 'active');
    assert.equal(admissions.at(-1).blocked, false,
      'only explicit broker activation may open browser admission');
    assert.equal(timeline.indexOf('state:verifying') < timeline.indexOf('admission:open'), true);
  });

  await check('N5 DIRECT resolution or failed health stays blocked', async () => {
    for (const options of [
      { resolveProxy: 'DIRECT' },
      { resolveProxy: 'PROXY proxy.example.test:8443; DIRECT' },
      { resolveProxy: 'PROXY other.example.test:8443' },
      { fetchOk: false, fetchStatus: 502 },
      { fetchError: new Error('proxy died') },
    ]) {
      const { session, calls } = fakeSession(options);
      const states = [];
      const controller = network.createBrowserNetworkController({
        session,
        healthUrl: 'https://route-check.example.test/health',
        timeoutMs: 250,
        persistState: async () => {},
        publishState: (state) => { states.push(structuredClone(state)); },
        applyWebRtcPolicy: async () => {},
        setRequestAdmissionBlocked: async () => {},
      });
      const receipt = await controller.apply(goodConfig, 0);
      assert.equal(receipt.ok, false);
      assert.equal(receipt.state.status, 'blocked');
      assert.equal(states.some((state) => state.status === 'active'), false);
      const lastProxy = calls.filter((call) => call[0] === 'setProxy').at(-1)[1];
      assert.match(lastProxy.proxyRules, /127\.0\.0\.1/);
    }
  });

  await check('N6 epoch CAS, singleflight, and explicit disable are exact', async () => {
    let release;
    const { session, calls } = fakeSession();
    const originalFetch = session.fetch;
    session.fetch = async (...args) => {
      await new Promise((resolve) => { release = resolve; });
      return originalFetch(...args);
    };
    const webRtc = [];
    const controller = network.createBrowserNetworkController({
      session,
      healthUrl: 'https://route-check.example.test/health',
      timeoutMs: 1000,
      persistState: async () => {},
      publishState: () => {},
      applyWebRtcPolicy: async (policy) => { webRtc.push(policy); },
      setRequestAdmissionBlocked: async () => {},
    });
    const first = controller.apply(goodConfig, 0);
    const second = controller.apply(goodConfig, 0);
    while (!release) await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.ok, true);
    assert.deepEqual(b, a);
    assert.equal(calls.filter((call) => call[0] === 'fetch').length, 1);
    const stale = await controller.apply(goodConfig, 0);
    assert.equal(stale.ok, false);
    assert.equal(stale.reason, 'stale_epoch');
    const disabled = await controller.disable(1);
    assert.equal(disabled.ok, true);
    assert.equal(disabled.state.status, 'direct');
    assert.equal(disabled.state.epoch, 2);
    assert.equal(calls.filter((call) => call[0] === 'setProxy').at(-1)[1].mode, 'direct');
    assert.equal(webRtc.at(-1), 'default');
  });

  await check('N7 local proxy carries the health request with no direct fallback', async () => {
    const nonce = `apex-route-${process.pid}-${Date.now()}`;
    let originHits = 0;
    let proxyHits = 0;
    const origin = createServer((_request, response) => {
      originHits += 1;
      response.writeHead(200, { 'content-type': 'text/plain', connection: 'close' });
      response.end(nonce);
    });
    const originAddress = await listen(origin);
    const healthUrl = `http://127.0.0.1:${originAddress.port}/health/${nonce}`;
    const proxy = createServer(async (request, response) => {
      proxyHits += 1;
      try {
        const target = new URL(request.url || '');
        const upstream = await requestViaHttp({
          hostname: target.hostname,
          port: Number(target.port),
          path: `${target.pathname}${target.search}`,
          method: 'GET',
          headers: { connection: 'close' },
        });
        response.writeHead(upstream.status, { 'content-type': 'text/plain', connection: 'close' });
        response.end(upstream.body);
      } catch (error) {
        response.writeHead(502, { connection: 'close' });
        response.end(String(error));
      }
    });
    const proxyAddress = await listen(proxy);
    const proxyUrl = `http://127.0.0.1:${proxyAddress.port}`;
    let activeProxy = { mode: 'direct' };
    let observedBody = '';
    let directFetches = 0;
    const liveSession = {
      async setProxy(config) { activeProxy = structuredClone(config); },
      async closeAllConnections() {},
      async clearHostResolverCache() {},
      async resolveProxy() {
        if (activeProxy.mode !== 'fixed_servers') return 'DIRECT';
        if (String(activeProxy.proxyRules).includes('127.0.0.1:9')) return 'PROXY 127.0.0.1:9';
        const parsed = new URL(activeProxy.proxyRules);
        return `PROXY ${parsed.hostname}:${parsed.port}`;
      },
      async fetch(url, init) {
        if (activeProxy.mode !== 'fixed_servers') {
          directFetches += 1;
          throw new Error('direct fetch forbidden by fixture');
        }
        const parsed = new URL(activeProxy.proxyRules);
        const result = await requestViaHttp({
          hostname: parsed.hostname,
          port: Number(parsed.port),
          path: url,
          method: 'GET',
          headers: { connection: 'close' },
        }, init.signal);
        observedBody = result.body;
        return { ok: result.status >= 200 && result.status < 300, status: result.status };
      },
    };
    try {
      const controller = network.createBrowserNetworkController({
        session: liveSession,
        healthUrl,
        timeoutMs: 1000,
        persistState: async () => {},
        publishState: () => {},
        applyWebRtcPolicy: async () => {},
        setRequestAdmissionBlocked: async () => {},
      });
      const receipt = await controller.apply({
        schemaVersion: 'browser_route_v1',
        mode: 'fixed_proxy',
        proxyUrl,
        strict: true,
      }, 0);
      assert.equal(receipt.ok, true);
      assert.equal(receipt.state.status, 'active');
      assert.equal(proxyHits, 1);
      assert.equal(originHits, 1);
      assert.equal(directFetches, 0);
      assert.equal(observedBody, nonce);
    } finally {
      await closeServer(proxy);
      await closeServer(origin);
    }
  });

  await check('N8 runtime mutations violate the guarded contract', async () => {
    const mutants = [
      {
        name: 'strict false accepted',
        mutate: (source) => source.replace('raw.strict !== true', 'false'),
        prove: async (module) => {
          const checked = module.validateBrowserRouteConfig({ ...goodConfig, strict: false });
          assert.equal(checked.ok, true);
        },
      },
      {
        name: 'DIRECT fallback accepted',
        mutate: (source) => source
          .replace("throw new Error('direct_resolution')", 'void 0')
          .replace("throw new Error('unproved_resolution')", 'void 0'),
        prove: async (module) => {
          const { session } = fakeSession({ resolveProxy: 'DIRECT' });
          const controller = module.createBrowserNetworkController({
            session,
            healthUrl: 'https://route-check.example.test/health',
            timeoutMs: 250,
            persistState: async () => {},
            publishState: () => {},
            applyWebRtcPolicy: async () => {},
            setRequestAdmissionBlocked: async () => {},
          });
          assert.equal((await controller.apply(goodConfig, 0)).ok, true);
        },
      },
      {
        name: 'fail-closed sink changed',
        mutate: (source) => source.replace(
          "const BLACKHOLE_PROXY = 'http=127.0.0.1:9;https=127.0.0.1:9;socks=127.0.0.1:9';",
          "const BLACKHOLE_PROXY = 'http=127.0.0.1:80;https=127.0.0.1:80;socks=127.0.0.1:80';",
        ),
        prove: async (module) => {
          const { session, calls } = fakeSession({ fetchError: new Error('fixture failure') });
          const controller = module.createBrowserNetworkController({
            session,
            healthUrl: 'https://route-check.example.test/health',
            timeoutMs: 250,
            persistState: async () => {},
            publishState: () => {},
            applyWebRtcPolicy: async () => {},
            setRequestAdmissionBlocked: async () => {},
          });
          assert.equal((await controller.apply(goodConfig, 0)).ok, false);
          assert.match(calls.filter((call) => call[0] === 'setProxy').at(-1)[1].proxyRules, /:80/);
        },
      },
    ];
    for (const mutant of mutants) {
      const loaded = await bundleImport(moduleRel, { mutations: { [moduleRel]: mutant.mutate } });
      try {
        await mutant.prove(loaded.module);
      } finally {
        await loaded.dispose();
      }
    }
  });

  await check('N9 failed blackhole proxy still blocks request admission', async () => {
    let activeProxy = { mode: 'direct' };
    let admissionBlocked = false;
    const published = [];
    const session = {
      async setProxy(config) {
        if (String(config.proxyRules || '').includes('127.0.0.1:9')) {
          throw new Error('fixture blackhole setProxy failure');
        }
        activeProxy = structuredClone(config);
      },
      async closeAllConnections() {},
      async clearHostResolverCache() {},
      async resolveProxy() { return activeProxy.mode === 'direct' ? 'DIRECT' : 'PROXY proxy.example.test:8443'; },
      async fetch() { return { ok: true, status: 204 }; },
    };
    const issueRequest = () => {
      if (admissionBlocked) return 'cancelled';
      return activeProxy.mode === 'direct' ? 'direct_leak' : 'proxied';
    };
    const controller = network.createBrowserNetworkController({
      session,
      healthUrl: 'https://route-check.example.test/health',
      timeoutMs: 250,
      persistState: async () => {},
      publishState: (state) => { published.push({ state: structuredClone(state), admissionBlocked }); },
      applyWebRtcPolicy: async () => {},
      setRequestAdmissionBlocked: async (blocked) => { admissionBlocked = blocked; },
    });
    const receipt = await controller.apply(goodConfig, 0);
    assert.equal(receipt.ok, false);
    assert.equal(receipt.state.status, 'blocked');
    assert.equal(receipt.reason, 'proxy_kill_switch_failed_request_admission_blocked');
    assert.equal(activeProxy.mode, 'direct', 'fixture must retain the direct route after setProxy fails');
    assert.equal(admissionBlocked, true, 'independent request admission must remain blocked');
    assert.equal(issueRequest(), 'cancelled', 'no request may use the surviving direct route');
    assert.equal(published.every((entry) => entry.state.status !== 'blocked' || entry.admissionBlocked), true,
      'Blocked state may only publish while request admission is enforced');
  });
}

await check('N10 default route remains compatible while managed profiles are isolated', () => {
  const source = routeWiringSources();
  const { main, preload, types, sessionsBar } = source;
  assert.deepEqual(routeWiringFailures(source), []);
  mustMatch(main, /from ['"]\.\/managedBrowserRouteRuntime(?:\.js)?['"]/, 'main must import the managed route runtime');
  mustMatch(main, /ipcMain\.handle\('browser:route:snapshot'/, 'main must expose the public route snapshot');
  mustMatch(main, /ipcMain\.handle\('browser:route:assign'/, 'main must expose managed assignment');
  mustMatch(main, /ipcMain\.handle\('browser:route:disable'/, 'main must expose browser:route:disable');
  mustMatch(main, /browserRouteAdmissionByPartition/, 'main must own per-partition request admission');
  mustMatch(main, /if \(admission\.blocked && details\.url !== admission\.allowedUrl\) \{\s*cb\(\{ cancel: true \}\);\s*return;/,
    'the sole onBeforeRequest owner must cancel each blocked profile independently');
  mustMatch(preload, /route:\s*\{/, 'preload must expose browser route API');
  mustMatch(types, /route:\s*\{/, 'renderer types must declare browser route API');
  mustMatch(sessionsBar, /Browser VPN/, 'top bar must expose Browser VPN');
  assert.equal((main.match(/\.webRequest\.onBeforeRequest\s*\(/g) || []).length, 1,
    'request admission must share the sole existing onBeforeRequest owner');

  const managed = normalized('electron/managedBrowserRoutes.ts');
  mustMatch(managed, /MAX_MANAGED_BROWSER_PROFILES\s*=\s*11/, 'managed profile materialization must be capped at default plus ten agents');
  mustMatch(managed, /persist:apex-browser-/, 'non-default profiles need distinct persistent partitions');
  mustMatch(managed, /blockProfile[\s\S]{0,2000}activateProfile/, 'each profile must stay blocked until its own verification activates');
  mustMatch(managed, /resolvePopup/, 'popup profile ownership must be explicit');
  mustMatch(managed, /resolveDownload/, 'download profile ownership must be explicit');
  mustMatch(managed, /resolveWorker/, 'worker profile ownership must be explicit');
  mustMatch(managed, /resolveExtension/, 'extension profile ownership must be explicit');
  const partitionA = /createHash\(['"]sha256['"]\)[\s\S]{0,300}profileId/.test(managed);
  assert.equal(partitionA, true, 'managed partition identity must derive from profile id');

  const electronDir = path.join(root, 'electron');
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(?:ts|js|cjs|mjs)$/.test(entry)) files.push(full);
    }
  };
  walk(electronDir);
  const proxyOwners = files.filter((file) => /\.setProxy\s*\(/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(proxyOwners.map((file) => path.relative(root, file).replace(/\\/g, '/')), [moduleRel]);
});

await check('N11 source wiring mutations are rejected', () => {
  const source = routeWiringSources();
  const mutants = [
    {
      label: 'default browser partition forked',
      field: 'main',
      mutate: (value) => value.replace(
        'const BROWSER_PARTITION = DEFAULT_MANAGED_BROWSER_PARTITION;',
        "const BROWSER_PARTITION = 'persist:other-browser';",
      ),
    },
    {
      label: 'boot restore removed',
      field: 'main',
      mutate: (value) => value.replace('void setupManagedBrowserRoutes().catch', 'void setupManagedBrowserRoutes; // no catch\nvoid Promise.resolve().catch'),
    },
    {
      label: 'managed assignment IPC dropped',
      field: 'preload',
      mutate: (value) => value.replace(
        "ipcRenderer.invoke('browser:route:assign', input)",
        "ipcRenderer.invoke('browser:route:snapshot')",
      ),
    },
    {
      label: 'early admission attachment removed',
      field: 'main',
      mutate: (value) => value.replace('  attachNetCaptureForSession(sess, identity.partition);\n', ''),
    },
    {
      label: 'fail-closed disclosure removed',
      field: 'modal',
      mutate: (value) => value.replace('Traffic stays stopped', 'Traffic falls back'),
    },
  ];
  for (const mutant of mutants) {
    const changed = mutant.mutate(source[mutant.field]);
    assert.notEqual(changed, source[mutant.field], `mutation setup failed: ${mutant.label}`);
    const mutated = { ...source, [mutant.field]: changed };
    assert.ok(routeWiringFailures(mutated).length > 0, `mutation survived: ${mutant.label}`);
  }
});

if (dispose) await dispose();

const failed = results.filter((result) => !result.ok);
const digest = results.map((result) => `${result.ok ? '1' : '0'}:${result.name}`).join('|');
if (failed.length) {
  console.error(`check:browser-profile-network FAILED (${failed.length} of ${results.length} cases; digest ${Buffer.from(digest).toString('base64url').slice(0, 16)})`);
  process.exit(1);
}
console.log(`check:browser-profile-network passed (${results.length} cases)`);
