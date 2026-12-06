#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect, createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const normalized = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const results = [];
const disposers = [];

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

async function load(rel) {
  const loaded = await bundleImport(rel);
  disposers.push(loaded.dispose);
  return loaded.module;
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

function getThroughProxy({ proxyPort, url, authorization }) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'GET',
      path: url,
      headers: { 'proxy-authorization': authorization, connection: 'close' },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.once('error', reject);
    request.end();
  });
}

async function writeStreamBytes(stream, totalBytes) {
  const chunk = Buffer.alloc(64 * 1024, 0x61);
  let remaining = totalBytes;
  while (remaining > 0) {
    const next = remaining >= chunk.length ? chunk : chunk.subarray(0, remaining);
    remaining -= next.length;
    if (!stream.write(next)) {
      await new Promise((resolve, reject) => {
        const onDrain = () => { stream.off('error', onError); resolve(); };
        const onError = (error) => { stream.off('drain', onDrain); reject(error); };
        stream.once('drain', onDrain);
        stream.once('error', onError);
      });
    }
  }
  stream.end();
}

function streamHttpThroughProxy({ proxyPort, url, authorization }) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: '127.0.0.1', port: proxyPort, method: 'GET', path: url,
      headers: { 'proxy-authorization': authorization, connection: 'close' },
    }, (response) => {
      let bytes = 0;
      response.on('data', (chunk) => { bytes += chunk.length; });
      response.once('aborted', () => reject(new Error('stream_aborted')));
      response.once('error', reject);
      response.once('end', () => resolve({ status: response.statusCode || 0, bytes }));
    });
    request.once('error', reject);
    request.end();
  });
}

function streamConnectThroughProxy({ proxyPort, authorization, target }) {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: '127.0.0.1', port: proxyPort });
    let header = Buffer.alloc(0);
    let headerComplete = false;
    let bytes = 0;
    socket.once('connect', () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${authorization}\r\n\r\n`);
    });
    socket.on('data', (chunk) => {
      if (headerComplete) {
        bytes += chunk.length;
        return;
      }
      header = Buffer.concat([header, chunk]);
      const boundary = header.indexOf('\r\n\r\n');
      if (boundary < 0) {
        if (header.length > 32 * 1024) {
          socket.destroy();
          reject(new Error('connect_response_header_too_large'));
        }
        return;
      }
      const responseHeader = header.subarray(0, boundary + 4).toString('latin1');
      if (!/^HTTP\/1\.[01] 200\b/.test(responseHeader)) {
        socket.destroy();
        reject(new Error(`connect_status_rejected:${responseHeader.split('\r\n', 1)[0]}`));
        return;
      }
      headerComplete = true;
      bytes += header.length - boundary - 4;
      header = Buffer.alloc(0);
    });
    socket.once('error', reject);
    socket.once('end', () => resolve({ bytes }));
  });
}

let managed;
let credentials;
let brightData;
let gateways;
let runtimeModule;

await check('M1 managed route modules export bounded contracts', async () => {
  [managed, credentials, brightData, gateways, runtimeModule] = await Promise.all([
    load('electron/managedBrowserRoutes.ts'),
    load('electron/managedRouteCredentials.ts'),
    load('electron/brightDataManagedRoute.ts'),
    load('electron/profileProxyGateway.ts'),
    load('electron/managedBrowserRouteRuntime.ts'),
  ]);
  assert.equal(managed.MANAGED_ROUTE_SCHEMA_VERSION, 'managed_browser_route_v1');
  assert.equal(managed.MAX_MANAGED_BROWSER_PROFILES, 11);
  assert.equal(managed.DEFAULT_MANAGED_CATALOG_MAX_AGE_MS, 15 * 60_000);
  assert.equal(typeof managed.createManagedBrowserRouteBroker, 'function');
  assert.equal(typeof managed.createBrowserProfileResolver, 'function');
  assert.equal(typeof managed.browserPartitionForProfile, 'function');
  assert.equal(typeof credentials.createManagedRouteCredentialVault, 'function');
  assert.equal(brightData.BRIGHT_DATA_PROXY_HOST, 'brd.superproxy.io');
  assert.equal(brightData.BRIGHT_DATA_PROXY_PORT, 33335);
  assert.equal(typeof brightData.createBrightDataManagedRouteProvider, 'function');
  assert.equal(gateways.PROFILE_PROXY_MAX_CONNECTIONS, 64);
  assert.equal(gateways.PROFILE_PROXY_MAX_BYTES_PER_CONNECTION, 64 * 1024 * 1024);
  assert.equal(typeof gateways.createProfileProxyGateway, 'function');
  assert.equal(typeof runtimeModule.createManagedBrowserRouteRuntime, 'function');
});

await check('M2 provider credentials are encrypted, atomic, bounded, and non-public', async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-managed-route-'));
  const filePath = path.join(scratch, 'managed-route-credentials.bin');
  try {
    const vault = credentials.createManagedRouteCredentialVault({
      filePath,
      encryption: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(`cipher:${Buffer.from(plain).toString('base64url')}`),
        decryptString: (cipher) => Buffer.from(cipher.toString().slice(7), 'base64url').toString('utf8'),
      },
    });
    const secret = {
      providerId: 'bright-data',
      customerId: 'customer-42',
      zone: 'residential-zone',
      password: 'fixture-super-secret',
      apiToken: 'fixture-catalog-api-secret',
      networkType: 'residential',
    };
    const status = await vault.save(secret);
    assert.equal(status.providerId, 'bright-data');
    assert.equal(status.configured, true);
    assert.equal(status.credentialFingerprint.length, 16);
    assert.equal(JSON.stringify(status).includes(secret.password), false);
    const bytes = readFileSync(filePath);
    assert.equal(bytes.includes(Buffer.from(secret.password)), false);
    assert.equal(bytes.includes(Buffer.from(secret.apiToken)), false);
    assert.equal(bytes.includes(Buffer.from(secret.customerId)), false);
    assert.ok(bytes.length <= credentials.MAX_MANAGED_ROUTE_CREDENTIAL_BYTES);
    if (process.platform !== 'win32') assert.equal(statSync(filePath).mode & 0o777, 0o600);
    assert.deepEqual(await vault.load('bright-data'), secret);
    await vault.remove('bright-data');
    assert.equal(await vault.load('bright-data'), null);

    const unavailable = credentials.createManagedRouteCredentialVault({
      filePath: path.join(scratch, 'unavailable.bin'),
      encryption: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => '',
      },
    });
    await assert.rejects(unavailable.save(secret), /credential_encryption_unavailable/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

await check('M3 Bright Data adapter enforces entitlement, catalog freshness, capability, and sticky routing', async () => {
  let credential = null;
  const now = 1_786_484_000_000;
  const locations = [
    { id: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York' },
    { id: 'de-be-berlin', countryCode: 'DE', countryName: 'Germany', city: 'Berlin' },
  ];
  const provider = brightData.createBrightDataManagedRouteProvider({
    loadCredential: async () => credential,
    loadCatalog: async () => ({ locations, fetchedAt: now, entitlementReceipt: 'entitled-zone-42' }),
    now: () => now,
    maxCatalogAgeMs: 60_000,
  });
  assert.equal((await provider.getLocations()).state, 'provider_unavailable');

  credential = {
    providerId: 'bright-data',
    customerId: 'customer-42',
    zone: 'residential-zone',
    password: 'fixture-super-secret',
    apiToken: 'fixture-catalog-api-secret',
    networkType: 'residential',
  };
  let catalogAuthorization = '';
  const apiCatalog = await brightData.loadBrightDataCatalogFromApi(credential, {
    now: () => now,
    async request(url, init) {
      catalogAuthorization = init.headers.Authorization;
      if (url === 'https://api.brightdata.com/countrieslist') {
        return {
          ok: true,
          status: 200,
          async text() { return JSON.stringify({ zone_types: { residential: { country_codes: ['US'] } } }); },
        };
      }
      assert.ok(['https://api.brightdata.com/cities', 'https://api.brightdata.com/cities?country=US'].includes(url));
      return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify([{ c_id: 'newyork', country: 'us', name: 'New York' }]); },
      };
    },
  });
  assert.equal(catalogAuthorization, `Bearer ${credential.apiToken}`);
  assert.equal(apiCatalog.locations[0].countryCode, 'US');
  assert.equal(apiCatalog.locations[0].city, 'New York');
  assert.equal(JSON.stringify(apiCatalog).includes(credential.apiToken), false);
  const catalog = await provider.getLocations();
  assert.equal(catalog.state, 'ready');
  assert.equal(catalog.locations.length, 2);
  assert.equal(catalog.locations[0].catalogUpdatedAt, now);
  assert.equal(catalog.locations[0].entitlementReceipt, 'entitled-zone-42');
  const leaseA = await provider.acquireRoute({ profileId: 'agent-a', providerLocationId: 'us-ny-new-york', stickySessionId: 'sticky-a' });
  const leaseB = await provider.acquireRoute({ profileId: 'agent-b', providerLocationId: 'de-be-berlin', stickySessionId: 'sticky-b' });
  assert.equal(leaseA.gateway.host, 'brd.superproxy.io');
  assert.equal(leaseA.gateway.port, 33335);
  assert.match(leaseA.gateway.username, /customer-customer42-zone-residentialzone-country-us-city-newyork-session-stickya-route_err-block/);
  assert.notEqual(leaseA.gateway.username, leaseB.gateway.username);
  assert.equal(JSON.stringify(catalog).includes(credential.password), false);
  assert.equal(JSON.stringify(catalog).includes(credential.customerId), false);

  const staleProvider = brightData.createBrightDataManagedRouteProvider({
    loadCredential: async () => credential,
    loadCatalog: async () => ({ locations, fetchedAt: now - 60_001, entitlementReceipt: 'entitled-zone-42' }),
    now: () => now,
    maxCatalogAgeMs: 60_000,
  });
  assert.equal((await staleProvider.getLocations()).state, 'catalog_stale');

  const datacenterProvider = brightData.createBrightDataManagedRouteProvider({
    loadCredential: async () => ({ ...credential, networkType: 'datacenter' }),
    loadCatalog: async () => ({ locations, fetchedAt: now, entitlementReceipt: 'entitled-zone-42' }),
    now: () => now,
  });
  assert.equal((await datacenterProvider.getLocations()).reason, 'city_routing_not_entitled');
  await assert.rejects(
    datacenterProvider.acquireRoute({ profileId: 'agent-a', providerLocationId: 'us-ny-new-york', stickySessionId: 'sticky-a' }),
    /city_routing_not_entitled/,
  );
});

await check('M4 loopback profile gateway requires client auth and forwards upstream auth without leaking it', async () => {
  const originToken = `origin-${process.pid}-${Date.now()}`;
  let upstreamAuth = '';
  let upstreamHits = 0;
  const origin = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain', connection: 'close' });
    response.end(originToken);
  });
  const originAddress = await listen(origin);
  const upstream = createServer((request, response) => {
    upstreamHits += 1;
    upstreamAuth = String(request.headers['proxy-authorization'] || '');
    const target = new URL(request.url || '');
    const forwarded = httpRequest({
      host: target.hostname,
      port: Number(target.port),
      method: request.method,
      path: `${target.pathname}${target.search}`,
      headers: { connection: 'close' },
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 500, { connection: 'close' });
      upstreamResponse.pipe(response);
    });
    forwarded.once('error', () => {
      response.writeHead(502, { connection: 'close' });
      response.end('upstream_error');
    });
    request.pipe(forwarded);
  });
  const upstreamAddress = await listen(upstream);
  const gateway = gateways.createProfileProxyGateway({
    profileId: 'agent-a',
    upstream: {
      host: '127.0.0.1',
      port: upstreamAddress.port,
      username: 'upstream-user',
      password: 'upstream-secret',
    },
    maxConnections: 2,
    idleTimeoutMs: 2_000,
  });
  try {
    const endpoint = await gateway.start();
    assert.equal(endpoint.host, '127.0.0.1');
    assert.equal(JSON.stringify(endpoint).includes('upstream-secret'), false);
    const target = `http://127.0.0.1:${originAddress.port}/proof`;
    const denied = await getThroughProxy({ proxyPort: endpoint.port, url: target, authorization: 'Basic invalid' });
    assert.equal(denied.status, 407);
    assert.equal(upstreamHits, 0);
    const accepted = await getThroughProxy({ proxyPort: endpoint.port, url: target, authorization: endpoint.clientAuthorization });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body, originToken);
    assert.equal(upstreamHits, 1);
    assert.equal(upstreamAuth, `Basic ${Buffer.from('upstream-user:upstream-secret').toString('base64')}`);
    const publicStats = gateway.getPublicStats();
    assert.equal(publicStats.activeConnections, 0);
    assert.ok(publicStats.totalBytes <= 4096);
    assert.equal('maxBytesPerConnection' in publicStats, false, 'public stats must not claim an unenforced per-connection byte cap');
    assert.equal(JSON.stringify(publicStats).includes('secret'), false);
  } finally {
    await gateway.stop();
    await closeServer(upstream);
    await closeServer(origin);
  }
});

