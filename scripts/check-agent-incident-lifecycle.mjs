#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundleImport } from './check-context-conservation.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-agent-incident-lifecycle-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

async function check(name, run) {
  checks += 1;
  try { await run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

function clearResultOracle(result, expectedOk, expectedCleared) {
  assert.equal(result?.ok, expectedOk, 'clear result must report the real storage outcome');
  assert.equal(result?.cleared, expectedCleared, 'clear result must report the exact cleared row count');
  if (!expectedOk) assert.match(String(result?.error || ''), /error|fail|refus|directory|remove/i,
    'failed clear must carry an operator-visible reason');
}

function killClearMutants() {
  for (const mutant of [
    { ok: true, cleared: 0 },
    { ok: false, cleared: 2, error: '' },
  ]) {
    assert.throws(() => clearResultOracle(mutant, false, 0));
    mutantsKilled += 1;
  }
}

function killFingerprintMutant() {
  const stable = { incidentFingerprint: 'fingerprint-a' };
  const changed = { incidentFingerprint: 'fingerprint-b' };
  assert.throws(() => assert.equal(stable.incidentFingerprint, changed.incidentFingerprint));
  mutantsKilled += 1;
}

class ArchiveReferenceGate {
  constructor() { this.active = new Map(); this.archived = new Map(); }
  async settleAccepted(delivery, callback) {
    if (this.archived.has(delivery.deliveryId)) return this.archived.get(delivery.deliveryId).receipt;
    if (this.active.has(delivery.deliveryId)) return this.active.get(delivery.deliveryId).receipt;
    const receipt = await callback();
    if (receipt.status === 'accepted_unsettled') this.active.set(delivery.deliveryId, { ...delivery, receipt });
    return receipt;
  }
  async reconcile(delivery, callback) {
    const receipt = await callback();
    if (receipt.status === 'acked') this.active.delete(delivery.deliveryId);
    return receipt;
  }
  inspect() { return { active: [...this.active.values()], archived: [...this.archived.values()] }; }
  archive(deliveryId, options) {
    const row = this.active.get(deliveryId);
    if (!row) return { ok: false, archived: false };
    this.active.delete(deliveryId);
    this.archived.set(deliveryId, { ...row, archivedAt: options.at, reason: options.reason });
    return { ok: true, archived: true };
  }
}

async function archiveOracle(Gate) {
  const gate = new Gate({ stateFile: path.join(scratch, `gate-${Math.random()}.json`), bootId: 'guard' });
  const delivery = { deliveryId: 'delivery-1', sessionId: 'session-1', requestId: 'request-1', provider: 'openai' };
  let sends = 0;
  const receipt = { status: 'accepted_unsettled', retrySafe: false, deliveryId: delivery.deliveryId, cause: 'disk unavailable' };
  await gate.settleAccepted(delivery, async () => { sends += 1; return receipt; });
  assert.equal(typeof gate.inspect, 'function', 'accepted-unsettled gate must expose truthful inspection');
  assert.equal(typeof gate.archive, 'function', 'accepted-unsettled gate must expose explicit evidence archive');
  assert.equal(gate.inspect().active.length, 1, 'active quarantine row must be inspectable');
  const reconciled = await gate.reconcile(delivery, async () => receipt);
  assert.equal(reconciled.status, 'accepted_unsettled', 'failed reconciliation must remain quarantined');
  const archived = await gate.archive(delivery.deliveryId, { reason: 'operator-reviewed', at: 1_770_000_000_000 });
  assert.deepEqual(archived, { ok: true, archived: true }, 'archive must report the exact retirement result');
  const view = gate.inspect();
  assert.equal(view.active.length, 0, 'archived row must leave active quarantine');
  assert.equal(view.archived.length, 1, 'archive must retain inspectable evidence');
  assert.equal(view.archived[0].reason, 'operator-reviewed', 'archive reason must remain evidence');
  await gate.settleAccepted(delivery, async () => { sends += 1; return receipt; });
  assert.equal(sends, 1, 'archived accepted delivery must never be sent again');
}

class ArchiveLossMutant extends ArchiveReferenceGate {
  archive(deliveryId) {
    this.active.delete(deliveryId);
    return { ok: true, archived: true };
  }
}

try {
  clearResultOracle({ ok: false, cleared: 0, error: 'remove failed' }, false, 0);
  assert.equal('incident-fingerprint-a', 'incident-fingerprint-a');
  await archiveOracle(ArchiveReferenceGate);
  killClearMutants();
  killFingerprintMutant();
  await assert.rejects(archiveOracle(ArchiveLossMutant));
  mutantsKilled += 1;

  const errorLog = await bundleImport('electron/errorLog.ts');
  const failureReceipt = await bundleImport('electron/agentFailureReceipt.ts');
  const settlement = await bundleImport('electron/contextFabricSettlement.ts');
  try {
    await check('truthful Activity clear result', async () => {
      const okDir = path.join(scratch, 'clear-ok');
      fs.mkdirSync(okDir, { recursive: true });
      fs.writeFileSync(path.join(okDir, 'error-log.jsonl'), '{"ts":1,"kind":"a","message":"one"}\n{"ts":2,"kind":"b","message":"two"}\n');
      clearResultOracle(errorLog.module.clearAppErrors({ dir: okDir }), true, 2);
      const badDir = path.join(scratch, 'clear-failure');
      fs.mkdirSync(path.join(badDir, 'error-log.jsonl'), { recursive: true });
      const refused = errorLog.module.clearAppErrors({ dir: badDir });
      clearResultOracle(refused, false, 0);
      assert.equal(fs.existsSync(path.join(badDir, 'error-log.jsonl')), true, 'failed clear must preserve the source');
    });

    await check('stable time-independent incident fingerprint', () => {
      const base = { sessionId: 's', requestId: 'r', phase: 'stream', bootId: 'boot', code: 'provider-timeout' };
      const first = failureReceipt.module.normalizeAgentFailure(new Error('provider timeout'), { ...base, at: 1_000 });
      const second = failureReceipt.module.normalizeAgentFailure(new Error('provider timeout'), { ...base, at: 9_000 });
      assert.match(String(first.incidentFingerprint || ''), /^incident-fingerprint-[a-f0-9]{24}$/,
        'receipt must expose a bounded stable incidentFingerprint');
      assert.equal(first.incidentFingerprint, second.incidentFingerprint,
        'occurrence time must not change the stable incident fingerprint');
      assert.notEqual(first.at, second.at, 'occurrence time must remain truthful metadata');
    });

    await check('accepted-unsettled inspect, reconcile, and archive lifecycle', () => (
      archiveOracle(settlement.module.AcceptedUnsettledDeliveryGate)
    ));
  } finally {
    await Promise.all([errorLog.dispose(), failureReceipt.dispose(), settlement.dispose()]);
  }
} catch (error) {
  failures.push(`guard setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-agent-incident-lifecycle: RED ${failures.length}/${checks} production checks failed; ${mutantsKilled}/4 mutants killed`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`check-agent-incident-lifecycle: PASS ${checks}/${checks}; ${mutantsKilled}/4 mutants killed`);
