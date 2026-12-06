#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function hashJson(value) {
  return createHash('sha256').update(JSON.stringify(value, Object.keys(value ?? {}).sort())).digest('hex');
}

export function completeIdentity(overrides = {}) {
  return {
    workspaceId: 'workspace-alpha',
    sessionLineageId: 'lineage-alpha',
    branchId: 'branch-main',
    turnId: 'turn-1',
    attemptId: 'attempt-1',
    actorKind: 'assistant',
    actorId: 'main',
    workerId: null,
    workerAttemptId: null,
    provider: 'openai',
    accountHash: 'account-a',
    threadHash: 'thread-a',
    generation: 1,
    model: 'gpt-5.6-sol',
    requestId: 'request-1',
    toolCallId: null,
    schemaEpoch: 2,
    policyEpoch: 7,
    ...overrides,
  };
}

export function eventIdentity(event) {
  return event?.identity ?? null;
}

export function conservationReceipt(value) {
  return value?.conservationReceipt ?? null;
}

export function conservationPartition(value) {
  return conservationReceipt(value)?.partition ?? null;
}

export function partitionClass(partition, name) {
  return partition && Object.hasOwn(partition, name) ? partition[name] : undefined;
}

export function partitionCount(value) {
  return value && typeof value === 'object' && Number.isInteger(value.count) ? value.count : -1;
}

export function partitionItems(value) {
  return value && typeof value === 'object' && Array.isArray(value.atoms) ? value.atoms : [];
}

export async function readTreeText(directory) {
  const chunks = [];
  for (const name of (await readdir(directory)).sort()) {
    const fullPath = path.join(directory, name);
    const info = await stat(fullPath);
    chunks.push(info.isDirectory() ? await readTreeText(fullPath) : await readFile(fullPath, 'utf8'));
  }
  return chunks.join('\n');
}

export async function bundleImport(entryRelative, options = {}) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-context-intelligence-module-'));
  writeApexTransientOwnershipManifest(temp);
  const outfile = path.join(temp, `module-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
  const mutations = new Map(
    Object.entries(options.mutations ?? {}).map(([key, value]) => [path.resolve(repoRoot, key), value]),
  );
  const mutationHits = new Set();
  const plugin = {
    name: 'context-intelligence-mutations',
    setup(buildApi) {
      buildApi.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async (args) => {
        const mutate = mutations.get(path.resolve(args.path));
        if (!mutate) return undefined;
        const source = await readFile(args.path, 'utf8');
        const changed = mutate(source);
        assert.notEqual(changed, source, `mutation did not alter ${path.relative(repoRoot, args.path)}`);
        mutationHits.add(path.resolve(args.path));
        return { contents: changed, loader: args.path.endsWith('x') ? 'tsx' : 'ts' };
      });
    },
  };
  await build({
    entryPoints: [path.resolve(repoRoot, entryRelative)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    sourcemap: false,
    logLevel: 'silent',
    plugins: mutations.size > 0 ? [plugin] : [],
  });
  assert.equal(mutationHits.size, mutations.size, 'every requested source mutation must be applied');
  const module = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
  return {
    module,
    dispose: async () => {
      await rm(temp, { recursive: true, force: true });
      removeApexTransientOwnershipManifest(temp);
    },
  };
}

export async function loadFabric(options = {}) {
  return bundleImport('electron/contextFabric.ts', options);
}

export async function loadRuntime(options = {}) {
  return bundleImport('electron/contextFabricRuntime.ts', options);
}

export async function openFabric(ContextFabric, options = {}) {
  assert.equal(typeof ContextFabric?.open, 'function', 'ContextFabric.open must remain a public runtime API');
  const root = options.root ?? await mkdtemp(path.join(os.tmpdir(), 'apex-context-intelligence-ledger-'));
  const sessionId = options.sessionId ?? `context-intelligence-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const fabric = await ContextFabric.open({
    directory: root,
    sessionId,
    now: options.now,
    maxSegmentBytes: options.maxSegmentBytes,
  });
  return {
    fabric,
    root,
    sessionId,
    dispose: async () => {
      await fabric.close().catch(() => undefined);
      if (!options.root) await rm(root, { recursive: true, force: true });
    },
  };
}

