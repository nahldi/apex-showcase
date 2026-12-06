#!/usr/bin/env node

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const mainSrc = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const preloadSrc = readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8').replace(/\r\n/g, '\n');
const registrySrc = readFileSync(path.join(root, 'electron', 'ipcRouteRegistry.ts'), 'utf8').replace(/\r\n/g, '\n');

function literalCalls(source, method) {
  const re = new RegExp(`ipcMain\\.${method}\\(\\s*(['\"\x60])([^'\"\x60]+)\\1`, 'g');
  return [...source.matchAll(re)].map((m) => m[2]);
}

function preloadCalls(source, method) {
  const re = new RegExp(`ipcRenderer\\.${method}\\(\\s*(['\"\x60])([^'\"\x60]+)\\1`, 'g');
  return [...source.matchAll(re)].map((m) => m[2]);
}

const mainChannels = new Set([...literalCalls(mainSrc, 'handle'), ...literalCalls(mainSrc, 'on')]);
const preloadInvoke = new Set(preloadCalls(preloadSrc, 'invoke'));
const preloadSend = new Set(preloadCalls(preloadSrc, 'send'));
const preloadListen = new Set(preloadCalls(preloadSrc, 'on'));
const cabChannelsBlock = /const CAB_CHANNELS\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(preloadSrc)?.[1] ?? '';
for (const match of cabChannelsBlock.matchAll(/['"]([^'"]+)['"]/g)) preloadListen.add(match[1]);
const frozenInventory = new Set([...mainChannels, ...preloadInvoke, ...preloadSend, ...preloadListen]);

if (process.argv[2] === '--inventory') {
  const start = Math.max(0, Number(process.argv[3] || 0));
  const count = Math.max(0, Number(process.argv[4] || 0));
  const union = [...new Set([...mainChannels, ...preloadInvoke, ...preloadSend, ...preloadListen])].sort();
  console.log(JSON.stringify({
    counts: {
      main: mainChannels.size,
      invoke: preloadInvoke.size,
      send: preloadSend.size,
      listen: preloadListen.size,
      union: union.length,
    },
    channels: union.slice(start, start + count),
  }, null, 2));
  process.exit(0);
}

async function loadRegistry(mutator) {
  return bundleImport(
    'electron/ipcRouteRegistry.ts',
    mutator ? { mutations: { 'electron/ipcRouteRegistry.ts': mutator } } : undefined,
  );
}

function fakeSender(id = 7, url = 'file:///C:/Apex/dist/index.html#/session?id=s1') {
  let destroyed = false;
  const destroyedListeners = [];
  return {
    id,
    getURL: () => url,
    isDestroyed: () => destroyed,
    once: (event, listener) => { if (event === 'destroyed') destroyedListeners.push(listener); },
    destroy: () => {
      destroyed = true;
      for (const listener of destroyedListeners.splice(0)) listener();
    },
  };
}

function fakeFrame(url, main = true) {
  return { url, parent: main ? null : {}, isDestroyed: () => false };
}

function fakeIpcMain() {
  const handles = new Map();
  const listeners = new Map();
  return {
    handles,
    listeners,
    handle(channel, fn) { handles.set(channel, fn); },
    on(channel, fn) { listeners.set(channel, fn); return this; },
    removeListener(channel, fn) { if (listeners.get(channel) === fn) listeners.delete(channel); return this; },
  };
}

