#!/usr/bin/env node

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const results = [];
const disposers = [];
const MiB = 1024 * 1024;
const NOW = 1_786_540_000_000;
const SIGNER = 'EF6E286DDA85EA2A4BA7DE684E2C6E8793298290';
const SHA256 = '6ac067402c7b4a3dc37887ed3754b3914b67fdc220c966190683e9ccf91abf0f';
const FP = '0123456789ABCDEF0123456789ABCDEF01234567';

function source(rel) {
  return readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
}

async function load(rel) {
  const loaded = await bundleImport(rel);
  disposers.push(loaded.dispose);
  return loaded.module;
}

async function check(name, run) {
  try {
    await run();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, message });
    failures.push(`${name}: ${message}`);
    console.error(`FAIL ${name}: ${message}`);
  }
}

function rejected(result, reason) {
  assert.equal(result?.ok, false, `expected rejection, got ${JSON.stringify(result)}`);
  assert.match(String(result?.reason || result?.status || ''), reason);
}

async function withinDeadline(promise, timeoutMs, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} exceeded ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function validProof(overrides = {}) {
  return {
    target: {
      kind: 'city',
      countryCode: 'US',
      city: 'Chicago',
      relayFingerprint: FP,
    },
    direct: { publicIp: '198.51.100.10', observedAt: NOW - 1_000 },
    torCheck: { isTor: true, publicIp: '203.0.113.20', observedAt: NOW - 500 },
    control: {
      bootstrapProgress: 100,
      exitIp: '203.0.113.20',
      countryCode: 'US',
      relayFingerprint: FP,
      observedAt: NOW - 400,
    },
    cityWitness: {
      success: true,
      publicIp: '203.0.113.20',
      countryCode: 'US',
      city: 'Chicago',
      observedAt: NOW - 300,
    },
    now: NOW,
    ...overrides,
  };
}

function candidateEvidence(candidate, observedAt = NOW) {
  return validProof({
    target: {
      kind: 'city',
      countryCode: candidate.countryCode,
      city: candidate.city,
      relayFingerprint: candidate.fingerprint,
    },
    direct: { publicIp: '198.51.100.200', observedAt },
    torCheck: { isTor: true, publicIp: candidate.address, observedAt },
    control: {
      bootstrapProgress: 100,
      exitIp: candidate.address,
      countryCode: candidate.countryCode,
      relayFingerprint: candidate.fingerprint,
      observedAt,
    },
    cityWitness: {
      success: true,
      publicIp: candidate.address,
      countryCode: candidate.countryCode,
      city: candidate.city,
      observedAt,
    },
    now: NOW,
  });
}

let route;
let bundle;
let managed;

await check('T1 official Tor Expert Bundle identity and packaged-file contract are pinned', async () => {
  assert.equal(existsSync(path.join(root, 'electron', 'torExpertBundle.ts')), true,
    'electron/torExpertBundle.ts is missing');
  assert.equal(existsSync(path.join(root, 'electron', 'freeTorBrowserRoute.ts')), true,
    'electron/freeTorBrowserRoute.ts is missing');
  [bundle, route] = await Promise.all([
    load('electron/torExpertBundle.ts'),
    load('electron/freeTorBrowserRoute.ts'),
  ]);
  const manifest = bundle.TOR_EXPERT_BUNDLE;
  assert.equal(manifest.bundleVersion, '15.0.19');
  assert.equal(manifest.torVersion, '0.4.9.11');
  assert.equal(manifest.archiveFile, 'tor-expert-bundle-windows-x86_64-15.0.19.tar.gz');
  assert.equal(manifest.sha256, SHA256);
  assert.equal(manifest.signingKeyFingerprint, SIGNER);
  assert.equal(new URL(manifest.archiveUrl).hostname, 'archive.torproject.org');
  assert.equal(new URL(manifest.signatureUrl).hostname, 'archive.torproject.org');
  assert.equal(new URL(manifest.signedChecksumsUrl).hostname, 'archive.torproject.org');
  assert.match(manifest.signatureUrl, /15\.0\.19\.tar\.gz\.asc$/);
  assert.match(manifest.signedChecksumsUrl, /sha256sums-signed-build\.txt$/);
  assert.equal(bundle.verifyTorExpertBundleDigest(SHA256), true);
  assert.equal(bundle.verifyTorExpertBundleDigest(`0${SHA256.slice(1)}`), false);
  assert.equal(bundle.verifyTorExpertBundleDigest(''), false);
  const required = manifest.requiredFiles.map((entry) => String(entry).replaceAll('\\', '/').toLowerCase());
  assert.ok(required.some((entry) => entry.endsWith('/tor.exe') || entry === 'tor.exe'));
  assert.ok(required.some((entry) => entry.endsWith('/geoip') || entry === 'geoip'));
  assert.ok(required.some((entry) => entry.endsWith('/geoip6') || entry === 'geoip6'));
  assert.equal(required.some((entry) => entry.startsWith('/') || entry.includes('../')), false);
  assert.equal(typeof bundle.verifyTorExpertBundleArtifact, 'function');
  const calls = [];
  const verify = await bundle.verifyTorExpertBundleArtifact({
    artifactPath: 'C:\\fixture\\tor-expert-bundle.tar.gz',
    signaturePath: 'C:\\fixture\\tor-expert-bundle.tar.gz.asc',
    keyringPath: 'C:\\fixture\\tor-browser-developers.gpg',
    async sha256(file) { calls.push(['sha256', file]); return SHA256; },
    async verifyOpenPgp(input) {
      calls.push(['openpgp', input]);
      return { valid: true, primaryKeyFingerprint: SIGNER };
    },
  });
  assert.equal(verify.ok, true);
  assert.deepEqual(calls[0], ['sha256', 'C:\\fixture\\tor-expert-bundle.tar.gz']);
  assert.equal(calls[1][0], 'openpgp');
  assert.equal(calls[1][1].artifactPath, 'C:\\fixture\\tor-expert-bundle.tar.gz');
  assert.equal(calls[1][1].signaturePath, 'C:\\fixture\\tor-expert-bundle.tar.gz.asc');
  assert.equal(calls[1][1].keyringPath, 'C:\\fixture\\tor-browser-developers.gpg');
  const base = {
    artifactPath: 'C:\\fixture\\tor-expert-bundle.tar.gz',
    signaturePath: 'C:\\fixture\\tor-expert-bundle.tar.gz.asc',
    keyringPath: 'C:\\fixture\\tor-browser-developers.gpg',
  };
  await assert.rejects(bundle.verifyTorExpertBundleArtifact({
    ...base,
    async sha256() { return `0${SHA256.slice(1)}`; },
    async verifyOpenPgp() { return { valid: true, primaryKeyFingerprint: SIGNER }; },
  }), /digest|sha/i);
  await assert.rejects(bundle.verifyTorExpertBundleArtifact({
    ...base,
    async sha256() { return SHA256; },
    async verifyOpenPgp() { return { valid: false, primaryKeyFingerprint: SIGNER }; },
  }), /signature|openpgp/i);
  await assert.rejects(bundle.verifyTorExpertBundleArtifact({
    ...base,
    async sha256() { return SHA256; },
    async verifyOpenPgp() { return { valid: true, primaryKeyFingerprint: `0${SIGNER.slice(1)}` }; },
  }), /signer|fingerprint|key/i);
});

