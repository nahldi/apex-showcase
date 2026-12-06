#!/usr/bin/env node
                                                                                  
                                                                                   
  
                                                                                  
                                                                           
                                                   
  
                                                                                   
                                                                               
                                                                        
                                                                         
                                                                         
                                                                    
                                                                               
                                                                                  
                                                                                 
                                                                            
  
                                                                               
                                                                                   
                                            

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const T0 = Date.parse('2026-08-09T12:00:00Z');

                                                                             
                                                                                
                                                                               
           
const realFsyncSync = fs.fsyncSync.bind(fs);
const fsync = { count: 0 };
fs.fsyncSync = (fd) => {
  fsync.count += 1;
  return realFsyncSync(fd);
};

                                                                           
                                                                                  
function effectBinding(overrides = {}) {
  return {
    effectId: '3f0a9c1d7e2b48a1b5c6d7e8f9a0b1c2',
    digest: 'c0ffee11deadbeef22c0ffee33deadbeef44c0ffee55deadbeef66c0ffee7788',
    canonicalizerVersion: 1,
    sinkId: 'render_panel',
    ...overrides,
  };
}

function issueInput(overrides = {}) {
  return {
    principal: { kind: 'operator', id: 'operator:local', sessionId: 'session-alpha' },
    effect: effectBinding(),
    protectedFields: { command: 'rm -rf ./build', cwd: 'C:/repo' },
    authoritySource: 'operator',
    policyEpoch: 7,
    nonce: 'nonce-alpha',
    ttlMs: 60_000,
    budget: 1,
    decision: 'allow',
    reason: 'operator approved once',
    now: T0,
    ...overrides,
  };
}

function consumeInput(receipt, overrides = {}) {
  return {
    approvalId: receipt.approvalId,
    nonce: receipt.nonce,
    effect: { effectId: receipt.effect.effectId, digest: receipt.effect.digest },
    policyEpoch: receipt.policyEpoch,
    attempt: 1,
    now: T0 + 1_000,
    ...overrides,
  };
}

function issued(approvals, overrides = {}) {
  const result = approvals.issueApprovalReceipt(issueInput(overrides));
  assert.equal(result.ok, true, `fixture issue must succeed: ${result.ok ? '' : `${result.code} ${result.detail}`}`);
  return result.receipt;
}

async function withApprovals(options, body) {
  const loaded = await bundleImport('electron/approvalReceipts.ts', options);
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-approval-receipts-'));
  try {
    const approvals = loaded.module;
    approvals.resetApprovalReceiptRuntimeState();
    approvals.setApprovalReceiptDir(root);
    await body(approvals, root);
  } finally {
    try { loaded.module.resetApprovalReceiptRuntimeState(); } catch {}
    await loaded.dispose();
    await rm(root, { recursive: true, force: true });
  }
}