await check('M4b Tor gateway performs authenticated SOCKS5 remote-DNS routing', async () => {
  const originToken = `tor-origin-${process.pid}-${Date.now()}`;
  const origin = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain', connection: 'close' });
    response.end(originToken);
  });
  const originAddress = await listen(origin);
  let observedAuth = null;
  let observedTarget = null;
  let observedRemoteDns = false;
  let protocolError = '';
  const socks = createNetServer((client) => {
    let buffer = Buffer.alloc(0);
    let state = 'greeting';
    const consume = () => {
      if (state === 'greeting') {
        if (buffer.length < 2) return;
        const count = buffer[1];
        if (buffer.length < 2 + count) return;
        if (buffer[0] !== 5 || ![...buffer.subarray(2, 2 + count)].includes(2)) {
          protocolError = `expected SOCKS5 greeting, got ${buffer.subarray(0, Math.min(buffer.length, 12)).toString('hex')}`;
          client.destroy();
          return;
        }
        buffer = buffer.subarray(2 + count);
        state = 'auth';
        client.write(Buffer.from([5, 2]));
      }
      if (state === 'auth') {
        if (buffer.length < 2) return;
        const usernameLength = buffer[1];
        if (buffer.length < 2 + usernameLength + 1) return;
        const passwordLength = buffer[2 + usernameLength];
        if (buffer.length < 3 + usernameLength + passwordLength) return;
        observedAuth = {
          username: buffer.subarray(2, 2 + usernameLength).toString('utf8'),
          password: buffer.subarray(3 + usernameLength, 3 + usernameLength + passwordLength).toString('utf8'),
        };
        buffer = buffer.subarray(3 + usernameLength + passwordLength);
        state = 'request';
        client.write(Buffer.from([1, 0]));
      }
      if (state === 'request') {
        if (buffer.length < 5) return;
        if (buffer[0] !== 5 || buffer[1] !== 1) {
          protocolError = `expected SOCKS5 connect, got ${buffer.subarray(0, Math.min(buffer.length, 12)).toString('hex')}`;
          client.destroy();
          return;
        }
        const atyp = buffer[3];
        let offset = 4;
        let host = '';
        if (atyp === 3) {
          const length = buffer[offset];
          if (buffer.length < offset + 1 + length + 2) return;
          offset += 1;
          host = buffer.subarray(offset, offset + length).toString('utf8');
          offset += length;
          observedRemoteDns = true;
        } else {
          client.destroy(new Error('expected_remote_dns_domain'));
          return;
        }
        const port = buffer.readUInt16BE(offset);
        buffer = buffer.subarray(offset + 2);
        observedTarget = { host, port };
        state = 'stream';
        const target = netConnect({ host: '127.0.0.1', port });
        target.once('connect', () => {
          client.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, (port >> 8) & 0xff, port & 0xff]));
          if (buffer.length) target.write(buffer);
          client.pipe(target);
          target.pipe(client);
        });
        target.once('error', () => client.destroy());
      } else if (state === 'stream' && buffer.length) {
        buffer = Buffer.alloc(0);
      }
    };
    client.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      consume();
    });
  });
  const socksAddress = await listen(socks);
  const gateway = gateways.createProfileProxyGateway({
    profileId: 'agent-tor',
    upstream: {
      host: '127.0.0.1',
      port: socksAddress.port,
      username: 'tor-profile-user',
      password: 'tor-profile-password',
      protocol: 'socks5h',
      remoteDns: true,
    },
  });
  try {
    const endpoint = await gateway.start();
    const accepted = await getThroughProxy({
      proxyPort: endpoint.port,
      url: `http://route.test:${originAddress.port}/proof`,
      authorization: endpoint.clientAuthorization,
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body, originToken);
    assert.deepEqual(observedAuth, { username: 'tor-profile-user', password: 'tor-profile-password' });
    assert.deepEqual(observedTarget, { host: 'route.test', port: originAddress.port });
    assert.equal(observedRemoteDns, true);
    assert.equal(protocolError, '');
  } finally {
    await gateway.stop();
    await closeServer(socks);
    await closeServer(origin);
  }
});

await check('M4c CONNECT coalesced payload bytes remain truthful', async () => {
  let receivedHead = '';
  const upstream = createNetServer((socket) => {
    let request = Buffer.alloc(0);
    let boundary = -1;
    let responseSent = false;
    socket.on('data', (chunk) => {
      if (boundary >= 0) {
        receivedHead += chunk.toString('utf8');
        return;
      }
      request = Buffer.concat([request, chunk]);
      boundary = request.indexOf('\r\n\r\n');
      if (boundary < 0) return;
      receivedHead += request.subarray(boundary + 4).toString('utf8');
      if (!responseSent) {
        responseSent = true;
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\nXYZ');
        setTimeout(() => socket.end(), 30);
      }
    });
  });
  const upstreamAddress = await listen(upstream);
  const gateway = gateways.createProfileProxyGateway({
    profileId: 'coalesced-byte-proof',
    upstream: {
      host: '127.0.0.1',
      port: upstreamAddress.port,
      username: 'upstream-user',
      password: 'upstream-secret',
    },
    idleTimeoutMs: 2_000,
  });
  let client;
  try {
    const endpoint = await gateway.start();
    const payload = await new Promise((resolve, reject) => {
      client = netConnect({ host: endpoint.host, port: endpoint.port });
      let response = Buffer.alloc(0);
      client.once('connect', () => {
        client.write(`CONNECT proof.invalid:443 HTTP/1.1\r\nHost: proof.invalid:443\r\nProxy-Authorization: ${endpoint.clientAuthorization}\r\n\r\nABC`);
      });
      client.on('data', (chunk) => { response = Buffer.concat([response, chunk]); });
      client.once('end', () => {
        const boundary = response.indexOf('\r\n\r\n');
        resolve(response.subarray(boundary + 4).toString('utf8'));
      });
      client.once('error', reject);
    });
    assert.equal(payload, 'XYZ');
    assert.equal(receivedHead, 'ABC');
    assert.equal(gateway.getPublicStats().totalBytes, 6,
      'public tunneled byte count must include coalesced client and upstream payloads');
  } finally {
    client?.destroy();
    await gateway.stop();
    await closeServer(upstream);
  }
});

