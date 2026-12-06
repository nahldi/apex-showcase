#!/usr/bin/env node

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { bundleImport } from './check-context-conservation.mjs';

const FP_US = '0123456789ABCDEF0123456789ABCDEF01234567';
const FP_DE = '89ABCDEF0123456789ABCDEF0123456789ABCDEF';

function ipv4Number(value) {
  return value.split('.').map(Number).reduce((total, part) => total * 256 + part, 0) >>> 0;
}

function identity(fingerprint) {
  return Buffer.from(fingerprint, 'hex').toString('base64').replace(/=+$/, '');
}

class FakeTorChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.exitCode = null;
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
  }

  gracefulExit() {
    if (this.exitCode !== null) return;
    this.exitCode = 0;
    queueMicrotask(() => this.emit('exit', 0, null));
  }
}

const loaded = await bundleImport('electron/freeTorBrowserRouteRuntime.ts');
const runtime = loaded.module;
const scratch = mkdtempSync(path.join(tmpdir(), 'apex-tor-host-'));
const userDataPath = path.join(scratch, 'user-data');
const torBundleDirectory = path.join(scratch, 'bundle');
const torDirectory = path.join(torBundleDirectory, 'tor');
const dataDirectory = path.join(torBundleDirectory, 'data');
mkdirSync(torDirectory, { recursive: true });
mkdirSync(dataDirectory, { recursive: true });
writeFileSync(path.join(torDirectory, 'tor.exe'), 'fixture');
writeFileSync(path.join(dataDirectory, 'geoip'), [
  `${ipv4Number('198.51.100.0')},${ipv4Number('198.51.100.255')},DE`,
  `${ipv4Number('203.0.113.0')},${ipv4Number('203.0.113.255')},US`,
].join('\n'));
writeFileSync(path.join(dataDirectory, 'geoip6'), 'fixture');

let nextPid = 41000;
let clock = 1_786_540_000_000;
let treeKills = 0;
let stallDirect = false;
let stalledDirectStartedResolve;
let releaseStalledDirect;
const stalledDirectStarted = new Promise((resolve) => { stalledDirectStartedResolve = resolve; });
const spawnReceipts = [];
const childrenByControlPort = new Map();
const selectedFingerprint = new Map();
const controlCookies = [];

