#!/usr/bin/env node
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import {
  completeIdentity,
  loadFabric,
  loadRuntime,
  openFabric,
} from './check-context-conservation.mjs';

const SCOPE = 'task:proof-release';
const NOW = Date.parse('2026-08-08T15:00:00.000Z');

function identity(label, overrides = {}) {
  return completeIdentity({
    requestId: `proof-request-${label}`,
    turnId: `proof-turn-${label}`,
    attemptId: `proof-attempt-${label}`,
    ...overrides,
  });
}

function edge(parent) {
  return { parentEventId: parent.id, parentContentHash: parent.contentHash, relation: 'requires' };
}

async function appendSupport(fabric, label, { scope = SCOPE, branchId = 'branch-main' } = {}) {
  const atomIdentity = identity(`support-${label}`, { branchId });
  return fabric.append({
    kind: 'assistant_checkpoint', requestId: atomIdentity.requestId, identity: atomIdentity,
    trust: 'trusted', scope,
    provenance: { actor: 'assistant', source: 'proof-support', sourceEventId: `proof-support:${label}` },
    data: { summary: `support ${label}`, claims: [{ key: `support:${label}`, value: true, scope }], openLoops: [], resolvedLoops: [], evidenceRefs: [] },
  });
}

async function appendProof(fabric, label, support, { verifierReceiptIds = [], waiverApprovalReceiptId, status, waiver } = {}) {
  const proofIdentity = identity(`obligation-${label}`, { actorKind: 'system', actorId: 'context-kernel' });
  return fabric.append({
    kind: 'proof_obligation', requestId: proofIdentity.requestId, identity: proofIdentity,
    trust: 'trusted', scope: SCOPE, support: [edge(support)],
    provenance: { actor: 'system', source: 'proof-obligation-test', sourceEventId: `proof-obligation:${label}` },
    data: {
      obligationId: 'release-proof', statement: 'Prove the release against the bound frontier.',
      required: true, scope: SCOPE, verifierReceiptIds,
      ...(waiverApprovalReceiptId ? { waiverApprovalReceiptId } : {}),
      ...(status ? { status } : {}), ...(waiver ? { waiver } : {}),
    },
  });
}

async function appendGenericReceipt(fabric, label, status = 'completed') {
  return fabric.append({
    kind: 'completed_tool_receipt', requestId: `generic-request-${label}`, toolCallId: `generic-tool-${label}`,
    provenance: { actor: 'tool', source: 'generic-receipt', sourceEventId: `generic-receipt:${label}` },
    data: { toolName: 'generic_tool', status, summary: 'generic result', resultHash: '1'.repeat(64), toolIdentityHash: '2'.repeat(64) },
  });
}

async function appendVerifier(fabric, label, { binding, status = 'completed', identityOverrides = {} } = {}) {
  const proofBinding = binding ?? fabric.createProofBinding('release-proof', SCOPE);
  const toolIdentity = identity(`verifier-${label}`, {
    actorKind: 'tool', actorId: 'release-verifier', toolCallId: `verifier-tool-${label}`, ...identityOverrides,
  });
  return fabric.append({
    kind: 'completed_tool_receipt', requestId: toolIdentity.requestId, toolCallId: toolIdentity.toolCallId,
    identity: toolIdentity, trust: 'trusted',
    provenance: { actor: 'tool', source: 'immutable-real-verifier', sourceEventId: `bound-verifier:${label}` },
    data: {
      toolName: 'release_verifier', status, summary: status === 'completed' ? 'verified' : 'failed',
      resultHash: '3'.repeat(64), toolIdentityHash: '4'.repeat(64),
      verifier: { ...proofBinding, verifierId: 'release-verifier-v1' },
    },
  });
}

