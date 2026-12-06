#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  assertTotalPartition,
  completeIdentity,
  conservationPartition,
  loadFabric,
  openFabric,
  partitionClass,
  partitionItems,
  userIntentInput,
} from './check-context-conservation.mjs';

                                                                                   
                                                                                     
                                                                                  
                                                                                     
                                                           
const SATURATED_CONSTRAINTS = 40;
const SATURATED_OPEN_LOOPS = 48;
const SATURATED_RECEIPTS = 64;
const FLOOR_LIST_CAP = 16;

async function buildSaturatedSession(ContextFabric) {
  const opened = await openFabric(ContextFabric, { now: () => Date.parse('2026-08-05T10:00:00.000Z') });
  const identity = completeIdentity({ requestId: 'saturated-request', actorKind: 'user', actorId: 'operator' });
  await opened.fabric.append(userIntentInput({
    sourceEventId: 'saturated-current-intent',
    identity,
    goal: 'SATURATED_INTENT keep the context kernel alive on a long session.',
    constraints: Array.from(
      { length: SATURATED_CONSTRAINTS },
      (_, index) => `SATURATED_CONSTRAINT_${String(index).padStart(3, '0')} ${'c'.repeat(110)}`,
    ),
  }));
  for (let index = 0; index < SATURATED_OPEN_LOOPS / 2; index += 1) {
    const tag = String(index).padStart(3, '0');
    await opened.fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: `2026-08-05T09:${String(10 + index).padStart(2, '0')}:00.000Z`,
      requestId: `saturated-checkpoint-${tag}`,
      identity: completeIdentity({ requestId: `saturated-checkpoint-${tag}`, attemptId: `saturated-attempt-${tag}` }),
      provenance: { actor: 'assistant', source: 'saturated-fixture', sourceEventId: `saturated-checkpoint-${tag}` },
      data: {
        summary: `SATURATED_LIFECYCLE_${tag} interrupted mid-migration.`,
        claims: [],
        openLoops: [
          `SATURATED_OPEN_LOOP_${tag}_a ${'o'.repeat(110)}`,
          `SATURATED_OPEN_LOOP_${tag}_b ${'o'.repeat(110)}`,
        ],
        resolvedLoops: [],
        evidenceRefs: [],
      },
    });
  }
  for (let index = 0; index < SATURATED_RECEIPTS; index += 1) {
    const tag = String(index).padStart(3, '0');
    await opened.fabric.append({
      kind: 'completed_tool_receipt',
      sourceTime: `2026-08-05T09:${String(index % 60).padStart(2, '0')}:30.000Z`,
      requestId: `saturated-tool-${tag}`,
      toolCallId: `saturated-call-${tag}`,
      identity: completeIdentity({
        requestId: `saturated-tool-${tag}`, toolCallId: `saturated-call-${tag}`,
        actorKind: 'tool', actorId: 'write_file',
      }),
      provenance: { actor: 'tool', source: 'saturated-fixture', sourceEventId: `saturated-receipt-${tag}` },
      data: {
        toolName: 'write_file',
        status: 'completed',
        summary: `SATURATED_RECEIPT_${tag} wrote module ${tag} ${'r'.repeat(120)}`,
        resultHash: index.toString(16).padStart(64, '0'),
        toolIdentityHash: (index + 1).toString(16).padStart(64, '0'),
      },
    });
  }
  return { opened, identity };
}