try {
  const host = runtime.createFreeTorBrowserRouteHost({
    userDataPath,
    torBundleDirectory,
    treeKill(child) {
      treeKills += 1;
      child.gracefulExit();
    },
    getProcessRssBytes() { return 16 * 1024 * 1024; },
    now: () => clock,
    bootstrapTimeoutMs: 2_000,
    networkTimeoutMs: 2_000,
    resourcePollMs: 60_000,
    dependencies: {
      spawnTor(input) {
        assert.equal(input.options.shell, false);
        assert.equal(input.options.windowsHide, true);
        assert.equal(input.options.detached, false);
        const configPath = input.args[1];
        const config = readFileSync(configPath, 'utf8');
        const ownedDirectory = config.match(/^DataDirectory "([^"]+)"$/m)?.[1].replaceAll('/', path.sep);
        const socksPort = Number(config.match(/^SocksPort 127\.0\.0\.1:(\d+)/m)?.[1]);
        const controlPort = Number(config.match(/^ControlPort 127\.0\.0\.1:(\d+)/m)?.[1]);
        assert.ok(ownedDirectory && socksPort > 0 && controlPort > 0 && socksPort !== controlPort);
        writeFileSync(path.join(ownedDirectory, 'control_auth_cookie'), Buffer.alloc(32, 7));
        const child = new FakeTorChild(nextPid++);
        childrenByControlPort.set(controlPort, child);
        const exact = config.match(/^ExitNodes \$([A-F0-9]{40})$/m)?.[1];
        selectedFingerprint.set(controlPort, exact || FP_US);
        spawnReceipts.push({ input, config, ownedDirectory, socksPort, controlPort, child });
        return child;
      },
      async control(input) {
        controlCookies.push(input.cookie);
        assert.equal(input.cookie.length, 32);
        if (input.command === 'GETINFO status/bootstrap-phase') {
          return { code: 250, lines: ['status/bootstrap-phase=NOTICE BOOTSTRAP PROGRESS=100 TAG=done SUMMARY="Done"'] };
        }
        if (input.command === 'GETINFO ns/all') {
          return {
            code: 250,
            lines: ['ns/all='],
            data: [
              `r chicago ${identity(FP_US)} digest 2026-08-12 12:00:00 203.0.113.21 9001 0`,
              's Exit Fast Guard Running Stable Valid',
              `r berlin ${identity(FP_DE)} digest 2026-08-12 12:00:00 198.51.100.20 9001 0`,
              's Exit Fast Running Stable Valid',
            ].join('\n'),
          };
        }
        if (input.command.startsWith('SETCONF ExitNodes=$')) {
          selectedFingerprint.set(input.controlPort, input.command.match(/\$([A-F0-9]{40})/)?.[1] || FP_US);
          return { code: 250, lines: ['OK'] };
        }
        if (input.command === 'SIGNAL NEWNYM') return { code: 250, lines: ['OK'] };
        if (input.command === 'GETINFO circuit-status') {
          const fingerprint = selectedFingerprint.get(input.controlPort) || FP_US;
          return { code: 250, lines: ['circuit-status='], data: `9 BUILT $AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA,$${fingerprint} BUILD_FLAGS=IS_INTERNAL PURPOSE=GENERAL` };
        }
        if (input.command === 'SIGNAL SHUTDOWN') {
          childrenByControlPort.get(input.controlPort)?.gracefulExit();
          return { code: 250, lines: ['OK'] };
        }
        throw new Error(`unexpected control command: ${input.command}`);
      },
      async directJson(input) {
        assert.equal(input.hostname, 'ipwho.is');
        if (stallDirect) {
          stalledDirectStartedResolve();
          return await new Promise((resolve, reject) => {
            releaseStalledDirect = () => resolve({ success: true, ip: '198.51.100.200', country_code: 'DE', city: 'Berlin' });
            input.signal?.addEventListener('abort', () => reject(input.signal.reason || new Error('tor_host_stopped')), { once: true });
          });
        }
        return { success: true, ip: '198.51.100.200', country_code: 'DE', city: 'Berlin' };
      },
      async routedJson(input) {
        assert.equal(input.username.length > 10, true);
        assert.equal(input.password.length > 10, true);
        if (input.hostname === 'check.torproject.org') return { IsTor: true, IP: '203.0.113.20' };
        if (input.hostname === 'ipwho.is') {
          assert.equal(input.pathname, '/203.0.113.20', 'city witness must target the exact Tor Check egress IP');
          return { success: true, ip: '203.0.113.20', country_code: 'US', city: 'Chicago' };
        }
        throw new Error(`unexpected routed host: ${input.hostname}`);
      },
    },
  });

  const candidates = await host.listCandidateRelays();
  assert.deepEqual(candidates.map((candidate) => candidate.countryCode), ['US', 'DE']);
  assert.equal(candidates[0].fingerprint, FP_US);

  const discoveryProof = await host.proveCandidate(candidates[0]);
  assert.equal(discoveryProof.torCheck.isTor, true);
  assert.equal(discoveryProof.control.bootstrapProgress, 100);
  assert.equal(discoveryProof.control.relayFingerprint, FP_US);
  assert.notEqual(candidates[0].address, discoveryProof.torCheck.publicIp,
    'fixture must prove OR address and routed egress IP can differ');
  assert.equal(discoveryProof.cityWitness.city, 'Chicago');
  assert.equal(discoveryProof.target.city, 'Chicago');

  const firstDiscovery = spawnReceipts.find((receipt) => receipt.ownedDirectory.includes(`${path.sep}discovery${path.sep}`));
  assert.ok(firstDiscovery, 'discovery child receipt missing');
  firstDiscovery.child.gracefulExit();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(host.getPublicState().discovery, false, 'dead discovery child remained public');
  await assert.rejects(host.listCandidateRelays(), /backoff/);
  clock += 1_001;
  assert.equal((await host.listCandidateRelays()).length, 2, 'discovery did not restart after bounded backoff');

  const cityHandle = await host.startProfile({
    profileId: 'agent-city',
    stickySessionId: 'sticky-city',
    target: {
      kind: 'city',
      countryCode: 'US',
      city: 'Chicago',
      relayFingerprint: FP_US,
      publicIp: '203.0.113.20',
    },
  });
  const direct = await host.probeDirect({ profileId: 'agent-city' });
  const cityProof = await host.probeProfile({
    profileId: 'agent-city',
    stickySessionId: 'sticky-city',
    target: {
      kind: 'city',
      countryCode: 'US',
      city: 'Chicago',
      relayFingerprint: FP_US,
      publicIp: '203.0.113.20',
    },
    handle: cityHandle,
    direct,
  });
  assert.equal(cityProof.direct.publicIp, '198.51.100.200');
  assert.equal(cityProof.torCheck.publicIp, '203.0.113.20');
  assert.equal(cityProof.control.countryCode, 'US');
  assert.equal(cityProof.cityWitness.publicIp, cityProof.torCheck.publicIp);

  const countryHandle = await host.startProfile({
    profileId: 'agent-country',
    stickySessionId: 'sticky-country',
    target: { kind: 'country', countryCode: 'US' },
  });
  const countryReceipt = spawnReceipts.find((receipt) => receipt.child.pid === countryHandle.pid);
  assert.match(countryReceipt.config, /^ExitNodes \{us\}$/m);
  const countryProof = await host.probeProfile({
    profileId: 'agent-country',
    stickySessionId: 'sticky-country',
    target: { kind: 'country', countryCode: 'US' },
    handle: countryHandle,
    direct: await host.probeDirect({ profileId: 'agent-country' }),
  });
  assert.equal(countryProof.cityWitness, undefined);
  assert.equal(countryProof.control.countryCode, 'US');

  assert.deepEqual(host.getPublicState(), { profiles: 2, discovery: true, children: 3, boots: 0, queuedBoots: 0 });
  await Promise.all([cityHandle.stop(), countryHandle.stop()]);
  assert.equal(existsSync(cityHandle.dataDirectory), false);
  assert.equal(existsSync(countryHandle.dataDirectory), false);

  const crashHandle = await host.startProfile({
    profileId: 'agent-crash',
    stickySessionId: 'sticky-crash',
    target: { kind: 'country', countryCode: 'US' },
  });
  assert.equal(typeof crashHandle.onUnexpectedExit, 'function', 'profile handle cannot report unexpected Tor exit');
  const unexpectedReasons = [];
  crashHandle.onUnexpectedExit((reason) => unexpectedReasons.push(reason));
  const crashReceipt = spawnReceipts.find((receipt) => receipt.child.pid === crashHandle.pid);
  crashReceipt.child.gracefulExit();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(unexpectedReasons, ['tor_process_exited_unexpected']);
  assert.equal(host.getPublicState().profiles, 0, 'dead profile remained in live profile count');
  await crashHandle.stop();
  assert.equal(existsSync(crashHandle.dataDirectory), false);
  await assert.rejects(host.startProfile({
    profileId: 'agent-crash',
    stickySessionId: 'sticky-crash-retry',
    target: { kind: 'country', countryCode: 'US' },
  }), /backoff/);
  clock += 1_001;
  const retryHandle = await host.startProfile({
    profileId: 'agent-crash',
    stickySessionId: 'sticky-crash-retry-proven',
    target: { kind: 'country', countryCode: 'US' },
  });
  assert.notEqual(retryHandle.runtimeId, crashHandle.runtimeId);
  const retryDirect = await host.probeDirect({ profileId: 'agent-crash' });
  const retryProof = await host.probeProfile({
    profileId: 'agent-crash',
    stickySessionId: 'sticky-crash-retry-proven',
    target: { kind: 'country', countryCode: 'US' },
    handle: retryHandle,
    direct: retryDirect,
  });
  assert.equal(retryProof.torCheck.isTor, true);
  assert.equal(retryProof.control.bootstrapProgress, 100);
  await retryHandle.stop();

  stallDirect = true;
  const stalledProof = host.proveCandidate(candidates[0]);
  await Promise.race([
    stalledDirectStarted,
    new Promise((_, reject) => setTimeout(() => reject(new Error('stalled proof did not start')), 200)),
  ]);
  const shutdownStartedAt = performance.now();
  const shutdown = host.shutdown();
  let shutdownTimer;
  let settlements;
  try {
    settlements = await Promise.race([
      Promise.allSettled([shutdown, stalledProof]),
      new Promise((_, reject) => {
        shutdownTimer = setTimeout(() => reject(new Error('host shutdown cancellation exceeded 300ms')), 300);
      }),
    ]);
  } finally {
    if (shutdownTimer) clearTimeout(shutdownTimer);
    releaseStalledDirect?.();
  }
  assert.equal(settlements[0].status, 'fulfilled', 'host shutdown rejected under its deadline');
  assert.equal(settlements[1].status, 'rejected', 'aborted proof unexpectedly completed after shutdown');
  assert.match(String(settlements[1].reason?.message || settlements[1].reason), /stopped|abort/i,
    'active proof did not expose the shutdown cancellation reason');
  assert.ok(performance.now() - shutdownStartedAt < 300, 'host shutdown crossed its declared fixture deadline');
  assert.deepEqual(host.getPublicState(), { profiles: 0, discovery: false, children: 0, boots: 0, queuedBoots: 0 });
  assert.equal(treeKills, 1, 'shutdown must force-reap exactly the discovery child that owns the aborted proof');
  assert.ok(spawnReceipts.every((receipt) => receipt.child.exitCode !== null), 'shutdown left a Tor child alive');
  await assert.rejects(host.listCandidateRelays(), /stopped|abort/i, 'host accepted catalog work after shutdown');
  await assert.rejects(host.startProfile({
    profileId: 'after-shutdown', stickySessionId: 'after-shutdown', target: { kind: 'country', countryCode: 'US' },
  }), /stopped|abort/i, 'host spawned a profile after shutdown');
  assert.ok(spawnReceipts.every((receipt) => receipt.child.exitCode !== null), 'post-shutdown call revived a Tor child');
  assert.ok(controlCookies.length >= 8);

  const parsedGeoip = runtime.parseTorGeoIpFile(`${ipv4Number('203.0.113.0')},${ipv4Number('203.0.113.255')},US`);
  const parsedConsensus = runtime.parseTorNetworkStatus({
    value: `r chicago ${identity(FP_US)} digest 2026-08-12 12:00:00 203.0.113.20 9001 0\ns Exit Running Valid`,
    geoipRanges: parsedGeoip,
    observedAt: 1_786_540_000_000,
  });
  assert.equal(parsedConsensus.length, 1);
  assert.equal(parsedConsensus[0].fingerprint, FP_US);

  console.log(`check-free-tor-route-host: PASS (control-cookie auth, live consensus, country and city routes, isolated profiles, crash backoff, cancellable bounded zero-leak stop; ${spawnReceipts.length} bounded children)`);
} finally {
  await loaded.dispose();
  rmSync(scratch, { recursive: true, force: true });
}
