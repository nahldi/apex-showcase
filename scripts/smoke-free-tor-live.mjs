#!/usr/bin/env node

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

import { bundleImport } from './check-context-conservation.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.join(import.meta.dirname, '..'));
const expectedArchiveSha256 = '6ac067402c7b4a3dc37887ed3754b3914b67fdc220c966190683e9ccf91abf0f';
const cacheRoot = path.join(root, '.cab-package', 'runtime-cache', 'dev-win32-x64', 'tor');
const archive = fs.readdirSync(cacheRoot, { recursive: true })
  .map((relative) => path.join(cacheRoot, String(relative)))
  .find((candidate) => candidate.endsWith('tor-expert-bundle-windows-x86_64-15.0.19.tar.gz'));

if (!archive || !fs.statSync(archive).isFile()) throw new Error('Pinned Tor Expert Bundle cache is missing');
const archiveHash = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
assert.equal(archiveHash, expectedArchiveSha256, 'cached Tor archive digest changed');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-free-tor-live-'));
let host;
let bundled;
try {
  execFileSync('tar.exe', ['-xf', archive, '-C', scratch], { windowsHide: true, stdio: 'pipe' });
  bundled = await bundleImport('electron/freeTorBrowserRouteRuntime.ts');
  host = bundled.module.createFreeTorBrowserRouteHost({
    userDataPath: path.join(scratch, 'user-data'),
    torBundleDirectory: scratch,
    async treeKill(child) {
      const pid = Number(child?.pid);
      if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Tor smoke child PID is invalid');
      await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined);
    },
    getProcessRssBytes() { return 0; },
    bootstrapTimeoutMs: 120_000,
    networkTimeoutMs: 30_000,
    resourcePollMs: 15_000,
  });

  const direct = await host.probeDirect({ profileId: 'live-country' });
  const target = { kind: 'country', countryCode: 'US' };
  const profile = await host.startProfile({ profileId: 'live-country', target });
  const proof = await host.probeProfile({ profileId: 'live-country', target, handle: profile, direct });
  assert.equal(proof.torCheck.isTor, true);
  assert.notEqual(proof.torCheck.publicIp, direct.publicIp);
  assert.equal(proof.control.bootstrapProgress, 100);
  assert.equal(proof.control.countryCode, 'US');
  assert.equal(proof.control.exitIp, proof.torCheck.publicIp);

  const candidates = await host.listCandidateRelays();
  assert.ok(candidates.length > 0, 'live Tor consensus returned no supported exit candidates');
  let cityProof;
  let cityFailure = '';
  for (const candidate of candidates.slice(0, 8)) {
    try {
      cityProof = await host.proveCandidate(candidate);
      break;
    } catch (error) {
      cityFailure = error instanceof Error ? error.message : String(error);
    }
  }
  assert.ok(cityProof, `no fresh city candidate proved through Tor: ${cityFailure}`);
  assert.equal(cityProof.torCheck.isTor, true);
  assert.ok(cityProof.cityWitness?.city);
  assert.equal(cityProof.cityWitness?.publicIp, cityProof.torCheck.publicIp);

  console.log(JSON.stringify({
    ok: true,
    archiveSha256: archiveHash,
    directIp: direct.publicIp,
    routedIp: proof.torCheck.publicIp,
    routedCountryCode: proof.control.countryCode,
    city: cityProof.cityWitness.city,
    cityCountryCode: cityProof.cityWitness.countryCode,
    relayFingerprint: cityProof.control.relayFingerprint,
  }));
} finally {
  await host?.shutdown().catch(() => undefined);
  await bundled?.dispose().catch(() => undefined);
  fs.rmSync(scratch, { recursive: true, force: true });
  assert.equal(fs.existsSync(scratch), false, 'Tor live smoke scratch was not removed');
}
