#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-context-cold-maintenance-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

async function check(name, run) {
  checks += 1;
  try { await run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

function sequenceOracle(events) {
  const fileSync = events.indexOf('file-sync');
  const rename = events.indexOf('rename');
  const directorySync = events.indexOf('directory-sync');
  assert.ok(fileSync >= 0 && rename > fileSync && directorySync > rename,
    'accepted-unsettled write must sync file, rename, then sync parent directory');
  assert.ok(events.includes('recover-synced-temp'), 'restart must recover a valid synced pre-rename temp');
}

function coldResultOracle(result, maxSessions, requireCompaction = true) {
  assert.ok(Number.isInteger(result?.scannedSessions) && result.scannedSessions <= maxSessions,
    'cold maintenance must obey its session budget');
  if (requireCompaction) {
    assert.ok(Number(result?.compactedTerminalReceipts) >= 1,
      'cold maintenance must compact terminal loose receipts');
  }
  assert.equal(Number(result?.touchedUnresolvedEffects || 0), 0,
    'cold maintenance must never touch unresolved effects');
  assert.equal(Number(result?.touchedDeliveries || 0), 0,
    'cold maintenance must never touch provider delivery state');
}

function runtimeOptions(rootDir) {
  return {
    rootDir,
    onError: () => undefined,
    sanitizeToolResult: (value) => value,
    isSuccessfulToolResult: () => true,
  };
}

function snapshotNamedFiles(base, segment) {
  const rows = [];
  if (!fs.existsSync(base)) return rows;
  const pending = [base];
  while (pending.length) {
    const current = pending.pop();
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(current)) pending.push(path.join(current, name));
    } else if (current.split(path.sep).includes(segment)) {
      rows.push([path.relative(base, current), fs.readFileSync(current, 'utf8')]);
    }
  }
  return rows.sort((a, b) => a[0].localeCompare(b[0]));
}

async function crashCutProbe(settlementSource, marker, label) {
  assert.ok(settlementSource.includes(marker), `${label} crash-cut marker is missing`);
  const standaloneSource = settlementSource.replace(
    "import type { ContextFabricAckReceipt } from './contextFabricRuntime.js';",
    "type ContextFabricAckReceipt = { status: 'acked' | 'accepted_unsettled'; retrySafe: boolean; deliveryId: string; cause?: string };",
  );
  assert.notEqual(standaloneSource, settlementSource, `${label} standalone type seam missed`);
  const mutantSource = standaloneSource.replace(marker, `${marker}\n    if (process.env.APEX_ACCEPTED_UNSETTLED_CRASH === '${label}') process.exit(91);`);
  assert.notEqual(mutantSource, settlementSource, `${label} crash-cut injection missed`);
  const sourcePath = path.join(scratch, `settlement-${label}.ts`);
  const outfile = path.join(scratch, `settlement-${label}.mjs`);
  fs.writeFileSync(sourcePath, mutantSource, 'utf8');
  await build({
    entryPoints: [sourcePath], outfile, bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent',
  });
  const stateFile = path.join(scratch, `accepted-${label}.json`);
  const code = [
    `import { AcceptedUnsettledDeliveryGate } from ${JSON.stringify(pathToFileURL(outfile).href)};`,
    `const delivery={deliveryId:'${label}',sessionId:'s',requestId:'r',provider:'openai'};`,
    `const gate=new AcceptedUnsettledDeliveryGate({stateFile:${JSON.stringify(stateFile)},bootId:'cut'});`,
    `await gate.settleAccepted(delivery,async()=>({status:'accepted_unsettled',retrySafe:false,deliveryId:delivery.deliveryId}));`,
  ].join('\n');
  let status = 0;
  try {
    execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, APEX_ACCEPTED_UNSETTLED_CRASH: label }, windowsHide: true, stdio: 'pipe', timeout: 10_000,
    });
  } catch (error) { status = Number(error?.status); }
  assert.equal(status, 91, `${label} fixture did not cut the process at the named durability boundary`);
  const loaded = await bundleImport('electron/contextFabricSettlement.ts');
  try {
    const gate = new loaded.module.AcceptedUnsettledDeliveryGate({ stateFile, bootId: 'restart' });
    assert.equal(
      gate.isQuarantined(label),
      true,
      `${label} restart lost accepted provider evidence; state files=${JSON.stringify(fs.readdirSync(path.dirname(stateFile)).filter((name) => name.startsWith(path.basename(stateFile))))}`,
    );
  } finally { await loaded.dispose(); }
}