await check('M5 broker proves direct and routed identity, isolates assignments, revokes epochs, and enforces caps', async () => {
  const now = 1_786_484_000_000;
  const locations = [
    {
      providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States',
      city: 'New York', available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    },
    {
      providerId: 'fixture', providerLocationId: 'de-be-berlin', countryCode: 'DE', countryName: 'Germany',
      city: 'Berlin', available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    },
  ];
  let leaseCounter = 0;
  const provider = {
    providerId: 'fixture',
    async getLocations() { return { state: 'ready', locations }; },
    async acquireRoute({ profileId, providerLocationId, stickySessionId }) {
      leaseCounter += 1;
      return {
        providerId: 'fixture', profileId, providerLocationId, stickySessionId,
        gateway: { host: 'fixture.invalid', port: 8443, username: `u-${profileId}`, password: `secret-${leaseCounter}` },
        revoke: async () => {},
      };
    },
  };
  const timeline = [];
  const blocked = new Map();
  const active = new Map();
  const directProofsByProfile = new Map();
  const engine = {
    async blockProfile(input) { blocked.set(input.profileId, input.routeEpoch); active.delete(input.profileId); timeline.push(`block:${input.profileId}:${input.routeEpoch}`); },
    async applyProfile(input) { timeline.push(`apply:${input.profileId}:${input.routeEpoch}`); },
    async activateProfile(input) { blocked.delete(input.profileId); active.set(input.profileId, input.routeEpoch); timeline.push(`active:${input.profileId}:${input.routeEpoch}`); },
    async setDirect(input) { blocked.delete(input.profileId); active.delete(input.profileId); timeline.push(`direct:${input.profileId}:${input.routeEpoch}`); },
  };
  const gatewayFactory = async (lease) => ({
    profileId: lease.profileId,
    proxyUrl: `http://127.0.0.1:${9300 + leaseCounter}`,
    clientAuthorization: `Basic private-${leaseCounter}`,
    async stop() {},
  });
  const broker = managed.createManagedBrowserRouteBroker({
    provider,
    engine,
    gatewayFactory,
    now: () => now,
    maxProfiles: 4,
    async probeDirect(profile) {
      const count = (directProofsByProfile.get(profile.profileId) || 0) + 1;
      directProofsByProfile.set(profile.profileId, count);
      const publicIpv4 = profile.profileId === 'agent-b' && count > 1 ? '198.51.100.20' : '198.51.100.10';
      return { publicIpv4, countryCode: 'US', city: 'Chicago', observedAt: now };
    },
    async probeRouted({ providerLocationId }) {
      return providerLocationId === 'de-be-berlin'
        ? { publicIpv4: '203.0.113.22', countryCode: 'DE', city: 'Berlin', observedAt: now }
        : { publicIpv4: '203.0.113.11', countryCode: 'US', city: 'New York', observedAt: now };
    },
  });
  assert.equal((await broker.refreshCatalog()).state, 'ready');
  for (const id of ['agent-a', 'agent-b', 'agent-c', 'agent-d']) broker.registerProfile(id);
  assert.throws(() => broker.registerProfile('agent-e'), /profile_limit_reached/);

  const initialDirect = await Promise.all([
    broker.connectProfile('agent-a'),
    broker.connectProfile('agent-b'),
  ]);
  assert.equal(initialDirect.every((receipt) => receipt.ok && receipt.status === 'direct'), true);
  timeline.length = 0;

  const globalReceipt = await broker.setAssignment({
    scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: 'us-ny-new-york', expectedAssignmentVersion: 0,
  });
  assert.equal(globalReceipt.ok, true);
  const [a, b] = await Promise.all([
    broker.connectProfile('agent-a'),
    broker.connectProfile('agent-b'),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.proof.directIp, '198.51.100.10');
  assert.equal(a.proof.publicIpv4, '203.0.113.11');
  assert.equal(a.proof.city, 'New York');
  assert.notEqual(a.profile.partition, b.profile.partition);
  assert.notEqual(a.profile.stickySessionId, b.profile.stickySessionId);
  assert.equal(timeline.indexOf(`block:agent-a:${a.proof.routeEpoch}`) < timeline.indexOf(`active:agent-a:${a.proof.routeEpoch}`), true);
  const managedA = timeline.slice(
    timeline.indexOf(`block:agent-a:${a.proof.routeEpoch}`),
    timeline.indexOf(`active:agent-a:${a.proof.routeEpoch}`) + 1,
  );
  assert.equal(managedA.some((entry) => entry.startsWith('direct:')), false,
    'managed transition must never open direct admission');

  const staleOverride = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-b', mode: 'managed', providerId: 'fixture', providerLocationId: 'de-be-berlin',
    expectedAssignmentVersion: globalReceipt.assignmentVersion,
  });
  assert.equal(staleOverride.ok, true);
  const freshOverrideProof = await broker.connectProfile('agent-b');
  assert.equal(freshOverrideProof.ok, true);
  assert.equal(freshOverrideProof.proof.directIp, '198.51.100.20',
    'a direct proof from an older route epoch must not be reused');
  const freshBlockIndex = timeline.lastIndexOf(`block:agent-b:${freshOverrideProof.proof.routeEpoch}`);
  const freshActiveIndex = timeline.lastIndexOf(`active:agent-b:${freshOverrideProof.proof.routeEpoch}`);
  assert.equal(freshBlockIndex >= 0 && freshBlockIndex < freshActiveIndex, true);
  assert.equal(timeline.slice(freshBlockIndex, freshActiveIndex + 1).some((entry) => entry.startsWith('direct:')), false,
    'fresh managed override proof must not open direct admission');

  const directOverride = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-b', mode: 'direct',
    expectedAssignmentVersion: staleOverride.assignmentVersion,
  });
  assert.equal(directOverride.ok, true);
  assert.equal((await broker.connectProfile('agent-b')).status, 'direct');
  const override = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-b', mode: 'managed', providerId: 'fixture', providerLocationId: 'de-be-berlin',
    expectedAssignmentVersion: directOverride.assignmentVersion,
  });
  assert.equal(override.ok, true);
  const bOverride = await broker.connectProfile('agent-b');
  assert.equal(bOverride.proof.city, 'Berlin');
  assert.equal(broker.resolveAssignment('agent-a').providerLocationId, 'us-ny-new-york');
  assert.equal(broker.resolveAssignment('agent-b').providerLocationId, 'de-be-berlin');

  const publicState = broker.getPublicState();
  const publicJson = JSON.stringify(publicState);
  assert.equal(publicJson.includes('secret-'), false);
  assert.equal(publicJson.includes('private-'), false);
  assert.equal(publicJson.includes('fixture.invalid'), false);
  assert.equal(publicJson.includes('proxyUrl'), false);
  assert.equal(publicState.profiles.filter((profile) => profile.status === 'active').length, 2);

  const priorEpochs = new Map(publicState.profiles.map((profile) => [profile.profileId, profile.routeEpoch]));
  await broker.revokeProvider('credential_rotated');
  const revoked = broker.getPublicState();
  for (const profile of revoked.profiles.filter((item) => ['agent-a', 'agent-b'].includes(item.profileId))) {
    assert.equal(profile.status, 'blocked');
    assert.ok(profile.routeEpoch > priorEpochs.get(profile.profileId));
    assert.equal(blocked.has(profile.profileId), true);
  }
  await broker.shutdown();
});

