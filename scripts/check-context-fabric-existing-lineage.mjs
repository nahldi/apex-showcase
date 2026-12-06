#!/usr/bin/env node
import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { completeIdentity, loadRuntime } from './check-context-conservation.mjs';

const failures = [];
let checks = 0;
let mutationsKilled = 0;
const STATELESS_FRONTIER_NOTE = 'stateless q[1]=provider-persistent frontier: 0 by design, not first-delivery; local ACK coverage is app-owned and advances offset';

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

function digest(value) {
  return createHash('sha256').update(Buffer.isBuffer(value) ? value : (typeof value === 'string' ? value : stableJson(value))).digest('hex');
}

function wireDigest(hex) {
  return Buffer.from(hex, 'hex').toString('base64url');
}

function consumerKey(consumer) {
  return digest({
    workspaceId: consumer.workspaceId,
    sessionLineageId: consumer.sessionLineageId,
    branchId: consumer.branchId,
    actorKind: consumer.actorKind,
    actorId: consumer.actorId,
    workerId: consumer.workerId,
    provider: consumer.provider,
    accountHash: consumer.accountHash,
    threadHash: consumer.threadHash,
    consumerId: consumer.consumerId,
  });
}

async function check(name, probe) {
  checks += 1;
  try {
    await probe();
    console.log(`PASS ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    failures.push({ name, detail });
    console.error(`FAIL ${name}: ${detail}`);
  }
}

async function jsonFiles(root) {
  const rows = [];
  async function walk(directory) {
    for (const name of await readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, name.name);
      if (name.isDirectory()) await walk(target);
      else if (name.name.endsWith('.json')) {
        try { rows.push({ path: target, value: JSON.parse(await readFile(target, 'utf8')) }); } catch {}
      }
    }
  }
  await walk(root);
  return rows;
}

async function ledgerEvents(root) {
  const rows = [];
  async function walk(directory) {
    for (const name of await readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, name.name);
      if (name.isDirectory()) await walk(target);
      else if (/^events-\d+\.jsonl$/.test(name.name)) {
        const text = await readFile(target, 'utf8');
        for (const line of text.split(/\r?\n/).filter(Boolean)) rows.push(JSON.parse(line));
      }
    }
  }
  await walk(root);
  return rows;
}

function parsePage(block) {
  const prefix = '<context_fabric>\n';
  const suffix = '\n</context_fabric>';
  assert.ok(block.startsWith(prefix) && block.endsWith(suffix), 'prepared block must be a Context Fabric envelope');
  const body = JSON.parse(block.slice(prefix.length, -suffix.length));
  const tuple = Array.isArray(body.p) && Array.isArray(body.p[0]) ? body.p[0] : null;
  assert.ok(tuple && tuple.length >= 6, 'prepared page must contain one embedded fragment');
  const bytes = Buffer.from(String(tuple[5]), 'base64');
  return {
    body,
    atom: String(tuple[0]),
    offset: Number(tuple[1]),
    total: Number(tuple[2]),
    bytes,
    signature: `${String(tuple[0])}:${Number(tuple[1])}:${createHash('sha256').update(bytes).digest('hex')}`,
  };
}

function consumerFor(requestId, compactionEpoch = 1) {
  return {
    ...completeIdentity({
      requestId,
      provider: 'anthropic',
      model: 'claude-opus-5',
      workspaceId: 'workspace-existing-lineage',
      sessionLineageId: 'lineage-existing-v2',
      accountHash: 'account-existing',
      threadHash: 'stateless-request-copy',
      generation: 1,
    }),
    consumerId: 'existing-stateless-lineage',
    projectionEpoch: compactionEpoch,
  };
}

function profileFor(mod, consumer) {
  return { ...mod.buildContextFabricProviderProfile('anthropic', 'claude-opus-5'), consumer };
}

async function reopen(mod, root, options = {}) {
  return new mod.ContextFabricRuntime({ rootDir: root, maxProviderViewChars: 1_024, ...options });
}

async function buildAcceptedV2Lineage(mod, root) {
  let runtime = await reopen(mod, root);
  const sessionId = 'copied-v2-stateless-session';
  const consumer = consumerFor('legacy-seed');
  try {
    await runtime.appendUserIntent(sessionId, {
      requestId: 'legacy-oversized-atom',
      text: `Existing accepted context ${'L'.repeat(900)}`,
      constraints: [],
    });
    let completed = false;
    for (let index = 0; index < 32 && !completed; index += 1) {
      const prepared = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `legacy-page-${index}`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
      });
      assert.ok(prepared.delivery, 'legacy fixture must prepare an accepted stateless page');
      const page = parsePage(prepared.block);
      assert.ok(Array.isArray(page.body.x) && page.body.x.includes(STATELESS_FRONTIER_NOTE),
        'stateless v2 wire must explain q[1] and app-owned local ACK coverage exactly');
      assert.ok(Buffer.byteLength(prepared.block, 'utf8') <= 1_024, 'self-describing v2 envelope must remain within 1,024 bytes');
      assert.equal(prepared.delivery.semanticSettledSeq, undefined, 'delivery must not invent a semantic field');
      assert.equal(prepared.delivery.throughInclusive, 0, 'legacy stateless semantic frontier must stay zero');
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true, 'legacy accepted ACK must commit');
      completed = page.offset + page.bytes.length === page.total;
      await runtime.flushAndCloseAll();
      runtime = await reopen(mod, root);
    }
    assert.equal(completed, true, 'legacy fixture failed to accept every byte of its oversized atom');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
  }
  const records = await jsonFiles(root);
  const state = records.find((row) => row.path.endsWith('.state.json'))?.value;
  const accepted = records.find((row) => row.value?.kind === 'context-fabric-accepted-ledger')?.value;
  assert.equal(state?.schemaVersion, 2, 'fixture must be a copied v2 state before update migration');
  assert.equal(state?.retentionMode, 'stateless_request');
  assert.equal(state?.semanticSettledSeq, 0, 'fixture must reproduce zero semantic settlement');
  assert.ok(Array.isArray(accepted?.receipts) && accepted.receipts.length > 1, 'fixture must include durable accepted fragment receipts');
  return { sessionId, consumer };
}

async function buildAcceptedV2DistinctLineage(mod, root, atomCount = 65) {
  let runtime = await reopen(mod, root);
  const sessionId = 'copied-v2-many-stateless-session';
  const consumer = consumerFor('legacy-many-seed');
  const markers = Array.from({ length: atomCount }, (_, index) => `legacy-distinct-${String(index).padStart(4, '0')}`);
  const acceptedReceipts = new Map();
  const acceptedBytes = new Map();
  let acceptedPath;
  try {
    for (const marker of markers) {
      await runtime.appendTerminalError(sessionId, {
        requestId: marker,
        code: marker,
        message: `${marker} compact accepted context`,
        retryable: false,
      });
    }
    for (let pageIndex = 0; pageIndex < atomCount * 24; pageIndex += 1) {
      const marker = markers[pageIndex % markers.length];
      const prepared = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `legacy-many-page-${pageIndex}`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
        query: marker,
      });
      assert.ok(prepared.delivery, 'many-atom legacy fixture must keep preparing accepted pages');
      const page = parsePage(prepared.block);
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true, 'many-atom legacy accepted ACK must commit');
      const prior = acceptedBytes.get(page.atom);
      const through = page.offset + page.bytes.length;
      if (!prior || through > prior.through) {
        acceptedBytes.set(page.atom, { through, complete: through === page.total });
      }
      if (!acceptedPath) {
        const records = await jsonFiles(root);
        acceptedPath = records.find((row) => row.path.endsWith('.accepted.json'))?.path;
        assert.ok(acceptedPath, 'many-atom legacy fixture must create an accepted ledger');
      }
      const ledger = JSON.parse(await readFile(acceptedPath, 'utf8'));
      for (const receipt of ledger.receipts ?? []) {
        acceptedReceipts.set(receipt.delivery.deliveryId, receipt);
      }
      if ([...acceptedBytes.values()].filter((row) => row.complete).length === atomCount) break;
    }
    assert.equal([...acceptedBytes.values()].filter((row) => row.complete).length, atomCount,
      `legacy fixture must accept ${atomCount} distinct atoms`);
    const boundaryShift = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
      requestId: 'legacy-many-cap-boundary-shift',
      consumer,
      compactionEpoch: 1,
      forceReplay: true,
      query: markers[0],
    });
    assert.ok(boundaryShift.delivery, 'fixture must add one real ACK that cuts the 64-receipt boundary inside an atom');
    assert.equal(await runtime.acknowledgeProviderView(boundaryShift.delivery), true);
    const shiftedLedger = JSON.parse(await readFile(acceptedPath, 'utf8'));
    for (const receipt of shiftedLedger.receipts ?? []) {
      acceptedReceipts.set(receipt.delivery.deliveryId, receipt);
    }
    assert.ok(acceptedReceipts.size > 64, 'fixture must produce evicted receipt history in memory');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
  }
  const ledger = JSON.parse(await readFile(acceptedPath, 'utf8'));
  assert.equal(ledger.receipts.length, 64, 'real v2 producer must leave exactly its capped receipt sidecar');
  return {
    sessionId,
    consumer,
    acceptedAtomCount: acceptedBytes.size,
    producedReceiptCount: acceptedReceipts.size,
    retainedReceipts: ledger.receipts,
    retainedPageRoots: new Set(ledger.receipts.map((receipt) => receipt.delivery.pageAtomRoot)),
    evictedReceiptCount: acceptedReceipts.size - ledger.receipts.length,
  };
}

async function assertExistingLineageContract(mod, legacyMod = mod) {
  const seedRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-old-stateless-seed-'));
  const migratedRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-old-stateless-copy-'));
  let runtime;
  try {
    const legacy = await buildAcceptedV2Lineage(legacyMod, seedRoot);
    await cp(seedRoot, migratedRoot, { recursive: true, force: true });
    runtime = await reopen(mod, migratedRoot);

    const afterUpdate = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
      requestId: 'first-turn-after-update',
      consumer: legacy.consumer,
      compactionEpoch: 1,
      forceReplay: true,
    });
    assert.equal(afterUpdate.delivery, undefined, 'accepted v2 lineage must migrate once instead of replaying byte zero');
    assert.equal(afterUpdate.hasMore, false, 'migrated accepted lineage must have no inherited delivery debt');
    let records = await jsonFiles(migratedRoot);
    let state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.schemaVersion, 3, 'accepted v2 lineage must migrate to versioned local coverage');
    assert.equal(state?.semanticSettledSeq, 0, 'migration must not claim provider-persistent memory');
    assert.ok(Number(state?.localDeliveredSeq) > 0, 'migration must record app-owned accepted delivery coverage');
    const migratedSeq = Number(state.localDeliveredSeq);

    await runtime.flushAndCloseAll();
    runtime = await reopen(mod, migratedRoot);
    const afterSecondOpen = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
      requestId: 'second-turn-after-update', consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.equal(afterSecondOpen.delivery, undefined, 'migration must be idempotent across restart');
    records = await jsonFiles(migratedRoot);
    state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.localDeliveredSeq, migratedSeq, 'idempotent migration must not move coverage twice');

    await runtime.appendUserIntent(legacy.sessionId, {
      requestId: 'new-oversized-atom', text: `New post-update context ${'N'.repeat(980)}`, constraints: [],
    });
    const acceptedSignatures = new Set();
    let pages = 0;
    for (; pages < 48; pages += 1) {
      const requestId = `new-page-${pages}`;
      const beforeCrash = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
        requestId, consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
      });
      if (!beforeCrash.delivery) break;
      const beforePage = parsePage(beforeCrash.block);

      await runtime.flushAndCloseAll();
      runtime = await reopen(mod, migratedRoot);
      const replay = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
        requestId, consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
      });
      assert.deepEqual(replay.delivery, beforeCrash.delivery, 'crash before ACK must replay the exact prepared delivery');
      assert.equal(replay.block, beforeCrash.block, 'crash before ACK must replay byte-identical context');
      assert.equal(await runtime.acknowledgeProviderView(replay.delivery), true);
      assert.equal(acceptedSignatures.has(beforePage.signature), false, 'accepted atom offset repeated within one generation');
      acceptedSignatures.add(beforePage.signature);

      await runtime.flushAndCloseAll();
      runtime = await reopen(mod, migratedRoot);
      const afterAck = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
        requestId: `${requestId}-after-ack`, consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
      });
      if (afterAck.delivery) {
        const afterPage = parsePage(afterAck.block);
        assert.notEqual(afterPage.signature, beforePage.signature, 'crash after ACK must not repeat the accepted atom offset');
      }
    }
    assert.ok(pages > 1 && pages < 48, `new stateless debt failed to drain: ${pages} pages`);
    const drained = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
      requestId: 'drained-confirmation', consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.equal(drained.delivery, undefined, 'completed stateless byte credits must be removed from debt');
    assert.equal(drained.hasMore, false);
    records = await jsonFiles(migratedRoot);
    state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.semanticSettledSeq, 0, 'stateless drain must never advance provider semantic settlement');
    assert.ok(Number(state?.localDeliveredSeq) > migratedSeq, 'new accepted atom must advance local delivery coverage');
    assert.equal(Array.isArray(state?.offerOffsets) ? state.offerOffsets.length : 0, 0, 'completed byte credits must not remain as offsets');

    const sameGeneration = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, legacy.consumer), {
      requestId: 'same-compaction-generation', consumer: legacy.consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.equal(sameGeneration.delivery, undefined, 'same generation must retain local delivery coverage');

    const compactedConsumer = consumerFor('real-compaction', 2);
    const realCompaction = await runtime.prepareProviderView(legacy.sessionId, profileFor(mod, compactedConsumer), {
      requestId: 'real-compaction', consumer: compactedConsumer, compactionEpoch: 2, forceReplay: true,
    });
    assert.ok(realCompaction.delivery, 'real compaction generation change must reset local delivery coverage');
    assert.equal(realCompaction.delivery.throughInclusive, 0, 'compaction reset must still keep semantic settlement false');
    assert.equal(parsePage(realCompaction.block).offset, 0, 'real generation change must restart exact byte coverage');
    assert.equal(mod.STATELESS_LOCAL_DELIVERY_COVERAGE, true, 'runtime must expose the behavior-gating local coverage capability');
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await rm(seedRoot, { recursive: true, force: true });
    await rm(migratedRoot, { recursive: true, force: true });
  }
}

await check('copied stateless v2 lineage migrates and drains without semantic overclaim', async () => {
  const loaded = await loadRuntime();
  const sourcePath = path.resolve(import.meta.dirname, '..', 'electron', 'contextFabricRuntime.ts');
  const source = await readFile(sourcePath, 'utf8');
  const marker = 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = true as const';
  const legacy = source.includes(marker)
    ? await loadRuntime({ mutations: { 'electron/contextFabricRuntime.ts': (text) => text.replace(marker, 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = false as const') } })
    : loaded;
  try { await assertExistingLineageContract(loaded.module, legacy.module); } finally {
    if (legacy !== loaded) await legacy.dispose();
    await loaded.dispose();
  }
});

await check('real capped v2 lineage preserves retained evidence and converges honestly', async () => {
  const loaded = await loadRuntime();
  const sourcePath = path.resolve(import.meta.dirname, '..', 'electron', 'contextFabricRuntime.ts');
  const source = await readFile(sourcePath, 'utf8');
  const marker = 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = true as const';
  const legacy = await loadRuntime({
    mutations: { 'electron/contextFabricRuntime.ts': (text) => text.replace(marker, 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = false as const') },
  });
  const interrupted = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (text) => text.replace(
        'async function compactAcceptedLedger(filePath: string): Promise<void> {',
        "async function compactAcceptedLedger(filePath: string): Promise<void> { throw new Error('injected post-state compaction crash')",
      ),
    },
  });
  const seedRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-old-many-seed-'));
  const migratedRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-old-many-copy-'));
  const interruptedRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-old-many-interrupted-copy-'));
  let runtime;
  let interruptedRuntime;
  try {
    const fixture = await buildAcceptedV2DistinctLineage(legacy.module, seedRoot, 65);
    assert.equal(fixture.acceptedAtomCount, 65);
    await cp(seedRoot, migratedRoot, { recursive: true, force: true });
    await cp(seedRoot, interruptedRoot, { recursive: true, force: true });

    interruptedRuntime = await reopen(interrupted.module, interruptedRoot, { onError: () => undefined });
    const interruptedResult = await interruptedRuntime.prepareProviderView(
      fixture.sessionId,
      profileFor(interrupted.module, fixture.consumer),
      {
        requestId: 'many-interrupted-first-turn',
        consumer: fixture.consumer,
        compactionEpoch: 1,
        forceReplay: true,
      },
    );
    assert.equal(interruptedResult.available, false, 'injected state-before-compaction crash must fail closed');
    await interruptedRuntime.flushAndCloseAll();
    interruptedRuntime = undefined;
    let interruptedRecords = await jsonFiles(interruptedRoot);
    let interruptedState = interruptedRecords.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(interruptedState?.schemaVersion, 3, 'migration state must land before legacy receipt compaction');
    assert.equal(interruptedState?.acceptedLedgerCompacted, undefined, 'interrupted compaction must remain visibly retryable');
    assert.equal(interruptedState?.semanticSettledSeq, 0);
    runtime = await reopen(loaded.module, interruptedRoot);
    const resumed = await runtime.prepareProviderView(fixture.sessionId, profileFor(loaded.module, fixture.consumer), {
      requestId: 'many-resumed-after-compaction-crash',
      consumer: fixture.consumer,
      compactionEpoch: 1,
      forceReplay: true,
    });
    if (resumed.delivery) {
      assert.equal(fixture.retainedPageRoots.has(resumed.delivery.pageAtomRoot), false,
        'restart may replay unknown evicted history but never retained accepted evidence');
    }
    await runtime.flushAndCloseAll();
    runtime = undefined;
    interruptedRecords = await jsonFiles(interruptedRoot);
    interruptedState = interruptedRecords.find((row) => row.path.endsWith('.state.json'))?.value;
    const interruptedAccepted = interruptedRecords.find((row) => row.path.endsWith('.accepted.json'))?.value;
    assert.equal(interruptedState?.acceptedLedgerCompacted, true, 'restart must finish the interrupted bounded compaction');
    assert.equal(interruptedAccepted?.receipts?.length, 64, 'restart must preserve the real v2 sidecar bound');

    const startedAt = performance.now();
    runtime = await reopen(loaded.module, migratedRoot);
    const acceptedV3Signatures = new Set();
    let pages = 0;
    let beforeAckCrashTested = false;
    for (; pages < 65 * 16; pages += 1) {
      const requestId = `many-v3-drain-${pages}`;
      let prepared = await runtime.prepareProviderView(fixture.sessionId, profileFor(loaded.module, fixture.consumer), {
        requestId,
        consumer: fixture.consumer,
        compactionEpoch: 1,
        forceReplay: true,
      });
      if (!prepared.delivery) break;
      const page = parsePage(prepared.block);
      assert.equal(fixture.retainedPageRoots.has(prepared.delivery.pageAtomRoot), false,
        'retained accepted page evidence must never be sent again');
      assert.equal(acceptedV3Signatures.has(page.signature), false,
        'a page accepted under v3 must never repeat after restart');

      if (!beforeAckCrashTested) {
        await runtime.flushAndCloseAll();
        runtime = await reopen(loaded.module, migratedRoot);
        const replay = await runtime.prepareProviderView(fixture.sessionId, profileFor(loaded.module, fixture.consumer), {
          requestId,
          consumer: fixture.consumer,
          compactionEpoch: 1,
          forceReplay: true,
        });
        assert.deepEqual(replay.delivery, prepared.delivery, 'crash before v3 ACK must replay exact prepared delivery');
        assert.equal(replay.block, prepared.block, 'crash before v3 ACK must preserve exact bytes');
        prepared = replay;
        beforeAckCrashTested = true;
      }

      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true, 'v3 replay debt ACK must commit');
      acceptedV3Signatures.add(page.signature);
      await runtime.flushAndCloseAll();
      runtime = await reopen(loaded.module, migratedRoot);
    }
    const elapsedMs = performance.now() - startedAt;
    assert.ok(pages > 0, 'evicted historical acceptance evidence must remain unknown instead of being overclaimed');
    assert.ok(pages < 65 * 16, `real capped lineage failed to converge: ${pages} pages`);
    const drained = await runtime.prepareProviderView(fixture.sessionId, profileFor(loaded.module, fixture.consumer), {
      requestId: 'many-v3-drained', consumer: fixture.consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.equal(drained.delivery, undefined, 'unknown historical debt must converge after exact v3 ACKs');
    assert.equal(drained.hasMore, false);
    const records = await jsonFiles(migratedRoot);
    const state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    const accepted = records.find((row) => row.path.endsWith('.accepted.json'))?.value;
    assert.equal(state?.schemaVersion, 3);
    assert.equal(state?.semanticSettledSeq, 0, 'capped migration must never invent provider memory');
    assert.ok(Number(state?.localDeliveredSeq) >= 65, 'retained evidence plus exact v3 ACKs must drain local coverage');
    assert.equal(state?.legacyEvidenceReconciled, true, 'drained legacy proof scan must turn off future sidecar reads');
    assert.ok((accepted?.receipts?.length ?? 0) <= 64, 'accepted sidecar must remain bounded');
    assert.ok(fixture.evictedReceiptCount > 0, 'fixture must prove historical receipt eviction');
    console.log(`RECEIPT real v2 sidecar retained 64 of ${fixture.producedReceiptCount} receipts; ${fixture.evictedReceiptCount} evicted; ${pages} unknown pages converged in ${elapsedMs.toFixed(1)}ms`);
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await interruptedRuntime?.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await legacy.dispose();
    await interrupted.dispose();
    await rm(seedRoot, { recursive: true, force: true });
    await rm(migratedRoot, { recursive: true, force: true });
    await rm(interruptedRoot, { recursive: true, force: true });
  }
});

await check('one-row accepted-unsettled v2 lineage reconciles before any resend', async () => {
  const loaded = await loadRuntime();
  const marker = 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = true as const';
  const currentScan = ".filter((atom) => atom.state === 'active' && atom.seq <= current.scanSeq)";
  const broken = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (text) => text
        .replace(marker, 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = false as const')
        .replace(currentScan, ".filter((atom) => atom.state === 'active')"),
    },
  });
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-one-row-accepted-unsettled-'));
  const sessionId = 'current-user-shaped-one-row';
  const consumer = consumerFor('current-user-shaped-request');
  let runtime;
  try {
    runtime = await reopen(broken.module, root, { onError: () => undefined });
    for (let index = 0; index < 132; index += 1) {
      await runtime.appendTerminalError(sessionId, {
        requestId: `user-shaped-${index}`,
        code: `user-shaped-${index}`,
        message: `current user-shaped context ${index}`,
        retryable: false,
      });
    }
    const accepted = await runtime.prepareProviderView(sessionId, profileFor(broken.module, consumer), {
      requestId: 'current-user-shaped-request', consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.ok(accepted.delivery, 'user-shaped fixture must prepare one provider-accepted page');
    await runtime.appendTerminalError(sessionId, {
      requestId: 'arrived-after-user-shaped-prepare',
      code: 'after-prepare',
      message: 'canonical append after provider accepted the prepared snapshot',
      retryable: true,
    });
    const receipt = await runtime.acknowledgeProviderViewReceipt(accepted.delivery);
    assert.equal(receipt.status, 'accepted_unsettled', 'old ACK defect must reproduce the durable one-row quarantine');
    assert.equal(receipt.retrySafe, false);
    await runtime.flushAndCloseAll();
    runtime = undefined;
    let gate = JSON.parse(await readFile(path.join(root, 'accepted-unsettled-deliveries.json'), 'utf8'));
    assert.equal(gate.rows.length, 1, 'fixture must match current user data with one accepted-unsettled row');
    assert.equal(gate.rows[0].deliveryId, accepted.delivery.deliveryId);

    runtime = await reopen(loaded.module, root);
    const recovered = await runtime.prepareProviderView(sessionId, profileFor(loaded.module, consumer), {
      requestId: 'current-user-shaped-request', consumer, compactionEpoch: 1, forceReplay: true,
    });
    assert.equal(recovered.available, true, 'updated runtime must reconcile locally before preparing new input');
    assert.notEqual(recovered.delivery?.deliveryId, accepted.delivery.deliveryId,
      'accepted-unsettled provider delivery must never be reissued');
    gate = JSON.parse(await readFile(path.join(root, 'accepted-unsettled-deliveries.json'), 'utf8'));
    assert.deepEqual(gate.rows, [], 'successful local reconciliation must clear the one-row quarantine');
    const records = await jsonFiles(root);
    const state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.schemaVersion, 3, 'reconciled user-shaped v2 lineage must migrate to v3');
    assert.equal(state?.semanticSettledSeq, 0, 'reconciliation must not claim provider-persistent memory');
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await broken.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

async function assertStatelessCreditOverflowContract(mod) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-stateless-credit-overflow-'));
  const sessionId = 'stateless-credit-overflow-session';
  const consumer = consumerFor('stateless-credit-overflow-request');
  let runtime;
  try {
    runtime = await reopen(mod, root);
    const atomCount = 500;
    const marker = (index) => `overflow-marker-${String(index).padStart(4, '0')}`;
    for (let index = 0; index < atomCount; index += 1) {
      await runtime.appendTerminalError(sessionId, {
        requestId: `overflow-request-${index}`,
        code: `overflow-${index}`,
        message: `${marker(index)} ${'credit'.repeat(28)}`,
        retryable: false,
      });
    }

    const acceptedSignatures = new Set();
    const creditedAtoms = new Set();
    const pagesToProbe = 320;
    let pages = 0;
    for (; pages < pagesToProbe; pages += 1) {
      if (pages === 260) {
        await runtime.appendTerminalError(sessionId, {
          requestId: 'overflow-appended-after-bitmap',
          code: 'overflow-appended-after-bitmap',
          message: 'overflow-marker-appended after bounded completion bitmap persisted',
          retryable: false,
        });
      }
      const half = Math.floor(pages / 2) % (atomCount / 2);
      const queryIndex = pages % 2 === 0 ? atomCount - 1 - half : (atomCount / 2) - 1 - half;
      const prepared = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `overflow-page-${pages}`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
        query: marker(queryIndex),
      });
      if (!prepared.delivery) break;
      const page = parsePage(prepared.block);
      assert.equal(acceptedSignatures.has(page.signature), false,
        `accepted stateless credit repeated at page ${pages}`);
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
        `stateless credit ACK rejected at page ${pages}`);
      acceptedSignatures.add(page.signature);
      creditedAtoms.add(page.atom);

      await runtime.flushAndCloseAll();
      runtime = await reopen(mod, root);
      const afterRestart = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `overflow-page-${pages}-restart`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
        query: marker(queryIndex),
      });
      if (afterRestart.delivery) {
        assert.notEqual(parsePage(afterRestart.block).signature, page.signature,
          `restart repeated accepted stateless credit at page ${pages}`);
      }
    }
    assert.equal(pages, pagesToProbe, `overflow fixture stopped before ${pagesToProbe} ACKs`);
    assert.ok(creditedAtoms.size > 128, `overflow fixture did not exceed the old 128-credit boundary: ${creditedAtoms.size}`);
    const records = await jsonFiles(root);
    const state = records.find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.semanticSettledSeq, 0, 'overflow handling must not claim provider-persistent memory');
    assert.ok((state?.atoms?.length ?? 0) <= 128, 'overflow partial-credit table must remain bounded');
    assert.ok((state?.localCreditWindowCount ?? 0) <= 65_536, 'overflow completion window must remain bounded');
    assert.ok(String(state?.localCompletedBitmap ?? '').length <= 10_923, 'overflow completion bitmap must remain bounded');
    assert.ok(JSON.stringify(state).length < 32_768, `overflow credit state exceeded its durable bound: ${JSON.stringify(state).length}`);
    console.log(`RECEIPT 500-atom stateless overflow preserved ${creditedAtoms.size} atom credits across ${pages} restart-stable ACKs`);
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}

async function assertStatelessCorrectionPreservesCredits(mod) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-stateless-correction-credit-'));
  const sessionId = 'stateless-correction-credit-session';
  const consumer = consumerFor('stateless-correction-credit-request');
  const marker = (index) => `correction-marker-${String(index).padStart(4, '0')}`;
  let runtime;
  try {
    runtime = await reopen(mod, root);
    const atomCount = 260;
    for (let index = 0; index < atomCount; index += 1) {
      await runtime.appendAssistantCheckpoint(sessionId, {
        requestId: marker(index),
        status: 'completed',
        text: marker(index),
        identity: consumerFor(marker(index)),
        scope: 'stateless-correction-credit',
      });
    }

    const acceptedSignatures = new Set();
    const acceptedByMarker = new Map();
    for (let pageIndex = 0; pageIndex < 180; pageIndex += 1) {
      const half = Math.floor(pageIndex / 2) % (atomCount / 2);
      const queryIndex = pageIndex % 2 === 0 ? atomCount - 1 - half : (atomCount / 2) - 1 - half;
      const prepared = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `correction-page-${pageIndex}`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
        query: marker(queryIndex),
      });
      assert.ok(prepared.delivery, `correction fixture stopped before ACK ${pageIndex}`);
      const page = parsePage(prepared.block);
      assert.equal(page.offset + page.bytes.length, page.total, 'correction fixture must fully ACK each selected atom');
      const body = page.bytes.toString('utf8');
      const found = /correction-marker-\d{4}/.exec(body)?.[0];
      assert.ok(found, 'correction fixture page must retain its marker');
      assert.equal(acceptedSignatures.has(page.signature), false,
        `correction fixture repeated ${page.signature} before invalidation`);
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
        `correction fixture ACK rejected at page ${pageIndex}`);
      acceptedSignatures.add(page.signature);
      const markerSignatures = acceptedByMarker.get(found) ?? new Set();
      markerSignatures.add(page.signature);
      acceptedByMarker.set(found, markerSignatures);
    }
    assert.ok(acceptedSignatures.size > 128,
      `correction fixture did not enter bitmap coverage: ${acceptedSignatures.size}`);

                                                                              
                                                                         
    const beforeCorrection = await jsonFiles(root);
    const stateRow = beforeCorrection.find((row) => row.path.endsWith('.state.json'));
    assert.ok(stateRow?.value?.localCompletedBitmap, 'correction fixture must persist a completion bitmap');
    delete stateRow.value.localCreditWindowKind;
    delete stateRow.value.localCoverageRoot;
    await writeFile(stateRow.path, `${stableJson(stateRow.value)}\n`);

    const [targetMarker, survivorMarker] = [...acceptedByMarker.keys()];
    assert.notEqual(targetMarker, survivorMarker, 'correction fixture needs distinct target and survivor atoms');
    const events = await ledgerEvents(root);
    const target = events.find((event) => event.kind === 'assistant_checkpoint'
      && String(event.data?.summary ?? '').includes(targetMarker));
    assert.ok(target?.id, 'correction fixture could not resolve target event identity');
    await runtime.invalidateSupport(sessionId, {
      requestId: 'correction-invalidation-request',
      targetEventIds: [target.id],
      reason: 'revocation',
      detail: 'regression fixture invalidates one previously accepted atom',
      scope: 'stateless-correction-credit',
      identity: consumerFor('correction-invalidation-request'),
      operatorInitiated: true,
    });
    await runtime.flushAndCloseAll();
    runtime = await reopen(mod, root);

    for (let probe = 0; probe < 12; probe += 1) {
      const prepared = await runtime.prepareProviderView(sessionId, profileFor(mod, consumer), {
        requestId: `correction-post-invalidation-${probe}`,
        consumer,
        compactionEpoch: 1,
        forceReplay: true,
        query: survivorMarker,
      });
      if (!prepared.delivery) break;
      const page = parsePage(prepared.block);
      assert.equal(acceptedSignatures.has(page.signature), false,
        `correction repeated surviving accepted atom ${page.signature}`);
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
        `post-correction ACK rejected at probe ${probe}`);
    }
    const state = (await jsonFiles(root)).find((row) => row.path.endsWith('.state.json'))?.value;
    assert.equal(state?.semanticSettledSeq, 0, 'correction reconciliation must not claim provider-persistent memory');
    assert.ok(JSON.stringify(state).length < 32_768,
      `correction reconciliation state exceeded durable bound: ${JSON.stringify(state).length}`);
    const invalidatedCreditCount = acceptedByMarker.get(targetMarker)?.size ?? 0;
    console.log(`RECEIPT correction preserved ${acceptedSignatures.size - invalidatedCreditCount} surviving stateless atom credits after restart`);
  } finally {
    await runtime?.flushAndCloseAll().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
}

await check('stateless correction preserves surviving completed credits', async () => {
  const loaded = await loadRuntime();
  try {
    await assertStatelessCorrectionPreservesCredits(loaded.module);
  } finally {
    await loaded.dispose();
  }
});

await check('bounded stateless credit overflow survives every ACK and restart', async () => {
  const loaded = await loadRuntime();
  try {
    await assertStatelessCreditOverflowContract(loaded.module);
  } finally {
    await loaded.dispose();
  }
});

await check('bounded stateless completion bitmap has a mutation tooth', async () => {
  const bitmapAnchor = 'const encodedBitmap = highestCompletedPosition >= 0';
  const mutated = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (text) => text.replace(
        bitmapAnchor,
        'const encodedBitmap = false && highestCompletedPosition >= 0',
      ),
    },
  });
  try {
    await assert.rejects(() => assertStatelessCreditOverflowContract(mutated.module),
      /stateless credit ACK rejected|repeated accepted stateless credit/i);
    mutationsKilled += 1;
  } finally {
    await mutated.dispose();
  }
});

await check('bounded stateless completion window anchors active and keys immutable canonical positions', async () => {
  const source = await readFile(path.join(process.cwd(), 'electron', 'contextFabricRuntime.ts'), 'utf8');
  assert.match(source, /findIndex\(\(atom\) => atom\.state === 'active' && atom\.seq > frontier\)/);
  assert.match(source, /ordered\.slice\(first, first \+ MAX_STATELESS_LOCAL_CREDIT_POSITIONS\)/);
  assert.match(source, /localCreditWindowKind: 'canonical_v1'/);
  assert.match(source, /state\.localCreditWindowKind === 'canonical_v1'[\s\S]{0,260}atom\.seq === state\.localCreditBaseSeq/);
  assert.doesNotMatch(source, /const orderedWindow = \[\.\.\.active\]/);
});

await check('non-historical 2,500-atom migration kernel is linear and bounded', async () => {
  const loaded = await loadRuntime();
  try {
    const recover = loaded.module.recoverAcceptedStatelessCreditsForMigration;
    assert.equal(typeof recover, 'function', 'production must expose the focused deterministic migration kernel');
    const count = 2_500;
    const consumer = consumerFor('legacy-scale-seed');
    const generationHash = digest('legacy-scale-generation');
    const atoms = Array.from({ length: count }, (_, index) => {
      const contentJson = JSON.stringify({ kind: 'terminal_error', index, text: `bounded-${index}` });
      return {
        atomIdHash: digest(`legacy-scale-atom-${index}`),
        eventId: `event-${index}`,
        seq: index + 1,
        kind: 'terminal_error',
        contentHash: digest(contentJson),
        sourceHash: digest(`source-${index}`),
        contentJson,
        retrievalHandle: `context://scale/${index}`,
        state: 'active',
      };
    });
    const canonicalAtomRoot = digest(atoms.map((atom) => atom.atomIdHash).sort());
    const partitionRoot = digest('accepted-scale-partition');
    const receipts = atoms.map((atom) => {
      const bytes = Buffer.from(atom.contentJson, 'utf8');
      const tuple = [
        wireDigest(atom.atomIdHash),
        0,
        bytes.length,
        wireDigest(atom.contentHash),
        wireDigest(digest(bytes)),
        bytes.toString('base64'),
      ];
      const unsigned = {
        protocolVersion: 2,
        retentionMode: 'stateless_request',
        generationHash,
        sessionId: 'legacy-scale-session',
        provider: 'anthropic',
        requestId: `legacy-scale-${atom.seq}`,
        consumer,
        fromExclusive: 0,
        throughInclusive: 0,
        pageAtomRoot: digest(tuple),
        partitionRoot,
        canonicalAtomRoot,
        canonicalAtomCount: count,
      };
      const delivery = { ...unsigned, deliveryId: digest(unsigned) };
      return { schemaVersion: 2, kind: 'context-fabric-accepted-page', delivery, partitionRoot };
    });
    const startedAt = performance.now();
    const recovered = recover(
      { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts },
      atoms,
      generationHash,
      consumerKey(consumer),
    );
    const elapsedMs = performance.now() - startedAt;
    assert.equal(recovered.length, count, 'scale migration must recover every exact accepted atom');
    assert.ok(recovered.every((credit, index) => credit.atomIdHash === atoms[index].atomIdHash
      && credit.acceptedBytes === Buffer.byteLength(atoms[index].contentJson, 'utf8')),
    'scale migration recovered the wrong byte credit');
    assert.ok(elapsedMs < 1_500, `2,500-atom migration exceeded linear runtime bound: ${elapsedMs.toFixed(1)}ms`);
    console.log(`RECEIPT 2,500 accepted atoms recovered in ${elapsedMs.toFixed(1)}ms`);
  } finally {
    await loaded.dispose();
  }
});