export function userIntentInput({
  sourceEventId,
  sourceTime = '2026-08-05T06:00:00.000Z',
  identity = completeIdentity(),
  goal = 'Conserve the canonical context frontier.',
  claims = [],
  constraints = [],
  scope = `workspace:${identity.workspaceId}/branch:${identity.branchId}`,
  trust = 'trusted',
} = {}) {
  return {
    kind: 'user_intent',
    sourceTime,
    requestId: identity.requestId,
    identity,
    trust,
    producerTrust: trust,
    scope,
    provenance: {
      actor: identity.actorKind === 'worker' ? 'worker' : 'user',
      source: trust === 'trusted' ? 'context-intelligence-fixture' : 'untrusted-fixture',
      provider: identity.provider,
      model: identity.model,
      sourceEventId: sourceEventId ?? `${identity.workspaceId}:${identity.branchId}:${identity.attemptId}`,
    },
    data: { goal, claims, constraints },
  };
}

export function assertCompleteIdentity(identity, label = 'atom identity') {
  assert.ok(identity && typeof identity === 'object', `${label} must be retained`);
  for (const key of [
    'workspaceId', 'sessionLineageId', 'branchId', 'turnId', 'attemptId',
    'actorKind', 'actorId', 'provider', 'accountHash', 'threadHash', 'generation',
    'model', 'requestId', 'schemaEpoch', 'policyEpoch',
  ]) {
    assert.notEqual(identity[key], undefined, `${label}.${key} must be explicit`);
  }
}

export function assertTotalPartition(view, expectedMinimum, label = 'provider view') {
  const partition = conservationPartition(view);
  assert.ok(partition && typeof partition === 'object', `${label} must expose a conservation partition`);
  const classes = [
    partitionClass(partition, 'included'),
    partitionClass(partition, 'omittedRecoverable'),
    partitionClass(partition, 'inactive'),
    partitionClass(partition, 'erased'),
  ];
  assert.ok(classes.every((value) => value !== undefined), `${label} must classify included, omitted-recoverable, inactive, and erased atoms`);
  const total = classes.reduce((sum, value) => sum + Math.max(0, partitionCount(value)), 0);
  assert.ok(total >= expectedMinimum, `${label} partition must account for every fixture atom (${total} < ${expectedMinimum})`);
  const receipt = conservationReceipt(view);
  const partitionRoot = receipt?.partitionRoot;
  const frontierRoot = receipt?.frontier?.truthRoot;
  assert.match(String(partitionRoot ?? ''), /^[a-f0-9]{32,}$/i, `${label} must expose a partition root`);
  assert.match(String(frontierRoot ?? ''), /^[a-f0-9]{32,}$/i, `${label} must expose a canonical frontier root`);
}

