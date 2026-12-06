#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  completeIdentity,
  loadFabric,
  openFabric,
} from './check-context-conservation.mjs';

const PROFILES = ['openai', 'anthropic', 'xai', 'moonshot'];
const SCOPE = 'task:causal-release';
const BASE_TIME = Date.parse('2026-08-08T12:00:00.000Z');

function identity(label, overrides = {}) {
  return completeIdentity({
    requestId: `request-${label}`,
    turnId: `turn-${label}`,
    attemptId: `attempt-${label}`,
    ...overrides,
  });
}

function atomInput(label, id, { support = [], scope = SCOPE, expiresAt, branchId = 'branch-main', trust = 'trusted' } = {}) {
  const atomIdentity = identity(label, { branchId });
  return {
    kind: 'assistant_checkpoint',
    sourceTime: '2026-08-08T12:00:00.000Z',
    requestId: atomIdentity.requestId,
    identity: atomIdentity,
    trust,
    scope,
    ...(support.length ? { support } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    provenance: { actor: 'assistant', source: 'causal-fixture', sourceEventId: `causal:${id}` },
    data: {
      summary: `atom ${id}`,
      claims: [{ key: `atom:${id}`, value: 'operative', scope, confidence: 1 }],
      openLoops: [], resolvedLoops: [], evidenceRefs: [],
    },
  };
}

function edge(parent, relation = 'derived_from') {
  return { parentEventId: parent.id, parentContentHash: parent.contentHash, relation };
}

async function appendObligation(fabric, label, parent, receiptIds = [], waiverApprovalReceiptId) {
  const obligationIdentity = identity(`obligation-${label}`, { actorKind: 'system', actorId: 'context-kernel' });
  return fabric.append({
    kind: 'proof_obligation',
    requestId: obligationIdentity.requestId,
    identity: obligationIdentity,
    trust: 'trusted',
    scope: SCOPE,
    support: [edge(parent, 'requires')],
    provenance: { actor: 'system', source: 'proof-fixture', sourceEventId: `proof:${label}:${receiptIds.join(',')}:${waiverApprovalReceiptId ?? ''}` },
    data: {
      obligationId: 'proof-release', statement: 'Run the release verifier.', required: true, scope: SCOPE,
      verifierReceiptIds: receiptIds, ...(waiverApprovalReceiptId ? { waiverApprovalReceiptId } : {}),
    },
  });
}

async function appendVerifier(fabric, label) {
  const binding = fabric.createProofBinding('proof-release', SCOPE);
  const toolIdentity = identity(`verifier-${label}`, {
    actorKind: 'tool', actorId: 'release-verifier', toolCallId: `tool-${label}`,
  });
  return fabric.append({
    kind: 'completed_tool_receipt',
    requestId: toolIdentity.requestId,
    toolCallId: toolIdentity.toolCallId,
    identity: toolIdentity,
    trust: 'trusted',
    provenance: { actor: 'tool', source: 'real-verifier-fixture', sourceEventId: `verifier:${label}` },
    data: {
      toolName: 'release_verifier', status: 'completed', summary: 'all checks passed',
      resultHash: 'a'.repeat(64), toolIdentityHash: 'b'.repeat(64),
      verifier: { ...binding, verifierId: 'release-verifier-v1' },
    },
  });
}

async function invalidateRoot(fabric, mode, root, nowRef) {
  const invalidator = identity(`invalidate-${mode}`, { actorKind: 'system', actorId: 'context-kernel' });
  if (mode === 'expiry') {
    nowRef.value = Date.parse('2026-08-08T14:00:00.000Z');
    return;
  }
  if (mode === 'correction') {
    await fabric.append({
      kind: 'correction', requestId: invalidator.requestId, identity: invalidator, trust: 'trusted', scope: SCOPE,
      provenance: { actor: 'user', source: 'causal-correction', sourceEventId: `invalidate:${mode}` },
      supersedes: [root.id], data: { targetEventIds: [root.id], reason: 'source corrected' },
    });
    return;
  }
  if (mode === 'supersession') {
    await fabric.append({
      kind: 'decision', requestId: invalidator.requestId, identity: invalidator, trust: 'trusted', scope: SCOPE,
      provenance: { actor: 'system', source: 'causal-supersession', sourceEventId: `invalidate:${mode}` },
      supersedes: [root.id], data: { key: 'replacement', value: 'new-root' },
    });
    return;
  }
  await fabric.append({
    kind: 'support_invalidation', requestId: invalidator.requestId, identity: invalidator, trust: 'trusted', scope: SCOPE,
    provenance: { actor: 'system', source: 'causal-invalidation', sourceEventId: `invalidate:${mode}` },
    data: { targetEventIds: [root.id], reason: mode },
  });
}

async function runCascade(ContextFabric, mode, compact = false) {
  const nowRef = { value: BASE_TIME };
  const opened = await openFabric(ContextFabric, {
    now: () => nowRef.value,
    maxSegmentBytes: compact ? 4_096 : undefined,
  });
  let reopened;
  try {
    const root = await opened.fabric.append(atomInput(`root-${mode}`, 'A', {
      expiresAt: mode === 'expiry' ? '2026-08-08T13:00:00.000Z' : undefined,
    }));
    const child = await opened.fabric.append(atomInput(`child-${mode}`, 'B', { support: [edge(root)] }));
    const grandchild = await opened.fabric.append(atomInput(`grandchild-${mode}`, 'C', { support: [edge(child)] }));
    const unrelated = await opened.fabric.append(atomInput(`unrelated-${mode}`, `U-${mode}`, {
      scope: 'task:unrelated', branchId: 'branch-unrelated',
    }));
    await appendObligation(opened.fabric, `open-${mode}`, grandchild);
    const verifier = await appendVerifier(opened.fabric, mode);
    await appendObligation(opened.fabric, `closed-${mode}`, grandchild, [verifier.id]);
    assert.equal(opened.fabric.project().proofObligations[0]?.status, 'closed', `${mode}: real bound verifier must close proof`);

    await invalidateRoot(opened.fabric, mode, root, nowRef);
    const projection = opened.fabric.project(new Date(nowRef.value).toISOString());
    const inactive = new Map(projection.inactiveAtoms.map((item) => [item.eventId, item.reason]));
    assert.equal(inactive.get(child.id), 'unsupported', `${mode}: B must lose transitive support`);
    assert.equal(inactive.get(grandchild.id), 'unsupported', `${mode}: C must lose transitive support`);
    assert.equal(inactive.has(unrelated.id), false, `${mode}: unrelated branch must remain operative`);
    assert.equal(projection.proofObligations[0]?.status, 'open', `${mode}: closed proof must reopen`);
    assert.ok(projection.proofObligations[0]?.blockerCodes.includes('support_inoperative'), `${mode}: reopened proof must name support`);
    assert.ok(projection.supportGraph.invalidations.some((item) => item.targetEventId === grandchild.id && item.reason === 'transitive'));
    assert.equal(opened.fabric.retrieveAtom({ atomId: child.id }).contentHash, child.contentHash, `${mode}: invalidated history must remain recoverable`);
    assert.equal(opened.fabric.assessCompletion({ dependentEventIds: [unrelated.id] }).ready, true, `${mode}: unrelated action must stay ready`);
    assert.equal(opened.fabric.assessCompletion({ dependentEventIds: [grandchild.id] }).ready, false, `${mode}: dependent action must block`);

    for (const profile of PROFILES) {
      const view = opened.fabric.compileProviderView({ profile, budget: 8_192 });
      assert.equal(view.stableTruth.activeClaims.some((claim) => claim.eventId === child.id || claim.eventId === grandchild.id), false, `${mode}/${profile}: unsupported truth leaked`);
      assert.equal(view.semanticFloor.proofObligations[0]?.status, 'open', `${mode}/${profile}: proof floor diverged`);
      assert.ok(view.semanticFloor.completionBlockers.some((item) => item.kind === 'proof_obligation'), `${mode}/${profile}: blocker floor missing`);
      assert.ok(view.estimatedTokens <= view.budget, `${mode}/${profile}: provider budget exceeded`);
    }

    const rootBefore = projection.truthRoot;
    await opened.fabric.writeSnapshot();
    await opened.fabric.close();
    reopened = await ContextFabric.open({ directory: opened.root, sessionId: opened.sessionId, now: () => nowRef.value });
    assert.equal(reopened.project(new Date(nowRef.value).toISOString()).truthRoot, rootBefore, `${mode}: restart changed canonical root`);
    assert.equal(reopened.project(new Date(nowRef.value).toISOString()).proofObligations[0]?.status, 'open', `${mode}: restart reclosed stale proof`);
  } finally {
    await reopened?.close().catch(() => undefined);
    await opened.fabric.close().catch(() => undefined);
    await rm(opened.root, { recursive: true, force: true });
  }
}

async function runGates(ContextFabric) {
  const opened = await openFabric(ContextFabric, { now: () => BASE_TIME });
  try {
    const parent = await opened.fabric.append(atomInput('gate-parent', 'gate-parent'));
    await assert.rejects(
      opened.fabric.append(atomInput('gate-untrusted', 'untrusted', { support: [edge(parent)], trust: 'untrusted' })),
      /explicit trusted identity/i,
    );
    const foreignIdentity = identity('foreign', { branchId: 'foreign-branch' });
    await assert.rejects(opened.fabric.append({
      ...atomInput('foreign', 'foreign', { support: [edge(parent)], branchId: 'foreign-branch' }),
      identity: foreignIdentity,
    }), /identity|scope/i);
    await assert.rejects(opened.fabric.append(atomInput('forward', 'forward', {
      support: [{ parentEventId: 'cf_future_cycle', parentContentHash: 'f'.repeat(64), relation: 'requires' }],
    })), /parent does not exist/i, 'forward/cycle-capable edges must fail closed');

    const fanInParents = [parent];
    for (let index = 1; index < 9; index += 1) fanInParents.push(await opened.fabric.append(atomInput(`fanin-${index}`, `fanin-${index}`)));
    await assert.rejects(opened.fabric.append(atomInput('fanin-child', 'fanin-child', {
      support: fanInParents.map((item) => edge(item)),
    })), /fan-in/i);

    for (let index = 0; index < 32; index += 1) {
      await opened.fabric.append(atomInput(`fanout-${index}`, `fanout-${index}`, { support: [edge(parent)] }));
    }
    await assert.rejects(opened.fabric.append(atomInput('fanout-overflow', 'fanout-overflow', { support: [edge(parent)] })), /fan-out/i);

    let depthParent = fanInParents[1];
    for (let index = 1; index <= 12; index += 1) {
      depthParent = await opened.fabric.append(atomInput(`depth-${index}`, `depth-${index}`, { support: [edge(depthParent)] }));
    }
    await assert.rejects(opened.fabric.append(atomInput('depth-overflow', 'depth-overflow', { support: [edge(depthParent)] })), /depth/i);

    const segment = path.join(opened.fabric.sessionDirectory, 'events-000001.jsonl');
    const oldRecord = JSON.parse((await readFile(segment, 'utf8')).split(/\r?\n/).find(Boolean));
    assert.equal(Object.hasOwn(oldRecord, 'support'), false, 'legacy records must remain byte-verifiable without synthesized support');
  } finally {
    await opened.dispose();
  }
}

async function runRace(ContextFabric) {
  const opened = await openFabric(ContextFabric, { now: () => BASE_TIME, maxSegmentBytes: 4_096 });
  let reopened;
  try {
    const root = await opened.fabric.append(atomInput('race-root', 'race-root'));
    const correctionIdentity = identity('race-correction', { actorKind: 'system', actorId: 'context-kernel' });
    const childPromise = opened.fabric.append(atomInput('race-child', 'race-child', { support: [edge(root)] }));
    const correctionPromise = opened.fabric.append({
      kind: 'correction', requestId: correctionIdentity.requestId, identity: correctionIdentity, trust: 'trusted', scope: SCOPE,
      provenance: { actor: 'system', source: 'race-correction', sourceEventId: 'race:correction' },
      supersedes: [root.id], data: { targetEventIds: [root.id], reason: 'race correction' },
    });
    const [childResult] = await Promise.allSettled([childPromise, correctionPromise]);
    const projection = opened.fabric.project();
    if (childResult.status === 'fulfilled') {
      assert.ok(projection.inactiveAtoms.some((item) => item.eventId === childResult.value.id), 'race child cannot remain operative');
    } else {
      assert.match(String(childResult.reason), /inactive|support/i);
    }
    await opened.fabric.close();
    reopened = await ContextFabric.open({ directory: opened.root, sessionId: opened.sessionId, now: () => BASE_TIME, maxSegmentBytes: 4_096 });
    if (childResult.status === 'fulfilled') assert.ok(reopened.project().inactiveAtoms.some((item) => item.eventId === childResult.value.id));
  } finally {
    await reopened?.close().catch(() => undefined);
    await opened.fabric.close().catch(() => undefined);
    await rm(opened.root, { recursive: true, force: true });
  }
}

const loaded = await loadFabric();
try {
  for (const mode of ['correction', 'supersession', 'expiry', 'poison', 'revocation']) {
    await runCascade(loaded.module.ContextFabric, mode, mode === 'revocation');
  }
  await runGates(loaded.module.ContextFabric);
  await runRace(loaded.module.ContextFabric);
} finally {
  await loaded.dispose();
}

const mutant = await loadFabric({
  mutations: {
    'electron/contextFabric.ts': (source) => source.replace(
      "          setInactive(event.id, 'unsupported', cause);",
      '          void cause;',
    ),
  },
});
try {
  await assert.rejects(runCascade(mutant.module.ContextFabric, 'revocation'), /B must lose transitive support|C must lose transitive support|unsupported truth leaked/i);
} finally {
  await mutant.dispose();
}

console.log('context causal dependencies: ok (5 cascades, race/restart/rotation, identity/scope/trust/cycle/fan/depth gates, 4 profiles, legacy migration, transitive mutant killed)');