async function runCoreProofs(ContextFabric) {
  const opened = await openFabric(ContextFabric, { now: () => NOW });
  try {
    const support = await appendSupport(opened.fabric, 'primary');
    const unrelated = await appendSupport(opened.fabric, 'unrelated', { scope: 'task:unrelated', branchId: 'branch-unrelated' });
    await appendProof(opened.fabric, 'open', support);
    assert.equal(opened.fabric.project().proofObligations[0]?.status, 'open');
    assert.equal(opened.fabric.assessCompletion({ dependentEventIds: [support.id] }).ready, false, 'dependent completion must block on open proof');
    assert.equal(opened.fabric.assessCompletion({ dependentEventIds: [unrelated.id] }).ready, true, 'unrelated action must not inherit proof blocker');

    const generic = await appendGenericReceipt(opened.fabric, 'missing-binding');
    await assert.rejects(appendProof(opened.fabric, 'generic-close', support, { verifierReceiptIds: [generic.id] }), /missing|failed|foreign|stale/i);
    const binding = opened.fabric.createProofBinding('release-proof', SCOPE);
    await assert.rejects(appendVerifier(opened.fabric, 'failed', { binding, status: 'failed' }), /failed|invalid/i);
    await assert.rejects(appendVerifier(opened.fabric, 'foreign', {
      binding: { ...binding, governanceRoot: '9'.repeat(64) },
    }), /foreign|invalid|stale/i);

    await appendProof(opened.fabric, 'free-text-waiver', support, { status: 'waived', waiver: 'the model says it is fine' });
    assert.equal(opened.fabric.project().proofObligations[0]?.status, 'open', 'free-text status/waiver must be inert');

    const valid = await appendVerifier(opened.fabric, 'valid');
    await appendProof(opened.fabric, 'closed', support, { verifierReceiptIds: [valid.id] });
    let projection = opened.fabric.project();
    assert.equal(projection.proofObligations[0]?.status, 'closed', 'real successful bound receipt must close proof');
    assert.equal(projection.completionAssessment.ready, true, 'closed required proof must release completion');
    for (const profile of ['openai', 'anthropic', 'xai', 'moonshot']) {
      const view = opened.fabric.compileProviderView({ profile, budget: 4_096 });
      assert.equal(view.semanticFloor.proofObligations[0]?.status, 'closed', `${profile}: proof semantics diverged`);
      assert.equal(view.stableTruth.completionAssessment.ready, true, `${profile}: completion semantics diverged`);
      assert.ok(view.estimatedTokens <= view.budget, `${profile}: proof floor exceeded token budget`);
    }

    const invalidator = identity('support-correction', { actorKind: 'system', actorId: 'context-kernel' });
    await opened.fabric.append({
      kind: 'correction', requestId: invalidator.requestId, identity: invalidator, trust: 'trusted', scope: SCOPE,
      provenance: { actor: 'system', source: 'support-correction', sourceEventId: 'proof-support-correction' },
      supersedes: [support.id], data: { targetEventIds: [support.id], reason: 'support changed after verification' },
    });
    projection = opened.fabric.project();
    assert.equal(projection.proofObligations[0]?.status, 'open', 'support correction must reopen closed proof');
    assert.ok(projection.proofObligations[0]?.blockerCodes.includes('support_inoperative'));
    await assert.rejects(appendVerifier(opened.fabric, 'stale-after-correction', { binding }), /stale|invalid|foreign/i);
    assert.equal(opened.fabric.assessCompletion({ dependentEventIds: [support.id] }).ready, false);
    return true;
  } finally {
    await opened.dispose();
  }
}

async function runOperatorWaiver(ContextFabric, fakeActorKind = false) {
  const opened = await openFabric(ContextFabric, { now: () => NOW });
  try {
    const support = await appendSupport(opened.fabric, 'waiver');
    await appendProof(opened.fabric, 'waiver-open', support);
    const binding = opened.fabric.createProofBinding('release-proof', SCOPE);
    const operatorIdentity = identity('operator-approval', {
      actorKind: fakeActorKind ? 'assistant' : 'operator', actorId: 'gabriel',
    });
    const approvalPromise = opened.fabric.append({
      kind: 'operator_approval_receipt', requestId: operatorIdentity.requestId, identity: operatorIdentity,
      trust: 'trusted', scope: SCOPE,
      provenance: { actor: 'user', source: 'durable-operator-approval', sourceEventId: `operator-waiver:${fakeActorKind}` },
      data: { ...binding, approvalId: 'approval-1', decision: 'waive', approvedBy: 'gabriel' },
    });
    if (fakeActorKind) {
      await assert.rejects(approvalPromise, /operator|invalid|foreign/i);
      return;
    }
    const approval = await approvalPromise;
    await appendProof(opened.fabric, 'waived', support, { waiverApprovalReceiptId: approval.id });
    const obligation = opened.fabric.project().proofObligations[0];
    assert.equal(obligation?.status, 'waived', 'only bound durable operator receipt may waive');
    assert.equal(opened.fabric.project().completionAssessment.ready, true);
  } finally {
    await opened.dispose();
  }
}

