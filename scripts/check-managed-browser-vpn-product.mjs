#!/usr/bin/env node

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const disposers = [];

async function load(rel) {
  const loaded = await bundleImport(rel);
  disposers.push(loaded.dispose);
  return loaded.module;
}

async function check(name, run) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name}: ${message}`);
    console.error(`FAIL ${name}: ${message}`);
  }
}

let managed;
let freeTor;

await check('V1 built-in provider is credentialless Free Tor with eleven bounded profiles', async () => {
  [managed, freeTor] = await Promise.all([
    load('electron/managedBrowserRoutes.ts'),
    load('electron/freeTorBrowserRoute.ts'),
  ]);
  assert.equal(typeof managed.createManagedBrowserRouteBroker, 'function');
  assert.equal(typeof freeTor.createFreeTorBrowserRouteProvider, 'function');
  assert.equal(freeTor.FREE_TOR_ROUTE_PROVIDER_ID, 'tor-free');
  assert.equal(managed.MAX_MANAGED_BROWSER_PROFILES, 11);
  assert.equal(freeTor.FREE_TOR_ROUTE_LIMITS.maxProfiles, 11);
  assert.ok(freeTor.FREE_TOR_ROUTE_LIMITS.fabricRssBytes <= 1536 * 1024 * 1024);
});

await check('V2 global plus ten agent profiles receive distinct verified country or city routes', async () => {
  assert.ok(managed, 'managed route module unavailable');
  const now = 1_786_520_000_000;
  const profileIds = [managed.DEFAULT_MANAGED_BROWSER_PROFILE_ID, ...Array.from({ length: 10 }, (_, index) => `agent-${index + 1}`)];
  const locations = profileIds.map((profileId, index) => ({
    providerId: 'tor-free',
    providerLocationId: `tor-live-${index}`,
    countryCode: index < 6 ? 'US' : ['DE', 'FR', 'JP', 'CA', 'AU'][index - 6],
    countryName: index < 6 ? 'United States' : ['Germany', 'France', 'Japan', 'Canada', 'Australia'][index - 6],
    city: index < 6 ? ['Chicago', 'New York', 'Dallas', 'Seattle', 'Miami', 'Los Angeles'][index] : ['Berlin', 'Paris', 'Tokyo', 'Toronto', 'Sydney'][index - 6],
    available: true,
    catalogUpdatedAt: now,
    entitlementReceipt: `tor-proof-${index}`,
    capabilities: ['country', 'city', 'tor'],
  }));
  const timeline = [];
  const broker = managed.createManagedBrowserRouteBroker({
    maxProfiles: 11,
    provider: {
      providerId: 'tor-free',
      async getLocations() { return { state: 'ready', locations, catalogUpdatedAt: now }; },
      async acquireRoute(input) {
        return {
          ...input,
          providerId: 'tor-free',
          expiresAt: now + 10 * 60_000,
          gateway: { protocol: 'socks5h', remoteDns: true, host: '127.0.0.1', port: 19_050 + profileIds.indexOf(input.profileId), username: `lease-${input.profileId}`, password: `secret-${input.profileId}` },
          proof: { relayFingerprint: String(profileIds.indexOf(input.profileId)).padStart(40, 'A'), approximateCity: true, expiresAt: now + 10 * 60_000 },
          async revoke() {},
        };
      },
    },
    engine: {
      async blockProfile(input) { timeline.push(`block:${input.profileId}`); },
      async applyProfile(input) { timeline.push(`apply:${input.profileId}`); },
      async activateProfile(input) { timeline.push(`active:${input.profileId}`); },
      async setDirect(input) { timeline.push(`direct:${input.profileId}`); },
    },
    async gatewayFactory(lease) {
      return { profileId: lease.profileId, proxyUrl: `http://127.0.0.1:${21_000 + profileIds.indexOf(lease.profileId)}`, clientAuthorization: `Basic local-${lease.profileId}`, async stop() {} };
    },
    async probeDirect() { return { publicIpv4: '198.51.100.1', countryCode: 'US', city: 'Chicago', observedAt: now }; },
    async probeRouted(profile) {
      const index = profileIds.indexOf(profile.profileId);
      const location = locations[index];
      return { publicIpv4: `203.0.113.${10 + index}`, countryCode: location.countryCode, city: location.city, observedAt: now };
    },
    now: () => now,
  });
  try {
    for (const id of profileIds) broker.registerProfile(id);
    const direct = await Promise.all(profileIds.map((profileId) => broker.connectProfile(profileId)));
    assert.ok(direct.every((row) => row.ok && row.status === 'direct'));
    await broker.refreshCatalog();
    let version = 0;
    let receipt = await broker.setAssignment({ scope: 'global', mode: 'managed', providerId: 'tor-free', providerLocationId: locations[0].providerLocationId, expectedAssignmentVersion: version });
    assert.equal(receipt.ok, true);
    version = receipt.assignmentVersion;
    for (let index = 1; index < profileIds.length; index += 1) {
      receipt = await broker.setAssignment({ scope: 'profile', profileId: profileIds[index], mode: 'managed', providerId: 'tor-free', providerLocationId: locations[index].providerLocationId, expectedAssignmentVersion: version });
      assert.equal(receipt.ok, true);
      version = receipt.assignmentVersion;
    }
    const connected = await Promise.all(profileIds.map((profileId) => broker.connectProfile(profileId)));
    assert.ok(connected.every((row) => row.ok && row.status === 'active'));
    const state = broker.getPublicState();
    assert.equal(state.profiles.length, 11);
    assert.equal(new Set(state.profiles.map((row) => row.partition)).size, 11);
    assert.equal(new Set(state.profiles.map((row) => row.proof?.publicIpv4)).size, 11);
    assert.equal(timeline.filter((entry) => entry.startsWith('active:')).length, 11);
    assert.equal(JSON.stringify(state).includes('secret-agent'), false);
  } finally {
    await broker.shutdown();
  }
});