await check('M13 global assignment supersedes stale profile overrides for current and future browsers', async () => {
  const now = Date.now();
  const locations = [
    {
      providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States',
      city: 'New York', available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    },
    {
      providerId: 'fixture', providerLocationId: 'de-be-berlin', countryCode: 'DE', countryName: 'Germany',
      city: 'Berlin', available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    },
  ];
  const broker = managed.createManagedBrowserRouteBroker({
    provider: {
      providerId: 'fixture',
      async getLocations() { return { state: 'ready', locations }; },
      async acquireRoute() { throw new Error('not_used'); },
    },
    engine: {
      async blockProfile() {}, async applyProfile() {}, async activateProfile() {}, async setDirect() {},
    },
    async gatewayFactory() { throw new Error('not_used'); },
    async probeDirect() { throw new Error('not_used'); },
    async probeRouted() { throw new Error('not_used'); },
    now: () => now,
  });
  await broker.refreshCatalog();
  broker.registerProfile('agent-direct');
  broker.registerProfile('agent-berlin');

  const directOverride = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-direct', mode: 'direct', expectedAssignmentVersion: 0,
  });
  assert.equal(directOverride.ok, true);
  const berlinOverride = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-berlin', mode: 'managed', providerId: 'fixture', providerLocationId: 'de-be-berlin',
    expectedAssignmentVersion: directOverride.assignmentVersion,
  });
  assert.equal(berlinOverride.ok, true);

  const global = await broker.setAssignment({
    scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: 'us-ny-new-york',
    expectedAssignmentVersion: berlinOverride.assignmentVersion,
  });
  assert.equal(global.ok, true);
  assert.equal(broker.resolveAssignment('agent-direct').providerLocationId, 'us-ny-new-york');
  assert.equal(broker.resolveAssignment('agent-berlin').providerLocationId, 'us-ny-new-york');
  assert.equal(broker.getPublicState().profileOverrides.length, 0);

  broker.registerProfile('agent-future');
  assert.equal(broker.resolveAssignment('agent-future').providerLocationId, 'us-ny-new-york');

  const explicitProfile = await broker.setAssignment({
    scope: 'profile', profileId: 'agent-berlin', mode: 'managed', providerId: 'fixture', providerLocationId: 'de-be-berlin',
    expectedAssignmentVersion: global.assignmentVersion,
  });
  assert.equal(explicitProfile.ok, true);
  assert.equal(broker.resolveAssignment('agent-berlin').providerLocationId, 'de-be-berlin');
  assert.equal(broker.resolveAssignment('agent-direct').providerLocationId, 'us-ny-new-york');
  assert.equal(broker.resolveAssignment('agent-future').providerLocationId, 'us-ny-new-york');
  await broker.shutdown();
});

await check('M14 official Bright Data city rows preserve country code, country name, and city', async () => {
  const credential = {
    providerId: 'bright-data', customerId: 'customer-42', zone: 'residential-zone',
    password: 'fixture-secret', apiToken: 'fixture-token', networkType: 'residential',
  };
  const receipt = await brightData.loadBrightDataCatalogFromApi(credential, {
    async request(url) {
      if (url === 'https://api.brightdata.com/countrieslist') {
        return {
          ok: true,
          status: 200,
          async text() { return JSON.stringify({ zone_types: { residential: { country_codes: ['US'] } } }); },
        };
      }
      assert.ok(['https://api.brightdata.com/cities', 'https://api.brightdata.com/cities?country=US'].includes(url));
      return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify([{ c_id: 'US', country: 'United States', name: 'Cherokee' }]); },
      };
    },
  });
  assert.equal(receipt.locations.length, 1);
  assert.equal(receipt.locations[0].countryCode, 'US');
  assert.equal(receipt.locations[0].countryName, 'United States');
  assert.equal(receipt.locations[0].city, 'Cherokee');
});

await check('M15 HTTP and CONNECT streams beyond 64 MiB stay open with pipe backpressure', async () => {
  const payloadBytes = gateways.PROFILE_PROXY_MAX_BYTES_PER_CONNECTION + 1;
  const upstreamHttp = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/octet-stream', connection: 'close' });
    void writeStreamBytes(response, payloadBytes).catch(() => response.destroy());
  });
  const upstreamHttpAddress = await listen(upstreamHttp);
  const httpGateway = gateways.createProfileProxyGateway({
    profileId: 'large-http',
    upstream: { host: '127.0.0.1', port: upstreamHttpAddress.port, username: 'upstream-user', password: 'upstream-secret' },
    idleTimeoutMs: 60_000,
  });
  try {
    const endpoint = await httpGateway.start();
    const receipt = await streamHttpThroughProxy({
      proxyPort: endpoint.port,
      url: 'http://large-download.invalid/payload',
      authorization: endpoint.clientAuthorization,
    });
    assert.equal(receipt.status, 200);
    assert.equal(receipt.bytes, payloadBytes);
  } finally {
    await httpGateway.stop();
    await closeServer(upstreamHttp);
  }

  const upstreamConnect = createNetServer((socket) => {
    let header = Buffer.alloc(0);
    const onHandshake = (chunk) => {
      header = Buffer.concat([header, chunk]);
      const boundary = header.indexOf('\r\n\r\n');
      if (boundary < 0) return;
      socket.off('data', onHandshake);
      socket.write('HTTP/1.1 200 Connection Established\r\nConnection: keep-alive\r\n\r\n');
      void writeStreamBytes(socket, payloadBytes).catch(() => socket.destroy());
    };
    socket.on('data', onHandshake);
  });
  const upstreamConnectAddress = await listen(upstreamConnect);
  const connectGateway = gateways.createProfileProxyGateway({
    profileId: 'large-connect',
    upstream: { host: '127.0.0.1', port: upstreamConnectAddress.port, username: 'upstream-user', password: 'upstream-secret' },
    idleTimeoutMs: 60_000,
  });
  try {
    const endpoint = await connectGateway.start();
    const receipt = await streamConnectThroughProxy({
      proxyPort: endpoint.port,
      authorization: endpoint.clientAuthorization,
      target: 'large-download.invalid:443',
    });
    assert.equal(receipt.bytes, payloadBytes);
  } finally {
    await connectGateway.stop();
    await closeServer(upstreamConnect);
  }

  const source = normalized('electron/profileProxyGateway.ts');
  assert.match(source, /upstreamResponse\.pipe\(response\)/);
  assert.match(source, /upstreamSocket\.pipe\(client\)/);
  assert.match(source, /client\.pipe\(upstreamSocket\)/);
  assert.doesNotMatch(source, /profile_gateway_byte_limit/);
});

await check('M16 failed direct proof clears stale off-VPN IP', async () => {
  const now = Date.now();
  let probes = 0;
  const broker = managed.createManagedBrowserRouteBroker({
    provider: {
      providerId: 'fixture', async getLocations() { return { state: 'provider_unavailable', locations: [] }; },
      async acquireRoute() { throw new Error('not_used'); },
    },
    engine: {
      async blockProfile() {}, async applyProfile() {}, async activateProfile() {}, async setDirect() {},
    },
    async gatewayFactory() { throw new Error('not_used'); },
    async probeDirect() {
      probes += 1;
      if (probes > 1) throw new Error('direct_probe_failed');
      return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now };
    },
    async probeRouted() { throw new Error('not_used'); },
    now: () => now,
  });
  broker.registerProfile('agent-a');
  assert.equal((await broker.connectProfile('agent-a')).status, 'direct');
  assert.equal(broker.getPublicState().profiles[0].directIp, '198.51.100.10');
  const assignment = await broker.setAssignment({ scope: 'global', mode: 'direct', expectedAssignmentVersion: 0 });
  assert.equal(assignment.ok, true);
  const failed = await broker.connectProfile('agent-a');
  assert.equal(failed.ok, true);
  assert.equal(failed.status, 'direct');
  assert.equal(broker.getPublicState().profiles[0].directIp, undefined);
  await broker.shutdown();
});