async function saturatedFloorProof(ContextFabric) {
  const { opened, identity } = await buildSaturatedSession(ContextFabric);
  try {
    const consumer = { ...identity, consumerId: 'saturated-openai', projectionEpoch: 2 };
    const projection = opened.fabric.project();
    assert.ok(
      projection.executedReceipts.length >= SATURATED_RECEIPTS,
      'fixture must actually saturate the executed-receipt floor',
    );

                                                                      
    const view = opened.fabric.compileProviderView({
      profile: 'openai', budget: 4096, query: 'context kernel migration', consumer,
    });
    assert.ok(view && typeof view === 'object', 'a saturated floor must still compile a provider view');
    assert.ok(view.estimatedTokens <= 4096, 'a capped floor must let the reduction loop reach the budget');
    assert.equal(view.omitted.budgetOverflowTokens ?? 0, 0, 'a view that fits must record no overflow');

                                                                    
    for (const [name, list] of [
      ['constraints', view.semanticFloor.constraints],
      ['openLoops', view.semanticFloor.openLoops],
      ['receipts', view.semanticFloor.receipts],
    ]) {
      assert.ok(list.length > 0, `semantic floor ${name} must stay present`);
      assert.ok(list.length <= FLOOR_LIST_CAP, `semantic floor ${name} must be bounded (${list.length} > ${FLOOR_LIST_CAP})`);
    }
                                                                            
    assert.match(
      String(view.semanticFloor.receipts.at(-1)),
      new RegExp(`SATURATED_RECEIPT_${String(SATURATED_RECEIPTS - 1).padStart(3, '0')}`),
      'a bounded floor must keep the NEWEST receipt',
    );

                                       
    const expectedDrops = (SATURATED_CONSTRAINTS - FLOOR_LIST_CAP)
      + (SATURATED_OPEN_LOOPS - FLOOR_LIST_CAP)
      + (SATURATED_RECEIPTS - FLOOR_LIST_CAP);
    assert.equal(
      view.omitted.semanticFloor, expectedDrops,
      'every floor entry dropped by the caps must be counted in omitted.semanticFloor',
    );
                                                                       
    assertTotalPartition(view, SATURATED_RECEIPTS + SATURATED_OPEN_LOOPS, 'saturated floor view');
    const omittedPartition = partitionClass(conservationPartition(view), 'omittedRecoverable');
    for (const item of partitionItems(omittedPartition)) {
      assert.ok(item.retrievalHandle, 'every floor omission must remain retrievable');
    }

                                                                                    
    const degraded = opened.fabric.compileProviderView({
      profile: 'openai', budget: 256, query: 'context kernel migration', consumer,
    });
    assert.ok(degraded && typeof degraded === 'object', 'an unmeetable budget must still return a semantic view');
    assert.ok(
      degraded.estimatedTokens > 256,
      'this fixture must genuinely exceed the smallest legal budget, or the degrade path is untested',
    );
    assert.equal(
      degraded.omitted.budgetOverflowTokens, degraded.estimatedTokens - 256,
      'residual budget overflow must be recorded on the view, not thrown away',
    );
    for (const marker of ['SATURATED_INTENT', 'SATURATED_CONSTRAINT', 'SATURATED_OPEN_LOOP', 'SATURATED_RECEIPT']) {
      assert.ok(JSON.stringify(degraded).includes(marker), `a degraded view must still carry the ${marker} floor`);
    }
    assert.ok(degraded.conservationReceipt, 'a degraded view must still carry its conservation receipt');

                                                                                 
    assert.throws(
      () => opened.fabric.compileProviderView({ profile: 'openai', budget: 32, query: 'irreducible floor' }),
      /budget|irreducible|semantic floor/i,
      'a budget below the irreducible semantic floor must stay a typed caller failure',
    );
  } finally {
    await opened.dispose();
  }
}

