import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const need = (source, pattern, message) => {
  assert.ok(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern), message);
};
const no = (source, pattern, message) => {
  assert.ok(!(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern)), message);
};

const self = read(fileURLToPath(import.meta.url));
assert.ok(!/[\u2013\u2014]/.test(self), 'guard source must stay ASCII punctuation only');

const types = read('src/types.ts');
const store = read('src/stores/sessions.ts');
const modal = read('src/components/CheckpointsModal.tsx');

need(types, /export interface SessionCheckpoint \{[\s\S]*?id: string;[\s\S]*?snapshot: Message\[\];[\s\S]*?\}/,
  'typed checkpoint record is missing');
need(types, /export interface SessionCheckpointTombstone \{[\s\S]*?id: string;[\s\S]*?deletedAt: number;/,
  'typed checkpoint tombstone is missing');
need(types, /checkpoints\?: SessionCheckpoint\[\];/, 'Session.checkpoints is missing');
need(types, /checkpointTombstones\?: SessionCheckpointTombstone\[\];/,
  'Session.checkpointTombstones is missing');
need(store, /deleteCheckpoint: \(sessionId: string, checkpointId: string\) => void;/,
  'dedicated checkpoint delete action is missing');
need(store, /deleteCheckpoint\(sessionId, checkpointId\)[\s\S]{0,1800}?mergeSessionCheckpointTombstones[\s\S]{0,900}?persist\(sessionId\)/,
  'checkpoint delete must atomically tombstone and persist the exact session');
need(store, /newSessionCheckpointIdentity\(\)[\s\S]{0,500}?checkpoint_\$\{lastSessionCheckpointClock\.toString\(36\)\}/,
  'new checkpoints need durable ordered identities');
need(store, /merged = mergePeerCheckpointMetadata\(merged, local, incoming\);/,
  'renderer peer merge does not reconcile checkpoints');
need(store, /checkpointWritebackNeeded[\s\S]{0,500}?peerCheckpointMetadataNeedsWriteback/,
  'renderer peer merge does not request checkpoint convergence');
need(modal, /deleteCheckpoint\(session\.id, cp\.id\)/,
  'checkpoint modal does not use the exact-id delete action');
no(modal, /updateSession/, 'checkpoint modal must not write a captured whole checkpoint array');
need(store, /async saveCheckpoint\(sessionId, label\)[\s\S]{0,900}?await get\(\)\.ensureFullHistory\(sessionId\)/,
  'checkpoint save must await full-history hydration');
need(store, /async saveCheckpoint[\s\S]{0,1200}?streamingSessions\[sessionId\][\s\S]{0,2200}?forcePersistNow\(sessionId\)/,
  'checkpoint save must reject live turns and await a durability barrier');
need(store, /function sanitizedCheckpointSnapshot[\s\S]{0,900}?streaming: false[\s\S]{0,500}?inProgress: false/,
  'checkpoint restore must sanitize stale live message/tool markers');
need(store, /async restoreCheckpoint[\s\S]{0,650}?streamingSessions\[sessionId\][\s\S]{0,1800}?forcePersistNow\(sessionId\)/,
  'checkpoint restore must reject live turns and await a durability barrier');
need(modal, /const result = await saveCheckpoint\(sid/,
  'checkpoint modal must await the real save result');
need(modal, /const result = await restoreCheckpoint\(sid, cp\.id\)/,
  'checkpoint modal must await the real restore result');
no(modal, /safeTimeout\(refresh, 50\)/,
  'checkpoint modal must not synthesize success with a fixed delay');

const fullForkStart = store.indexOf('async forkSession(id) {');
const branchForkStart = store.indexOf('async forkSessionFromMessage(id, messageId) {');
const branchForkEnd = store.indexOf('editMessage(sessionId, messageId, content) {', branchForkStart);
assert.ok(fullForkStart >= 0 && branchForkStart > fullForkStart && branchForkEnd > branchForkStart,
  'fork action boundaries not found');
const fullFork = store.slice(fullForkStart, branchForkStart);
const branchFork = store.slice(branchForkStart, branchForkEnd);
need(fullFork, /cloneSessionCheckpointsForFork\(src\)/,
  'full fork must copy currently visible checkpoints');
need(fullFork, /delete fork\.checkpointTombstones;/,
  'full fork must drop source checkpoint tombstones');
need(branchFork, /delete fork\.checkpoints;/,
  'message branch must start without source checkpoints');
need(branchFork, /delete fork\.checkpointTombstones;/,
  'message branch must start without source checkpoint tombstones');
no(branchFork, /cloneSessionCheckpointsForFork/,
  'message branch must not expose snapshots beyond its branch point');

const temp = mkdtempSync(join(tmpdir(), 'apex-checkpoint-orset-'));
try {
  const outfile = join(temp, 'sessions.mjs');
  await build({
    entryPoints: ['src/stores/sessions.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  const helpers = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const {
    cloneSessionCheckpointsForFork,
    mergePeerSessionState,
    mergeSessionCheckpointOrSet,
    mergeSessionCheckpointTombstones,
    normalizeSessionCheckpoints,
    peerCheckpointMetadataNeedsWriteback,
  } = helpers;

  const checkpoint = (id, ts, label = id) => ({
    id,
    label,
    ts,
    messages: 1,
    snapshot: [{ id: `message-${id}`, role: 'user', content: label, ts }],
  });
  const session = (checkpoints = [], checkpointTombstones = []) => ({
    id: 'session',
    updatedAt: 1,
    lastActivityAt: 1,
    messages: [],
    checkpoints,
    checkpointTombstones,
  });
  const ids = (state) => state.checkpoints.map((item) => item.id);

  const a = checkpoint('checkpoint_a', 20, 'same label');
  const b = checkpoint('checkpoint_b', 10, 'same label');
  const addA = session([a]);
  const addB = session([b]);
  const forward = mergeSessionCheckpointOrSet(addA, addB);
  const reverse = mergeSessionCheckpointOrSet(addB, addA);
  assert.deepEqual(ids(forward), ['checkpoint_b', 'checkpoint_a']);
  assert.deepEqual(reverse, forward, 'concurrent adds must converge in either direction');

  const deleteA = session([], [{ id: a.id, deletedAt: 30 }]);
  const deletedForward = mergeSessionCheckpointOrSet(deleteA, addA);
  const deletedReverse = mergeSessionCheckpointOrSet(addA, deleteA);
  assert.deepEqual(ids(deletedForward), []);
  assert.deepEqual(deletedReverse, deletedForward, 'delete tombstone must beat a stale record');

  const deleteOldAddNew = mergeSessionCheckpointOrSet(deleteA, addB);
  assert.deepEqual(ids(deleteOldAddNew), [b.id], 'delete/add race lost the independent new checkpoint');
  assert.equal(deleteOldAddNew.checkpoints[0].label, 'same label',
    'equal labels must remain distinct by stable id');

  const restarted = JSON.parse(JSON.stringify(deleteOldAddNew));
  const afterRestart = mergeSessionCheckpointOrSet(
    { id: 'session', ...restarted },
    session([a, b]),
  );
  assert.deepEqual(ids(afterRestart), [b.id], 'restart plus stale peer resurrected a deleted checkpoint');
  assert.deepEqual(mergeSessionCheckpointOrSet(
    { id: 'session', ...afterRestart },
    { id: 'session', ...afterRestart },
  ), afterRestart, 'converged checkpoint merge must be idempotent');

  const tombstones = mergeSessionCheckpointTombstones(
    [{ id: a.id, deletedAt: 30 }],
    [{ id: a.id, deletedAt: 40 }, { id: b.id, deletedAt: 35 }],
  );
  assert.deepEqual(tombstones, [
    { id: b.id, deletedAt: 35 },
    { id: a.id, deletedAt: 40 },
  ], 'tombstones must dedupe without unsafe age/cap pruning');

  const malformed = [{ label: 'legacy', ts: 5, messages: 0, snapshot: [] }];
  assert.equal(
    normalizeSessionCheckpoints('session', malformed)[0].id,
    normalizeSessionCheckpoints('session', JSON.parse(JSON.stringify(malformed)))[0].id,
    'legacy checkpoint identity must be stable across renderer/restart normalization',
  );

  assert.equal(peerCheckpointMetadataNeedsWriteback(addB, {
    ...addB,
    checkpoints: forward.checkpoints,
  }), true, 'missing concurrent checkpoint union must request writeback');
  assert.equal(peerCheckpointMetadataNeedsWriteback({
    ...addB,
    checkpoints: forward.checkpoints,
  }, {
    ...addB,
    checkpoints: forward.checkpoints,
  }), false, 'converged checkpoint state must not ping-pong writebacks');

  const peerMerged = mergePeerSessionState(addA, addB, false);
  assert.deepEqual(ids(peerMerged.session), ['checkpoint_b', 'checkpoint_a']);
  assert.equal(peerMerged.checkpointWritebackNeeded, true);
  assert.equal(peerMerged.writebackNeeded, true);
  const peerConverged = mergePeerSessionState(peerMerged.session, peerMerged.session, false);
  assert.equal(peerConverged.checkpointWritebackNeeded, false);
  assert.equal(peerConverged.writebackNeeded, false);

  const forkVisible = cloneSessionCheckpointsForFork({
    ...session([a, b], [{ id: a.id, deletedAt: 30 }]),
  });
  assert.deepEqual(forkVisible.map((item) => item.id), [b.id],
    'full fork helper must copy only visible records and no deletion history');

  console.log('checkpoint OR-set: PASS');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