await check('T2 profile torrc binds locally, isolates ownership, and constrains country or exact relay', () => {
  assert.ok(route, 'free Tor route module unavailable');
  assert.equal(typeof route.buildTorClientConfig, 'function');
  const common = {
    profileId: 'agent-1',
    dataDirectory: 'C:\\Apex\\Tor\\agent-1',
    socksPort: 19101,
    controlPort: 19102,
    parentPid: 4242,
    geoipFile: 'C:\\Apex\\resources\\tor\\geoip',
    geoip6File: 'C:\\Apex\\resources\\tor\\geoip6',
  };
  const country = route.buildTorClientConfig({ ...common, countryCode: 'US' });
  assert.match(country, /^ClientOnly 1$/m);
  assert.match(country, /^SocksPort 127\.0\.0\.1:19101\b.*\bIsolateSOCKSAuth\b/m);
  assert.match(country, /^ControlPort 127\.0\.0\.1:19102$/m);
  assert.match(country, /^CookieAuthentication 1$/m);
  assert.match(country, /^SafeSocks 1$/m);
  assert.match(country, /^TestSocks 1$/m);
  assert.match(country, /^WarnUnsafeSocks 1$/m);
  assert.match(country, /^MaxMemInQueues 32 MB$/m);
  assert.match(country, /^__OwningControllerProcess 4242$/m);
  assert.match(country, /^ExitNodes \{us\}$/m);
  assert.match(country, /^GeoIPFile /m);
  assert.match(country, /^GeoIPv6File /m);
  assert.doesNotMatch(country, /(?:^|\s)(?:0\.0\.0\.0|\[?::\]?):/m);
  const city = route.buildTorClientConfig({ ...common, relayFingerprint: FP, countryCode: 'US' });
  assert.match(city, new RegExp(`^ExitNodes \\$${FP}$`, 'm'));
  assert.doesNotMatch(city, /^ExitNodes .*\{us\}/m,
    'city mode must pin one proven fingerprint, not silently accept another country exit');
  assert.throws(() => route.buildTorClientConfig({ ...common, countryCode: '../US' }), /country|invalid/i);
  assert.throws(() => route.buildTorClientConfig({ ...common, relayFingerprint: 'short' }), /fingerprint|invalid/i);
  assert.throws(() => route.buildTorClientConfig({ ...common, countryCode: 'US', controlPort: 19101 }), /port|distinct/i);
});