async function crashCutOverOlderFinalProbe(settlementSource) {
  const marker = '// Accepted-unsettled crash cut: file fsync complete.';
  assert.ok(settlementSource.includes(marker), 'older-final crash-cut marker is missing');
  const standaloneSource = settlementSource.replace(
    "import type { ContextFabricAckReceipt } from './contextFabricRuntime.js';",
    "type ContextFabricAckReceipt = { status: 'acked' | 'accepted_unsettled'; retrySafe: boolean; deliveryId: string; cause?: string };",
  );
  const mutantSource = standaloneSource.replace(marker, `${marker}\n    if (process.env.APEX_ACCEPTED_UNSETTLED_CRASH === 'newer-over-final') process.exit(91);`);
  assert.notEqual(mutantSource, standaloneSource, 'older-final crash-cut injection missed');
  const sourcePath = path.join(scratch, 'settlement-newer-over-final.ts');
  const outfile = path.join(scratch, 'settlement-newer-over-final.mjs');
  fs.writeFileSync(sourcePath, mutantSource, 'utf8');
  await build({
    entryPoints: [sourcePath], outfile, bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent',
  });
  const stateFile = path.join(scratch, 'accepted-newer-over-final.json');
  const loaded = await bundleImport('electron/contextFabricSettlement.ts');
  try {
    const first = new loaded.module.AcceptedUnsettledDeliveryGate({ stateFile, bootId: 'first-boot' });
    await first.settleAccepted(
      { deliveryId: 'first', sessionId: 's', requestId: 'r1', provider: 'openai' },
      async () => ({ status: 'accepted_unsettled', retrySafe: false, deliveryId: 'first' }),
    );
    const code = [
      `import { AcceptedUnsettledDeliveryGate } from ${JSON.stringify(pathToFileURL(outfile).href)};`,
      `const delivery={deliveryId:'second',sessionId:'s',requestId:'r2',provider:'openai'};`,
      `const gate=new AcceptedUnsettledDeliveryGate({stateFile:${JSON.stringify(stateFile)},bootId:'second-boot'});`,
      `await gate.settleAccepted(delivery,async()=>({status:'accepted_unsettled',retrySafe:false,deliveryId:delivery.deliveryId}));`,
    ].join('\n');
    let status = 0;
    try {
      execFileSync(process.execPath, ['--input-type=module', '-e', code], {
        env: { ...process.env, APEX_ACCEPTED_UNSETTLED_CRASH: 'newer-over-final' }, windowsHide: true, stdio: 'pipe', timeout: 10_000,
      });
    } catch (error) { status = Number(error?.status); }
    assert.equal(status, 91, 'newer-over-final fixture did not cut after syncing the newer temp');
    assert.ok(
      fs.readdirSync(path.dirname(stateFile)).some((name) => name.startsWith(`${path.basename(stateFile)}.`) && name.endsWith('.tmp')),
      'newer-over-final fixture left no synced temp to recover',
    );
    const restarted = new loaded.module.AcceptedUnsettledDeliveryGate({ stateFile, bootId: 'restart' });
    assert.deepEqual(
      restarted.inspect().active.map((row) => row.deliveryId).sort(),
      ['first', 'second'],
      'restart preferred the older final and lost the newer no-resend marker',
    );
  } finally { await loaded.dispose(); }
}