await check('M17 documented country discovery fans out bounded required city queries with US priority', async () => {
  const credential = {
    providerId: 'bright-data', customerId: 'customer-42', zone: 'residential-zone',
    password: 'fixture-secret', apiToken: 'fixture-token', networkType: 'residential',
  };
  const requested = [];
  let active = 0;
  let peakActive = 0;
  const usCities = Array.from({ length: 200 }, (_, index) => ({
    c_id: 'US', country: 'United States', name: `US City ${String(index + 1).padStart(3, '0')}`,
  }));
  const receipt = await brightData.loadBrightDataCatalogFromApi(credential, {
    maxLocations: 200,
    maxConcurrency: 2,
    async request(url, init) {
      requested.push(url);
      assert.equal(init.headers.Authorization, `Bearer ${credential.apiToken}`);
      if (url === 'https://api.brightdata.com/countrieslist') {
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              zone_types: {
                residential: { country_codes: ['DE', 'US'] },
                mobile: { country_codes: ['US'] },
              },
            });
          },
        };
      }
      active += 1;
      peakActive = Math.max(peakActive, active);
      await new Promise((resolve) => setTimeout(resolve, url.endsWith('US') ? 5 : 1));
      active -= 1;
      if (url === 'https://api.brightdata.com/cities?country=US') {
        return { ok: true, status: 200, async text() { return JSON.stringify(usCities); } };
      }
      if (url === 'https://api.brightdata.com/cities?country=DE') {
        return {
          ok: true,
          status: 200,
          async text() { return JSON.stringify([{ c_id: 'DE', country: 'Germany', name: 'Berlin' }]); },
        };
      }
      throw new Error(`unexpected_catalog_url:${url}`);
    },
  });
  assert.deepEqual(requested, [
    'https://api.brightdata.com/countrieslist',
    'https://api.brightdata.com/cities?country=US',
  ]);
  assert.ok(peakActive <= 2);
  assert.equal(receipt.locations.length, 200);
  assert.equal(receipt.locations.every((location) => location.countryCode === 'US'), true,
    'US must be collected first when maxLocations truncates the catalog');
  assert.equal(JSON.stringify(receipt).includes(credential.apiToken), false);

  const multiRequested = [];
  const multiCountry = await brightData.loadBrightDataCatalogFromApi(credential, {
    maxLocations: 10,
    maxConcurrency: 2,
    async request(url) {
      multiRequested.push(url);
      if (url === 'https://api.brightdata.com/countrieslist') {
        return {
          ok: true,
          status: 200,
          async text() { return JSON.stringify({ zone_types: { residential: { country_codes: ['DE', 'US'] } } }); },
        };
      }
      if (url === 'https://api.brightdata.com/cities?country=US') {
        return { ok: true, status: 200, async text() { return JSON.stringify(usCities.slice(0, 1)); } };
      }
      if (url === 'https://api.brightdata.com/cities?country=DE') {
        return {
          ok: true,
          status: 200,
          async text() { return JSON.stringify([{ c_id: 'DE', country: 'Germany', name: 'Berlin' }]); },
        };
      }
      throw new Error(`unexpected_catalog_url:${url}`);
    },
  });
  assert.deepEqual(multiRequested, [
    'https://api.brightdata.com/countrieslist',
    'https://api.brightdata.com/cities?country=US',
    'https://api.brightdata.com/cities?country=DE',
  ]);
  assert.deepEqual(multiCountry.locations.map((location) => location.countryCode), ['US', 'DE']);

  let partialError = '';
  await assert.rejects(
    brightData.loadBrightDataCatalogFromApi(credential, {
      async request(url) {
        if (url === 'https://api.brightdata.com/countrieslist') {
          return {
            ok: true,
            status: 200,
            async text() { return JSON.stringify({ zone_types: { residential: { country_codes: ['US', 'DE'] } } }); },
          };
        }
        if (url === 'https://api.brightdata.com/cities?country=US') {
          return { ok: true, status: 200, async text() { return JSON.stringify(usCities.slice(0, 1)); } };
        }
        return { ok: false, status: 503, async text() { return 'unavailable'; } };
      },
    }),
    (error) => {
      partialError = error instanceof Error ? error.message : String(error);
      return /catalog_partial_failure/.test(partialError);
    },
  );
  assert.equal(partialError.includes(credential.apiToken), false);
});

await check('M6 managed route without a fresh direct epoch proof stays blocked without opening direct admission', async () => {
  const now = Date.now();
  const location = {
    providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York',
    available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
  };
  const timeline = [];
  let leases = 0;
  const broker = managed.createManagedBrowserRouteBroker({
    provider: {
      providerId: 'fixture',
      async getLocations() { return { state: 'ready', locations: [location] }; },
      async acquireRoute(input) {
        leases += 1;
        return { ...input, providerId: 'fixture', gateway: { host: 'fixture.invalid', port: 1, username: 'u', password: 'secret' }, revoke: async () => {} };
      },
    },
    engine: {
      async blockProfile(input) { timeline.push(`block:${input.routeEpoch}`); },
      async applyProfile(input) { timeline.push(`apply:${input.routeEpoch}`); },
      async activateProfile(input) { timeline.push(`active:${input.routeEpoch}`); },
      async setDirect(input) { timeline.push(`direct:${input.routeEpoch}`); },
    },
    gatewayFactory: async (lease) => ({ profileId: lease.profileId, proxyUrl: 'http://127.0.0.1:1', clientAuthorization: 'Basic private', async stop() {} }),
    async probeDirect() { return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now - 10 * 60_000 }; },
    async probeRouted() { return { publicIpv4: '203.0.113.11', countryCode: 'US', city: 'New York', observedAt: now }; },
    now: () => now,
  });
  await broker.refreshCatalog();
  broker.registerProfile('agent-a');
  await broker.setAssignment({ scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: location.providerLocationId, expectedAssignmentVersion: 0 });
  const receipt = await broker.connectProfile('agent-a');
  assert.equal(receipt.ok, false);
  assert.equal(receipt.status, 'blocked');
  assert.equal(receipt.reason, 'direct_proof_required');
  assert.equal(leases, 0, 'provider route must not be acquired without a current direct proof');
  assert.deepEqual(timeline, ['block:1'], 'managed transition must stay blocked and never enter direct, proxy, or active state');
  await broker.shutdown();
});

await check('M7 same-IP or wrong-city proof never opens profile admission', async () => {
  const now = Date.now();
  const location = {
    providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York',
    available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
  };
  for (const routed of [
    { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'New York', observedAt: now },
    { publicIpv4: '203.0.113.11', countryCode: 'US', city: 'Boston', observedAt: now },
  ]) {
    let activated = false;
    let remainedBlocked = false;
    const broker = managed.createManagedBrowserRouteBroker({
      provider: {
        providerId: 'fixture',
        async getLocations() { return { state: 'ready', locations: [location] }; },
        async acquireRoute(input) { return { ...input, providerId: 'fixture', gateway: { host: 'fixture.invalid', port: 1, username: 'u', password: 'secret' }, revoke: async () => {} }; },
      },
      engine: {
        async blockProfile() { remainedBlocked = true; },
        async applyProfile() {},
        async activateProfile() { activated = true; remainedBlocked = false; },
        async setDirect() {},
      },
      gatewayFactory: async (lease) => ({ profileId: lease.profileId, proxyUrl: 'http://127.0.0.1:1', clientAuthorization: 'Basic private', async stop() {} }),
      async probeDirect() { return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now }; },
      async probeRouted() { return routed; },
      now: () => now,
    });
    await broker.refreshCatalog();
    broker.registerProfile('agent-a');
    await broker.connectProfile('agent-a');
    await broker.setAssignment({ scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: location.providerLocationId, expectedAssignmentVersion: 0 });
    const receipt = await broker.connectProfile('agent-a');
    assert.equal(receipt.ok, false);
    assert.equal(receipt.status, 'blocked');
    assert.equal(activated, false);
    assert.equal(remainedBlocked, true);
    await broker.shutdown();
  }
});

await check('M8 popup, download, worker, and extension actions retain immutable profile identity', () => {
  const resolver = managed.createBrowserProfileResolver({ maxProfiles: 4 });
  const profile = resolver.bindTab('tab-a', 'agent-a');
  assert.equal(profile.partition, managed.browserPartitionForProfile('agent-a'));
  assert.equal(resolver.resolvePopup('tab-a', 'popup-a').profileId, 'agent-a');
  assert.equal(resolver.resolveDownload('tab-a').profileId, 'agent-a');
  assert.equal(resolver.resolveWorker('tab-a', 'worker-a').profileId, 'agent-a');
  assert.equal(resolver.resolveExtension('agent-a').profileId, 'agent-a');
  assert.throws(() => resolver.bindTab('popup-a', 'agent-b'), /profile_binding_immutable/);
  resolver.releaseTab('tab-a');
  assert.equal(resolver.resolveDownload('tab-a'), null);
});

await check('M9 runtime binds visible and agent browsers to real bounded profile sessions', async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-managed-runtime-'));
  try {
    const sessions = new Map();
    const admissions = [];
    const rtcPolicies = [];
    const sessionForPartition = (partition) => {
      if (!sessions.has(partition)) sessions.set(partition, {
        async setProxy() {},
        async closeAllConnections() {},
        async clearHostResolverCache() {},
        async resolveProxy() { return 'DIRECT'; },
        async fetch() {
          return {
            ok: true,
            status: 200,
            async text() { return JSON.stringify({ ip: '198.51.100.10', country_code: 'US', city: 'Chicago' }); },
          };
        },
      });
      return sessions.get(partition);
    };
    const runtime = runtimeModule.createManagedBrowserRouteRuntime({
      userDataPath: scratch,
      encryption: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(`cipher:${Buffer.from(plain).toString('base64url')}`),
        decryptString: (cipher) => Buffer.from(cipher.toString().slice(7), 'base64url').toString('utf8'),
      },
      sessionForPartition,
      async catalogRequest() { throw new Error('catalog_must_not_run_without_credentials'); },
      async applyWebRtcPolicy(partition, policy) { rtcPolicies.push(`${partition}:${policy}`); },
      async setRequestAdmissionBlocked(partition, blocked) { admissions.push(`${partition}:${blocked}`); },
    });
    const started = await runtime.start();
    assert.equal(started.providerState, 'provider_unavailable');
    const visible = await runtime.bindVisibleTab({ sessionId: 'main-session', tabId: 'tab-a' });
    const agentA = await runtime.bindHeadlessTab({ sessionId: 'main-session', tabId: 'headless-a', agentId: 'agent-a', agentLabel: 'Agent A' });
    const agentB = await runtime.bindHeadlessTab({ sessionId: 'main-session', tabId: 'headless-b', agentId: 'agent-b', agentLabel: 'Agent B' });
    assert.equal(visible.partition, 'persist:cab-browser');
    assert.notEqual(agentA.partition, visible.partition);
    assert.notEqual(agentB.partition, agentA.partition);
    assert.equal(runtime.getState().profiles.filter((profile) => profile.status === 'direct').length, 3);
    assert.equal(new Set(admissions.map((value) => value.slice(0, value.lastIndexOf(':')))).size, 3);
    assert.equal(rtcPolicies.some((value) => value === `${agentA.partition}:disable_non_proxied_udp`), true);
    assert.equal(rtcPolicies.some((value) => value === `${agentB.partition}:disable_non_proxied_udp`), true);
    assert.equal(runtime.getProfileAuthorization(agentA.partition), null);
    assert.doesNotMatch(JSON.stringify(runtime.getState()), /password|apiToken|clientAuthorization|proxyUrl/i);
    runtime.releaseVisibleTab({ sessionId: 'main-session', tabId: 'tab-a' });
    await runtime.shutdown();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const runtimeSource = normalized('electron/managedBrowserRouteRuntime.ts');
  assert.match(runtimeSource, /createBrowserNetworkController/);
  assert.match(runtimeSource, /bindHeadlessTab/);
  assert.match(runtimeSource, /getProfileAuthorization/);
});