await check('local coverage behavior gate has a mutation tooth', async () => {
  const sourcePath = path.resolve(import.meta.dirname, '..', 'electron', 'contextFabricRuntime.ts');
  const source = await readFile(sourcePath, 'utf8');
  const marker = 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = true as const';
  assert.ok(source.includes(marker), 'production local coverage marker is missing');
  const mutated = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (text) => text.replace(marker, 'export const STATELESS_LOCAL_DELIVERY_COVERAGE = false as const'),
    },
  });
  try {
    await assert.rejects(() => assertExistingLineageContract(mutated.module, mutated.module), /behavior-gating local coverage capability|replay|drain|coverage/i);
    mutationsKilled += 1;
  } finally {
    await mutated.dispose();
  }
});

const self = await readFile(new URL(import.meta.url), 'utf8');
assert.equal(/[\u2013\u2014]/u.test(self), false, 'guard contains forbidden dash characters');

if (failures.length) {
  console.error(`check:context-fabric-existing-lineage FAIL (${checks - failures.length}/${checks} checks, ${mutationsKilled}/2 mutants killed)`);
  for (const failure of failures) console.error(` - ${failure.name}: ${failure.detail}`);
  process.exit(1);
}
assert.equal(mutationsKilled, 2, 'local coverage mutations did not both die');
console.log(`check:context-fabric-existing-lineage OK (${checks}/${checks} checks, ${mutationsKilled}/2 mutants killed)`);