async function runRegistryFixtures(registry) {
  assert.equal(registry.IPC_TYPED_SENDER_REGISTRY_FLAG, 'ipc.typedSenderRegistryV1');
  assert.ok(Array.isArray(registry.IPC_ROUTES_V1));
  const routes = new Map(registry.IPC_ROUTES_V1.map((route) => [route.channelId, route]));
  assert.equal(routes.size, registry.IPC_ROUTES_V1.length, 'route ids must be unique');
  assert.equal(routes.get('app:updateStatus')?.sideEffectClass, 'readonly',
    'app:updateStatus is a read and must retain the readonly IPC budget');
  for (const [channel, sideEffectClass] of [
    ['apps:savedList', 'readonly'],
    ['memory:listAutoWrites', 'readonly'],
    ['elxr:approve-list', 'readonly'],
    ['notifications:markAllRead', 'external_mutation'],
  ]) {
    assert.equal(routes.get(channel)?.sideEffectClass, sideEffectClass,
      `${channel} must retain its explicit semantic IPC consequence class`);
  }
  for (const route of registry.IPC_ROUTES_V1) {
    assert.equal(route.schemaVersion, 'ipc_route_v1');
    for (const field of [
      'channelId', 'allowedRoles', 'exactShellOrigin', 'mainFramePolicy', 'inputSchemaVersion',
      'outputSchemaVersion', 'sideEffectClass', 'approvalClass', 'rateBudget', 'handlerIdentity', 'scope',
    ]) assert.ok(Object.hasOwn(route, field), `${route.channelId} missing ${field}`);
  }
  assert.deepEqual([...mainChannels].filter((c) => !routes.has(c)), [], 'every main registration needs a route');
  assert.deepEqual([...preloadInvoke, ...preloadSend, ...preloadListen].filter((c) => !routes.has(c)), [],
    'every literal preload IPC channel needs a route');
  assert.deepEqual([...routes.keys()].filter((c) => !frozenInventory.has(c)), [],
    'route registry must not contain stale channels outside the frozen main/preload inventory');

  registry.resetIpcRouteRegistryForTests();
  const ipc = fakeIpcMain();
  registry.installIpcSenderRegistry(ipc, { mode: 'enforce' });
  const channel = 'settings:get';
  assert.ok(routes.has(channel), 'fixture channel must exist');
  ipc.handle(channel, (_event, payload) => ({ payload }));
  const wrapped = ipc.handles.get(channel);
  assert.equal(typeof wrapped, 'function');

  const sender = fakeSender();
  registry.registerIpcWebContentsRole(sender, 'shell-main', {
    expectedShellUrl: 'file:///C:/Apex/dist/index.html',
    scopes: ['app'],
  });
  const validEvent = { sender, senderFrame: fakeFrame('file:///C:/Apex/dist/index.html#/session?id=s1') };
  assert.deepEqual(await wrapped(validEvent, 'decoded-only-after-check'), { payload: 'decoded-only-after-check' });

  const updateRoute = routes.get('app:updateStatus');
  assert.ok(updateRoute.rateBudget.maxRequests >= 300, 'readonly update status must tolerate normal progress-era bursts');
  for (let index = 0; index < 300; index += 1) {
    assert.deepEqual(registry.validateIpcSender(updateRoute, validEvent, 1_000), { ok: true, role: 'shell-main' });
  }

  registry.resetIpcRouteRegistryForTests();
  const recycled = fakeSender(77, validEvent.sender.getURL());
  registry.registerIpcWebContentsRole(recycled, 'shell-main', { expectedShellUrl: recycled.getURL(), scopes: ['app'] });
  const recycledEvent = { sender: recycled, senderFrame: fakeFrame(recycled.getURL()) };
  const readonlyRoute = routes.get('settings:get');
  const allowance = readonlyRoute.rateBudget.maxRequests + readonlyRoute.rateBudget.burst;
  for (let index = 0; index < allowance; index += 1) {
    assert.equal(registry.validateIpcSender(readonlyRoute, recycledEvent, 2_000).ok, true);
  }
  assert.equal(registry.validateIpcSender(readonlyRoute, recycledEvent, 2_000).ok, false,
    'fixture must exhaust the original WebContents rate window');
  recycled.destroy();
  const replacementAfterDestroy = fakeSender(77, recycled.getURL());
  registry.registerIpcWebContentsRole(replacementAfterDestroy, 'shell-main', {
    expectedShellUrl: replacementAfterDestroy.getURL(), scopes: ['app'],
  });
  assert.equal(registry.validateIpcSender(readonlyRoute, {
    sender: replacementAfterDestroy, senderFrame: fakeFrame(replacementAfterDestroy.getURL()),
  }, 2_000).ok, true, 'destroyed WebContents must not leak its rate window into a replacement id');

  const removable = () => true;
  ipc.on('browser-tabs:result', removable);
  assert.equal(ipc.listeners.has('browser-tabs:result'), true);
  ipc.removeListener('browser-tabs:result', removable);
  assert.equal(ipc.listeners.has('browser-tabs:result'), false, 'wrapped on listeners must remain removable by original identity');

  const remote = fakeSender(8, 'https://evil.example/');
  const denied = async (event, label, setup) => {
    let reached = false;
    const localIpc = fakeIpcMain();
    registry.resetIpcRouteRegistryForTests();
    setup?.();
    registry.installIpcSenderRegistry(localIpc, { mode: 'enforce' });
    localIpc.handle(channel, () => { reached = true; return true; });
    await assert.rejects(async () => localIpc.handles.get(channel)(event, new Proxy({}, {
      get() { reached = true; throw new Error('payload decoded before sender validation'); },
    })), /IPC sender rejected/);
    assert.equal(reached, false, `${label} must reject before payload access`);
  };

  await denied({ sender: remote, senderFrame: fakeFrame('https://evil.example/') }, 'unregistered preload reuse');

  await denied(
    { sender: remote, senderFrame: fakeFrame('https://evil.example/') },
    'OAuth window',
    () => registry.registerIpcWebContentsRole(remote, 'oauth', { expectedShellUrl: 'https://evil.example/', scopes: ['oauth'] }),
  );

  await denied(
    { sender: remote, senderFrame: fakeFrame('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html') },
    'extension popup',
    () => registry.registerIpcWebContentsRole(remote, 'extension-popup', {
      expectedShellUrl: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html', scopes: ['extension'],
    }),
  );

  const replacement = fakeSender(sender.id, sender.getURL());
  await denied(
    { sender: replacement, senderFrame: fakeFrame(replacement.getURL()) },
    'stale sender identity',
    () => registry.registerIpcWebContentsRole(sender, 'shell-main', { expectedShellUrl: 'file:///C:/Apex/dist/index.html', scopes: ['app'] }),
  );

  const destroyed = fakeSender(11, 'file:///C:/Apex/dist/index.html');
  await denied(
    { sender: destroyed, senderFrame: fakeFrame(destroyed.getURL()) },
    'destroyed sender',
    () => {
      registry.registerIpcWebContentsRole(destroyed, 'shell-main', { expectedShellUrl: destroyed.getURL(), scopes: ['app'] });
      destroyed.destroy();
    },
  );

  const forged = fakeSender(9, 'file:///C:/Apex/dist/index.html');
  await denied(
    { sender: forged, senderFrame: fakeFrame('file:///C:/tmp/forged.html') },
    'forged URL',
    () => registry.registerIpcWebContentsRole(forged, 'shell-main', { expectedShellUrl: forged.getURL(), scopes: ['app'] }),
  );

  const wrongScope = fakeSender(10, 'file:///C:/Apex/dist/index.html');
  await denied(
    { sender: wrongScope, senderFrame: fakeFrame(wrongScope.getURL()) },
    'scope mismatch',
    () => registry.registerIpcWebContentsRole(wrongScope, 'shell-main', { expectedShellUrl: wrongScope.getURL(), scopes: ['oauth'] }),
  );
}

