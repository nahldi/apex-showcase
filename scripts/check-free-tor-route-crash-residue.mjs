#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-tor-residue-'));
const userDataPath = path.join(scratch, 'user-data');
const runtimeRoot = path.join(userDataPath, 'tor-routes');
const profileKey = 'a'.repeat(24);
const discoveryKey = 'b'.repeat(24);
const deadId = '10000000-0000-4000-8000-000000000001';
const liveId = '10000000-0000-4000-8000-000000000002';
const malformedId = 'not-a-runtime-id';
const deadRoot = path.join(runtimeRoot, 'profiles', profileKey, deadId);
const liveRoot = path.join(runtimeRoot, 'discovery', discoveryKey, liveId);
const malformedRoot = path.join(runtimeRoot, 'profiles', profileKey, malformedId);
const emptyPartialId = '10000000-0000-4000-8000-000000000003';
const emptyPartialRoot = path.join(runtimeRoot, 'profiles', profileKey, emptyPartialId);
const sentinelRoot = path.join(scratch, 'outside');

function owner(root, value) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, '.apex-tor-owner-v1.json'), JSON.stringify(value));
  fs.writeFileSync(path.join(root, 'state.bin'), Buffer.alloc(64));
}

try {
  owner(deadRoot, { schemaVersion: 1, bootId: 'old-boot', pid: 41001, processToken: 'dead-token', createdAtMs: 1 });
  owner(liveRoot, { schemaVersion: 1, bootId: 'other-live-boot', pid: 41002, processToken: 'live-token', createdAtMs: 1 });
  owner(malformedRoot, { schemaVersion: 1, bootId: 'old-boot', pid: 41003, processToken: 'dead-token', createdAtMs: 1 });
  fs.mkdirSync(emptyPartialRoot, { recursive: true });
  fs.mkdirSync(sentinelRoot, { recursive: true });
  fs.writeFileSync(path.join(sentinelRoot, 'sentinel.txt'), 'keep');

  const loaded = await bundleImport('electron/freeTorBrowserRouteRuntime.ts');
  assert.equal(typeof loaded.module.sweepFreeTorRuntimeResidue, 'function', 'Tor runtime must export crash-residue ownership sweep');
  const result = await loaded.module.sweepFreeTorRuntimeResidue({
    userDataPath,
    currentBootId: 'current-boot',
    nowMs: 1_786_540_000_000,
    isOwnerAlive(ownerValue) {
      return ownerValue.pid === 41002 && ownerValue.processToken === 'live-token';
    },
  });

  assert.equal(fs.existsSync(deadRoot), false, 'dead manifest-owned Tor root must be removed');
  assert.equal(fs.existsSync(liveRoot), true, 'live foreign-instance Tor root must survive');
  assert.equal(fs.existsSync(malformedRoot), true, 'malformed Tor root must survive fail-closed');
  assert.equal(fs.existsSync(emptyPartialRoot), false, 'empty manifest-first crash root is safe to reclaim');
  assert.equal(fs.readFileSync(path.join(sentinelRoot, 'sentinel.txt'), 'utf8'), 'keep', 'sweep must not touch outside sentinel');
  assert.equal(result.removedRoots, 2);
  assert.ok(result.preservedLive >= 1);
  assert.ok(result.skippedUnsafe >= 1);

  const source = fs.readFileSync('electron/freeTorBrowserRouteRuntime.ts', 'utf8');
  assert.match(source, /\.apex-tor-owner-v1\.json/);
  assert.match(source, /sweepFreeTorRuntimeResidue\s*\(/);
  assert.match(source, /const\s+residue\s*=\s*await\s+sweepResidue\(\)/);
  assert.match(source, /void\s+stopRuntime\(owned\)\.catch\(\(\)\s*=>\s*undefined\)/,
    'unexpected child exit must join the exact runtime stop and cleanup path');
  assert.match(source, /runtime\.stopPromise\s*\|\|=/,
    'runtime stop and directory cleanup must be single-flight');
  assert.match(source, /tor_runtime_storage_limit/,
    'new starts must fail closed when stale data cannot be proven below the fabric cap');
  assert.doesNotMatch(source, /residue\.skippedUnsafe\s*>\s*0\)\s*throw new Error\('tor_runtime_storage_unproven'/,
    'one preserved unknown root must not brick every future VPN profile forever');

  console.log('check-free-tor-route-crash-residue: PASS (dead owner cleanup, live and unsafe preservation, exit cleanup, storage admission)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
