#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  completeIdentity,
  loadFabric,
  readTreeText,
  userIntentInput,
} from './check-context-conservation.mjs';

const SENTINEL = 'DELETE_SENTINEL_8BDF6DCA_LOCAL_ONLY';
const SECRET = 'sk-live-8BDF6DCA-not-a-real-key';
const LOCAL_REPLICAS = [
  'session-jsonl',
  'renderer-store',
  'recall-shard',
  'continuity-digest',
  'action-ledger',
  'worker-snapshot',
  'worker-partial',
  'effect-sidecar',
  'provider-cache',
  'search-index',
  'migration-backup',
  'mobile-cache',
];

const loaded = await loadFabric();
const userData = await mkdtemp(path.join(os.tmpdir(), 'apex-context-deletion-'));
try {
  const { ContextFabric } = loaded.module;
  const fabricRoot = path.join(userData, 'context-fabric');
  const sessionId = 'deletion-redaction-session';
  const fabric = await ContextFabric.open({ directory: fabricRoot, sessionId });
  const identity = completeIdentity({ requestId: 'delete-target', actorKind: 'user', actorId: 'operator' });
  const target = await fabric.append(userIntentInput({
    sourceEventId: 'delete-target-atom',
    identity,
    goal: `Delete the target ${SENTINEL}.`,
    claims: [
      { key: 'delete-target', value: SENTINEL, confidence: 1 },
      { key: 'credential', value: SECRET, confidence: 1 },
    ],
  }));
  await fabric.writeSnapshot();

  const preDeleteText = await readTreeText(userData);
  assert.ok(!preDeleteText.includes(SECRET), 'secret-shaped input must be redacted/encrypted before durable storage');

  const replicas = [];
  for (const name of LOCAL_REPLICAS) {
    const directory = path.join(userData, 'fixture-replicas', name);
    await mkdir(directory, { recursive: true });
    const filePath = path.join(directory, 'payload.json');
    await writeFile(filePath, JSON.stringify({ sessionId, atomId: target.id, payload: SENTINEL }), 'utf8');
    replicas.push({ name, kind: 'local', path: filePath, required: true });
  }
  replicas.push({ name: 'provider-native-thread', kind: 'external', required: true });

  assert.equal(typeof fabric.commitDeletion, 'function', 'ContextFabric.commitDeletion must expose the deletion lifecycle');
  const result = await fabric.commitDeletion({
    deletionId: 'deletion-8bdf6dca',
    userDataDir: userData,
    sessionId,
    scope: {
      workspaceId: identity.workspaceId,
      sessionLineageId: identity.sessionLineageId,
      branchId: identity.branchId,
      policyEpoch: identity.policyEpoch,
    },
    targetAtomIds: [target.id],
    replicas,
    policyVersion: 'deletion-policy-v2',
  });
  const receipt = result?.deletionReceipt;
  assert.ok(receipt && typeof receipt === 'object', 'deletion must return a durable receipt');
  assert.ok(['complete', 'partial'].includes(receipt.terminal), 'deletion receipt must report an honest terminal state');
  const statuses = receipt.replicas;
  assert.ok(Array.isArray(statuses), 'deletion receipt must enumerate every replica');
  for (const name of LOCAL_REPLICAS) {
    const row = statuses.find((entry) => entry.name === name);
    assert.ok(row, `deletion receipt must name local replica ${name}`);
    assert.equal(row.status, 'erased', `${name} must be locally erased, not silently skipped`);
    assert.match(String(row.proofHash ?? ''), /^[a-f0-9]{32,}$/i, `${name} must carry deletion proof material`);
  }
  const external = statuses.find((entry) => entry.name === 'provider-native-thread');
  assert.equal(external?.status, 'external_unverifiable', 'provider-side deletion must remain honestly unverifiable without a provider receipt');

  const postDeleteText = await readTreeText(userData);
  assert.ok(!postDeleteText.includes(SENTINEL), 'no declared local replica may retain the deleted plaintext sentinel');
  assert.ok(/tombstone|deletion-8bdf6dca|delete-target-atom/i.test(postDeleteText), 'a compliant non-secret tombstone must survive erasure');
  assert.ok(!postDeleteText.includes(SECRET), 'redacted credential content must never reappear during deletion');

  const projection = fabric.project();
  const renderedProjection = JSON.stringify(projection);
  assert.ok(!renderedProjection.includes(SENTINEL), 'deleted payload must stop serving through projections before purge completion');
  assert.equal(typeof fabric.retrieveAtom, 'function', 'ContextFabric.retrieveAtom must enforce deletion at the retrieval boundary');
  await assert.rejects(
    Promise.resolve().then(() => fabric.retrieveAtom({ atomId: target.id, scope: identity })),
    /deleted|tombstone|erased|not found|unauthorized/i,
    'destroyed payload must not remain retrievable',
  );
  await fabric.close();
} finally {
  await loaded.dispose();
  await rm(userData, { recursive: true, force: true });
}

console.log('context deletion/redaction: ok (all local replicas purged, tombstone retained, external honest)');