const loaded = await loadRegistry();
try { await runRegistryFixtures(loaded.module); }
finally { await loaded.dispose(); }

assert.match(mainSrc, /installIpcSenderRegistry\s*\(ipcMain/, 'main must install the wrapper before registrations');
const installAt = mainSrc.indexOf('installIpcSenderRegistry(ipcMain');
const firstRegistration = mainSrc.search(/ipcMain\.(?:handle|on)\s*\(/);
assert.ok(installAt >= 0 && installAt < firstRegistration, 'wrapper must install before the first registration');
assert.equal(
  (mainSrc.match(/registerIpcWindowRole\s*\(/g) || []).length,
  (mainSrc.match(/new BrowserWindow\s*\(/g) || []).length,
  'every BrowserWindow creation site must have one main-owned role assignment',
);
assert.match(mainSrc, /registerIpcWebContentsRole\s*\(/, 'main must assign an embedded webview role');
assert.match(registrySrc, /\$\{senderId\}:\$\{role\}:\$\{route\.sideEffectClass\}:\$\{route\.channelId\}/,
  'rate budget identity must bind authenticated role and consequence class');
assert.match(registrySrc, /wrappedOnListeners[\s\S]{0,1800}?removeListener/,
  'on-wrapper must preserve listener removal by original handler identity');

const mutant = await loadRegistry((src) => src.replace("if (record.webContents !== sender) return deny('stale_sender');", "if (false) return deny('stale_sender');"));
let mutantRejected = false;
try { await runRegistryFixtures(mutant.module); } catch { mutantRejected = true; }
finally { await mutant.dispose(); }
assert.equal(mutantRejected, true, 'fixture must reject stale-sender mutant');

console.log(`check-ipc-sender-registry: PASS (${mainChannels.size} main channels, ${frozenInventory.size} registry routes, ${routesSummary(preloadInvoke, preloadSend, preloadListen)})`);

function routesSummary(invokes, sends, listeners) {
  return `${invokes.size} invoke, ${sends.size} send, ${listeners.size} listener channels`;
}
