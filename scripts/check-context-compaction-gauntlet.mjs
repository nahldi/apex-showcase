#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  assertTotalPartition,
  completeIdentity,
  conservationPartition,
  conservationReceipt,
  loadFabric,
  partitionClass,
  partitionItems,
  userIntentInput,
} from './check-context-conservation.mjs';

async function retrieve(fabric, handle) {
  assert.equal(typeof fabric.retrieveAtom, 'function', 'ContextFabric.retrieveAtom must expose scoped hash-verified demand paging');
  return fabric.retrieveAtom(handle);
}

const loaded = await loadFabric();
const root = await mkdtemp(path.join(os.tmpdir(), 'apex-context-compaction-gauntlet-'));
const sessionId = 'hundred-compactions';
try {
  const { ContextFabric } = loaded.module;
  let fabric = await ContextFabric.open({ directory: root, sessionId, maxSegmentBytes: 4096 });
  const identity = completeIdentity({ requestId: 'gauntlet-intent', actorKind: 'user', actorId: 'operator' });
  await fabric.append(userIntentInput({
    sourceEventId: 'gauntlet-root-intent',
    identity,
    goal: 'GAUNTLET_ROOT_GOAL must survive one hundred compactions.',
    constraints: ['GAUNTLET_ROOT_CONSTRAINT every omission remains recoverable.'],
  }));
  for (let index = 0; index < 160; index += 1) {
    const eventIdentity = completeIdentity({
      requestId: `gauntlet-${index}`,
      attemptId: `attempt-${Math.floor(index / 4) + 1}`,
      turnId: `turn-${index + 1}`,
    });
    await fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: new Date(Date.parse('2026-08-05T05:00:00.000Z') + index * 1000).toISOString(),
      requestId: eventIdentity.requestId,
      identity: eventIdentity,
      provenance: { actor: 'assistant', source: 'compaction-gauntlet', sourceEventId: `gauntlet-event-${index}` },
      data: {
        summary: `GAUNTLET_FACT_${index}_${'z'.repeat(900)}`,
        claims: [{ key: `gauntlet-fact-${index}`, value: `GAUNTLET_VALUE_${index}_${'v'.repeat(900)}`, confidence: 1 }],
        openLoops: index === 159 ? ['GAUNTLET_NEWEST_LOOP remains pinned.'] : [],
        resolvedLoops: [],
        evidenceRefs: [],
      },
    });
  }
  const initialProjection = fabric.project('2026-08-05T10:00:00.000Z');
  const initialTruth = initialProjection.truthRoot ?? initialProjection.truthHash;
  const initialChain = initialProjection.frontier?.chainHash ?? initialProjection.chainHash;
  assert.ok(initialProjection.eventCount >= 161, 'gauntlet fixture must commit every source atom before compaction');

  let rootHandle = null;
  for (let cycle = 1; cycle <= 100; cycle += 1) {
    const profile = ['anthropic', 'openai', 'xai', 'moonshot'][(cycle - 1) % 4];
    const view = fabric.compileProviderView({
      profile,
      budget: 512,
      query: cycle % 2 === 0 ? 'newest loop' : 'root goal',
      consumer: {
        ...identity,
        provider: profile,
        model: `${profile}-gauntlet-model`,
        consumerId: `${profile}-gauntlet-consumer`,
        threadHash: `${profile}-thread-${Math.floor((cycle - 1) / 25)}`,
        generation: Math.floor((cycle - 1) / 25) + 1,
        projectionEpoch: cycle + 1,
      },
      compactionEpoch: cycle,
    });
    assert.ok(view.estimatedTokens <= 512, `compaction ${cycle} must remain within budget`);
    assertTotalPartition(view, 161, `compaction ${cycle}`);
    const serialized = JSON.stringify(view);
    assert.ok(serialized.includes('GAUNTLET_ROOT_GOAL'), `compaction ${cycle} must retain the root goal floor`);
    assert.ok(serialized.includes('GAUNTLET_NEWEST_LOOP'), `compaction ${cycle} must retain the newest unresolved loop floor`);
    const partition = conservationPartition(view);
    const omitted = partitionClass(partition, 'omittedRecoverable');
    const omittedItems = partitionItems(omitted);
    assert.ok(omittedItems.length > 0, `compaction ${cycle} must exercise recoverable omission`);
    for (const item of omittedItems.slice(0, 4)) {
      const handle = item.retrievalHandle;
      assert.ok(handle, `compaction ${cycle} omitted atom must carry a retrieval handle`);
      assert.match(String(item.contentHash ?? ''), /^[a-f0-9]{32,}$/i, `compaction ${cycle} omitted atom must carry a hash`);
      rootHandle ??= handle;
    }
    const receiptRoot = conservationReceipt(view)?.frontier?.truthRoot;
    assert.equal(receiptRoot, initialTruth, `compaction ${cycle} must preserve the canonical truth root`);

    if (typeof fabric.compact === 'function') {
      await fabric.compact({ reason: 'gauntlet', epoch: cycle });
    } else {
      await fabric.writeSnapshot();
    }
    await fabric.close();
    fabric = await ContextFabric.open({ directory: root, sessionId, maxSegmentBytes: 4096 });
    const replay = fabric.project('2026-08-05T10:00:00.000Z');
    assert.equal(replay.truthRoot ?? replay.truthHash, initialTruth, `restart ${cycle} must preserve truth`);
    assert.equal(replay.frontier?.chainHash ?? replay.chainHash, initialChain, `restart ${cycle} must preserve chain root`);
    assert.equal(replay.eventCount, initialProjection.eventCount, `restart ${cycle} must not duplicate or lose atoms`);
  }

  assert.ok(rootHandle, 'gauntlet must expose at least one recoverable omission handle');
  const recovered = await retrieve(fabric, rootHandle);
  const recoveredText = JSON.stringify(recovered);
  assert.ok(/GAUNTLET_(ROOT|FACT|VALUE)/.test(recoveredText), 'demand paging after 100 compactions must recover source-linked content');
  await fabric.close();
} finally {
  await loaded.dispose();
  await rm(root, { recursive: true, force: true });
}

console.log('context compaction gauntlet: ok (100 compactions, 4 providers, stable roots, demand recovery)');