await check('M9b visible browser binding never waits behind slow provider discovery', async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-managed-bind-startup-'));
  let releaseCatalog;
  let catalogCalls = 0;
  const catalogGate = new Promise((resolve) => { releaseCatalog = resolve; });
  let runtime;
  let starting;
  try {
    runtime = runtimeModule.createManagedBrowserRouteRuntime({
      userDataPath: scratch,
      encryption: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(plain),
        decryptString: (cipher) => cipher.toString('utf8'),
      },
      provider: {
        providerId: 'slow-fixture',
        async getLocations() {
          catalogCalls += 1;
          await catalogGate;
          return { state: 'provider_unavailable', locations: [], reason: 'fixture_complete' };
        },
        async acquireRoute() { throw new Error('fixture_route_unavailable'); },
      },
      sessionForPartition: () => ({
        async setProxy() {},
        async closeAllConnections() {},
        async clearHostResolverCache() {},
        async resolveProxy() { return 'DIRECT'; },
        async fetch() {
          return { ok: true, status: 200, async text() { return JSON.stringify({ ip: '198.51.100.10', country_code: 'US', city: 'Chicago' }); } };
        },
      }),
      async applyWebRtcPolicy() {},
      async setRequestAdmissionBlocked() {},
    });
    starting = runtime.start();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(catalogCalls, 0, 'direct startup must not launch provider discovery while VPN is Off');
    const binding = await Promise.race([
      runtime.bindVisibleTab({ sessionId: 'startup-session', tabId: 'startup-tab' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('visible binding waited behind provider discovery')), 250)),
    ]);
    assert.equal(binding.partition, 'persist:cab-browser');
    await starting;
    const refreshing = runtime.refresh();
    const refreshDeadline = Date.now() + 250;
    while (catalogCalls === 0 && Date.now() < refreshDeadline) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(catalogCalls, 1, 'explicit refresh must launch provider discovery exactly once');
    releaseCatalog();
    await refreshing;
  } finally {
    releaseCatalog?.();
    await Promise.allSettled([starting, runtime?.shutdown()].filter(Boolean));
    rmSync(scratch, { recursive: true, force: true });
  }
});