try {
  sequenceOracle(['file-sync', 'rename', 'directory-sync', 'recover-synced-temp']);
  coldResultOracle({ scannedSessions: 1, compactedTerminalReceipts: 1, touchedUnresolvedEffects: 0, touchedDeliveries: 0 }, 1);
  for (const mutant of [
    ['rename', 'directory-sync', 'recover-synced-temp'],
    ['file-sync', 'directory-sync', 'recover-synced-temp'],
    ['file-sync', 'rename', 'directory-sync'],
  ]) {
    assert.throws(() => sequenceOracle(mutant));
    mutantsKilled += 1;
  }
  for (const mutant of [
    { scannedSessions: 2, compactedTerminalReceipts: 1, touchedUnresolvedEffects: 0, touchedDeliveries: 0 },
    { scannedSessions: 1, compactedTerminalReceipts: 1, touchedUnresolvedEffects: 1, touchedDeliveries: 0 },
    { scannedSessions: 1, compactedTerminalReceipts: 0, touchedUnresolvedEffects: 0, touchedDeliveries: 0 },
  ]) {
    assert.throws(() => coldResultOracle(mutant, 1));
    mutantsKilled += 1;
  }

  await check('accepted-unsettled file and directory durability crash cuts', async () => {
    const source = fs.readFileSync(path.join(root, 'electron', 'contextFabricSettlement.ts'), 'utf8');
    const fileSyncAt = source.indexOf('// Accepted-unsettled crash cut: file fsync complete.');
    const renameAt = source.indexOf('// Accepted-unsettled crash cut: rename complete.');
    const directorySyncAt = source.indexOf('// Accepted-unsettled crash cut: directory fsync complete.');
    assert.ok(fileSyncAt >= 0 && renameAt > fileSyncAt && directorySyncAt > renameAt,
      'accepted-unsettled durability markers must follow file sync, rename, directory sync order');
    sequenceOracle([
      fileSyncAt >= 0 ? 'file-sync' : 'missing-file-sync',
      renameAt >= 0 ? 'rename' : 'missing-rename',
      directorySyncAt >= 0 ? 'directory-sync' : 'missing-directory-sync',
      /recover[^\n]{0,120}synced[^\n]{0,120}temp/i.test(source) ? 'recover-synced-temp' : 'missing-recovery',
    ]);
    await crashCutProbe(source, '// Accepted-unsettled crash cut: file fsync complete.', 'after-file-fsync');
    await crashCutProbe(source, '// Accepted-unsettled crash cut: rename complete.', 'after-rename');
    await crashCutOverOlderFinalProbe(source);
  });

  await check('bounded global cold terminal migration', async () => {
    const loaded = await bundleImport('electron/contextFabricRuntime.ts');
    try {
      const { ContextFabricRuntime, maintainColdContextLineages } = loaded.module;
      assert.equal(typeof maintainColdContextLineages, 'function', 'maintainColdContextLineages export is missing');
      const fabricRoot = path.join(scratch, 'context-root');
      const runtime = new ContextFabricRuntime(runtimeOptions(fabricRoot));
      for (let index = 0; index < 3; index += 1) {
        await runtime.executeToolExactlyOnce('cold-terminal', {
          requestId: `r-${index}`, toolCallId: `c-${index}`, toolName: 'read_file', args: { index }, effectClass: 'read_only',
        }, async () => ({ ok: true, index }));
      }
      await runtime.appendUserIntent('cold-unresolved', { requestId: 'bootstrap', text: 'cold unresolved fixture', provider: 'openai', model: 'gpt-5.6-sol' });
      await runtime.flushAndCloseAll();
      const sessionDirs = fs.readdirSync(fabricRoot).map((name) => path.join(fabricRoot, name));
      const unresolvedDir = sessionDirs.find((dir) => fs.readFileSync(path.join(dir, 'events-000001.jsonl'), 'utf8').includes('cold unresolved fixture'));
      assert.ok(unresolvedDir, 'unresolved fixture session was not found');
      fs.mkdirSync(path.join(unresolvedDir, 'effects'), { recursive: true });
      fs.mkdirSync(path.join(unresolvedDir, 'deliveries', 'prepared'), { recursive: true });
      fs.writeFileSync(path.join(unresolvedDir, 'effects', 'pending.json'), '{"state":"dispatched","identityHash":"pending"}\n');
      fs.writeFileSync(path.join(unresolvedDir, 'deliveries', 'prepared', 'pending.json'), '{"deliveryId":"pending"}\n');
      const effectsBefore = snapshotNamedFiles(unresolvedDir, 'effects');
      const deliveriesBefore = snapshotNamedFiles(unresolvedDir, 'deliveries');
      let compacted = 0;
      for (let pass = 0; pass < 4 && compacted < 1; pass += 1) {
        const result = await maintainColdContextLineages({ rootDir: fabricRoot, maxSessions: 1, force: true });
        coldResultOracle(result, 1, false);
        compacted += Number(result.compactedTerminalReceipts || 0);
      }
      assert.ok(compacted >= 1, 'bounded passes never compacted the cold terminal session');
      assert.deepEqual(snapshotNamedFiles(unresolvedDir, 'effects'), effectsBefore, 'cold migration changed unresolved effects');
      assert.deepEqual(snapshotNamedFiles(unresolvedDir, 'deliveries'), deliveriesBefore, 'cold migration changed provider delivery state');
    } finally { await loaded.dispose(); }
  });

  await check('cold discovery advances beyond the first root enumeration window', async () => {
    const loaded = await bundleImport('electron/contextFabricRuntime.ts');
    try {
      const { ContextFabricRuntime, maintainColdContextLineages } = loaded.module;
      const fabricRoot = path.join(scratch, 'context-root-over-window');
      const runtime = new ContextFabricRuntime(runtimeOptions(fabricRoot));
      await runtime.executeToolExactlyOnce('cold-terminal-over-window', {
        requestId: 'r-target', toolCallId: 'c-target', toolName: 'read_file', args: { target: true }, effectClass: 'read_only',
      }, async () => ({ ok: true }));
      await runtime.flushAndCloseAll();
      const [createdTarget] = fs.readdirSync(fabricRoot);
      assert.ok(createdTarget, 'target cold lineage was not created');
      fs.renameSync(path.join(fabricRoot, createdTarget), path.join(fabricRoot, 'zzzz-target'));
      for (let index = 0; index < 4_097; index += 1) {
        fs.mkdirSync(path.join(fabricRoot, `filler-${String(index).padStart(4, '0')}`));
      }
      let compacted = 0;
      for (let pass = 0; pass < 4 && compacted < 1; pass += 1) {
        const result = await maintainColdContextLineages({ rootDir: fabricRoot, maxSessions: 8, force: true });
        coldResultOracle(result, 8, false);
        compacted += Number(result.compactedTerminalReceipts || 0);
      }
      assert.ok(compacted >= 1, 'repeated bounded passes starved the cold lineage beyond entry 4096');
    } finally { await loaded.dispose(); }
  });
} catch (error) {
  failures.push(`guard setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-context-cold-maintenance: RED ${failures.length}/${checks} production checks failed; ${mutantsKilled}/6 mutants killed`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`check-context-cold-maintenance: PASS ${checks}/${checks}; ${mutantsKilled}/6 mutants killed`);