await check('T3 routed proof rejects every direct, Tor, IP, country, city, fingerprint, and freshness mismatch', () => {
  assert.ok(route, 'free Tor route module unavailable');
  assert.equal(typeof route.validateTorRouteProof, 'function');
  const accepted = route.validateTorRouteProof(validProof());
  assert.equal(accepted.ok, true);
  assert.equal(accepted.proof.publicIp, '203.0.113.20');
  assert.equal(accepted.proof.countryCode, 'US');
  assert.equal(accepted.proof.city, 'Chicago');
  assert.equal(accepted.proof.relayFingerprint, FP);
  assert.equal(accepted.proof.approximateCity, true);

  rejected(route.validateTorRouteProof(validProof({
    torCheck: { isTor: true, publicIp: '198.51.100.10', observedAt: NOW - 500 },
  })), /unchanged|direct|ip/i);
  rejected(route.validateTorRouteProof(validProof({
    torCheck: { isTor: false, publicIp: '203.0.113.20', observedAt: NOW - 500 },
  })), /tor/i);
  rejected(route.validateTorRouteProof(validProof({
    cityWitness: { success: true, publicIp: '203.0.113.99', countryCode: 'US', city: 'Chicago', observedAt: NOW - 300 },
  })), /ip|witness/i);
  rejected(route.validateTorRouteProof(validProof({
    cityWitness: { success: true, publicIp: '203.0.113.20', countryCode: 'DE', city: 'Berlin', observedAt: NOW - 300 },
  })), /country|location/i);
  rejected(route.validateTorRouteProof(validProof({
    cityWitness: { success: true, publicIp: '203.0.113.20', countryCode: 'US', city: 'Dallas', observedAt: NOW - 300 },
  })), /city|location/i);
  rejected(route.validateTorRouteProof(validProof({
    control: { bootstrapProgress: 100, exitIp: '203.0.113.20', countryCode: 'US', relayFingerprint: `F${FP.slice(1)}`, observedAt: NOW - 400 },
  })), /fingerprint|relay/i);
  rejected(route.validateTorRouteProof(validProof({
    control: { bootstrapProgress: 99, exitIp: '203.0.113.20', countryCode: 'US', relayFingerprint: FP, observedAt: NOW - 400 },
  })), /bootstrap|ready/i);
  rejected(route.validateTorRouteProof(validProof({
    control: { bootstrapProgress: 100, exitIp: '203.0.113.55', countryCode: 'US', relayFingerprint: FP, observedAt: NOW - 400 },
  })), /control|exit|ip/i);
  rejected(route.validateTorRouteProof(validProof({ cityWitness: undefined })), /city|witness|proof/i);
  rejected(route.validateTorRouteProof(validProof({
    torCheck: { isTor: true, publicIp: '203.0.113.20', observedAt: NOW - 30 * 60_000 },
  })), /stale|expired|fresh/i);
  rejected(route.validateTorRouteProof(validProof({
    torCheck: { isTor: true, publicIp: '203.0.113.20', observedAt: NOW + 60_000 },
  })), /future|clock|timestamp/i);

  const countryOnly = route.validateTorRouteProof(validProof({
    target: { kind: 'country', countryCode: 'US' },
    cityWitness: undefined,
  }));
  assert.equal(countryOnly.ok, true, 'country mode must remain usable when the optional city witness is unavailable');
  assert.equal(countryOnly.proof.city, undefined);
});

await check('T4 city catalog exposes only fresh currently running exits with matching routed proof', () => {
  assert.ok(route, 'free Tor route module unavailable');
  assert.equal(typeof route.buildLiveTorLocationCatalog, 'function');
  const candidates = [
    { fingerprint: FP, address: '198.51.100.20', countryCode: 'US', flags: ['Exit', 'Running', 'Valid'], lastSeenAt: NOW - 60_000 },
    { fingerprint: `1${FP.slice(1)}`, address: '203.0.113.21', countryCode: 'US', flags: ['Exit', 'Running', 'Valid'], lastSeenAt: NOW - 60_000 },
    { fingerprint: `2${FP.slice(1)}`, address: '203.0.113.22', countryCode: 'DE', flags: ['Exit', 'Running', 'Valid'], lastSeenAt: NOW - 60_000 },
    { fingerprint: `3${FP.slice(1)}`, address: '203.0.113.23', countryCode: 'FR', flags: ['Exit', 'Running', 'Valid', 'BadExit'], lastSeenAt: NOW - 60_000 },
    { fingerprint: `4${FP.slice(1)}`, address: '203.0.113.24', countryCode: 'JP', flags: ['Exit', 'Valid'], lastSeenAt: NOW - 60_000 },
  ];
  const receipts = [
    route.validateTorRouteProof(validProof()).proof,
    {
      ...route.validateTorRouteProof(validProof({
        target: { kind: 'city', countryCode: 'US', city: 'Dallas', relayFingerprint: `1${FP.slice(1)}` },
        torCheck: { isTor: true, publicIp: '203.0.113.21', observedAt: NOW - 20 * 60_000 },
        control: { bootstrapProgress: 100, exitIp: '203.0.113.21', countryCode: 'US', relayFingerprint: `1${FP.slice(1)}`, observedAt: NOW - 20 * 60_000 },
        cityWitness: { success: true, publicIp: '203.0.113.21', countryCode: 'US', city: 'Dallas', observedAt: NOW - 20 * 60_000 },
      })).proof,
      observedAt: NOW - 20 * 60_000,
    },
  ].filter(Boolean);
  const catalog = route.buildLiveTorLocationCatalog({ candidates, receipts, now: NOW });
  assert.deepEqual(catalog.countries.map((item) => item.countryCode).sort(), ['DE', 'US']);
  assert.equal(catalog.cities.length, 1);
  assert.equal(catalog.cities[0].countryCode, 'US');
  assert.equal(catalog.cities[0].city, 'Chicago');
  assert.equal(catalog.cities[0].relayFingerprint, FP);
  assert.equal(catalog.cities[0].publicIp, '203.0.113.20');
  assert.equal(catalog.cities[0].approximate, true);
  assert.ok(catalog.cities[0].expiresAt <= NOW + 15 * 60_000);
  assert.equal(JSON.stringify(catalog).match(/password|credential|proxyUrl/i), null);
});