await check('M9c future headless profile under active global VPN proves direct while blocked then routes managed', async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-managed-headless-fresh-proof-'));
  try {
    const now = 1_786_552_000_000;
    const proofUrl = 'https://proof.apex.invalid/mygeo.json';
    const location = {
      providerId: 'fixture', providerLocationId: 'us-il-chicago', countryCode: 'US', countryName: 'United States',
      city: 'Chicago', available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    };
    const admissions = new Map();
    const directProofs = [];
    const events = [];
    const sessions = new Map();
    const sessionForPartition = (partition) => {
      if (!sessions.has(partition)) {
        const state = { mode: 'direct', proxyRules: '' };
        sessions.set(partition, {
          async setProxy(config) {
            state.mode = config.mode;
            state.proxyRules = config.proxyRules || '';
            events.push(`proxy:${partition}:${config.mode}:${state.proxyRules}`);
          },
          async closeAllConnections() {},
          async clearHostResolverCache() {},
          async resolveProxy() {
            if (state.mode === 'direct') return 'DIRECT';
            const rule = state.proxyRules.includes(';') ? '127.0.0.1:9' : new URL(state.proxyRules).host;
            return `PROXY ${rule}`;
          },
          async fetch(url) {
            const admission = admissions.get(partition) || { blocked: false, allowedUrl: null };
            const direct = state.mode === 'direct';
            if (direct && admission.blocked && admission.allowedUrl !== url) throw new Error(`admission_blocked_fetch:${partition}:${url}`);
            if (direct) directProofs.push({ partition, blocked: admission.blocked, allowedUrl: admission.allowedUrl, url });
            const body = direct
              ? { ip: '198.51.100.10', country_code: 'US', city: 'Chicago' }
              : { ip: '203.0.113.45', country_code: 'US', city: 'Chicago' };
            return { ok: true, status: 200, async text() { return JSON.stringify(body); } };
          },
        });
      }
      return sessions.get(partition);
    };
    const runtime = runtimeModule.createManagedBrowserRouteRuntime({
      userDataPath: scratch,
      encryption: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(plain),
        decryptString: (cipher) => cipher.toString('utf8'),
      },
      provider: {
        providerId: 'fixture',
        async getLocations() { return { state: 'ready', locations: [location], catalogUpdatedAt: now }; },
        async acquireRoute(input) {
          events.push(`acquire:${input.profileId}`);
          return {
            ...input,
            providerId: 'fixture',
            expiresAt: now + 60_000,
            gateway: { host: 'fixture.invalid', port: 8443, username: `u-${input.profileId}`, password: 'secret' },
            async revoke() {},
          };
        },
      },
      sessionForPartition,
      async applyWebRtcPolicy() {},
      async setRequestAdmissionBlocked(partition, blocked, allowedUrl) {
        admissions.set(partition, { blocked, allowedUrl: blocked && typeof allowedUrl === 'string' ? allowedUrl : null });
        events.push(`admission:${partition}:${blocked}:${allowedUrl || ''}`);
      },
      proofUrl,
      now: () => now,
    });
    try {
      await runtime.start();
      const refreshed = await runtime.refresh();
      const assigned = await runtime.assign({
        scope: 'global', providerId: 'fixture', providerLocationId: location.providerLocationId,
        expectedAssignmentVersion: refreshed.assignmentVersion,
      });
      assert.equal(assigned.profiles.find((profile) => profile.profileId === managed.DEFAULT_MANAGED_BROWSER_PROFILE_ID)?.status, 'active');
      const binding = await runtime.bindHeadlessTab({
        sessionId: 'session-a', tabId: 'headless-a', agentId: 'future-agent', agentLabel: 'Future Agent',
      });
      const headless = runtime.getState().profiles.find((profile) => profile.profileId === binding.profileId);
      assert.equal(headless?.status, 'active');
      assert.equal(headless?.directIp, '198.51.100.10');
      assert.equal(headless?.routedIp, '203.0.113.45');
      assert.equal(events.some((event) => event === `acquire:${binding.profileId}`), true);
      assert.equal(directProofs.some((proof) => proof.partition === binding.partition
        && proof.blocked === true && proof.allowedUrl === proofUrl && proof.url === proofUrl), true);
      const firstOpenAdmission = events.findIndex((event) => event === `admission:${binding.partition}:false:`);
      const acquireIndex = events.findIndex((event) => event === `acquire:${binding.profileId}`);
      assert.equal(acquireIndex >= 0 && firstOpenAdmission > acquireIndex, true,
        'future profile must not open direct admission before managed route acquisition');
    } finally {
      await runtime.shutdown();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

await check('M10 main, preload, types, and App expose only the managed route contract', () => {
  const main = normalized('electron/main.ts');
  const preload = normalized('electron/preload.ts');
  const types = normalized('src/types.ts');
  const app = normalized('src/App.tsx');
  assert.match(main, /createManagedBrowserRouteRuntime/);
  assert.match(main, /managedBrowserRouteRuntime/);
  for (const channel of ['snapshot', 'catalog', 'assign', 'disable', 'refresh', 'profiles']) {
    assert.match(main, new RegExp(`browser:route:${channel}`));
  }
  for (const channel of ['credential-status', 'configure', 'clear']) {
    assert.doesNotMatch(main, new RegExp(`browser:route:${channel}`));
  }
  assert.match(main, /bindHeadlessTab/);
  assert.match(preload, /bindVisibleTab/);
  assert.match(types, /bindVisibleTab/);
  assert.doesNotMatch(preload, /configureProvider|clearProvider|credentialStatus/);
  assert.doesNotMatch(types, /configureProvider|clearProvider|credentialStatus/);
  assert.match(app, /<BrowserRouteModal[\s\S]{0,300}client=/);
  assert.doesNotMatch(preload, /browser:route:apply/);
  assert.doesNotMatch(types, /proxyUrl|\bBrowserRouteConfig\b/);
});

await check('M11 renderer removes infrastructure fields and shows honest location, scope, status, and IP states', () => {
  const modal = normalized('src/components/BrowserRouteModal.tsx');
  assert.doesNotMatch(modal, /proxyUrl|Proxy URL|Enter.*proxy|fixed proxy|Bright Data|customerId|zone password|apiToken|networkType|configureProvider|clearProvider|Disconnect provider|Connect provider/i);
  assert.match(modal, /country/i);
  assert.match(modal, /city/i);
  assert.match(modal, /global|all agent/i);
  assert.match(modal, /profile|agent browser/i);
  assert.match(modal, /direct IP/i);
  assert.match(modal, /routed IP/i);
  assert.match(modal, /service unavailable|location service|free Tor route is unavailable/i);
  assert.match(modal, /Connecting|Verifying/);
  assert.match(modal, /Blocked/);
  assert.match(modal, /Active/);
  assert.match(modal, /client\.getState\(\)/);
  assert.doesNotMatch(modal, /#[0-9a-f]{3,8}|(?:bg|text|border)-(?:zinc|gray|blue|purple|red)-/i);
  const browserPane = normalized('src/components/BrowserPane.tsx');
  assert.match(browserPane, /bindVisibleTab/);
  assert.match(browserPane, /routeBindings\[uid\]\?\.partition/);
  assert.doesNotMatch(browserPane, /partition=["']persist:cab-browser["']/);
  const sessionsBar = normalized('src/components/SessionsBar.tsx');
  assert.match(sessionsBar, /Browser VPN/);
  assert.doesNotMatch(sessionsBar, /Browser route/);
  const registry = normalized('scripts/_run-all-guards.mjs') + normalized('package.json');
  assert.match(registry, /check-managed-browser-vpn\.mjs/);
});

await check('M18 desktop consumes only short-lived Apex route grants and exposes no reusable vendor secret', async () => {
  const service = await load('electron/apexManagedRouteService.ts');
  assert.equal(typeof service.createApexManagedRouteServiceClient, 'function');
  assert.ok(service.MAX_APEX_ROUTE_GRANT_TTL_MS > 0 && service.MAX_APEX_ROUTE_GRANT_TTL_MS <= 15 * 60_000);
  const now = Date.now();
  const calls = [];
  const client = service.createApexManagedRouteServiceClient({
    baseUrl: 'https://routes.apex.invalid',
    now: () => now,
    loadEntitlement: async () => 'opaque-device-entitlement',
    request: async (url, init) => {
      calls.push({ url, ...init });
      if (url.endsWith('/v1/locations')) return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify({
          schemaVersion: 'apex_route_catalog_v1',
          catalogUpdatedAt: now,
          entitlementReceipt: 'entitlement-receipt-1',
          locations: [
            { id: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York', available: true },
            { id: 'de-be-berlin', countryCode: 'DE', countryName: 'Germany', city: 'Berlin', available: true },
          ],
        }); },
      };
      if (url.endsWith('/v1/route-grants')) return {
        ok: true,
        status: 200,
        async text() { return JSON.stringify({
          schemaVersion: 'apex_route_grant_v1',
          grantId: 'grant-1',
          profileId: 'agent-a',
          providerLocationId: 'us-ny-new-york',
          expiresAt: now + 60_000,
          gateway: { host: 'gateway.apex.invalid', port: 8443, username: 'short-user', password: 'short-pass' },
        }); },
      };
      return { ok: true, status: 204, async text() { return ''; } };
    },
  });
  const catalog = await client.getLocations(true);
  assert.equal(catalog.state, 'ready');
  assert.deepEqual(catalog.locations.map((row) => `${row.countryCode}:${row.city}`), ['US:New York', 'DE:Berlin']);
  const lease = await client.acquireRoute({ profileId: 'agent-a', providerLocationId: 'us-ny-new-york', stickySessionId: 'sticky-a' });
  assert.equal(lease.providerId, 'apex-managed');
  assert.equal(calls[1].headers.Authorization, 'ApexEntitlement opaque-device-entitlement');
  assert.equal(calls[1].body.includes('opaque-device-entitlement'), false);
  await lease.revoke();
  assert.equal(calls.some((call) => call.url.endsWith('/v1/route-grants/grant-1/revoke')), true);
  const unavailable = service.createApexManagedRouteServiceClient({
    baseUrl: 'https://routes.apex.invalid',
    loadEntitlement: async () => null,
    request: async () => { throw new Error('must_not_request_without_entitlement'); },
  });
  assert.equal((await unavailable.getLocations()).state, 'provider_unavailable');
  const source = normalized('electron/apexManagedRouteService.ts');
  assert.match(source, /profileId/);
  assert.match(source, /providerLocationId/);
  assert.match(source, /expiresAt/);
  assert.match(source, /entitlement/);
  assert.doesNotMatch(source, /customerId|zonePassword|apiToken|vendorSecret|brightData/i);
  for (const publicSource of [
    normalized('electron/preload.ts'),
    normalized('src/types.ts'),
    normalized('src/components/BrowserRouteModal.tsx'),
  ]) assert.doesNotMatch(publicSource, /customerId|zonePassword|apiToken|configureProvider|clearProvider|credentialStatus/i);
});

await check('M19 Apex route responses stay under an active byte and time bound through body consumption', async () => {
  const service = await load('electron/apexManagedRouteService.ts');
  const now = Date.now();
  const catalogJson = JSON.stringify({
    schemaVersion: 'apex_route_catalog_v1',
    catalogUpdatedAt: now,
    entitlementReceipt: 'bounded-receipt',
    locations: [{ id: 'us-il-chicago', countryCode: 'US', countryName: 'United States', city: 'Chicago', available: true }],
  });
  let textCalls = 0;
  let readCalls = 0;
  const bytes = Buffer.from(catalogJson);
  const streamed = service.createApexManagedRouteServiceClient({
    baseUrl: 'https://routes.apex.invalid',
    now: () => now,
    loadEntitlement: async () => 'opaque',
    request: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader() {
          let sent = false;
          return {
            async read() {
              readCalls += 1;
              if (sent) return { done: true };
              sent = true;
              return { done: false, value: bytes };
            },
            async cancel() {},
            releaseLock() {},
          };
        },
      },
      async text() {
        textCalls += 1;
        throw new Error('unbounded_text_fallback_called');
      },
    }),
  });
  assert.equal((await streamed.getLocations(true)).state, 'ready');
  assert.ok(readCalls >= 2, 'stream reader must consume through EOF');
  assert.equal(textCalls, 0, 'production response body must not use unbounded text buffering');

  let cancelled = false;
  const oversized = service.createApexManagedRouteServiceClient({
    baseUrl: 'https://routes.apex.invalid',
    loadEntitlement: async () => 'opaque',
    request: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader() {
          let sent = false;
          return {
            async read() {
              if (sent) return { done: true };
              sent = true;
              return { done: false, value: Buffer.alloc(service.MAX_APEX_ROUTE_SERVICE_RESPONSE_BYTES + 1) };
            },
            async cancel() { cancelled = true; },
            releaseLock() {},
          };
        },
      },
      async text() { return catalogJson; },
    }),
  });
  assert.equal((await oversized.getLocations(true)).state, 'error');
  assert.equal(cancelled, true, 'oversized body is cancelled at the byte boundary');

  const hanging = service.createApexManagedRouteServiceClient({
    baseUrl: 'https://routes.apex.invalid',
    timeoutMs: 1_000,
    loadEntitlement: async () => 'opaque',
    request: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            async read() { return new Promise(() => {}); },
            async cancel() {},
            releaseLock() {},
          };
        },
      },
      async text() { return new Promise(() => {}); },
    }),
  });
  const timeoutState = await Promise.race([
    hanging.getLocations(true).then((value) => value.state),
    new Promise((resolve) => setTimeout(() => resolve('test_timeout'), 1_300)),
  ]);
  assert.equal(timeoutState, 'error', 'body read remains owned by the request timeout');
});

await check('M20 route-service outage never delays or terminates the app shell', () => {
  const main = normalized('electron/main.ts');
  const readyStart = main.indexOf('app.whenReady().then(async () => {');
  const routeStart = main.indexOf('// Begin restoring managed global and per-profile routes', readyStart);
  const routeEnd = main.indexOf('// Strip Electron/app tells', routeStart);
  assert.ok(readyStart >= 0 && routeStart > readyStart && routeEnd > routeStart);
  const bootRoute = main.slice(routeStart, routeEnd);
  assert.doesNotMatch(bootRoute, /await setupManagedBrowserRoutes\(\)/,
    'window creation must not await route-service network work');
  assert.doesNotMatch(bootRoute, /app\.quit\(\)/,
    'route initialization failure must isolate the browser instead of quitting Apex');
  assert.match(bootRoute, /setupManagedBrowserRoutes\(\).*\.catch/s,
    'background route initialization must surface failures');
});