async function appendCrashRecoveryProof(ContextFabric) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-context-conservation-crash-'));
  const sessionId = 'append-projection-crash';
  try {
    const first = await ContextFabric.open({ directory: root, sessionId, maxSegmentBytes: 4096 });
    const identity = completeIdentity();
    const event = await first.append(userIntentInput({
      sourceEventId: 'crash-cut-append-1',
      identity,
      claims: [{ key: 'durable-root', value: 'survives', confidence: 1 }],
    }));
    await first.writeSnapshot();
    const before = first.project();
    const sessionDirectory = first.sessionDirectory;
    await first.close();

    const candidates = (await readdir(sessionDirectory)).filter((name) => /^events-\d+\.jsonl$/.test(name)).sort();
    assert.ok(candidates.length > 0, 'fixture must create a ledger segment');
    const tailPath = path.join(sessionDirectory, candidates.at(-1));
    await writeFile(tailPath, '{"cut":"after-append-before-projection"', { flag: 'a' });
    await writeFile(path.join(sessionDirectory, 'snapshot-v1.json'), '{"cut":"during-projection"', 'utf8');

    const reopened = await ContextFabric.open({ directory: root, sessionId, maxSegmentBytes: 4096 });
    const after = reopened.project();
    assert.equal(after.chainHash, before.chainHash, 'torn append and projection snapshot must recover the canonical chain root');
    assert.equal(after.truthHash, before.truthHash, 'torn append and projection snapshot must recover the canonical truth root');
    assert.equal(after.eventCount, 1, 'torn tail must not invent or discard committed events');
    assert.equal(reopened.snapshotAccepted, false, 'corrupt projection snapshot must not be accepted');
    assert.equal(event.id, reopened.project().goalProvenance?.eventId, 'replayed provenance must still point at the committed atom');
    await reopened.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function run() {
  const loaded = await loadFabric();
  try {
    const { ContextFabric } = loaded.module;
    await appendCrashRecoveryProof(ContextFabric);

    const opened = await openFabric(ContextFabric, { now: () => Date.parse('2026-08-05T06:10:00.000Z') });
    try {
      const branchA = completeIdentity({ branchId: 'branch-a', requestId: 'request-a' });
      const branchB = completeIdentity({ branchId: 'branch-b', requestId: 'request-b', attemptId: 'attempt-2' });
      const first = await opened.fabric.append(userIntentInput({
        sourceEventId: 'identity-branch-a',
        identity: branchA,
        claims: [{ key: 'release-channel', value: 'dev', confidence: 1 }],
      }));
      const second = await opened.fabric.append(userIntentInput({
        sourceEventId: 'identity-branch-b',
        identity: branchB,
        claims: [{ key: 'release-channel', value: 'prod', confidence: 1 }],
      }));
      assertCompleteIdentity(eventIdentity(first), 'first atom identity');
      assertCompleteIdentity(eventIdentity(second), 'second atom identity');
      assert.notDeepEqual(eventIdentity(first), eventIdentity(second), 'branch/attempt identities must not collapse');

      const collisionAxes = [
        ['workspace', completeIdentity({ workspaceId: 'workspace-beta', requestId: 'axis-workspace' })],
        ['branch', completeIdentity({ branchId: 'branch-axis', requestId: 'axis-branch' })],
        ['attempt', completeIdentity({ attemptId: 'attempt-axis', requestId: 'axis-attempt' })],
        ['worker', completeIdentity({ actorKind: 'worker', actorId: 'worker-axis', workerId: 'worker-axis', workerAttemptId: 'worker-attempt-axis', requestId: 'axis-worker' })],
        ['account', completeIdentity({ accountHash: 'account-axis', requestId: 'axis-account' })],
        ['thread', completeIdentity({ threadHash: 'thread-axis', requestId: 'axis-thread' })],
        ['model', completeIdentity({ model: 'gpt-5.6-terra', requestId: 'axis-model' })],
        ['policy', completeIdentity({ policyEpoch: 8, requestId: 'axis-policy' })],
      ];
      const axisEvents = [];
      for (const [axis, identity] of collisionAxes) {
        const event = await opened.fabric.append(userIntentInput({
          sourceEventId: `identity-axis-${axis}`,
          identity,
          goal: `Identity axis ${axis}`,
          claims: [{ key: 'identity-axis', value: axis, confidence: 1 }],
        }));
        assertCompleteIdentity(eventIdentity(event), `${axis} identity`);
        axisEvents.push(event);
      }
      assert.equal(new Set(axisEvents.map((event) => event.id)).size, collisionAxes.length, 'no identity axis may deduplicate another atom');

      const replay = await opened.fabric.append(userIntentInput({
        sourceEventId: 'identity-branch-a',
        identity: branchA,
        claims: [{ key: 'release-channel', value: 'dev', confidence: 1 }],
      }));
      assert.equal(replay.id, first.id, 'same atom identity and canonical content must be idempotent');
      await assert.rejects(
        opened.fabric.append(userIntentInput({
          sourceEventId: 'identity-branch-a',
          identity: branchA,
          goal: 'Collision payload must not silently reuse the first atom.',
          claims: [{ key: 'release-channel', value: 'collision', confidence: 1 }],
        })),
        /collision|content|identity|hash/i,
        'same source identity with different canonical content must be a typed collision',
      );

      const view = opened.fabric.compileProviderView({
        profile: 'openai',
        budget: 2048,
        query: 'release channel',
        consumer: {
          ...branchA,
          consumerId: 'main-openai-thread-a',
          projectionEpoch: 2,
        },
      });
      assertTotalPartition(view, 10);

      const rootBefore = conservationReceipt(view)?.frontier?.truthRoot;
      await opened.fabric.close();
      const replayed = await ContextFabric.open({ directory: opened.root, sessionId: opened.sessionId });
      const replayedView = replayed.compileProviderView({
        profile: 'openai', budget: 2048, query: 'release channel',
        consumer: { ...branchA, consumerId: 'main-openai-thread-a', projectionEpoch: 2 },
      });
      const rootAfter = conservationReceipt(replayedView)?.frontier?.truthRoot;
      assert.equal(rootAfter, rootBefore, 'disk replay must conserve the canonical root and receipt frontier');
      await replayed.close();
    } finally {
      await rm(opened.root, { recursive: true, force: true });
    }
  } finally {
    await loaded.dispose();
  }
  console.log('context conservation: ok (append/projection crash cuts, full identity, collision, partition, replay)');
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) await run();