const loaded = await loadFabric();
try {
  const { ContextFabric } = loaded.module;
  await saturatedFloorProof(ContextFabric);
  const opened = await openFabric(ContextFabric, { now: () => Date.parse('2026-08-05T09:00:00.000Z') });
  try {
    const identity = completeIdentity({ requestId: 'budget-request', actorKind: 'user', actorId: 'operator' });
    await opened.fabric.append(userIntentInput({
      sourceEventId: 'budget-current-intent',
      identity,
      goal: 'FLOOR_CURRENT_INTENT preserve the deployment safety proof.',
      constraints: ['FLOOR_CONSTRAINT never replay an unknown mutator.'],
      claims: Array.from({ length: 96 }, (_, index) => ({
        key: `oversized-fact-${String(index).padStart(3, '0')}`,
        value: `RECOVERABLE_${index}_${'x'.repeat(700)}`,
        confidence: 0.5,
      })),
    }));
    await opened.fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-05T08:10:00.000Z',
      requestId: 'budget-checkpoint',
      identity: completeIdentity({ requestId: 'budget-checkpoint', attemptId: 'attempt-budget-2' }),
      provenance: { actor: 'assistant', source: 'budget-fixture', sourceEventId: 'budget-checkpoint' },
      data: {
        summary: 'FLOOR_LIFECYCLE running recovery proof.',
        claims: [],
        openLoops: ['FLOOR_OPEN_LOOP reconcile the unknown remote effect.'],
        resolvedLoops: [],
        evidenceRefs: [],
      },
    });
    await opened.fabric.append({
      kind: 'completed_tool_receipt',
      sourceTime: '2026-08-05T08:11:00.000Z',
      requestId: 'budget-tool-request',
      toolCallId: 'budget-tool-call',
      identity: completeIdentity({ requestId: 'budget-tool-request', toolCallId: 'budget-tool-call', actorKind: 'tool', actorId: 'read_file' }),
      provenance: { actor: 'tool', source: 'budget-fixture', sourceEventId: 'budget-tool-receipt' },
      data: {
        toolName: 'read_file',
        status: 'completed',
        summary: 'FLOOR_TOOL_RECEIPT read completed before interruption.',
        resultHash: 'a'.repeat(64),
        toolIdentityHash: 'b'.repeat(64),
      },
    });
    await opened.fabric.append({
      kind: 'terminal_error',
      sourceTime: '2026-08-05T08:12:00.000Z',
      requestId: 'budget-terminal-request',
      identity: completeIdentity({ requestId: 'budget-terminal-request', attemptId: 'attempt-budget-2' }),
      provenance: { actor: 'system', source: 'budget-fixture', sourceEventId: 'budget-terminal-error' },
      data: {
        code: 'FLOOR_TERMINAL_ERROR',
        message: 'Provider disconnected after the completed receipt.',
        retryable: true,
        provider: 'openai',
        model: 'gpt-5.6-sol',
      },
    });
    await opened.fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-05T08:13:00.000Z',
      requestId: 'budget-conflict-a',
      identity: completeIdentity({ requestId: 'budget-conflict-a' }),
      scope: 'workspace:alpha/branch:main',
      provenance: { actor: 'assistant', source: 'budget-fixture', sourceEventId: 'budget-conflict-a' },
      data: {
        summary: 'first conflict',
        claims: [{ key: 'FLOOR_CONFLICT', value: 'one', scope: 'workspace:alpha/branch:main', confidence: 1 }],
        openLoops: [], resolvedLoops: [], evidenceRefs: [],
      },
    });
    await opened.fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-05T08:13:01.000Z',
      requestId: 'budget-conflict-b',
      identity: completeIdentity({ requestId: 'budget-conflict-b', attemptId: 'attempt-budget-3' }),
      scope: 'workspace:alpha/branch:main',
      provenance: { actor: 'assistant', source: 'budget-fixture', sourceEventId: 'budget-conflict-b' },
      data: {
        summary: 'second conflict',
        claims: [{ key: 'FLOOR_CONFLICT', value: 'two', scope: 'workspace:alpha/branch:main', confidence: 1 }],
        openLoops: [], resolvedLoops: [], evidenceRefs: [],
      },
    });

    for (const budget of [512, 768, 1024, 2048]) {
      const view = opened.fabric.compileProviderView({
        profile: 'openai',
        budget,
        query: 'deployment safety unknown effect',
        consumer: { ...identity, consumerId: `budget-${budget}`, projectionEpoch: 2 },
      });
      assert.ok(view.estimatedTokens <= budget, `provider view must stay within ${budget} tokens`);
      const rendered = JSON.stringify(view);
      for (const marker of [
        'FLOOR_CURRENT_INTENT',
        'FLOOR_CONSTRAINT',
        'FLOOR_LIFECYCLE',
        'FLOOR_OPEN_LOOP',
        'FLOOR_TOOL_RECEIPT',
        'FLOOR_TERMINAL_ERROR',
        'FLOOR_CONFLICT',
      ]) {
        assert.ok(rendered.includes(marker), `severe budget ${budget} must retain semantic floor ${marker}`);
      }
      assertTotalPartition(view, 102, `budget-${budget} view`);
      const partition = conservationPartition(view);
      const omitted = partitionClass(partition, 'omittedRecoverable');
      for (const item of partitionItems(omitted)) {
        const handle = item.retrievalHandle;
        assert.ok(handle, 'every active budget omission must carry a retrieval handle');
        assert.match(String(item.contentHash ?? ''), /^[a-f0-9]{32,}$/i, 'every omission must carry a verifiable content hash');
      }
    }

    assert.throws(
      () => opened.fabric.compileProviderView({ profile: 'openai', budget: 32, query: 'irreducible floor' }),
      /budget|irreducible|semantic floor/i,
      'a budget below the irreducible semantic floor must return a typed failure',
    );
  } finally {
    await opened.dispose();
  }
} finally {
  await loaded.dispose();
}

                                                                                     
                                                                                       
const uncappedFloorMutant = await loadFabric({
  mutations: {
    'electron/contextFabric.ts': (source) => {
      const capGuard = 'if (items.length <= limit) return [...items];';
      const overflowProbe = 'const overflow = Math.max(0, view.estimatedTokens - budget);';
      assert.ok(source.includes(capGuard), 'floor mutant requires the real floor cap');
      assert.ok(source.includes(overflowProbe), 'floor mutant requires the real overflow degrade');
      return source
        .replace(capGuard, 'if (limit >= 0) return [...items];')
        .replace(
          overflowProbe,
          `${overflowProbe}\n    if (overflow > 0) throw new Error('Context Fabric provider budget is too small for the irreducible semantic floor');`,
        );
    },
  },
});
try {
  await assert.rejects(
    saturatedFloorProof(uncappedFloorMutant.module.ContextFabric),
    /too small for the irreducible semantic floor/,
    'uncapped-floor mutant survived the saturated-session proof',
  );
} finally {
  await uncappedFloorMutant.dispose();
}

console.log('context token efficiency: ok (hard bounds, semantic floors, bounded saturated floor, budget degrade, recoverable omissions, 1 mutant killed)');