await check('M21 saved managed assignments stay blocked while their catalog service is unavailable', async () => {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-managed-restore-'));
  try {
    writeFileSync(path.join(scratch, 'managed-browser-routes.json'), JSON.stringify({
      schemaVersion: 'managed_browser_route_runtime_v1',
      profiles: [],
      globalAssignment: {
        scope: 'global',
        mode: 'managed',
        providerId: 'apex-managed',
        providerLocationId: 'us-il-chicago',
      },
      profileOverrides: [],
    }));
    const proxyModes = [];
    const runtime = runtimeModule.createManagedBrowserRouteRuntime({
      userDataPath: scratch,
      encryption: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(plain),
        decryptString: (cipher) => cipher.toString('utf8'),
      },
      routeService: {
        baseUrl: 'https://routes.apex.invalid',
        appIdentity: { channel: 'dev' },
        request: async () => ({ ok: false, status: 503, async text() { return ''; } }),
      },
      sessionForPartition: () => ({
        async setProxy(config) { proxyModes.push(config.mode); },
        async closeAllConnections() {},
        async clearHostResolverCache() {},
        async resolveProxy() { return 'DIRECT'; },
        async fetch() {
          return { ok: true, status: 200, async text() { return JSON.stringify({ ip: '198.51.100.10', country_code: 'US', city: 'Chicago' }); } };
        },
      }),
      async applyWebRtcPolicy() {},
      async setRequestAdmissionBlocked() {},
    });
    const started = await runtime.start();
    assert.notEqual(started.profiles[0]?.status, 'direct', 'saved managed route must not reopen direct');
    assert.equal(proxyModes.includes('direct'), false, 'saved managed route never applies direct proxy mode during unavailable restore');
    await runtime.shutdown();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

await check('M22 expiring route grants renew before Active credentials die', async () => {
  const now = Date.now;
  const location = {
    providerId: 'fixture', providerLocationId: 'us-il-chicago', countryCode: 'US', countryName: 'United States', city: 'Chicago',
    available: true, catalogUpdatedAt: now(), entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
  };
  let acquisitions = 0;
  let renewalChanges = 0;
  const broker = managed.createManagedBrowserRouteBroker({
    provider: {
      providerId: 'fixture',
      async getLocations() { return { state: 'ready', locations: [location] }; },
      async acquireRoute(input) {
        acquisitions += 1;
        return {
          ...input,
          providerId: 'fixture',
          expiresAt: now() + 1_200,
          gateway: { host: 'fixture.invalid', port: 443, username: `u${acquisitions}`, password: 'secret' },
          async revoke() {},
        };
      },
    },
    engine: {
      async blockProfile() {},
      async applyProfile() {},
      async activateProfile() {},
      async setDirect() {},
    },
    gatewayFactory: async (lease) => ({ profileId: lease.profileId, proxyUrl: 'http://127.0.0.1:1', clientAuthorization: 'Basic private', async stop() {} }),
    async probeDirect() { return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now() }; },
    async probeRouted() { return { publicIpv4: `203.0.113.${10 + acquisitions}`, countryCode: 'US', city: 'Chicago', observedAt: now() }; },
    routeRenewalLeadMs: 200,
    onProfileChanged() { renewalChanges += 1; },
  });
  try {
    await broker.refreshCatalog();
    broker.registerProfile('agent-renew');
    await broker.connectProfile('agent-renew');
    await broker.setAssignment({
      scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: location.providerLocationId, expectedAssignmentVersion: 0,
    });
    assert.equal((await broker.connectProfile('agent-renew')).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    assert.ok(acquisitions >= 2, 'route grant must renew before expiry without waiting for another browser action');
    assert.ok(renewalChanges >= 1, 'renewal publishes its resulting profile state');
    assert.equal(broker.getPublicState().profiles[0]?.status, 'active');
  } finally {
    await broker.shutdown();
  }
});

await check('M12 managed route mutations are rejected by executable behavior', async () => {
  const moduleRel = 'electron/managedBrowserRoutes.ts';
  const invalidProofAccepted = async (module, routed) => {
    const now = Date.now();
    const location = {
      providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York',
      available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    };
    const broker = module.createManagedBrowserRouteBroker({
      provider: {
        providerId: 'fixture',
        async getLocations() { return { state: 'ready', locations: [location] }; },
        async acquireRoute(input) { return { ...input, providerId: 'fixture', gateway: { host: 'fixture.invalid', port: 1, username: 'u', password: 'secret' }, revoke: async () => {} }; },
      },
      engine: {
        async blockProfile() {}, async applyProfile() {}, async activateProfile() {}, async setDirect() {},
      },
      gatewayFactory: async (lease) => ({ profileId: lease.profileId, proxyUrl: 'http://127.0.0.1:1', clientAuthorization: 'Basic private', async stop() {} }),
      async probeDirect() { return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now }; },
      async probeRouted() { return routed; },
      now: () => now,
    });
    await broker.refreshCatalog();
    broker.registerProfile('agent-a');
    await broker.connectProfile('agent-a');
    await broker.setAssignment({ scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: location.providerLocationId, expectedAssignmentVersion: 0 });
    const receipt = await broker.connectProfile('agent-a');
    await broker.shutdown();
    assert.equal(receipt.ok, true);
  };
  const managedTimelineHasDirect = async (module) => {
    const now = Date.now();
    const timeline = [];
    const location = {
      providerId: 'fixture', providerLocationId: 'us-ny-new-york', countryCode: 'US', countryName: 'United States', city: 'New York',
      available: true, catalogUpdatedAt: now, entitlementReceipt: 'fixture-entitlement', capabilities: ['city'],
    };
    const broker = module.createManagedBrowserRouteBroker({
      provider: {
        providerId: 'fixture',
        async getLocations() { return { state: 'ready', locations: [location] }; },
        async acquireRoute(input) { return { ...input, providerId: 'fixture', gateway: { host: 'fixture.invalid', port: 1, username: 'u', password: 'secret' }, revoke: async () => {} }; },
      },
      engine: {
        async blockProfile(input) { timeline.push(`block:${input.routeEpoch}`); },
        async applyProfile(input) { timeline.push(`apply:${input.routeEpoch}`); },
        async activateProfile(input) { timeline.push(`active:${input.routeEpoch}`); },
        async setDirect(input) { timeline.push(`direct:${input.routeEpoch}`); },
      },
      gatewayFactory: async (lease) => ({ profileId: lease.profileId, proxyUrl: 'http://127.0.0.1:1', clientAuthorization: 'Basic private', async stop() {} }),
      async probeDirect() { return { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'Chicago', observedAt: now }; },
      async probeRouted() { return { publicIpv4: '203.0.113.11', countryCode: 'US', city: 'New York', observedAt: now }; },
      now: () => now,
    });
    await broker.refreshCatalog();
    broker.registerProfile('agent-a');
    await broker.connectProfile('agent-a');
    timeline.length = 0;
    await broker.setAssignment({ scope: 'global', mode: 'managed', providerId: 'fixture', providerLocationId: location.providerLocationId, expectedAssignmentVersion: 0 });
    const receipt = await broker.connectProfile('agent-a');
    await broker.shutdown();
    assert.equal(receipt.ok, true);
    assert.equal(timeline.some((entry) => entry.startsWith('direct:')), true,
      'mutant must expose direct admission inside managed transition');
  };
  const mutants = [
    ['profile cap removed', (source) => source.replace('MAX_MANAGED_BROWSER_PROFILES = 11', 'MAX_MANAGED_BROWSER_PROFILES = 400'), async (module) => assert.equal(module.MAX_MANAGED_BROWSER_PROFILES, 400)],
    ['profile partitions shared', (source) => source.replace("return `persist:apex-browser-${digest}`", "return 'persist:cab-browser'"), async (module) => assert.equal(module.browserPartitionForProfile('a'), module.browserPartitionForProfile('b'))],
    ['same IP accepted', (source) => source.replace("throw new Error('route_ip_unchanged')", 'void 0'), async (module) => invalidProofAccepted(module, { publicIpv4: '198.51.100.10', countryCode: 'US', city: 'New York', observedAt: Date.now() })],
    ['city mismatch accepted', (source) => source.replace("throw new Error('route_location_mismatch')", 'void 0'), async (module) => invalidProofAccepted(module, { publicIpv4: '203.0.113.11', countryCode: 'US', city: 'Boston', observedAt: Date.now() })],
    ['managed transition opens direct admission', (source) => source.replace(
      'let directIp = renewalDirectIp || profile.directIp;',
      'await options.engine.setDirect({ profileId: id, partition: profile.identity.partition, routeEpoch });\n      let directIp = renewalDirectIp || profile.directIp;',
    ), managedTimelineHasDirect],
  ];
  for (const [name, mutate, prove] of mutants) {
    const source = normalized(moduleRel);
    const changed = mutate(source);
    assert.notEqual(changed, source, `mutation setup failed: ${name}`);
    const loaded = await bundleImport(moduleRel, { mutations: { [moduleRel]: mutate } });
    try {
      await prove(loaded.module);
    } finally {
      await loaded.dispose();
    }
  }
});

for (const dispose of disposers.reverse()) await dispose();

const failed = results.filter((result) => !result.ok);
const digest = Buffer.from(results.map((result) => `${result.ok ? 1 : 0}:${result.name}`).join('|')).toString('base64url').slice(0, 16);
if (failed.length) {
  console.error(`check-managed-browser-vpn: FAIL (${failed.length} of ${results.length}; digest ${digest})`);
  process.exit(1);
}
console.log(`check-managed-browser-vpn: PASS (${results.length} behavioral cases; provider, vault, gateway, broker, resolver, UI, 5 mutants)`);
