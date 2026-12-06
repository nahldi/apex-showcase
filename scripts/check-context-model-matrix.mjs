#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertCompleteIdentity, completeIdentity, loadRuntime } from './check-context-conservation.mjs';
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs';

const providers = [
  { provider: 'anthropic', model: 'claude-opus-5' },
  { provider: 'openai', model: 'gpt-5.6-sol' },
  { provider: 'xai', model: 'grok-4.3' },
  { provider: 'moonshot', model: 'kimi-k3' },
];

function consumer(profile, overrides = {}) {
  return {
    ...completeIdentity({
      provider: profile.provider,
      model: profile.model,
      accountHash: `${profile.provider}-account-a`,
      threadHash: `${profile.provider}-thread-a`,
    }),
    consumerId: `${profile.provider}-main-a`,
    projectionEpoch: 2,
    ...overrides,
  };
}

function decodeV2Fragment(prepared, label) {
  assert.equal(prepared.available, true, `${label} delivery must be available`);
  assert.equal(prepared.delivery?.protocolVersion, 2, `${label} delivery must use protocol v2`);
  const wireBytes = Buffer.byteLength(prepared.block, 'utf8');
  assert.ok(wireBytes <= 1_024, `${label} delivery exceeds the 1,024-byte UTF-8 bound`);
  assert.equal(prepared.delivery.byteLength, wireBytes, `${label} delivery byte commitment must match final wire`);
  const match = /^<context_fabric>\n([\s\S]+)\n<\/context_fabric>$/.exec(prepared.block);
  assert.ok(match, `${label} delivery must retain the context_fabric envelope`);
  const body = JSON.parse(match[1]);
  assert.equal(body.v, 2, `${label} wire body must identify protocol v2`);
  assert.ok(Array.isArray(body.p) && body.p.length === 1, `${label} page must carry one explicit atom fragment`);
  const tuple = body.p[0];
  assert.ok(Array.isArray(tuple) && tuple.length >= 6, `${label} atom tuple is incomplete`);
  const [atomIdHash, offset, totalBytes, contentHash, fragmentHash, encoded] = tuple;
  for (const [name, value] of [['atomIdHash', atomIdHash], ['contentHash', contentHash], ['fragmentHash', fragmentHash]]) {
    assert.match(String(value ?? ''), /^[A-Za-z0-9_-]{43}$/, `${label} ${name} must retain a 256-bit root`);
  }
  assert.ok(Number.isInteger(offset) && offset >= 0, `${label} fragment offset must be a non-negative integer`);
  assert.ok(Number.isInteger(totalBytes) && totalBytes > 0, `${label} fragment total must be a positive integer`);
  assert.equal(typeof encoded, 'string', `${label} fragment payload must be base64`);
  const bytes = Buffer.from(encoded, 'base64');
  assert.equal(bytes.toString('base64'), encoded, `${label} fragment payload must be canonical base64`);
  assert.ok(offset + bytes.length <= totalBytes, `${label} fragment must stay within its committed atom length`);
  assert.equal(createHash('sha256').update(bytes).digest('base64url'), fragmentHash,
    `${label} fragment hash must bind the exact delivered bytes`);
  return { atomIdHash, offset, totalBytes, contentHash, bytes };
}

