import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-storage-bounds-'));
let passed = 0;

function ok(name, fn) {
  const result = fn();
  if (result && typeof result.then === 'function') {
    return result.then(() => { passed += 1; console.log(`  ok: ${name}`); });
  }
  passed += 1;
  console.log(`  ok: ${name}`);
}

function age(file, now, deltaMs) {
  const at = new Date(now - deltaMs);
  fs.utimesSync(file, at, at);
}

async function compile(source, outfile) {
  await build({ entryPoints: [source], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

try {
  const hygiene = await compile(
    path.join(root, 'electron', 'apexOwnedStateHygiene.ts'),
    path.join(scratch, 'apexOwnedStateHygiene.mjs'),
  );
  const sandbox = await compile(
    path.join(root, 'electron', 'sandboxBridge.ts'),
    path.join(scratch, 'sandboxBridge.mjs'),
  );

  const now = Date.now();
  const tempRoot = path.join(scratch, 'temp');
  const userDataRoot = path.join(scratch, 'userData');
  const crashReportsRoot = path.join(scratch, 'crash');
  const executableRoot = path.join(scratch, 'program');
  const outsideRoot = path.join(scratch, 'outside');
  for (const dir of [tempRoot, userDataRoot, crashReportsRoot, executableRoot, outsideRoot]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const cleanupInput = { tempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false };

  const deadOwned = path.join(tempRoot, 'cab-dxt-preview-dead');
  fs.mkdirSync(deadOwned);
  fs.writeFileSync(path.join(deadOwned, 'payload.txt'), 'owned');
  hygiene.writeApexTransientOwnershipManifest(deadOwned, { ownerPid: 99001, createdAtMs: now - 1000 });
  const deadOwnedFile = path.join(tempRoot, 'apex-embed-shot-dead.png');
  hygiene.writeApexTransientOwnershipManifest(deadOwnedFile, { ownerPid: 99001, createdAtMs: now - 1000, kind: 'file' });
  fs.writeFileSync(deadOwnedFile, 'image');
  hygiene.cleanupApexOwnedState(cleanupInput);
  await ok('dead manifest-owned transient root is removed without an age wait', () => {
    assert.equal(fs.existsSync(deadOwned), false);
    assert.equal(fs.existsSync(deadOwnedFile), false);
    assert.equal(fs.existsSync(path.join(tempRoot, '.apex-embed-shot-dead.png.apex-owned-transient.json')), false);
  });

  const foreign = path.join(tempRoot, 'cab-dxt-preview-foreign');
  const selfTestNearMatch = path.join(tempRoot, 'apex-smoke-selftest-1700000000000-user');
  const liveOwned = path.join(tempRoot, 'cab-plugin-update-live');
  fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, 'keep.txt'), 'foreign');
  fs.mkdirSync(selfTestNearMatch);
  fs.writeFileSync(path.join(selfTestNearMatch, 'keep.txt'), 'near match');
  age(selfTestNearMatch, now, 8 * 60 * 60_000);
  fs.mkdirSync(liveOwned);
  hygiene.writeApexTransientOwnershipManifest(liveOwned, { ownerPid: 777, createdAtMs: now - 24 * 60 * 60_000 });
  hygiene.cleanupApexOwnedState({ ...cleanupInput, isProcessAlive: (pid) => pid === 777 });
  await ok('same-prefix foreign root and live manifest owner both survive', () => {
    assert.equal(fs.readFileSync(path.join(foreign, 'keep.txt'), 'utf8'), 'foreign');
    assert.equal(fs.readFileSync(path.join(selfTestNearMatch, 'keep.txt'), 'utf8'), 'near match');
    assert.equal(fs.existsSync(liveOwned), true);
  });

  const outsideSentinel = path.join(outsideRoot, 'sentinel.txt');
  fs.writeFileSync(outsideSentinel, 'outside');
  const reparseOwned = path.join(tempRoot, 'apex-smoke-selftest-1699999999998');
  fs.mkdirSync(reparseOwned);
  fs.writeFileSync(path.join(reparseOwned, 'ordinary.txt'), 'remove me');
  fs.symlinkSync(outsideRoot, path.join(reparseOwned, 'foreign-link'), process.platform === 'win32' ? 'junction' : 'dir');
  age(reparseOwned, now, 8 * 60 * 60_000);
  hygiene.cleanupApexOwnedState(cleanupInput);
  await ok('exact legacy self-test cleanup never follows or removes a foreign reparse point', () => {
    assert.equal(fs.readFileSync(outsideSentinel, 'utf8'), 'outside');
    assert.equal(fs.existsSync(path.join(reparseOwned, 'foreign-link')), true);
    assert.equal(fs.existsSync(path.join(reparseOwned, 'ordinary.txt')), false);
  });

  const largeOwned = path.join(tempRoot, 'apex-smoke-selftest-1700000000000');
  fs.mkdirSync(largeOwned);
  for (let index = 0; index < 10_250; index += 1) {
    fs.writeFileSync(path.join(largeOwned, `f-${String(index).padStart(5, '0')}`), 'x');
  }
  age(largeOwned, now, 8 * 60 * 60_000);
  const firstLarge = hygiene.cleanupApexOwnedState(cleanupInput);
  const existsAfterFirst = fs.existsSync(largeOwned);
  let cleanupPasses = 1;
  while (fs.existsSync(largeOwned) && cleanupPasses < 8) {
    hygiene.cleanupApexOwnedState(cleanupInput);
    cleanupPasses += 1;
  }
  await ok('oversized legacy self-test trees make bounded progress and finish on later passes', () => {
    assert.equal(existsAfterFirst, true, 'first bounded pass unexpectedly removed the oversized tree');
    assert.ok(firstLarge.removedEntries > 0, 'first bounded pass made no progress');
    assert.equal(fs.existsSync(largeOwned), false, `tree remained after ${cleanupPasses} passes`);
  });

  const legacyMobile = path.join(tempRoot, 'apex-mobile-optic-1699999999999');
  fs.mkdirSync(legacyMobile);
  fs.writeFileSync(path.join(legacyMobile, 'Cookies'), 'legacy');
  age(legacyMobile, now, 8 * 60 * 60_000);
  age(path.join(legacyMobile, 'Cookies'), now, 8 * 60 * 60_000);
  hygiene.cleanupApexOwnedState(cleanupInput);
  await ok('stale legacy apex-mobile-optic profile is reclaimed without a manifest', () => {
    assert.equal(fs.existsSync(legacyMobile), false);
  });

  const limits = sandbox.SANDBOX_STORAGE_LIMITS;
  await ok('sandbox limits are exact and match product bounds', () => {
    assert.deepEqual(limits, {
      workspaceBytes: 4 * 1024 ** 3,
      workspaceEntries: 250_000,
      globalBytes: 12 * 1024 ** 3,
      freeBytesFloor: 10 * 1024 ** 3,
    });
    const sandboxSource = fs.readFileSync(path.join(root, 'electron', 'sandboxBridge.ts'), 'utf8');
    assert.match(sandboxSource, /quotaFreeCheckIntervalMs[\s\S]{0,500}: 500;/, 'production free-space cadence drifted');
    assert.match(sandboxSource, /quotaInventoryIntervalMs[\s\S]{0,500}: 60_000;/, 'production full inventory cadence is too aggressive');
  });

  const sandboxRoot = path.join(scratch, 'sandbox');
  const workspace = path.join(scratch, 'workspace-a');
  const baseInventory = {
    workspaceBytes: limits.workspaceBytes - 1,
    workspaceEntries: limits.workspaceEntries - 1,
    globalBytes: limits.globalBytes - 1,
    globalEntries: limits.workspaceEntries - 1,
    freeBytes: limits.freeBytesFloor + 1,
  };
  let inventory = { ...baseInventory };
  const bridge = new sandbox.SandboxBridge({ scratchRoot: sandboxRoot, inventory: () => inventory });
  await bridge.assertStorageAdmission(workspace);
  await ok('sandbox admission rejects each byte, entry, global, and free-space boundary', async () => {
    const rejected = async (patch, code) => {
      inventory = { ...baseInventory, ...patch };
      await assert.rejects(() => bridge.assertStorageAdmission(workspace), (error) => error?.code === code);
    };
    await rejected({ workspaceBytes: limits.workspaceBytes }, 'workspace-bytes');
    await rejected({ workspaceEntries: limits.workspaceEntries }, 'workspace-entries');
    await rejected({ globalBytes: limits.globalBytes }, 'global-bytes');
    await rejected({ freeBytes: limits.freeBytesFloor }, 'free-space');
  });

  let timeoutBridge;
  let timeoutExecStarted = false;
  let scopedKillSeen = false;
  let rmDuringScopedKill = false;
  const timeoutDockerCalls = [];
  const timeoutBridgeRunner = async (args) => {
    timeoutDockerCalls.push([...args]);
    if (args[0] === 'version') return { stdout: '29.2.1|linux|desktop-linux', stderr: '', code: 0, timedOut: false };
    if (args[0] === 'context') return { stdout: 'npipe:////./pipe/dockerDesktopLinuxEngine', stderr: '', code: 0, timedOut: false };
    if (args[0] === 'exec' && args.includes('-w') && args.includes('/workspace')) {
      timeoutExecStarted = true;
      return { stdout: '', stderr: 'docker exec cli timed out', code: -1, timedOut: true };
    }
    if (args[0] === 'exec' && args[1] === '-e' && String(args[2] || '').startsWith('APEX_SBX_TAG=')) {
      scopedKillSeen = true;
      for (const activity of timeoutBridge.containerActivity.values()) activity.lastActivityAt = Date.now() - 120_000;
      await timeoutBridge.reapIdle(60_000);
      return { stdout: '', stderr: '', code: 0, timedOut: false };
    }
    if (args[0] === 'rm' && scopedKillSeen) rmDuringScopedKill = true;
    return { stdout: '', stderr: '', code: 0, timedOut: false };
  };
  timeoutBridge = new sandbox.SandboxBridge({
    scratchRoot: path.join(scratch, 'timeout-sandbox'),
    inventory: () => ({ ...baseInventory }),
    dockerRunner: timeoutBridgeRunner,
  });
  const timeoutResult = await timeoutBridge.exec('long-running-command', { workspaceDir: workspace, timeoutMs: 1000 });
  await ok('timed-out docker exec runs the scoped in-container kill before ownership clears', () => {
    assert.equal(timeoutExecStarted, true, 'fixture never exercised the docker exec timeout path');
    assert.equal(timeoutResult?.timedOut, true, 'sandbox exec did not report the CLI timeout');
    assert.equal(scopedKillSeen, true, 'timeout did not invoke the tagged scoped kill');
    assert.equal(rmDuringScopedKill, false, 'ownership cleared early enough for idle reap to remove the shared container');
    assert.ok(
      timeoutDockerCalls.some((args) => args[0] === 'exec'
        && args[1] === '-e'
        && String(args[2] || '').startsWith('APEX_SBX_TAG=')
        && String(args.at(-1) || '').includes('pgrep -f "$APEX_SBX_TAG"')),
      'scoped timeout cleanup did not target the tagged process tree',
    );
    assert.equal(timeoutDockerCalls.some((args) => args[0] === 'rm' && args.includes('long-running-command')), false);
  });

  let activeMonitorReads = 0;
  let settleActiveExec;
  const activeDockerCalls = [];
  let activeRunStarted = false;
  let activeBreachRemovalAttempts = 0;
  const activeDockerRunner = async (args) => {
    activeDockerCalls.push([...args]);
    if (args[0] === 'version') return { stdout: '29.2.1|linux|desktop-linux', stderr: '', code: 0, timedOut: false };
    if (args[0] === 'context') return { stdout: 'npipe:////./pipe/dockerDesktopLinuxEngine', stderr: '', code: 0, timedOut: false };
    if (args[0] === 'run') activeRunStarted = true;
    if (args[0] === 'rm' && activeRunStarted) {
      activeBreachRemovalAttempts += 1;
      if (activeBreachRemovalAttempts === 1) return { stdout: '', stderr: 'transient remove failure', code: 1, timedOut: false };
      settleActiveExec?.({ stdout: '', stderr: 'container removed', code: 137, timedOut: false });
    }
    if (args[0] === 'exec') {
      return new Promise((resolve) => { settleActiveExec = resolve; });
    }
    return { stdout: '', stderr: '', code: 0, timedOut: false };
  };
  const activeBridge = new sandbox.SandboxBridge({
    scratchRoot: path.join(scratch, 'active-sandbox'),
    inventory: () => ({ ...baseInventory }),
    monitorInventory: (_root, keys) => {
      activeMonitorReads += 1;
      const crossed = activeMonitorReads >= 2;
      return {
        workspaces: new Map([...keys].map((key) => [key, {
          workspaceBytes: crossed ? limits.workspaceBytes : baseInventory.workspaceBytes,
          workspaceEntries: baseInventory.workspaceEntries,
        }])),
        globalBytes: baseInventory.globalBytes,
        globalEntries: baseInventory.globalEntries,
        freeBytes: baseInventory.freeBytes,
        complete: true,
      };
    },
    freeSpace: () => baseInventory.freeBytes,
    dockerRunner: activeDockerRunner,
    quotaFreeCheckIntervalMs: 1,
    quotaInventoryIntervalMs: 1,
  });
  let activeQuotaError;
  try { await activeBridge.exec('write-until-stopped', { workspaceDir: workspace, timeoutMs: 5000 }); }
  catch (error) { activeQuotaError = error; }
  await ok('active exec crossing a storage bound loses its exact owned container and fails closed', () => {
    assert.equal(activeQuotaError?.code, 'workspace-bytes');
    const removals = activeDockerCalls.filter((args) => args[0] === 'rm');
    assert.ok(removals.length >= 3 && removals.some((args) => args[1] === '-f' && /^apex-sbx-/.test(args[2])), 'owned container removal was not retried after a transient failure');
    assert.ok(activeMonitorReads >= 2, 'quota was not checked after command start');
  });

  let detachedMonitorReads = 0;
  let detachedFreeReads = 0;
  let detachedRunStarted = false;
  const detachedDockerCalls = [];
  const detachedBridge = new sandbox.SandboxBridge({
    scratchRoot: path.join(scratch, 'detached-sandbox'),
    inventory: () => ({ ...baseInventory }),
    monitorInventory: (_root, keys) => {
      detachedMonitorReads += 1;
      const crossed = detachedMonitorReads >= 2;
      return {
        workspaces: new Map([...keys].map((key) => [key, {
          workspaceBytes: crossed ? limits.workspaceBytes : baseInventory.workspaceBytes,
          workspaceEntries: baseInventory.workspaceEntries,
        }])),
        globalBytes: baseInventory.globalBytes,
        globalEntries: baseInventory.globalEntries,
        freeBytes: baseInventory.freeBytes,
        complete: true,
      };
    },
    freeSpace: () => { detachedFreeReads += 1; return baseInventory.freeBytes; },
    dockerRunner: async (args) => {
      detachedDockerCalls.push([...args]);
      if (args[0] === 'version') return { stdout: '29.2.1|linux|desktop-linux', stderr: '', code: 0, timedOut: false };
      if (args[0] === 'context') return { stdout: 'npipe:////./pipe/dockerDesktopLinuxEngine', stderr: '', code: 0, timedOut: false };
      if (args[0] === 'run') detachedRunStarted = true;
      return { stdout: args[0] === 'exec' ? 'detached writer started' : '', stderr: '', code: 0, timedOut: false };
    },
    quotaFreeCheckIntervalMs: 1,
    quotaInventoryIntervalMs: 100,
  });
  const detachedResult = await detachedBridge.exec('spawn-detached-writer-and-return', { workspaceDir: workspace, timeoutMs: 5000 });
  for (let attempt = 0; attempt < 100 && detachedDockerCalls.filter((args) => args[0] === 'rm').length < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  await ok('persistent deduplicated monitor stops a detached writer after its exec returns', () => {
    assert.equal(detachedResult?.code, 0, 'foreground exec did not return before the detached breach');
    const removals = detachedDockerCalls.filter((args) => args[0] === 'rm');
    assert.ok(detachedRunStarted && removals.length >= 2 && removals.some((args) => args[1] === '-f' && /^apex-sbx-/.test(args[2])), 'detached writer container survived');
    assert.equal(detachedMonitorReads, 2, 'full inventory cadence was not bounded');
    assert.ok(detachedFreeReads > detachedMonitorReads, 'cheap free-space probes did not outnumber full inventories');
  });

  let teardownMonitorReads = 0;
  const teardownDockerCalls = [];
  const teardownBridge = new sandbox.SandboxBridge({
    scratchRoot: path.join(scratch, 'teardown-sandbox'),
    inventory: () => ({ ...baseInventory }),
    monitorInventory: (_root, keys) => {
      teardownMonitorReads += 1;
      return {
        workspaces: new Map([...keys].map((key) => [key, {
          workspaceBytes: baseInventory.workspaceBytes,
          workspaceEntries: baseInventory.workspaceEntries,
        }])),
        globalBytes: baseInventory.globalBytes,
        globalEntries: baseInventory.globalEntries,
        freeBytes: baseInventory.freeBytes,
        complete: true,
      };
    },
    freeSpace: () => baseInventory.freeBytes,
    dockerRunner: async (args) => {
      teardownDockerCalls.push([...args]);
      if (args[0] === 'version') return { stdout: '29.2.1|linux|desktop-linux', stderr: '', code: 0, timedOut: false };
      if (args[0] === 'context') return { stdout: 'npipe:////./pipe/dockerDesktopLinuxEngine', stderr: '', code: 0, timedOut: false };
      return { stdout: '', stderr: '', code: 0, timedOut: false };
    },
    quotaFreeCheckIntervalMs: 60_000,
    quotaInventoryIntervalMs: 60_000,
  });
  await teardownBridge.exec('return-immediately', { workspaceDir: workspace, timeoutMs: 5000 });
  await Promise.race([
    teardownBridge.teardownAll(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('teardown did not wake its storage monitor')), 1000)),
  ]);
  await ok('teardown wakes and joins exactly one persistent monitor', () => {
    assert.equal(teardownMonitorReads, 1, 'duplicate storage monitors were running');
    assert.ok(teardownDockerCalls.some((args) => args[0] === 'rm' && args[1] === '-f'), 'teardown did not remove its exact owned container');
  });

  const resetRoot = path.join(scratch, 'reset-sandbox');
  const resetBridge = new sandbox.SandboxBridge({
    scratchRoot: resetRoot,
    dockerRunner: async () => ({ stdout: '', stderr: 'docker unavailable', code: 1, timedOut: false }),
  });
  const targetKey = sandbox.sandboxWorkspaceKey(workspace);
  const otherKey = sandbox.sandboxWorkspaceKey(path.join(scratch, 'workspace-b'));
  const targetScratch = path.join(resetRoot, targetKey);
  const otherScratch = path.join(resetRoot, otherKey);
  fs.mkdirSync(targetScratch, { recursive: true });
  fs.mkdirSync(otherScratch, { recursive: true });
  fs.writeFileSync(path.join(targetScratch, 'delete.txt'), 'delete');
  fs.writeFileSync(path.join(otherScratch, 'keep.txt'), 'keep');
  fs.symlinkSync(outsideRoot, path.join(targetScratch, 'outside-link'), process.platform === 'win32' ? 'junction' : 'dir');
  const actualInventory = await resetBridge.storageStatus(workspace);
  const reset = await resetBridge.resetWorkspace(workspace);
  await ok('explicit reset removes exactly one scratch root without following links', () => {
    assert.equal(actualInventory.workspaceEntries, 2, 'workspace root itself was counted as scratch content');
    assert.ok(actualInventory.workspaceBytes >= Buffer.byteLength('delete'));
    assert.equal(reset.ok, true);
    assert.equal(fs.existsSync(targetScratch), false);
    assert.equal(fs.readFileSync(path.join(otherScratch, 'keep.txt'), 'utf8'), 'keep');
    assert.equal(fs.readFileSync(outsideSentinel, 'utf8'), 'outside');
  });

  const foreignResetRoot = path.join(scratch, 'foreign-reset-sandbox');
  const foreignTarget = path.join(foreignResetRoot, targetKey);
  fs.mkdirSync(foreignTarget, { recursive: true });
  fs.writeFileSync(path.join(foreignTarget, 'keep.txt'), 'mounted elsewhere');
  const foreignResetBridge = new sandbox.SandboxBridge({
    scratchRoot: foreignResetRoot,
    dockerRunner: async (args) => {
      if (args[0] === 'version') return { stdout: '29.2.1|linux|desktop-linux', stderr: '', code: 0, timedOut: false };
      if (args[0] === 'context') return { stdout: 'npipe:////./pipe/dockerDesktopLinuxEngine', stderr: '', code: 0, timedOut: false };
      if (args[0] === 'ps') return { stdout: `apex-sbx-${targetKey}|foreign-instance|\n`, stderr: '', code: 0, timedOut: false };
      return { stdout: '', stderr: '', code: 0, timedOut: false };
    },
  });
  const refusedForeignReset = await foreignResetBridge.resetWorkspace(workspace);
  await ok('reset refuses scratch mounted by a foreign live Apex instance, including legacy labels', () => {
    assert.equal(refusedForeignReset.ok, false);
    assert.match(refusedForeignReset.error || '', /another live Apex instance/);
    assert.equal(fs.readFileSync(path.join(foreignTarget, 'keep.txt'), 'utf8'), 'mounted elsewhere');
  });

  const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  const approval = fs.readFileSync(path.join(root, 'electron', 'actionApproval.ts'), 'utf8');
  const mobileOptic = fs.readFileSync(path.join(root, 'scripts', 'check-mobile-optic-runtime.mjs'), 'utf8');
  const transientHelper = fs.readFileSync(path.join(root, 'scripts', 'lib', 'apex-owned-transient.mjs'), 'utf8');
  await ok('quota failure and destructive reset are visible agent seams', () => {
    assert.match(main, /name: 'sandbox_reset'/);
    assert.match(main, /sandboxBridge\.resetWorkspace\(workspaceDir\)/);
    assert.match(main, /SandboxStorageQuotaError/);
    assert.match(approval, /sandbox_reset: 'external-mutation'/);
  });
  await ok('mobile optic profile writes the shared ownership manifest immediately', () => {
    assert.match(mobileOptic, /writeApexTransientOwnershipManifest\(profile\)/);
    assert.match(transientHelper, /\.apex-owned-transient\.json/);
    assert.match(transientHelper, /apex-owned-transient-root\/v1/);
    assert.match(mobileOptic, /for \(let attempt = 0; attempt < 40 && existsSync\(profile\)/);
    assert.match(mobileOptic, /throw new Error\(`mobile optic profile cleanup failed:/);
  });
  await ok('sandbox scratch is never part of age-based state hygiene', () => {
    const hygieneSource = fs.readFileSync(path.join(root, 'electron', 'apexOwnedStateHygiene.ts'), 'utf8');
    assert.doesNotMatch(hygieneSource, /TEMP_POLICIES[\s\S]{0,1800}prefix:\s*['"](?:sandbox|apex-sbx)/);
  });

  console.log(`check-transient-sandbox-bounds: PASS ${passed}/16`);
} catch (error) {
  console.error('check-transient-sandbox-bounds: FAIL');
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
} finally {
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
}
