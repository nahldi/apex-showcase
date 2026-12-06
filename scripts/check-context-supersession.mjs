#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  completeIdentity,
  eventIdentity,
  loadFabric,
  openFabric,
} from './check-context-conservation.mjs';

function checkpoint(identity, sourceEventId, sourceTime, scope, value) {
  return {
    kind: 'assistant_checkpoint',
    sourceTime,
    requestId: identity.requestId,
    identity,
    scope,
    provenance: {
      actor: identity.actorKind === 'worker' ? 'worker' : 'assistant',
      source: 'supersession-fixture',
      provider: identity.provider,
      model: identity.model,
      sourceEventId,
    },
    data: {
      summary: `claim ${scope}=${value}`,
      claims: [{ key: 'deployment-channel', value, scope, confidence: 1 }],
      openLoops: [],
      resolvedLoops: [],
      evidenceRefs: [],
    },
  };
}

const loaded = await loadFabric();
try {
  const { ContextFabric } = loaded.module;
  const opened = await openFabric(ContextFabric, { now: () => Date.parse('2026-08-05T08:00:00.000Z') });
  try {
    const scopeA = 'workspace:alpha/branch:main';
    const scopeB = 'workspace:alpha/branch:release';
    const baseIdentity = completeIdentity({ branchId: 'main', requestId: 'request-base' });
    const concurrentIdentity = completeIdentity({ branchId: 'main', requestId: 'request-concurrent', attemptId: 'attempt-2' });
    const otherScopeIdentity = completeIdentity({ branchId: 'release', requestId: 'request-other-scope' });
    const base = await opened.fabric.append(checkpoint(
      baseIdentity, 'scope-a-base', '2026-08-05T07:00:00.000Z', scopeA, 'dev',
    ));
    const concurrent = await opened.fabric.append(checkpoint(
      concurrentIdentity, 'scope-a-concurrent', '2026-08-05T07:02:00.000Z', scopeA, 'canary',
    ));
    const otherScope = await opened.fabric.append(checkpoint(
      otherScopeIdentity, 'scope-b-independent', '2026-08-05T07:03:00.000Z', scopeB, 'prod',
    ));
    const correctionIdentity = completeIdentity({ branchId: 'main', requestId: 'request-correction', attemptId: 'attempt-3' });
    const correction = await opened.fabric.append({
      kind: 'correction',
      sourceTime: '2026-08-05T06:00:00.000Z',
      requestId: correctionIdentity.requestId,
      identity: correctionIdentity,
      scope: scopeA,
      provenance: {
        actor: 'user',
        source: 'causal-correction-fixture',
        sourceEventId: 'scope-a-correction',
      },
      supersedes: [base.id],
      data: {
        targetEventIds: [base.id],
        reason: 'Explicit causal correction beats the wall clock.',
        claim: { key: 'deployment-channel', value: 'staging', scope: scopeA, confidence: 1 },
      },
    });

    const projection = opened.fabric.project('2026-08-05T08:00:00.000Z');
    const active = projection.activeClaims.filter((claim) => claim.key === 'deployment-channel');
    assert.equal(active.length, 2, 'equal keys in distinct structured scopes must remain independently active');
    assert.deepEqual(new Set(active.map((claim) => claim.scope)), new Set([scopeA, scopeB]));
    assert.ok(active.some((claim) => claim.scope === scopeB && claim.value === 'prod'), 'a correction must not cross into another branch scope');

    const scopedConflict = projection.unresolvedConflicts.find((entry) =>
      entry.type === 'claim'
      && (entry.scope === scopeA || entry.key === `${scopeA}\u0000deployment-channel` || entry.key === 'deployment-channel'));
    assert.ok(scopedConflict, 'concurrent non-comparable updates must remain a queryable conflict');
    assert.ok(scopedConflict.eventIds.includes(concurrent.id), 'the concurrent update must remain in conflict evidence');
    assert.ok(scopedConflict.eventIds.includes(correction.id), 'the causal correction must remain in conflict evidence');
    assert.ok(!scopedConflict.eventIds.includes(base.id), 'the causally superseded atom must leave the active conflict set');
    assert.ok(!scopedConflict.eventIds.includes(otherScope.id), 'another scope must never contaminate this conflict set');

    assert.equal(eventIdentity(correction)?.branchId, 'main', 'correction provenance must retain its branch identity');
    assert.ok(Array.isArray(projection.inactiveAtoms), 'projection.inactiveAtoms must expose queryable superseded history');
    assert.ok(projection.inactiveAtoms.some((item) => item.eventId === base.id), 'superseded history must retain the original atom');
    assert.ok(Array.isArray(projection.supersession?.edges), 'projection.supersession.edges must expose causal edges');
    assert.ok(projection.supersession.edges.some((edge) =>
      edge.targetEventId === base.id && edge.supersedingEventId === correction.id),
    'the correction must carry an explicit causal supersession edge');
  } finally {
    await opened.dispose();
  }
} finally {
  await loaded.dispose();
}

console.log('context supersession: ok (causal correction, scoped conflict, queryable history)');
