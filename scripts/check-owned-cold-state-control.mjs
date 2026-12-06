#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-owned-cold-state-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

async function check(name, run) {
  checks += 1;
  try { await run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

function age(file, now, delta) {
  const at = new Date(now - delta);
  fs.utimesSync(file, at, at);
}

async function compile(entry, label) {
  const outfile = path.join(scratch, `${label}.mjs`);
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
}

function legacyGrammarOracle(match) {
  assert.equal(match('apex-context-intelligence-module-Ab3xY9'), true, 'exact six-character legacy root must match');
  for (const near of [
    'apex-context-intelligence-module-Ab3xY',
    'apex-context-intelligence-module-Ab3xY90',
    'apex-context-intelligence-module-Ab3xY9-user',
    'apex-context-intelligence-module-../../escape',
  ]) assert.equal(match(near), false, `near match must survive: ${near}`);
}

function inventoryOracle(rows, keys) {
  const nonempty = rows.find((row) => row.workspaceKey === keys.nonempty);
  const empty = rows.find((row) => row.workspaceKey === keys.empty);
  const unknown = rows.find((row) => row.workspaceKey === keys.unknown);
  assert.ok(nonempty && nonempty.owner?.workspaceDir && nonempty.lastUsedAt === 2_000,
    'nonempty scratch must expose durable owner and last-use metadata');
  assert.ok(nonempty.bytes >= 7 && nonempty.entries >= 1 && nonempty.empty === false,
    'nonempty scratch must expose truthful size and emptiness');
  assert.ok(empty && empty.owner?.workspaceDir && empty.empty === true,
    'known empty scratch must remain attributable');
  assert.ok(unknown && unknown.owner === null && unknown.bytes >= 7,
    'legacy unknown scratch must remain visible without fabricated ownership');
}

function cleanupOracle(value) {
  assert.deepEqual(value.autoRemoved, ['empty'], 'automatic cleanup may remove only proven empty owned scratch');
  assert.equal(value.archived?.workspaceKey, 'nonempty', 'explicit cleanup must target the selected nonempty workspace');
  assert.equal(value.archived?.recoverable, true, 'explicit nonempty cleanup must remain recoverable');
  assert.equal(value.archived?.payloadPreserved, true, 'recoverable cleanup must preserve the payload');
}

try {
  legacyGrammarOracle((name) => /^apex-context-intelligence-module-[A-Za-z0-9]{6}$/.test(name));
  inventoryOracle([
    { workspaceKey: 'nonempty', owner: { workspaceDir: 'a' }, lastUsedAt: 2_000, bytes: 7, entries: 1, empty: false },
    { workspaceKey: 'empty', owner: { workspaceDir: 'b' }, lastUsedAt: 2_000, bytes: 0, entries: 0, empty: true },
    { workspaceKey: 'unknown', owner: null, lastUsedAt: 0, bytes: 7, entries: 1, empty: false },
  ], { nonempty: 'nonempty', empty: 'empty', unknown: 'unknown' });
  cleanupOracle({ autoRemoved: ['empty'], archived: { workspaceKey: 'nonempty', recoverable: true, payloadPreserved: true } });
  for (const mutant of [
    (name) => /^apex-context-intelligence-module-[A-Za-z0-9]{5,}$/.test(name),
    (name) => name.startsWith('apex-context-intelligence-module-'),
  ]) {
    assert.throws(() => legacyGrammarOracle(mutant));
    mutantsKilled += 1;
  }
  for (const mutant of [
    { autoRemoved: ['empty', 'nonempty'], archived: { workspaceKey: 'nonempty', recoverable: true, payloadPreserved: true } },
    { autoRemoved: ['empty', 'unknown'], archived: { workspaceKey: 'nonempty', recoverable: true, payloadPreserved: true } },
    { autoRemoved: ['empty'], archived: { workspaceKey: 'nonempty', recoverable: false, payloadPreserved: false } },
  ]) {
    assert.throws(() => cleanupOracle(mutant));
    mutantsKilled += 1;
  }
  for (const mutant of [
    [{ workspaceKey: 'nonempty', owner: null, lastUsedAt: 2_000, bytes: 7, entries: 1, empty: false }, { workspaceKey: 'empty', owner: { workspaceDir: 'b' }, lastUsedAt: 2_000, bytes: 0, entries: 0, empty: true }, { workspaceKey: 'unknown', owner: null, lastUsedAt: 0, bytes: 7, entries: 1, empty: false }],
    [{ workspaceKey: 'nonempty', owner: { workspaceDir: 'a' }, lastUsedAt: null, bytes: 7, entries: 1, empty: false }, { workspaceKey: 'empty', owner: { workspaceDir: 'b' }, lastUsedAt: 2_000, bytes: 0, entries: 0, empty: true }, { workspaceKey: 'unknown', owner: null, lastUsedAt: 0, bytes: 7, entries: 1, empty: false }],
    [{ workspaceKey: 'nonempty', owner: { workspaceDir: 'a' }, lastUsedAt: 2_000, bytes: 7, entries: 1, empty: false }, { workspaceKey: 'empty', owner: { workspaceDir: 'b' }, lastUsedAt: 2_000, bytes: 0, entries: 0, empty: true }],
  ]) {
    assert.throws(() => inventoryOracle(mutant, { nonempty: 'nonempty', empty: 'empty', unknown: 'unknown' }));
    mutantsKilled += 1;
  }

  await check('exact legacy Context temp migration and reparse safety', async () => {
    const hygiene = await compile(path.join(root, 'electron', 'apexOwnedStateHygiene.ts'), 'hygiene');
    const now = 1_770_000_000_000;
    const tempRoot = path.join(scratch, 'temp');
    const userDataRoot = path.join(scratch, 'userData');
    const crashReportsRoot = path.join(scratch, 'crash');
    const executableRoot = path.join(scratch, 'program');
    const outside = path.join(scratch, 'outside');
    for (const dir of [tempRoot, userDataRoot, crashReportsRoot, executableRoot, outside]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(outside, 'sentinel.txt'), 'outside');
    const exact = path.join(tempRoot, 'apex-context-intelligence-module-Ab3xY9');
    const short = path.join(tempRoot, 'apex-context-intelligence-module-Ab3xY');
    const long = path.join(tempRoot, 'apex-context-intelligence-module-Ab3xY90');
    const suffix = path.join(tempRoot, 'apex-context-intelligence-module-Ab3xY9-user');
    for (const dir of [exact, short, long, suffix]) {
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'keep.txt'), dir);
      age(path.join(dir, 'keep.txt'), now, 2 * 60 * 60_000);
      age(dir, now, 2 * 60 * 60_000);
    }
    const link = path.join(tempRoot, 'apex-context-intelligence-module-Zz9Yy8');
    fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    const result = hygiene.cleanupApexOwnedState({ tempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false });
    assert.equal(fs.existsSync(exact), false, 'exact stale six-character legacy root was not migrated and reclaimed');
    for (const dir of [short, long, suffix]) assert.equal(fs.existsSync(dir), true, `near match was deleted: ${path.basename(dir)}`);
    assert.equal(fs.existsSync(link), true, 'exact-name reparse point must survive');
    assert.equal(fs.readFileSync(path.join(outside, 'sentinel.txt'), 'utf8'), 'outside', 'cleanup traversed a foreign reparse target');
    assert.ok(result.skippedUnsafe >= 1, 'reparse skip must be counted truthfully');
  });

  await check('sandbox ownership inventory and recoverable cleanup', async () => {
    const sandbox = await compile(path.join(root, 'electron', 'sandboxBridge.ts'), 'sandbox');
    const sandboxRoot = path.join(scratch, 'sandbox');
    const recoveryRoot = path.join(scratch, 'sandbox-recovery');
    const workspaceA = path.join(scratch, 'workspace-a');
    const workspaceB = path.join(scratch, 'workspace-b');
    const bridge = new sandbox.SandboxBridge({
      scratchRoot: sandboxRoot,
      dockerRunner: async () => ({ stdout: '', stderr: 'offline guard', code: 1, timedOut: false }),
    });
    assert.equal(typeof bridge.touchWorkspaceScratch, 'function', 'touchWorkspaceScratch export is missing');
    assert.equal(typeof bridge.listWorkspaceScratch, 'function', 'listWorkspaceScratch export is missing');
    assert.equal(typeof bridge.cleanupEmptyWorkspaceScratch, 'function', 'cleanupEmptyWorkspaceScratch export is missing');
    assert.equal(typeof bridge.archiveWorkspaceScratch, 'function', 'archiveWorkspaceScratch export is missing');
    await bridge.touchWorkspaceScratch(workspaceA, 2_000);
    await bridge.touchWorkspaceScratch(workspaceB, 2_000);
    const keyA = sandbox.sandboxWorkspaceKey(workspaceA);
    const keyB = sandbox.sandboxWorkspaceKey(workspaceB);
    fs.writeFileSync(path.join(sandboxRoot, keyA, 'payload.txt'), 'payload');
    const unknownKey = 'abcdef123456';
    fs.mkdirSync(path.join(sandboxRoot, unknownKey), { recursive: true });
    fs.writeFileSync(path.join(sandboxRoot, unknownKey, 'unknown.txt'), 'unknown');
    const rows = await bridge.listWorkspaceScratch();
    inventoryOracle(rows, { nonempty: keyA, empty: keyB, unknown: unknownKey });
    const staleReceipt = await bridge.prepareWorkspaceScratchArchive(workspaceA, 2_500);
    fs.writeFileSync(path.join(sandboxRoot, keyA, 'payload.txt'), 'changed');
    fs.utimesSync(path.join(sandboxRoot, keyA, 'payload.txt'), new Date(5_000), new Date(5_000));
    const staleCommit = await bridge.commitWorkspaceScratchArchive(staleReceipt, { recoveryRoot, now: 2_600 });
    assert.equal(staleCommit.ok, false, 'stale prepare receipt moved changed scratch');
    assert.equal(fs.readFileSync(path.join(sandboxRoot, keyA, 'payload.txt'), 'utf8'), 'changed',
      'stale prepare rejection changed the active payload');
    const emptyCleanup = await bridge.cleanupEmptyWorkspaceScratch({ now: 3_000 });
    assert.ok(emptyCleanup.removedWorkspaceKeys.includes(keyB), 'proven empty known root was not auto-removed');
    assert.equal(fs.existsSync(path.join(sandboxRoot, keyA, 'payload.txt')), true, 'automatic cleanup deleted nonempty user scratch');
    assert.equal(fs.existsSync(path.join(sandboxRoot, unknownKey, 'unknown.txt')), true, 'automatic cleanup deleted unknown scratch');
    const archived = await bridge.archiveWorkspaceScratch(workspaceA, { recoveryRoot, now: 4_000 });
    assert.equal(archived.ok, true, 'explicit nonempty cleanup did not succeed');
    assert.equal(archived.recoverable, true, 'explicit nonempty cleanup must be recoverable');
    assert.ok(archived.recoveryPath && fs.existsSync(path.join(archived.recoveryPath, 'payload.txt')),
      'recoverable cleanup did not preserve the exact payload');
    assert.equal(fs.existsSync(path.join(sandboxRoot, keyA)), false, 'archived scratch still occupies the active root');
    fs.mkdirSync(path.join(sandboxRoot, keyA), { recursive: true });
    fs.writeFileSync(path.join(sandboxRoot, keyA, 'new-active.txt'), 'new');
    assert.equal(fs.readFileSync(path.join(archived.recoveryPath, 'payload.txt'), 'utf8'), 'changed',
      'a recreated active root overwrote quarantined recovery data');
    const source = fs.readFileSync(path.join(root, 'electron', 'sandboxBridge.ts'), 'utf8');
    assert.match(source, /scratchFor\([\s\S]{0,500}touchWorkspaceScratch|touchWorkspaceScratch\([\s\S]{0,500}scratchFor/,
      'normal sandbox use must refresh durable ownership and last-use metadata');
  });
} catch (error) {
  failures.push(`guard setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-owned-cold-state-control: RED ${failures.length}/${checks} production checks failed; ${mutantsKilled}/8 mutants killed`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`check-owned-cold-state-control: PASS ${checks}/${checks}; ${mutantsKilled}/8 mutants killed`);