async function consumeV2Atoms(runtime, sessionId, profile, identity, {
  requestPrefix,
  query,
  first,
  markers,
  requireAllCanonical = false,
  prepareOverrides = {},
  maxPages = 96,
}) {
  const partial = new Map();
  const completed = new Map();
  let prepared = first;
  let canonicalAtomCount;
  for (let page = 0; page < maxPages; page += 1) {
    if (!prepared) {
      prepared = await runtime.prepareProviderView(sessionId, { ...profile, consumer: identity }, {
        requestId: `${requestPrefix}-${page}`,
        query,
        consumer: identity,
        mode: page === 0 ? 'fresh' : 'resumed',
        ...prepareOverrides,
      });
    }
    const fragment = decodeV2Fragment(prepared, `${profile.provider} ${requestPrefix} page ${page}`);
    canonicalAtomCount ??= prepared.delivery.canonicalAtomCount;
    assert.equal(prepared.delivery.canonicalAtomCount, canonicalAtomCount,
      `${profile.provider} ${requestPrefix} canonical atom count changed mid-drain`);
    const finished = completed.get(fragment.atomIdHash);
    if (finished) {
      assert.equal(fragment.totalBytes, finished.length, `${profile.provider} repeated atom changed length`);
      assert.deepEqual(fragment.bytes, finished.subarray(fragment.offset, fragment.offset + fragment.bytes.length),
        `${profile.provider} repeated atom changed bytes`);
    } else {
      const pending = partial.get(fragment.atomIdHash) ?? {
        totalBytes: fragment.totalBytes,
        contentHash: fragment.contentHash,
        chunks: [],
        nextOffset: 0,
      };
      assert.equal(fragment.totalBytes, pending.totalBytes, `${profile.provider} atom changed total length`);
      assert.equal(fragment.contentHash, pending.contentHash, `${profile.provider} atom changed content hash`);
      assert.equal(fragment.offset, pending.nextOffset, `${profile.provider} atom fragments must be contiguous`);
      pending.chunks.push(fragment.bytes);
      pending.nextOffset += fragment.bytes.length;
      partial.set(fragment.atomIdHash, pending);
      if (pending.nextOffset === pending.totalBytes) {
        const content = Buffer.concat(pending.chunks);
        assert.equal(createHash('sha256').update(content).digest('base64url'), pending.contentHash,
          `${profile.provider} complete atom must match its content hash`);
        completed.set(fragment.atomIdHash, content);
        partial.delete(fragment.atomIdHash);
      }
    }
    assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
      `${profile.provider} ${requestPrefix} page ${page} must ACK exactly`);
    const decoded = [...completed.values()].map((value) => value.toString('utf8'));
    const foundMarkers = markers.every((marker) => decoded.some((value) => value.includes(marker)));
    const foundAll = !requireAllCanonical || completed.size === canonicalAtomCount;
    if (foundMarkers && foundAll) return { completed, pages: page + 1 };
    prepared = undefined;
  }
  assert.fail(`${profile.provider} ${requestPrefix} did not reconstruct ${markers.join(', ')} within ${maxPages} pages`);
}