const FIXTURES = [
  {
    name: 'flags are named, default off, and separately reversible',
    async run(approvals) {
      assert.equal(approvals.APPROVAL_EFFECT_BOUND_FLAG, 'approval.effectBoundV1');
      assert.equal(approvals.APPROVAL_EFFECT_BOUND_DEFAULT, false);
      assert.equal(approvals.isApprovalEffectBoundEnabled(), false, 'flag must default OFF');
      approvals.setApprovalEffectBoundEnabled(true);
      assert.equal(approvals.isApprovalEffectBoundEnabled(), true);
      approvals.setApprovalEffectBoundEnabled(null);
      assert.equal(approvals.isApprovalEffectBoundEnabled(), false, 'null must revert to default');
                                                            
      const receipt = issued(approvals);
      approvals.setApprovalEffectBoundEnabled(false);
      assert.ok(approvals.readApprovalReceipt(receipt.approvalId), 'rollback must preserve receipts');
    },
  },
  {
    name: 'an allow receipt carries full identity and is durably synced before use',
    async run(approvals, root) {
      const before = approvals.approvalReceiptStats();
      const fsyncBefore = fsync.count;
      const receipt = issued(approvals);
      assert.equal(receipt.schemaVersion, 'approval_receipt_v1');
      for (const field of [
        'approvalId', 'principal', 'effect', 'protectedFields', 'authoritySource',
        'policyEpoch', 'nonce', 'issuedAtCdt', 'expiresAtCdt', 'remainingBudget',
        'decision', 'reason', 'state', 'consumption',
      ]) {
        assert.ok(receipt[field] !== undefined, `approval_receipt_v1 must carry ${field}`);
      }
      assert.equal(receipt.state, 'issued');
      assert.equal(receipt.effect.digest, effectBinding().digest);
      const stats = approvals.approvalReceiptStats();
      assert.ok(stats.appends > before.appends, 'issuing must append a durable row');
      assert.ok(fsync.count > fsyncBefore, 'every approval append must be fsynced, not buffered');
      const onDisk = await readFile(path.join(root, 'approval-receipts.jsonl'), 'utf8');
      assert.ok(onDisk.includes('approval_receipt_v1'), 'the receipt must be on disk immediately');
      assert.ok(onDisk.includes(receipt.approvalId), 'the row must carry the approval identity');
    },
  },
  {
    name: 'the binding comes from the PKT-005 canonical identity, and argument bytes move it',
    async run(approvals) {
      const call = { tool: 'bash', args: { command: 'rm -rf ./build', cwd: 'C:/repo' }, sessionId: 'session-alpha' };
      const bound = approvals.bindToolEffect(call);
      assert.ok(bound, 'a tool call must be bindable to a canonical effect');
      assert.equal(bound.sinkId, approvals.APPROVAL_EFFECT_SINK_ID);
      assert.match(bound.digest, /^[0-9a-f]{64}$/);
      assert.deepEqual(approvals.bindToolEffect(call), bound, 'canonicalization must be deterministic');
      assert.deepEqual(
        approvals.bindToolEffect({ ...call, args: { cwd: 'C:/repo', command: 'rm -rf ./build' } }),
        bound,
        'argument ORDER is not part of identity',
      );
      const altered = approvals.bindToolEffect({ ...call, args: { command: 'rm -rf ./build2', cwd: 'C:/repo' } });
      assert.notEqual(altered.digest, bound.digest, 'one changed argument byte is a DIFFERENT effect');
      const otherSession = approvals.bindToolEffect({ ...call, sessionId: 'session-beta' });
      assert.notEqual(otherSession.digest, bound.digest, 'session scope is part of effect identity');
                                                                                  
      const receipt = issued(approvals, { effect: bound, nonce: 'nonce-bound' });
      const attack = approvals.consumeApprovalReceipt(consumeInput(receipt, {
        effect: { effectId: altered.effectId, digest: altered.digest },
      }));
      assert.equal(attack.ok, false);
      assert.equal(attack.code, 'effect-mismatch');
      assert.equal(approvals.consumeApprovalReceipt(consumeInput(receipt)).ok, true);
    },
  },
  {
    name: 'an allow with no bound effect is refused: approval cannot float free',
    async run(approvals) {
      const result = approvals.issueApprovalReceipt(issueInput({ effect: null }));
      assert.equal(result.ok, false);
      assert.equal(result.code, 'effect-unbound');
    },
  },
  {
    name: 'protected values never reach disk; digests and safe previews do',
    async run(approvals, root) {
      const receipt = issued(approvals, {
        protectedFields: { command: 'curl https://x.test?token=SUPERSECRETVALUE', cwd: 'C:/repo' },
      });
      const field = receipt.protectedFields.find((f) => f.name === 'command');
      assert.ok(field, 'protected field must be recorded');
      assert.match(field.digest, /^[0-9a-f]{64}$/, 'protected field must carry an exact digest');
      const onDisk = await readFile(path.join(root, 'approval-receipts.jsonl'), 'utf8');
      assert.equal(onDisk.includes('SUPERSECRETVALUE'), false, 'raw protected value must never be persisted');
      assert.equal(field.preview.includes('SUPERSECRETVALUE'), false, 'preview must be minimized');
      assert.ok(receipt.protectedFields.every((f) => f.name), 'each protected field is named');
    },
  },
  {
    name: 'the happy path consumes exactly once and records a durable transition',
    async run(approvals) {
      const receipt = issued(approvals);
      const fsyncBefore = fsync.count;
      const consumed = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(consumed.ok, true, `consume must succeed: ${consumed.ok ? '' : consumed.code}`);
      assert.equal(consumed.receipt.remainingBudget, 0);
      assert.equal(consumed.receipt.state, 'exhausted');
      assert.equal(consumed.receipt.consumption.length, 1);
      assert.equal(consumed.receipt.consumption[0].effectId, receipt.effect.effectId);
      assert.equal(consumed.receipt.consumption[0].remainingBudgetAfter, 0);
      assert.ok(fsync.count > fsyncBefore, 'the consumption transition must also be fsynced');
    },
  },
  {
    name: 'ALTERED ARGUMENTS: one changed byte in the effect is refused',
    async run(approvals) {
      const receipt = issued(approvals);
      const mutated = `${receipt.effect.digest.slice(0, -1)}${receipt.effect.digest.endsWith('8') ? '9' : '8'}`;
      const result = approvals.consumeApprovalReceipt(
        consumeInput(receipt, { effect: { effectId: receipt.effect.effectId, digest: mutated } }),
      );
      assert.equal(result.ok, false);
      assert.equal(result.code, 'effect-mismatch');
      assert.equal(approvals.readApprovalReceipt(receipt.approvalId).consumption.length, 0, 'a refused consume must not spend budget');
      const swapped = approvals.consumeApprovalReceipt(
        consumeInput(receipt, { effect: { effectId: 'a'.repeat(32), digest: receipt.effect.digest } }),
      );
      assert.equal(swapped.ok, false);
      assert.equal(swapped.code, 'effect-mismatch', 'a different effect id with a matching digest is still a different effect');
    },
  },
  {
    name: 'STALE POLICY EPOCH: a receipt cannot outlive the policy that minted it',
    async run(approvals) {
      const receipt = issued(approvals);
      const result = approvals.consumeApprovalReceipt(consumeInput(receipt, { policyEpoch: 8 }));
      assert.equal(result.ok, false);
      assert.equal(result.code, 'stale-policy-epoch');
    },
  },
  {
    name: 'EXPIRED APPROVAL: expiry fails closed at the boundary',
    async run(approvals) {
      const receipt = issued(approvals, { ttlMs: 5_000 });
      const inside = approvals.consumeApprovalReceipt(consumeInput(receipt, { now: T0 + 4_999 }));
      assert.equal(inside.ok, true, 'inside the window must still work');
      const later = issued(approvals, { ttlMs: 5_000, nonce: 'nonce-expiry' });
      const outside = approvals.consumeApprovalReceipt(consumeInput(later, { now: T0 + 5_001 }));
      assert.equal(outside.ok, false);
      assert.equal(outside.code, 'expired');
    },
  },
  {
    name: 'REPLAYED NONCE: a nonce is single-issue, and a wrong nonce cannot present',
    async run(approvals) {
      const receipt = issued(approvals, { nonce: 'nonce-once' });
      const replay = approvals.issueApprovalReceipt(issueInput({ nonce: 'nonce-once' }));
      assert.equal(replay.ok, false);
      assert.equal(replay.code, 'nonce-replay');
      const wrong = approvals.consumeApprovalReceipt(consumeInput(receipt, { nonce: 'nonce-other' }));
      assert.equal(wrong.ok, false);
      assert.equal(wrong.code, 'nonce-mismatch');
    },
  },
  {
    name: 'DOUBLE CONSUME: the same effect can never be authorized twice',
    async run(approvals) {
      const receipt = issued(approvals, { budget: 2 });
      const first = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(first.ok, true);
      const second = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(second.ok, false);
      assert.equal(second.code, 'already-consumed', 'a replayed consume is not a fresh grant');
      assert.equal(approvals.readApprovalReceipt(receipt.approvalId).remainingBudget, 1, 'a refused replay must not spend budget');
    },
  },
  {
    name: 'BUDGET: remaining budget fails closed at zero and never goes negative',
    async run(approvals) {
      const receipt = issued(approvals, { budget: 2 });
      assert.equal(approvals.consumeApprovalReceipt(consumeInput(receipt, { attempt: 1 })).ok, true);
      assert.equal(approvals.consumeApprovalReceipt(consumeInput(receipt, { attempt: 2 })).ok, true);
      const third = approvals.consumeApprovalReceipt(consumeInput(receipt, { attempt: 3 }));
      assert.equal(third.ok, false);
      assert.equal(third.code, 'budget-exhausted');
      assert.equal(approvals.readApprovalReceipt(receipt.approvalId).remainingBudget, 0, 'budget must never go negative');
    },
  },
  {
    name: 'a deny receipt can never authorize, and an unknown id fails closed',
    async run(approvals) {
      const denied = approvals.issueApprovalReceipt(issueInput({
        decision: 'deny', nonce: 'nonce-deny', reason: 'operator refused',
      }));
      assert.equal(denied.ok, true, 'a denial must still be recorded');
      const used = approvals.consumeApprovalReceipt(consumeInput(denied.receipt));
      assert.equal(used.ok, false);
      assert.equal(used.code, 'not-allowed');
      const ghost = approvals.consumeApprovalReceipt(consumeInput(denied.receipt, { approvalId: 'approval-does-not-exist' }));
      assert.equal(ghost.ok, false);
      assert.equal(ghost.code, 'unknown-approval');
    },
  },
  {
    name: 'MIGRATION: legacy rows import readable but can never authorize a new effect',
    async run(approvals) {
      const legacy = approvals.importLegacyApprovalRow({
        ts: T0 - 86_400_000,
        sessionId: 'session-legacy',
        tool: 'bash',
        decision: 'approved',
        reason: 'legacy boolean row',
      });
      assert.equal(legacy.schemaVersion, 'approval_receipt_v1');
      assert.equal(legacy.state, 'legacy_unbound');
      assert.equal(legacy.authoritySource, 'legacy_unbound');
      assert.equal(legacy.effect, null, 'a legacy row has no effect identity to claim');
      assert.ok(approvals.readApprovalReceipt(legacy.approvalId), 'legacy rows stay READABLE');
      const attempt = approvals.consumeApprovalReceipt({
        approvalId: legacy.approvalId,
        nonce: legacy.nonce,
        effect: { effectId: effectBinding().effectId, digest: effectBinding().digest },
        policyEpoch: legacy.policyEpoch,
        attempt: 1,
        now: T0,
      });
      assert.equal(attempt.ok, false);
      assert.equal(attempt.code, 'legacy-unbound', 'migration must never retroactively authorize');
    },
  },
  {
    name: 'AUDIT-WRITE FAILURE: the incident is visible AND the effect stays denied',
    async run(approvals) {
      const receipt = issued(approvals);
      approvals.setApprovalAuditFaultInjector(() => { throw new Error('disk full'); });
      try {
        const result = approvals.consumeApprovalReceipt(consumeInput(receipt));
        assert.equal(result.ok, false, 'an unwritable audit trail must fail CLOSED');
        assert.equal(result.code, 'audit-write-failed');
      } finally {
        approvals.setApprovalAuditFaultInjector(null);
      }
      const incidents = approvals.listApprovalIncidents();
      assert.equal(incidents.length, 1, 'the failed write must survive as a visible incident');
      assert.equal(incidents[0].schemaVersion, 'approval_audit_incident_v1');
      assert.equal(incidents[0].approvalId, receipt.approvalId);
      assert.ok(incidents[0].detail.includes('disk full'), 'the incident must name the real cause');
      assert.equal(
        approvals.readApprovalReceipt(receipt.approvalId).consumption.length, 0,
        'a consume that could not be recorded did not happen',
      );
                                                                                            
      const retry = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(retry.ok, true, 'recovery must be possible after the incident is recorded');
    },
  },
  {
    name: 'an approval that could not be recorded was never granted',
    async run(approvals) {
      approvals.setApprovalAuditFaultInjector((phase) => {
        if (phase === 'issue') throw new Error('read-only volume');
      });
      let result;
      try {
        result = approvals.issueApprovalReceipt(issueInput({ nonce: 'nonce-unwritable' }));
      } finally {
        approvals.setApprovalAuditFaultInjector(null);
      }
      assert.equal(result.ok, false, 'an unrecorded approval must not be handed back as authority');
      assert.equal(result.code, 'audit-write-failed');
      const incidents = approvals.listApprovalIncidents();
      assert.equal(incidents.length, 1);
      assert.equal(incidents[0].phase, 'issue');
      assert.ok(incidents[0].detail.includes('read-only volume'));
      assert.equal(approvals.listApprovalReceipts().length, 0, 'no phantom receipt may linger in memory');
    },
  },
  {
    name: 'every retained structure has an explicit numeric cap',
    async run(approvals) {
      const limits = approvals.APPROVAL_RECEIPT_LIMITS;
      for (const key of ['maxPendingReceipts', 'maxProtectedFields', 'maxReceiptBytes', 'maxIncidents', 'maxPreviewChars']) {
        assert.equal(typeof limits[key], 'number', `${key} must be an explicit numeric cap`);
        assert.ok(limits[key] > 0, `${key} must be positive`);
      }
      const wide = {};
      for (let i = 0; i < limits.maxProtectedFields + 20; i += 1) wide[`field-${i}`] = `value-${i}`;
      const receipt = issued(approvals, { protectedFields: wide, nonce: 'nonce-wide' });
      assert.ok(
        receipt.protectedFields.length <= limits.maxProtectedFields,
        'protected fields must be capped, not unbounded',
      );
      approvals.setApprovalAuditFaultInjector(() => { throw new Error('io'); });
      try {
        for (let i = 0; i < limits.maxIncidents + 5; i += 1) {
          approvals.consumeApprovalReceipt(consumeInput(receipt, { nonce: receipt.nonce, attempt: i + 1 }));
        }
      } finally {
        approvals.setApprovalAuditFaultInjector(null);
      }
      assert.ok(approvals.listApprovalIncidents().length <= limits.maxIncidents, 'incidents must be capped');
    },
  },
  {
    name: 'RETENTION: the trail rotates, and a rotation never re-opens a spent grant',
    async run(approvals, root) {
      const limits = approvals.APPROVAL_RECEIPT_LIMITS;
      assert.equal(typeof limits.maxSegmentBytes, 'number');
      const receipt = issued(approvals);
      assert.equal(approvals.consumeApprovalReceipt(consumeInput(receipt)).ok, true);
                                                                               
      const file = path.join(root, 'approval-receipts.jsonl');
      await writeFile(file, `${await readFile(file, 'utf8')}${'#'.repeat(limits.maxSegmentBytes)}\n`, 'utf8');
      issued(approvals, { nonce: 'nonce-after-rotate' });
      assert.equal(fs.existsSync(`${file}.1`), true, 'the oversized segment must rotate, not grow forever');
      assert.ok(
        fs.statSync(file).size < limits.maxSegmentBytes,
        'the active segment must be small again after rotation',
      );
                                                                                
      approvals.resetApprovalReceiptRuntimeState();
      approvals.setApprovalReceiptDir(root);
      const reloaded = approvals.readApprovalReceipt(receipt.approvalId);
      assert.ok(reloaded, 'a rotated-out receipt must still be readable');
      assert.equal(reloaded.remainingBudget, 0, 'its consumption must survive the rotation');
      const replay = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(replay.ok, false);
      assert.ok(
        replay.code === 'already-consumed' || replay.code === 'budget-exhausted',
        `a rotation must not re-open a spent grant (got ${replay.code})`,
      );
    },
  },
  {
    name: 'receipts survive a process restart with their consumption state intact',
    async run(approvals, root) {
      const receipt = issued(approvals, { budget: 2 });
      assert.equal(approvals.consumeApprovalReceipt(consumeInput(receipt)).ok, true);
                                                                                   
      approvals.resetApprovalReceiptRuntimeState();
      approvals.setApprovalReceiptDir(root);
      const reloaded = approvals.readApprovalReceipt(receipt.approvalId);
      assert.ok(reloaded, 'the receipt must be recoverable from disk');
      assert.equal(reloaded.remainingBudget, 1, 'consumption state must be durable across restart');
      const replay = approvals.consumeApprovalReceipt(consumeInput(receipt));
      assert.equal(replay.ok, false);
      assert.equal(replay.code, 'already-consumed', 'a restart must not reopen a spent consumption');
    },
  },
];

