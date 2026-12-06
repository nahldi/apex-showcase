#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureProcessIdentity, createCommandTokenIdentity, killOwnedProcessTreeAsync, sameProcessIdentity } from './lib/owned-process.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wrapper = path.join(root, 'scripts', 'lib', 'owned-guard-wrapper.mjs');
fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const fixtureRoot = fs.mkdtempSync(path.join(root, 'release', '.guard-verifier-benchmark-'));
const fixture = path.join(fixtureRoot, 'noop.mjs');
const relativeFixture = path.relative(root, fixture);
const ownerToken = 'cd'.repeat(24);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function timedStart(args) {
  const started = performance.now();
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  assert.equal(result.status, 0, result.stderr || `child exit ${result.status}`);
  return performance.now() - started;
}

function waitForChildClose(child, timeoutMs = 6500) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener('close', onClose);
      if (error) reject(error);
      else resolve();
    };
    const onClose = () => finish();
    const timer = setTimeout(() => finish(new Error('owned wrapper did not close within the bounded teardown window')), timeoutMs);
    child.once('close', onClose);
    if (child.exitCode !== null || child.signalCode !== null) finish();
  });
}

try {
  fs.writeFileSync(fixture, [
    "if (process.env.APEX_GUARD_BENCH_HOLD === '1') {",
    "  console.log('READY');",
    '  setTimeout(() => process.exit(2), 5000);',
    '  setInterval(() => {}, 1000);',
    '} else {',
    '  process.exitCode = 0;',
    '}',
    '',
  ].join('\n'), 'utf8');
  timedStart([relativeFixture]);
  timedStart([wrapper, `--apex-owner-token=${ownerToken}`, relativeFixture]);
  const direct = Array.from({ length: 9 }, () => timedStart([relativeFixture]));
  const wrapped = Array.from({ length: 9 }, () => timedStart([wrapper, `--apex-owner-token=${ownerToken}`, relativeFixture]));
  const directMedian = median(direct);
  const wrappedMedian = median(wrapped);
  let identityMedian = 0;
  if (process.platform === 'win32') {
    const probes = [];
    for (let index = 0; index < 3; index += 1) {
      const started = performance.now();
      assert.ok(captureProcessIdentity(process.pid), 'Windows identity probe returned no identity');
      probes.push(performance.now() - started);
    }
    identityMedian = median(probes);
    const held = spawn(process.execPath, [wrapper, `--apex-owner-token=${ownerToken}`, relativeFixture], {
      cwd: root,
      env: { ...process.env, APEX_GUARD_BENCH_HOLD: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const heldIdentity = createCommandTokenIdentity(held.pid, ownerToken, process.execPath);
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('owned wrapper did not become ready')), 3000);
        held.stdout.on('data', (chunk) => {
          if (!String(chunk).includes('READY')) return;
          clearTimeout(timer);
          resolve();
        });
        held.once('error', reject);
      });
      const live = captureProcessIdentity(held.pid);
      assert.ok(sameProcessIdentity(heldIdentity, live), 'real Windows command line did not preserve the exact owner token');
      const killed = await killOwnedProcessTreeAsync(heldIdentity, { platform: 'win32' });
      assert.equal(killed.killed, true, killed.reason || 'owned wrapper tree was not reaped');
      await waitForChildClose(held);
    } finally {
      if (held.exitCode === null && held.signalCode === null) {
        try { await killOwnedProcessTreeAsync(heldIdentity, { platform: 'win32' }); } catch {}
        await waitForChildClose(held);
      }
    }
  }
  console.log(`check-guard-verifier-benchmark: PASS directMedianMs=${directMedian.toFixed(1)} wrappedMedianMs=${wrappedMedian.toFixed(1)} identityMedianMs=${identityMedian.toFixed(1)}`);
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