const loaded = await loadRuntime();
const root = await mkdtemp(path.join(os.tmpdir(), 'apex-context-model-matrix-'));
writeApexTransientOwnershipManifest(root);
try {
  const { ContextFabricRuntime } = loaded.module;
  const errors = [];
  const makeRuntime = () => new ContextFabricRuntime({
    rootDir: root,
    maxProviderViewChars: 16_000,
    onError: (error, context) => errors.push(`${context}:${error instanceof Error ? error.message : String(error)}`),
  });
  let runtime = makeRuntime();
  const sessionId = 'provider-model-matrix';
  const baseConsumer = consumer(providers[1]);
  assert.equal(await runtime.appendUserIntent(sessionId, {
    requestId: 'matrix-intent-request',
    text: 'MATRIX_CANONICAL_INTENT conserve this across every provider and lineage.',
    constraints: ['MATRIX_CONSTRAINT never reuse a stale consumer ACK.'],
    identity: baseConsumer,
    consumer: baseConsumer,
    requestedTarget: { provider: 'xai', model: 'grok-4.3' },
    fallbackLineage: [
      { provider: 'xai', model: 'grok-4.3', outcome: 'requested' },
      { provider: 'anthropic', model: 'claude-opus-5', outcome: 'usage-cap', reason: 'xAI cap' },
      { provider: 'openai', model: 'gpt-5.6-sol', outcome: 'selected', reason: 'Claude cap' },
    ],
  }), true, 'matrix intent must become durable before delivery');

  const crashConsumer = consumer(providers[1], {
    consumerId: 'openai-delivery-crash-fixture',
    threadHash: 'openai-delivery-crash-thread',
    generation: 9,
  });
  const crashPrepared = await runtime.prepareProviderView(sessionId, { ...providers[1], consumer: crashConsumer }, {
    requestId: 'delivery-crash-cut',
    query: 'canonical intent stale ACK',
    consumer: crashConsumer,
    mode: 'fresh',
  });
  assert.ok(crashPrepared.delivery, 'delivery crash fixture must prepare a durable delivery token');
  await runtime.flushAndCloseAll();
  runtime = makeRuntime();
  const recoveredPrepared = await runtime.prepareProviderView(sessionId, { ...providers[1], consumer: crashConsumer }, {
    requestId: 'delivery-crash-cut',
    query: 'canonical intent stale ACK',
    consumer: crashConsumer,
    mode: 'fresh',
  });
  assert.equal(recoveredPrepared.block, crashPrepared.block, 'prepare-before-send crash must recover byte-identical delivery bytes');
  assert.equal(recoveredPrepared.delivery?.viewHash, crashPrepared.delivery.viewHash, 'prepare-before-send crash must recover the exact view hash');
  assert.ok(await runtime.acknowledgeProviderView(crashPrepared.delivery), 'a recovered runtime must accept the exact pre-crash prepared delivery token');

  for (const profile of providers) {
    const identity = consumer(profile);
    const fresh = await runtime.prepareProviderView(sessionId, { ...profile, consumer: identity }, {
      requestId: `fresh-${profile.provider}`,
      query: 'canonical intent stale ACK',
      consumer: identity,
      mode: 'fresh',
      requestedTarget: { provider: 'xai', model: 'grok-4.3' },
      fallbackLineage: [
        { provider: 'xai', model: 'grok-4.3', outcome: 'requested' },
        { provider: profile.provider, model: profile.model, outcome: 'selected' },
      ],
    });
    assert.equal(fresh.available, true, `${profile.provider} fresh delivery must be available`);
    assert.equal(fresh.firstDelivery, true, `${profile.provider} fresh consumer must not inherit another lineage cursor`);
    assertCompleteIdentity(fresh.delivery?.consumer, `${profile.provider} delivery consumer`);
    assert.equal(fresh.delivery.consumer.consumerId, identity.consumerId, `${profile.provider} delivery must retain consumerId`);
    assert.equal(fresh.delivery.consumer.projectionEpoch, identity.projectionEpoch, `${profile.provider} delivery must retain projectionEpoch`);
    assert.deepEqual(fresh.delivery.requestedTarget, { provider: 'xai', model: 'grok-4.3' }, `${profile.provider} delivery must retain requested target`);
    assert.deepEqual(fresh.delivery.fallbackLineage, [
      { provider: 'xai', model: 'grok-4.3', outcome: 'requested' },
      { provider: profile.provider, model: profile.model, outcome: 'selected' },
    ], `${profile.provider} delivery must retain ordered fallback lineage`);
    await consumeV2Atoms(runtime, sessionId, profile, identity, {
      requestPrefix: `fresh-${profile.provider}`,
      query: 'canonical intent stale ACK',
      first: fresh,
      markers: ['MATRIX_CANONICAL_INTENT'],
      requireAllCanonical: true,
    });
  }

  assert.equal(await runtime.appendAssistantCheckpoint(sessionId, {
    requestId: 'matrix-checkpoint-request',
    status: 'interrupted',
    text: 'MATRIX_INTERRUPTED_CHECKPOINT partial output stays recoverable.',
    openLoops: ['MATRIX_OPEN_LOOP resume with a linked attempt.'],
    provider: 'openai',
    model: 'gpt-5.6-sol',
    identity: completeIdentity({ requestId: 'matrix-checkpoint-request', attemptId: 'attempt-2' }),
  }), true);

  for (const profile of providers) {
    const identity = consumer(profile);
    const resumed = await runtime.prepareProviderView(sessionId, { ...profile, consumer: identity }, {
      requestId: `resumed-${profile.provider}`,
      query: 'interrupted checkpoint',
      consumer: identity,
      mode: 'resumed',
    });
    assert.equal(resumed.firstDelivery, false,
      `${profile.provider} resumed delivery must retain its own locally ACKed lineage coverage`);
    await consumeV2Atoms(runtime, sessionId, profile, identity, {
      requestPrefix: `resumed-${profile.provider}`,
      query: 'MATRIX_INTERRUPTED_CHECKPOINT',
      first: resumed,
      markers: ['MATRIX_INTERRUPTED_CHECKPOINT'],
    });

    const compacted = await runtime.prepareProviderView(sessionId, { ...profile, consumer: identity }, {
      requestId: `compacted-${profile.provider}`,
      query: 'canonical intent interrupted checkpoint',
      consumer: identity,
      mode: 'compaction',
      compactionEpoch: 3,
      forceReplay: true,
    });
    await consumeV2Atoms(runtime, sessionId, profile, identity, {
      requestPrefix: `compacted-${profile.provider}`,
      query: 'MATRIX_CANONICAL_INTENT',
      first: compacted,
      markers: ['MATRIX_CANONICAL_INTENT', 'MATRIX_INTERRUPTED_CHECKPOINT'],
      prepareOverrides: { mode: 'compaction', compactionEpoch: 3, forceReplay: true },
    });
  }

  const openai = providers.find((profile) => profile.provider === 'openai');
  const accountA = consumer(openai, { consumerId: 'openai-account-a', accountHash: 'account-a', threadHash: 'thread-a', generation: 1 });
  const accountB = consumer(openai, {
    consumerId: 'openai-account-b-worker',
    accountHash: 'account-b',
    threadHash: 'thread-b',
    generation: 2,
    branchId: 'branch-worker',
    workerId: 'worker-7',
    workerAttemptId: 'worker-attempt-4',
    attemptId: 'attempt-worker-4',
    policyEpoch: 8,
  });
  assert.equal(await runtime.appendAssistantCheckpoint(sessionId, {
    requestId: 'matrix-lineage-fence',
    status: 'completed',
    text: 'MATRIX_LINEAGE_FENCE newest truth for both consumers.',
    provider: 'openai', model: 'gpt-5.6-sol', identity: accountA,
  }), true);
  const preparedA = await runtime.prepareProviderView(sessionId, { ...openai, consumer: accountA }, {
    requestId: 'lineage-a', consumer: accountA, mode: 'resumed',
  });
  const preparedB = await runtime.prepareProviderView(sessionId, { ...openai, consumer: accountB }, {
    requestId: 'lineage-b', consumer: accountB, mode: 'fresh',
  });
  assert.equal(preparedB.firstDelivery, true, 'account/thread/worker/generation/policy change must start a distinct delivery lineage');
  await consumeV2Atoms(runtime, sessionId, openai, accountB, {
    requestPrefix: 'lineage-b',
    query: 'MATRIX_LINEAGE_FENCE',
    first: preparedB,
    markers: ['MATRIX_LINEAGE_FENCE'],
  });
  assert.ok(await runtime.acknowledgeProviderView(preparedA.delivery), 'consumer A exact ACK must commit');
  assert.ok(await runtime.acknowledgeProviderView(preparedB.delivery), 'consumer B ACK must remain independently valid after A commits');
  assert.equal(
    await runtime.acknowledgeProviderView({ ...preparedA.delivery, consumer: accountB }),
    false,
    'a stale ACK from one consumer must never advance another lineage',
  );

  assert.deepEqual(errors, [], 'model matrix must not degrade to unavailable context');
  await runtime.flushAndCloseAll();
} finally {
  await loaded.dispose();
  await rm(root, { recursive: true, force: true });
  removeApexTransientOwnershipManifest(root);
}

console.log('context model matrix: ok (4 providers, fresh/resumed/fallback/compaction, exact consumer ACKs)');