async function runRuntimeProof(RuntimeModule, FabricModule) {
  const opened = await openFabric(FabricModule.ContextFabric, { now: () => NOW });
  const root = opened.root;
  const sessionId = opened.sessionId;
  let runtime;
  try {
    const support = await appendSupport(opened.fabric, 'runtime');
    const unrelated = await appendSupport(opened.fabric, 'runtime-unrelated', { scope: 'task:unrelated', branchId: 'branch-unrelated' });
    await appendProof(opened.fabric, 'runtime-open', support);
    await opened.fabric.close();
    runtime = new RuntimeModule.ContextFabricRuntime({ rootDir: root });

    let dependentDispatches = 0;
    await assert.rejects(runtime.executeToolExactlyOnce(sessionId, {
      requestId: 'blocked-action', toolCallId: 'blocked-tool', toolName: 'dependent_mutator', args: {},
      effectClass: 'mutating', dependencyEventIds: [support.id], dependencyScope: SCOPE,
    }, async () => { dependentDispatches += 1; return 'should not run'; }), /dependent completion\/action blocked/i);
    assert.equal(dependentDispatches, 0, 'open proof must block before dispatch');

    const verifierAtomIdentity = identity('runtime-verifier', {
      actorKind: 'tool', actorId: 'release-verifier', toolCallId: 'runtime-verifier-tool',
    });
    const verified = await runtime.executeVerifierExactlyOnce(sessionId, {
      requestId: verifierAtomIdentity.requestId,
      toolCallId: verifierAtomIdentity.toolCallId,
      toolName: 'release_verifier', args: { suite: 'focused' }, effectClass: 'read_only',
      atomIdentity: verifierAtomIdentity,
      verifier: { obligationId: 'release-proof', scope: SCOPE, verifierId: 'release-verifier-v1' },
    }, async () => 'verified');
    assert.match(String(verified.result), /verified/);
    const resolutionIdentity = identity('runtime-resolution', { actorKind: 'system', actorId: 'context-kernel' });
    await runtime.appendProofObligation(sessionId, {
      requestId: resolutionIdentity.requestId, obligationId: 'release-proof',
      statement: 'Prove the release against the bound frontier.', required: true, scope: SCOPE,
      support: [edge(support)], verifierReceiptIds: [verified.receiptEventId], identity: resolutionIdentity,
    });
    const runtimeAssessment = await runtime.assessCompletion(sessionId, { dependentEventIds: [support.id], scope: SCOPE });
    const runtimeInspect = await runtime.inspectContext(sessionId);
    assert.equal(runtimeAssessment.ready, true, JSON.stringify({ runtimeAssessment, runtimeInspect }));
    await runtime.executeToolExactlyOnce(sessionId, {
      requestId: 'ready-action', toolCallId: 'ready-tool', toolName: 'dependent_mutator', args: {},
      effectClass: 'mutating', dependencyEventIds: [support.id], dependencyScope: SCOPE,
    }, async () => { dependentDispatches += 1; return 'done'; });
    assert.equal(dependentDispatches, 1, 'closed proof must release exactly one dependent dispatch');

    let unrelatedDispatches = 0;
    await runtime.executeToolExactlyOnce(sessionId, {
      requestId: 'unrelated-action', toolCallId: 'unrelated-tool', toolName: 'unrelated_mutator', args: {},
      effectClass: 'mutating', dependencyEventIds: [unrelated.id], dependencyScope: 'task:unrelated',
    }, async () => { unrelatedDispatches += 1; return 'done'; });
    assert.equal(unrelatedDispatches, 1, 'unrelated action must not be gated by another dependency branch');
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await opened.fabric.close().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}

const fabric = await loadFabric();
const runtime = await loadRuntime();
try {
  await runCoreProofs(fabric.module.ContextFabric);
  await runOperatorWaiver(fabric.module.ContextFabric, false);
  await runOperatorWaiver(fabric.module.ContextFabric, true);
  await runRuntimeProof(runtime.module, fabric.module);
} finally {
  await runtime.dispose();
  await fabric.dispose();
}

for (const [name, mutate, probe] of [
  ['failed-receipt', (source) => source
    .replaceAll("receipt.data.status !== 'completed'", 'false')
    .replaceAll("event.data.status !== 'completed'", 'false'), runCoreProofs],
  ['binding', (source) => source.replace(/function proofBindingMatches\([\s\S]*?\n}\n\nfunction supportDepth/, 'function proofBindingMatches() { return true; }\n\nfunction supportDepth'), runCoreProofs],
  ['operator-authority', (source) => source.replaceAll("event.identity.actorKind !== 'operator'", 'false').replaceAll("approval.identity?.actorKind !== 'operator'", 'false'), (ContextFabric) => runOperatorWaiver(ContextFabric, true)],
]) {
  const mutant = await loadFabric({ mutations: { 'electron/contextFabric.ts': mutate } });
  try {
    await assert.rejects(probe(mutant.module.ContextFabric), undefined, `${name} mutant survived proof oracle`);
  } finally {
    await mutant.dispose();
  }
}

console.log('context proof obligations: ok (real/missing/failed/foreign/stale receipts, reopen, no free-text waiver, durable operator waiver, dependent runtime gate, 4 profiles, 3 mutants killed)');