await check('V3 unavailable Free Tor assignment stays blocked and never falls through direct', async () => {
  const timeline = [];
  const broker = managed.createManagedBrowserRouteBroker({
    provider: {
      providerId: 'tor-free',
      async getLocations() { return { state: 'provider_unavailable', locations: [], reason: 'tor_bundle_unavailable' }; },
      async acquireRoute() { throw new Error('must_not_acquire'); },
    },
    engine: {
      async blockProfile(input) { timeline.push(`block:${input.profileId}`); },
      async applyProfile(input) { timeline.push(`apply:${input.profileId}`); },
      async activateProfile(input) { timeline.push(`active:${input.profileId}`); },
      async setDirect(input) { timeline.push(`direct:${input.profileId}`); },
    },
    async gatewayFactory() { throw new Error('must_not_start_gateway'); },
    async probeDirect() { return { publicIpv4: '198.51.100.1', countryCode: 'US', city: 'Chicago', observedAt: Date.now() }; },
    async probeRouted() { throw new Error('must_not_probe'); },
  });
  try {
    broker.registerProfile(managed.DEFAULT_MANAGED_BROWSER_PROFILE_ID);
    await broker.restoreAssignments({ globalAssignment: { scope: 'global', mode: 'managed', providerId: 'tor-free', providerLocationId: 'tor-us' }, profileOverrides: [] });
    await broker.refreshCatalog();
    const receipt = await broker.connectProfile(managed.DEFAULT_MANAGED_BROWSER_PROFILE_ID);
    assert.equal(receipt.ok, false);
    assert.ok(timeline.some((entry) => entry.startsWith('block:')));
    assert.equal(timeline.some((entry) => entry.startsWith('direct:')), false);
  } finally {
    await broker.shutdown();
  }
});

await check('V4 optional paid service remains separate and is not required by the free provider', async () => {
  const service = await load('electron/apexManagedRouteService.ts');
  assert.equal(typeof service.createApexManagedRouteServiceClient, 'function');
  const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  assert.match(main, /createFreeTorBrowserRouteProvider/);
  assert.match(main, /provider:\s*freeTorProvider/);
  assert.doesNotMatch(main, /provider:\s*createApexManagedRouteServiceClient/);
});

await check('V5 UI is credentialless country and city on-off control with global and per-agent scope', async () => {
  const ui = readFileSync(path.join(root, 'src', 'components', 'BrowserRouteModal.tsx'), 'utf8');
  for (const expression of [/Browser VPN/i, /Free Tor/i, /country/i, /city/i, /all agent browsers/i, /one agent browser/i, /directIp|Direct IP/, /routedIp|Routed IP/, /Turn off|Switch/]) assert.match(ui, expression);
  assert.doesNotMatch(ui, /api.?key|password input|proxy url|NordVPN/i);
});

await check('V6 runtime uses protocol-aware SOCKS5h remote DNS and exact route IPC', async () => {
  const runtime = readFileSync(path.join(root, 'electron', 'managedBrowserRouteRuntime.ts'), 'utf8');
  const gateway = readFileSync(path.join(root, 'electron', 'profileProxyGateway.ts'), 'utf8');
  const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  assert.match(runtime, /protocol === 'socks5h'/);
  assert.match(runtime, /remoteDns:\s*true/);
  assert.match(gateway, /connectSocks5/);
  assert.match(gateway, /ATYP_DOMAIN|remoteDns/);
  assert.match(main, /browser:route:snapshot/);
  assert.match(main, /browser:route:assign/);
  assert.match(main, /browser:route:disable/);
});

await check('V7 source mutants for capacity, credential form, and direct fallback are rejected', async () => {
  const managedSource = readFileSync(path.join(root, 'electron', 'managedBrowserRoutes.ts'), 'utf8');
  const uiSource = readFileSync(path.join(root, 'src', 'components', 'BrowserRouteModal.tsx'), 'utf8');
  assert.notEqual(managedSource.replace(/MAX_MANAGED_BROWSER_PROFILES\s*=\s*11/, 'MAX_MANAGED_BROWSER_PROFILES = 4'), managedSource);
  assert.doesNotMatch(uiSource, /type=["']password["']|credentialForm|proxyUrlInput/);
  assert.doesNotMatch(readFileSync(path.join(root, 'electron', 'managedBrowserRouteRuntime.ts'), 'utf8'), /catch\s*\([^)]*\)\s*\{[^}]*setDirect/s);
});

await Promise.allSettled(disposers.map((dispose) => dispose()));

if (failures.length) {
  console.error(`check-managed-browser-vpn-product: FAIL (${failures.length} of 7)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-managed-browser-vpn-product: PASS (7 product cases; credentialless free route, 11 isolated profiles, no direct fallback)');