await check('T5 default plus ten profiles receive distinct processes, data roots, ports, auth, and routed receipts', async () => {
  assert.ok(route, 'free Tor route module unavailable');
  assert.equal(typeof route.createFreeTorBrowserRouteProvider, 'function');
  const profileIds = ['default-shared', ...Array.from({ length: 10 }, (_, index) => `agent-${index + 1}`)];
  const candidates = profileIds.map((profileId, index) => ({
    fingerprint: `${index.toString(16).toUpperCase()}${FP.slice(1)}`,
    address: `203.0.113.${30 + index}`,
    countryCode: index < 6 ? 'US' : ['DE', 'FR', 'JP', 'CA', 'AU'][index - 6],
    city: index < 6 ? ['Chicago', 'New York', 'Dallas', 'Seattle', 'Miami', 'Los Angeles'][index] : ['Berlin', 'Paris', 'Tokyo', 'Toronto', 'Sydney'][index - 6],
    flags: ['Exit', 'Running', 'Valid'],
    lastSeenAt: NOW - 1_000,
  }));
  const starts = [];
  const stops = [];
  const provider = route.createFreeTorBrowserRouteProvider({
    now: () => NOW,
    async listCandidateRelays() { return candidates; },
    async proveCandidate(candidate) { return candidateEvidence(candidate); },
    async startProfile(input) {
      const index = profileIds.indexOf(input.profileId);
      const handle = {
        pid: 7_000 + index,
        runtimeId: `runtime-${input.profileId}`,
        dataDirectory: `C:\\Apex\\Tor\\${input.profileId}`,
        socksPort: 20_000 + index * 2,
        controlPort: 20_001 + index * 2,
        async stop() { stops.push(input.profileId); },
      };
      starts.push({ ...input, handle });
      return handle;
    },
    async probeDirect(input) {
      return { publicIp: `198.51.100.${profileIds.indexOf(input.profileId) + 1}`, observedAt: NOW };
    },
    async probeProfile(input) {
      return validProof({
        target: input.target,
        direct: { publicIp: `198.51.100.${profileIds.indexOf(input.profileId) + 1}`, observedAt: NOW },
        torCheck: { isTor: true, publicIp: input.target.publicIp, observedAt: NOW },
        control: {
          bootstrapProgress: 100,
          exitIp: input.target.publicIp,
          countryCode: input.target.countryCode,
          relayFingerprint: input.target.relayFingerprint,
          observedAt: NOW,
        },
        cityWitness: {
          success: true,
          publicIp: input.target.publicIp,
          countryCode: input.target.countryCode,
          city: input.target.city,
          observedAt: NOW,
        },
      });
    },
  });
  try {
    const catalog = await provider.getLocations(true);
    assert.equal(catalog.state, 'ready');
    const cityLocations = catalog.locations.filter((location) => location.capabilities.includes('city'));
    const countryLocations = catalog.locations.filter((location) => !location.capabilities.includes('city'));
    assert.equal(cityLocations.length, 11);
    assert.equal(countryLocations.length, 6);
    assert.deepEqual(countryLocations.map((location) => location.countryCode).sort(), ['AU', 'CA', 'DE', 'FR', 'JP', 'US']);
    const leases = [];
    for (let index = 0; index < profileIds.length; index += 1) {
      leases.push(await provider.acquireRoute({
        profileId: profileIds[index],
        providerLocationId: cityLocations[index].providerLocationId,
        stickySessionId: `sticky-${index}`,
      }));
    }
    assert.equal(starts.length, 11);
    assert.equal(new Set(starts.map((entry) => entry.handle.pid)).size, 11);
    assert.equal(new Set(starts.map((entry) => entry.handle.runtimeId)).size, 11);
    assert.equal(new Set(starts.map((entry) => entry.handle.dataDirectory)).size, 11);
    assert.equal(new Set(starts.map((entry) => entry.handle.socksPort)).size, 11);
    assert.equal(new Set(starts.map((entry) => entry.handle.controlPort)).size, 11);
    assert.equal(new Set(leases.map((lease) => lease.gateway.username)).size, 11);
    assert.equal(new Set(leases.map((lease) => lease.proof.publicIp)).size, 11);
    assert.ok(leases.every((lease) => lease.gateway.host === '127.0.0.1'));
    assert.ok(leases.every((lease) => lease.gateway.protocol === 'socks5h' && lease.gateway.remoteDns === true));
    assert.equal(JSON.stringify(provider.getPublicState()).match(/password|username|credential/i), null);
    await Promise.all(leases.map((lease) => lease.revoke()));
    assert.equal(new Set(stops).size, 11);
  } finally {
    await provider.shutdown();
  }

  const secret = 'super-secret-route-token';
  const redactionProvider = route.createFreeTorBrowserRouteProvider({
    now: () => NOW,
    async listCandidateRelays() { return [candidates[0]]; },
    async proveCandidate(input) { return candidateEvidence(input); },
    async startProfile() { throw new Error(`https://user:${secret}@route.invalid/connect`); },
    async probeDirect() { return { publicIp: '198.51.100.10', observedAt: NOW }; },
    async probeProfile(input) { return validProof({ target: input.target }); },
  });
  try {
    const catalog = await redactionProvider.getLocations(true);
    await assert.rejects(
      redactionProvider.acquireRoute({ profileId: 'agent-secret', providerLocationId: catalog.locations[0].providerLocationId, stickySessionId: secret }),
      (error) => error instanceof Error && error.message === 'tor_route_failed' && !error.message.includes(secret),
    );
    assert.doesNotMatch(JSON.stringify(redactionProvider.getPublicState()), new RegExp(secret, 'i'));
  } finally {
    await redactionProvider.shutdown();
  }
});