async function runFixtures(approvals, root) {
  let index = 0;
  for (const fixture of FIXTURES) {
    index += 1;
                                                                               
                                                                
    const dir = path.join(root, `fixture-${index}`);
    approvals.resetApprovalReceiptRuntimeState();
    approvals.setApprovalReceiptDir(dir);
    await fixture.run(approvals, dir);
  }
}

const MUTANTS = [
  {
    name: 'unsynced append (fsync removed)',
    mutate: (source) => source.replace('fs.fsyncSync(fd);', ''),
  },
  {
    name: 'effect digest ignored on consume',
    mutate: (source) => source.replace(
      "if (receipt.effect.digest !== input.effect.digest) return refuse('effect-mismatch'",
      "if (false) return refuse('effect-mismatch'",
    ),
  },
  {
    name: 'expiry ignored',
    mutate: (source) => source.replace(
      "if (now > Date.parse(receipt.expiresAtCdt)) return refuse('expired'",
      "if (false) return refuse('expired'",
    ),
  },
  {
    name: 'nonce replay allowed at issue',
    mutate: (source) => source.replace(
      "if (usedNonces.has(nonce)) {",
      "if (false) {",
    ),
  },
  {
    name: 'double consume allowed',
    mutate: (source) => source.replace(
      'if (alreadyConsumed(receipt, input.effect.effectId, attempt))',
      'if (false)',
    ),
  },
  {
    name: 'legacy unbound rows can authorize',
    mutate: (source) => source.replace(
      "if (receipt.state === 'legacy_unbound') return refuse('legacy-unbound'",
      "if (false) return refuse('legacy-unbound'",
    ),
  },
  {
    name: 'consume audit-write failure swallowed (fails open)',
    mutate: (source) => source.replace(
      "return refuse('audit-write-failed', 'the consumption could not be recorded, so the effect is not authorized');",
      'return { ok: true, receipt } as never;',
    ),
  },
  {
    name: 'issue audit-write failure swallowed (an unrecorded approval still grants)',
    mutate: (source) => source.replace(
      "return refuse('audit-write-failed', 'the approval could not be durably recorded, so it does not exist');",
      'return { ok: true, receipt } as never;',
    ),
  },
  {
    name: 'rotation drops the rotated segment (a rotation re-opens a spent grant)',
    mutate: (source) => source.replace('for (const segment of [`${file}.1`, file]) {', 'for (const segment of [file]) {'),
  },
  {
    name: 'the durable trail grows without bound (no rotation)',
    mutate: (source) => source.replace('  rotateReceiptSegment();\n', ''),
  },
  {
    name: 'stale policy epoch accepted',
    mutate: (source) => source.replace(
      "if (receipt.policyEpoch !== input.policyEpoch) return refuse('stale-policy-epoch'",
      "if (false) return refuse('stale-policy-epoch'",
    ),
  },
];

async function run() {
  await withApprovals({}, runFixtures);
  console.log('  ok: real approval receipts bind exact effect bytes, fail closed, and stay durable');

  for (const mutant of MUTANTS) {
    let survived = false;
    try {
      await withApprovals({ mutations: { 'electron/approvalReceipts.ts': mutant.mutate } }, runFixtures);
      survived = true;
    } catch {
                                                               
    }
    assert.equal(survived, false, `negative mutant survived, this guard is decorative: ${mutant.name}`);
    console.log(`  ok: mutant rejected — ${mutant.name}`);
  }

  console.log('effect bound approval: ok');
}

await run();