await check('T6 failed route proof stops the child and remains blocked without a direct lease', async () => {
  assert.ok(route, 'free Tor route module unavailable');
  const stops = [];
  const candidate = {
    fingerprint: FP,
    address: '203.0.113.20',
    countryCode: 'US',
    city: 'Chicago',
    flags: ['Exit', 'Running', 'Valid'],
    lastSeenAt: NOW,
  };
  const provider = route.createFreeTorBrowserRouteProvider({
    now: () => NOW,
    async listCandidateRelays() { return [candidate]; },
    async proveCandidate(input) { return candidateEvidence(input); },
    async startProfile() {
      return { pid: 9001, runtimeId: 'bad-proof', dataDirectory: 'C:\\Apex\\Tor\\bad', socksPort: 23000, controlPort: 23001, async stop() { stops.push('stop'); } };
    },
    async probeDirect() { return { publicIp: '198.51.100.10', observedAt: NOW }; },
    async probeProfile(input) {
      return validProof({
        target: input.target,
        direct: { publicIp: '198.51.100.10', observedAt: NOW },
        torCheck: { isTor: false, publicIp: input.target.publicIp, observedAt: NOW },
      });
    },
  });
  try {
    const catalog = await provider.getLocations(true);
    await assert.rejects(
      provider.acquireRoute({ profileId: 'agent-bad', providerLocationId: catalog.locations[0].providerLocationId, stickySessionId: 'bad' }),
      /proof|tor|blocked/i,
    );
    assert.equal(stops.length, 1, 'failed proof did not stop its Tor process');
    const state = provider.getPublicState();
    assert.notEqual(state.profiles.find((profile) => profile.profileId === 'agent-bad')?.status, 'active');
    assert.equal(JSON.stringify(state).includes('direct lease'), false);
  } finally {
    await provider.shutdown();
  }
});

await check('T7 unexpected child exit kills stale lease state, blocks admission, and permits only a newly proven retry', async () => {
  assert.ok(route, 'free Tor route module unavailable');
  managed ||= await load('electron/managedBrowserRoutes.ts');
  let clock = NOW;
  let generation = 0;
  let lastCrashAt = null;
  const handles = [];
  const gatewayStops = [];
  const admission = new Map();
  const candidate = {
    fingerprint: FP,
    address: '203.0.113.70',
    countryCode: 'US',
    city: 'Chicago',
    flags: ['Exit', 'Running', 'Valid'],
    lastSeenAt: clock,
  };
  const proofFor = (target, direct, exitIp) => ({
    target,
    direct,
    torCheck: { isTor: true, publicIp: exitIp, observedAt: clock },
    control: {
      bootstrapProgress: 100,
      exitIp,
      countryCode: target.countryCode,
      relayFingerprint: target.relayFingerprint || FP,
      observedAt: clock,
    },
    ...(target.kind === 'city' ? {
      cityWitness: {
        success: true,
        publicIp: exitIp,
        countryCode: target.countryCode,
        city: target.city,
        observedAt: clock,
      },
    } : {}),
    now: clock,
  });
  const provider = route.createFreeTorBrowserRouteProvider({
    now: () => clock,
    async listCandidateRelays() { return [candidate]; },
    async proveCandidate(input) {
      const target = { kind: 'city', countryCode: input.countryCode, city: input.city, relayFingerprint: input.fingerprint };
      return proofFor(target, { publicIp: '198.51.100.70', observedAt: clock }, input.address);
    },
    async startProfile(input) {
      if (lastCrashAt !== null && clock - lastCrashAt < route.FREE_TOR_ROUTE_LIMITS.restartBaseDelayMs) {
        throw new Error('tor_profile_backoff');
      }
      generation += 1;
      const ownedGeneration = generation;
      const listeners = new Set();
      let staleListeners = [];
      let stopped = false;
      const handle = {
        pid: 9_100 + ownedGeneration,
        runtimeId: `dead-lease-runtime-${ownedGeneration}`,
        dataDirectory: `C:\\Apex\\Tor\\dead-lease-${ownedGeneration}`,
        socksPort: 24_000 + ownedGeneration * 2,
        controlPort: 24_001 + ownedGeneration * 2,
        onUnexpectedExit(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        crashUnexpectedly() {
          lastCrashAt = clock;
          staleListeners = [...listeners];
          listeners.clear();
          for (const listener of staleListeners) listener('tor_process_exited_unexpected');
        },
        replayStaleExit() {
          for (const listener of staleListeners) listener('tor_process_exited_unexpected');
        },
        async stop() { stopped = true; },
        get stopped() { return stopped; },
        generation: ownedGeneration,
      };
      handles.push(handle);
      return handle;
    },
    async probeDirect() { return { publicIp: '198.51.100.70', observedAt: clock }; },
    async probeProfile(input) {
      const exitIp = `203.0.113.${69 + input.handle.generation}`;
      return proofFor(input.target, input.direct, exitIp);
    },
  });
  const broker = managed.createManagedBrowserRouteBroker({
    provider,
    now: () => clock,
    engine: {
      async blockProfile(input) { admission.set(input.profileId, true); },
      async applyProfile(input) { admission.set(input.profileId, true); },
      async activateProfile(input) { admission.set(input.profileId, false); },
      async setDirect(input) { admission.set(input.profileId, false); },
    },
    async gatewayFactory(lease) {
      return {
        profileId: lease.profileId,
        proxyUrl: `http://127.0.0.1:${lease.gateway.port}`,
        clientAuthorization: `Basic local-${lease.gateway.port}`,
        async stop() { gatewayStops.push(lease.gateway.port); },
      };
    },
    async probeDirect() {
      return { publicIpv4: '198.51.100.70', countryCode: 'US', city: 'Chicago', observedAt: clock };
    },
    async probeRouted() {
      return { publicIpv4: `203.0.113.${69 + generation}`, countryCode: 'US', city: 'Chicago', observedAt: clock };
    },
  });
  try {
    const profileId = managed.DEFAULT_MANAGED_BROWSER_PROFILE_ID;
    broker.registerProfile(profileId);
    assert.equal((await broker.connectProfile(profileId)).status, 'direct');
    const catalog = await broker.refreshCatalog();
    const location = catalog.locations.find((row) => row.capabilities.includes('city'));
    assert.ok(location, 'fresh city location unavailable');
    const assignment = await broker.setAssignment({
      scope: 'global',
      mode: 'managed',
      providerId: provider.providerId,
      providerLocationId: location.providerLocationId,
      expectedAssignmentVersion: 0,
    });
    assert.equal(assignment.ok, true);
    const first = await broker.connectProfile(profileId);
    assert.equal(first.status, 'active');
    assert.equal(admission.get(profileId), false);
    const firstProof = broker.getPublicState().profiles[0].proof;
    assert.equal(firstProof.publicIpv4, '203.0.113.70');

    handles[0].crashUnexpectedly();
    assert.notEqual(provider.getPublicState().profiles[0]?.status, 'active',
      'provider continued publishing an active lease against a dead SOCKS port');
    for (let attempt = 0; attempt < 20 && broker.getPublicState().profiles[0].status !== 'blocked'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const deadState = broker.getPublicState().profiles[0];
    assert.equal(deadState.status, 'blocked');
    assert.equal(deadState.proof, undefined, 'dead lease proof survived invalidation');
    assert.equal(admission.get(profileId), true, 'admission remained open after Tor died');
    assert.equal(gatewayStops.includes(24_002), true, 'dead gateway was not reaped');

    clock += route.FREE_TOR_ROUTE_LIMITS.restartBaseDelayMs + 1;
    const second = await broker.connectProfile(profileId);
    assert.equal(second.status, 'active');
    assert.equal(handles.length, 2);
    assert.notEqual(handles[0].runtimeId, handles[1].runtimeId);
    assert.notEqual(second.proof.publicIpv4, firstProof.publicIpv4);
    assert.equal(second.proof.verifiedAt, clock);
    assert.equal(admission.get(profileId), false);

    handles[0].replayStaleExit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const current = broker.getPublicState().profiles[0];
    assert.equal(current.status, 'active', 'late exit from replaced lease invalidated current route');
    assert.equal(current.proof.publicIpv4, second.proof.publicIpv4);
    assert.equal(provider.getPublicState().profiles.filter((profile) => profile.status === 'active').length, 1);
  } finally {
    await broker.shutdown();
    await provider.shutdown();
  }
});

await check('T7b shutdown preempts a never-resolving catalog proof and stops every active profile', async () => {
  assert.ok(route, 'free Tor route module unavailable');
  const candidate = {
    fingerprint: FP,
    address: '203.0.113.80',
    countryCode: 'US',
    city: 'Chicago',
    flags: ['Exit', 'Running', 'Valid'],
    lastSeenAt: NOW,
  };
  let stallProof = false;
  let proofStartedResolve;
  let releaseProof;
  const proofStarted = new Promise((resolve) => { proofStartedResolve = resolve; });
  const stops = [];
  const provider = route.createFreeTorBrowserRouteProvider({
    now: () => NOW,
    async listCandidateRelays() { return [candidate]; },
    async proveCandidate(input, signal) {
      if (!stallProof) return candidateEvidence(input);
      proofStartedResolve();
      return await new Promise((resolve, reject) => {
        releaseProof = () => resolve(candidateEvidence(input));
        signal?.addEventListener('abort', () => reject(signal.reason || new Error('tor_provider_stopped')), { once: true });
      });
    },
    async startProfile(input) {
      return {
        pid: 9_800,
        runtimeId: 'shutdown-runtime',
        dataDirectory: 'C:\\Apex\\Tor\\shutdown-runtime',
        socksPort: 25_000,
        controlPort: 25_001,
        async stop() { stops.push(input.profileId); },
      };
    },
    async probeDirect() { return { publicIp: '198.51.100.80', observedAt: NOW }; },
    async probeProfile(input) {
      return candidateEvidence({ ...candidate, ...input.target });
    },
  });
  const initial = await provider.getLocations(true);
  const city = initial.locations.find((location) => location.capabilities.includes('city'));
  assert.ok(city, 'shutdown fixture needs one proven city');
  await provider.acquireRoute({
    profileId: 'shutdown-agent',
    providerLocationId: city.providerLocationId,
    stickySessionId: 'shutdown-sticky',
  });
  stallProof = true;
  const refresh = provider.getLocations(true);
  await withinDeadline(proofStarted, 200, 'catalog proof start');
  const startedAt = performance.now();
  const shutdown = provider.shutdown();
  try {
    await withinDeadline(Promise.allSettled([shutdown, refresh]), 300, 'provider shutdown cancellation');
  } finally {
    releaseProof?.();
  }
  assert.ok(performance.now() - startedAt < 300, 'provider shutdown crossed its declared fixture deadline');
  assert.deepEqual(stops, ['shutdown-agent'], 'provider shutdown did not stop the active profile exactly once');
  assert.deepEqual(provider.getPublicState().profiles, [], 'provider published profiles after shutdown');
  await assert.rejects(provider.getLocations(true), /stopped|abort/i,
    'provider accepted catalog work after shutdown');
});

await check('T8 process, memory, disk, discovery, and restart budgets are executable and finite', () => {
  assert.ok(route, 'free Tor route module unavailable');
  const limits = route.FREE_TOR_ROUTE_LIMITS;
  assert.equal(limits.maxProfiles, 11);
  assert.equal(limits.maxChildProcesses, 12);
  assert.ok(limits.maxConcurrentBoots >= 1 && limits.maxConcurrentBoots <= 2);
  assert.ok(limits.perProcessRssBytes > 0 && limits.perProcessRssBytes <= 128 * MiB);
  assert.ok(limits.fabricRssBytes > 0 && limits.fabricRssBytes <= 1536 * MiB);
  assert.ok(limits.perProfileDataBytes > 0 && limits.perProfileDataBytes <= 64 * MiB);
  assert.ok(limits.fabricMutableDataBytes > 0 && limits.fabricMutableDataBytes <= 768 * MiB);
  assert.ok(limits.logFileBytes > 0 && limits.logFileBytes <= MiB);
  assert.ok(limits.logFilesPerProcess >= 1 && limits.logFilesPerProcess <= 2);
  assert.equal(limits.restartLimit, 3);
  assert.equal(limits.restartWindowMs, 10 * 60_000);
  assert.ok(limits.locationTtlMs > 0 && limits.locationTtlMs <= 15 * 60_000);
  assert.ok(limits.cityWitnessDailyLimit > 0 && limits.cityWitnessDailyLimit <= 1_000);
  assert.equal(typeof route.createTorProcessBudget, 'function');
  const budget = route.createTorProcessBudget({ limits, now: () => NOW });
  for (let index = 0; index < 11; index += 1) assert.equal(budget.admit(`agent-${index}`), true);
  assert.equal(budget.admit('agent-11'), false, 'twelfth browser profile bypassed the cap');
  assert.equal(budget.admitDiscovery(), true, 'bounded discovery child was not reserved');
  assert.equal(budget.admitDiscovery(), false, 'a second discovery child bypassed the child cap');
  const rss = budget.recordUsage('agent-0', { rssBytes: limits.perProcessRssBytes + 1, dataBytes: 1 });
  assert.equal(rss.action, 'stop_profile');
  assert.match(rss.reason, /rss|memory/i);
  const disk = budget.recordUsage('agent-1', { rssBytes: 1, dataBytes: limits.perProfileDataBytes + 1 });
  assert.equal(disk.action, 'stop_profile');
  assert.match(disk.reason, /disk|data/i);
  const globalRss = budget.recordFabricUsage({ rssBytes: limits.fabricRssBytes + 1, dataBytes: 1 });
  assert.equal(globalRss.action, 'stop_fabric');
  assert.match(globalRss.reason, /rss|memory/i);
  const globalDisk = budget.recordFabricUsage({ rssBytes: 1, dataBytes: limits.fabricMutableDataBytes + 1 });
  assert.equal(globalDisk.action, 'stop_fabric');
  assert.match(globalDisk.reason, /disk|data/i);
  const restarts = Array.from({ length: 4 }, () => budget.recordUnexpectedExit('agent-2'));
  assert.ok(restarts.slice(0, 3).every((entry) => entry.restartAllowed === true));
  assert.equal(restarts[3].restartAllowed, false);
  assert.match(restarts[3].reason, /restart|exhausted|budget/i);
  assert.ok(restarts[1].delayMs >= restarts[0].delayMs);
  assert.ok(restarts[2].delayMs >= restarts[1].delayMs);
  assert.ok(restarts.every((entry) => entry.delayMs <= 60_000), 'restart backoff is not capped');
  assert.equal(typeof route.torSpawnOptions, 'function');
  const spawn = route.torSpawnOptions({ torExePath: 'C:\\Apex\\resources\\tor\\tor.exe', configPath: 'C:\\Apex\\Tor\\agent-1\\torrc' });
  assert.equal(spawn.command, 'C:\\Apex\\resources\\tor\\tor.exe');
  assert.deepEqual(spawn.args, ['-f', 'C:\\Apex\\Tor\\agent-1\\torrc']);
  assert.equal(spawn.options.shell, false);
  assert.equal(spawn.options.windowsHide, true);
  assert.equal(spawn.options.detached, false);
  assert.notEqual(spawn.options.stdio, 'inherit');
  assert.equal(route.acceptTorVersionStatus('recommended'), true);
  assert.equal(route.acceptTorVersionStatus('new in series'), true);
  assert.equal(route.acceptTorVersionStatus('obsolete'), false);
  assert.equal(route.acceptTorVersionStatus('unrecommended'), false);
});

await check('T9 UI, HTTPS warning, runtime hosts, wiring, and package resources tell the truth', () => {
  assert.ok(route && bundle, 'free Tor route modules unavailable');
  assert.deepEqual([...route.TOR_RUNTIME_HOSTS].sort(), ['check.torproject.org', 'ipwho.is']);
  assert.equal(typeof route.decideTorNavigation, 'function');
  assert.equal(route.decideTorNavigation('https://example.com/').action, 'allow');
  assert.equal(route.decideTorNavigation('wss://example.com/socket').action, 'allow');
  const http = route.decideTorNavigation('http://example.com/');
  assert.equal(http.action, 'warn');
  assert.match(http.reason, /http|exit|observable/i);
  const ws = route.decideTorNavigation('ws://example.com/socket');
  assert.ok(ws.action === 'warn' || ws.action === 'block');

  const modal = source('src/components/BrowserRouteModal.tsx');
  assert.doesNotMatch(modal, /proxyUrl|Proxy URL|customerId|zone password|apiToken|Enter.*server|provider key|provider password/i);
  assert.match(modal, /Browser VPN/i);
  assert.match(modal, /Tor/i);
  assert.match(modal, /country/i);
  assert.match(modal, /city/i);
  assert.match(modal, /approximate/i);
  assert.match(modal, /direct IP/i);
  assert.match(modal, /routed IP/i);
  assert.match(modal, /all agent browsers|global/i);
  assert.match(modal, /one browser profile|profile override/i);
  assert.match(modal, /not Tor Browser|fingerprint/i);
  assert.match(modal, /HTTPS/i);
  assert.match(modal, /CAPTCHA|some sites.*block|blocked by some sites/i);
  assert.match(modal, /traffic (?:stays|remains) (?:stopped|blocked)|fail.?closed/i);

  const managedRoutes = source('electron/managedBrowserRoutes.ts');
  const managedRuntime = source('electron/managedBrowserRouteRuntime.ts');
  assert.match(managedRoutes, /gateway\s*:\s*\{[\s\S]{0,500}protocol\??\s*:\s*[^;\n]*socks5h[\s\S]{0,300}remoteDns\??\s*:\s*boolean/i,
    'ProviderRouteLease must carry the Tor SOCKS5h and remote-DNS contract without an unsafe cast');
  assert.match(managedRuntime, /lease\.gateway\.protocol[\s\S]{0,1600}(?:socks5h|Socks|SOCKS)/i,
    'managed route runtime must branch to a protocol-aware SOCKS gateway');
  assert.doesNotMatch(managedRuntime, /gatewayFactory\(lease\)[\s\S]{0,400}createProfileProxyGateway\(\{\s*profileId:\s*lease\.profileId,\s*upstream:\s*lease\.gateway\s*\}\)/,
    'Tor leases must not be passed unconditionally to the HTTP-only profile gateway');

  const main = source('electron/main.ts');
  const packaging = source('scripts/package.mjs');
  assert.match(main, /freeTorBrowserRoute/);
  assert.match(main, /tor-free|createFreeTorBrowserRouteProvider/);
  assert.match(main, /browser:(?:managed-)?route:/);
  assert.match(packaging, /TOR_(?:EXPERT_BUNDLE_)?RESOURCE_SRC/);
  assert.match(packaging, /extraResource[\s\S]{0,800}TOR_(?:EXPERT_BUNDLE_)?RESOURCE_SRC/);
  assert.match(packaging, /verifyTorExpertBundleArtifact/);
  assert.match(packaging, /tor\.exe/);
  assert.match(packaging, /geoip6?/i);
  const ownedSource = `${source('electron/freeTorBrowserRoute.ts')}\n${source('electron/torExpertBundle.ts')}\n${modal}`;
  assert.doesNotMatch(ownedSource, /free.?proxy|proxyscrape|proxy-list|spys\.one|geonode|hidemy\.name/i);
  assert.doesNotMatch(ownedSource, /NordVPN\.exe|-c\s+-g|nordaccount|nordlynx/i);
});

for (const dispose of disposers.reverse()) await dispose();

const digest = Buffer.from(results.map((result) => `${result.ok ? 1 : 0}:${result.name}`).join('|'))
  .toString('base64url').slice(0, 20);
if (failures.length) {
  console.error(`check-free-browser-vpn: FAIL (${failures.length} of ${results.length}; digest ${digest})`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-free-browser-vpn: PASS (${results.length} behavioral cases; official Tor bundle, exact proof, fresh cities, 11 isolated profiles, fail closed, bounded lifecycle, honest UI; digest ${digest})`);
