import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function assertDurableCanonicalRead(source, label = 'production store:set handler') {
  assert.match(
    source,
    /const readDurableStoreBeforeSet\s*=\s*async\s*\(\)\s*=>\s*\(\s*durableStoreBeforeSet\s*\|\|=\s*await\s+readWholeStoreCompatAsync\(\)\s*\);/,
    `${label} must await and memoize the off-main durable whole-store read`,
  );
  assert.match(
    source,
    /const canonicalStore\s*=\s*lastStoreSnapshotSynced\s*\?\s*lastStoreSnapshot\s*:\s*await\s+readDurableStoreBeforeSet\(\)\s*;/,
    `${label} must fence the first merge on durable state and use the synced snapshot later`,
  );
  assert.match(
    source,
    /const prev\s*=\s*await\s+readDurableStoreBeforeSet\(\)/,
    `${label} must reuse the fenced durable read for the rare episode diff`,
  );
  assert.match(
    source,
    /catch\s*\(error\)\s*\{\s*if\s*\(error instanceof SessionPersistenceError\) throw error;/,
    `${label} must propagate durable persistence failures`,
  );
}

const temp = mkdtempSync(join(tmpdir(), 'apex-main-session-merge-'));
try {
  const main = readFileSync('electron/main.ts', 'utf8');
  const handlerStart = main.indexOf("ipcMain.handle('store:set'");
  const handlerEnd = main.indexOf("ipcMain.handle('store:getSessions'", handlerStart);
  assert.ok(handlerStart >= 0 && handlerEnd > handlerStart, 'production store:set handler must exist');
  const handler = main.slice(handlerStart, handlerEnd);
  assert.match(main, /import \{ mergeSessionStoreDelta \} from '\.\/sessionIndexMerge\.js';/);
  assert.match(handler, /mergeSessionStoreDelta\(/, 'production handler must call the canonical merge');
  assertDurableCanonicalRead(handler);
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      'durableStoreBeforeSet ||= await readWholeStoreCompatAsync()',
      'durableStoreBeforeSet ||= readWholeStoreCompatAsync()',
    ), 'missing-await mutant'),
    /must await and memoize/,
  );
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      'durableStoreBeforeSet ||= await readWholeStoreCompatAsync()',
      'durableStoreBeforeSet ||= { sessions: [] }',
    ), 'empty-default mutant'),
    /must await and memoize/,
  );
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      'durableStoreBeforeSet ||= await readWholeStoreCompatAsync()',
      'durableStoreBeforeSet ||= readWholeStoreCompat()',
    ), 'sync-reader mutant'),
    /must await and memoize/,
  );
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      ': await readDurableStoreBeforeSet();',
      ': lastStoreSnapshot;',
    ), 'canonical-bypass mutant'),
    /must fence the first merge/,
  );
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      'const prev = await readDurableStoreBeforeSet()',
      'const prev = await readWholeStoreCompatAsync()',
    ), 'episode-reread mutant'),
    /must reuse the fenced durable read/,
  );
  assert.throws(
    () => assertDurableCanonicalRead(handler.replace(
      'if (error instanceof SessionPersistenceError) throw error;',
      'if (error instanceof SessionPersistenceError) return false;',
    ), 'durability-swallow mutant'),
    /must propagate durable persistence failures/,
  );
  assert.match(handler, /allDirty:\s*mergedDelta\.allDirty/, 'peer notification must carry structural authority');
  assert.doesNotMatch(handler, /lastStoreSnapshot\s*=\s*stripped[\s\S]{0,80}?const m =/, 'raw renderer snapshot must not publish before meta merge');

  const outfile = join(temp, 'merge.mjs');
  await build({
    entryPoints: ['electron/sessionIndexMerge.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  const { mergeSessionStoreDelta } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const msg = (id, content, extra = {}) => ({ id, role: 'assistant', content, ts: 1, ...extra });
  const base = {
    sessions: [
      { id: 'a', title: 'A', updatedAt: 10, lastActivityAt: 10, messages: [msg('a1', 'old')] },
      { id: 'b', title: 'B', updatedAt: 10, lastActivityAt: 10, messages: [] },
    ],
  };

                                                                             
  const canonical = {
    sessions: [
      base.sessions[0],
      { id: 'c', title: 'C', updatedAt: 20, lastActivityAt: 20, messages: [] },
    ],
  };
  const partial = mergeSessionStoreDelta(canonical, {
    sessions: [
      { ...base.sessions[0], title: 'A2', updatedAt: 30 },
      base.sessions[1],
    ],
  }, { dirtyIds: ['a'] });
  assert.deepEqual(partial.store.sessions.map((s) => s.id), ['a', 'c']);
  assert.equal(partial.store.sessions[0].title, 'A2');
  assert.equal(partial.store.sessions[1].title, 'C');

  const appendA = {
    id: 'q', title: 'Q', updatedAt: 10, lastActivityAt: 10, messages: [],
    queued: ['one'], queuedEntries: [{ id: 'queue_1_a', text: 'one' }],
    queuedAttachments: [{ __apexQueueId: 'att-a', name: 'a' }],
  };
  const appendB = {
    ...appendA, queued: ['two'], queuedEntries: [{ id: 'queue_2_b', text: 'two' }],
    queuedAttachments: [{ __apexQueueId: 'att-b', name: 'b' }],
  };
  const union = mergeSessionStoreDelta({ sessions: [appendA] }, { sessions: [appendB] }, { dirtyIds: ['q'] });
  assert.deepEqual(union.store.sessions[0].queued, ['one', 'two']);
  assert.deepEqual(union.store.sessions[0].queuedAttachments.map((a) => a.__apexQueueId), ['att-a', 'att-b']);

                                                                              
                                                                               
                                            
  const attachmentEarly = { __apexQueueId: 'attachment_1_early', name: 'early.txt', size: 1 };
  const attachmentLate = { __apexQueueId: 'attachment_2_late', name: 'late.txt', size: 2 };
  const attachmentLeft = {
    id: 'qa', updatedAt: 10, lastActivityAt: 10, messages: [],
    queuedAttachments: [attachmentLate, { name: 'legacy-left.txt', size: 3, type: 'file' }],
  };
  const attachmentRight = {
    id: 'qa', updatedAt: 10, lastActivityAt: 10, messages: [],
    queuedAttachments: [attachmentEarly, { name: 'legacy-right.txt', size: 4, type: 'file' }],
  };
  const attachmentsLeftRight = mergeSessionStoreDelta(
    { sessions: [attachmentLeft] },
    { sessions: [attachmentRight] },
    { dirtyIds: ['qa'] },
  ).store.sessions[0].queuedAttachments;
  const attachmentsRightLeft = mergeSessionStoreDelta(
    { sessions: [attachmentRight] },
    { sessions: [attachmentLeft] },
    { dirtyIds: ['qa'] },
  ).store.sessions[0].queuedAttachments;
  assert.deepEqual(attachmentsLeftRight, attachmentsRightLeft);
  assert.deepEqual(
    attachmentsLeftRight.filter((attachment) => !attachment.__apexQueueId.startsWith('attachment_legacy_')),
    [attachmentEarly, attachmentLate],
  );
  assert.ok(
    attachmentsLeftRight.slice(0, 2).every((attachment) => attachment.__apexQueueId.startsWith('attachment_legacy_')),
    'legacy attachments receive stable ids and sort before generated attachment clocks',
  );

  const checkpointA = {
    id: 'cp-a', label: 'A', ts: 10, messages: 1, snapshot: [msg('cp-a-msg', 'a')],
  };
  const checkpointB = {
    id: 'cp-b', label: 'B', ts: 20, messages: 1, snapshot: [msg('cp-b-msg', 'b')],
  };
  const checkpointUnion = mergeSessionStoreDelta({ sessions: [{
    id: 'cp', updatedAt: 10, lastActivityAt: 10, messages: [], checkpoints: [checkpointA],
  }] }, { sessions: [{
    id: 'cp', updatedAt: 10, lastActivityAt: 10, messages: [], checkpoints: [checkpointB],
  }] }, { dirtyIds: ['cp'] });
  assert.deepEqual(checkpointUnion.store.sessions[0].checkpoints.map((checkpoint) => checkpoint.id), ['cp-a', 'cp-b']);
  const checkpointDelete = mergeSessionStoreDelta(checkpointUnion.store, { sessions: [{
    id: 'cp', updatedAt: 30, lastActivityAt: 10, messages: [], checkpoints: [checkpointB],
    checkpointTombstones: [{ id: 'cp-a', deletedAt: 30 }],
  }] }, { dirtyIds: ['cp'] });
  assert.deepEqual(checkpointDelete.store.sessions[0].checkpoints.map((checkpoint) => checkpoint.id), ['cp-b']);
  assert.deepEqual(checkpointDelete.store.sessions[0].checkpointTombstones, [{ id: 'cp-a', deletedAt: 30 }]);
  const checkpointNoResurrection = mergeSessionStoreDelta(checkpointDelete.store, { sessions: [{
    id: 'cp', updatedAt: 10, lastActivityAt: 10, messages: [], checkpoints: [checkpointA],
  }] }, { dirtyIds: ['cp'] });
  assert.deepEqual(checkpointNoResurrection.store.sessions[0].checkpoints.map((checkpoint) => checkpoint.id), ['cp-b']);
  assert.deepEqual(checkpointNoResurrection.store.sessions[0].checkpointTombstones, [{ id: 'cp-a', deletedAt: 30 }]);

  const accepted = {
    ...appendB,
    queuedEntryTombstones: ['queue_1_a'],
    queuedAttachmentTombstones: ['att-a'],
    messages: [{ id: 'user', role: 'user', content: 'two', ts: 2, queueDeliveryReceipt: {
      textEntryIds: ['queue_2_b'], attachmentIds: ['att-b'],
    } }],
    lastActivityAt: 20,
  };
  const cleared = mergeSessionStoreDelta({ sessions: [appendA] }, { sessions: [accepted] }, { dirtyIds: ['q'] });
  assert.deepEqual(cleared.store.sessions[0].queued, []);
  assert.equal(cleared.store.sessions[0].queuedEntries, undefined);
  assert.equal(cleared.store.sessions[0].queuedAttachments, undefined);
  assert.deepEqual(new Set(cleared.store.sessions[0].queuedEntryTombstones), new Set(['queue_1_a', 'queue_2_b']));

  const expanded = {
    id: 'w', updatedAt: 1, lastActivityAt: 1, msgWindowStart: 0, msgTotal: 4,
    messages: [msg('m0', '0'), msg('m1', '1'), msg('m2', '2'), msg('m3', '3')],
  };
  const newerTail = {
    ...expanded, lastActivityAt: 2, msgWindowStart: 2, msgTotal: 5,
    messages: [msg('m2', '2-new'), msg('m3', '3-new'), msg('m4', '4')],
  };
  const spliced = mergeSessionStoreDelta({ sessions: [expanded] }, { sessions: [newerTail] }, { dirtyIds: ['w'] });
  assert.deepEqual(spliced.store.sessions[0].messages.map((m) => m.id), ['m0', 'm1', 'm2', 'm3', 'm4']);
  assert.equal(spliced.store.sessions[0].messages[2].content, '2-new');

  const staleDisjoint = {
    id: 'disjoint', title: 'same', updatedAt: 1, lastActivityAt: 1,
    msgWindowStart: 0, msgTotal: 1, messages: [msg('old-only', 'stale')],
  };
  const newerDisjoint = {
    id: 'disjoint', title: 'same', updatedAt: 1, lastActivityAt: 2,
    msgWindowStart: 10, msgTotal: 11, messages: [msg('new-only', 'authoritative')],
  };
  const disjointForward = mergeSessionStoreDelta(
    { sessions: [staleDisjoint] },
    { sessions: [newerDisjoint] },
    { dirtyIds: ['disjoint'] },
  ).store.sessions[0];
  const disjointReverse = mergeSessionStoreDelta(
    { sessions: [newerDisjoint] },
    { sessions: [staleDisjoint] },
    { dirtyIds: ['disjoint'] },
  ).store.sessions[0];
  assert.deepEqual(disjointForward, disjointReverse, 'newer disjoint transcript converges in either direction');
  assert.deepEqual(disjointForward.messages.map((message) => message.id), ['new-only']);
  assert.equal(disjointForward.msgWindowStart, 10);
  assert.equal(disjointForward.lastActivityAt, 2);

  const live = {
    id: 's', updatedAt: 1, lastActivityAt: 5,
    messages: [msg('stream', 'longer partial', { streaming: true, thinking: 'thinking', usage: { output_tokens: 8 } })],
  };
  const delayed = {
    ...live,
    messages: [msg('stream', 'short', { streaming: true, thinking: 't', usage: { output_tokens: 3 } })],
  };
  const monotonic = mergeSessionStoreDelta({ sessions: [live] }, { sessions: [delayed] }, { dirtyIds: ['s'] });
  assert.equal(monotonic.store.sessions[0].messages[0].content, 'longer partial');
  assert.equal(monotonic.store.sessions[0].messages[0].thinking, 'thinking');
  assert.equal(monotonic.store.sessions[0].messages[0].usage.output_tokens, 8);
  const healedMarker = { ...live, messages: [msg('stream', 'longer partial', { streaming: false })] };
  const readopted = mergeSessionStoreDelta(
    { sessions: [healedMarker] },
    { sessions: [live] },
    { dirtyIds: ['s'] },
    { liveSessionIds: new Set(['s']) },
  );
  assert.equal(readopted.store.sessions[0].messages[0].streaming, true, 'main-owned live turn must restore its marker');
  const staleReopen = mergeSessionStoreDelta(
    { sessions: [healedMarker] },
    { sessions: [live] },
    { dirtyIds: ['s'] },
  );
  assert.equal(staleReopen.store.sessions[0].messages[0].streaming, false, 'idle equal-clock peer must not reopen a final turn');

  const clear = mergeSessionStoreDelta(
    { sessions: [expanded] },
    { sessions: [{ ...expanded, lastActivityAt: 3, messages: [], msgTotal: 0, msgWindowStart: 0 }] },
    { dirtyIds: ['w'] },
  );
  assert.deepEqual(clear.store.sessions[0].messages, []);

  const clocks = mergeSessionStoreDelta({ sessions: [{
    id: 'clock', title: 'local-new', updatedAt: 30, lastActivityAt: 10,
    notes: 'local-old-note', notesUpdatedAt: 5, messages: [msg('old', 'old')],
    userMessageLog: [{ ts: 1, content: 'first' }],
  }] }, { sessions: [{
    id: 'clock', title: 'incoming-old', updatedAt: 20, lastActivityAt: 40,
    notes: 'incoming-new-note', notesUpdatedAt: 50, messages: [msg('new', 'new')],
    userMessageLog: [{ ts: 2, content: 'second' }, { ts: 1, content: 'first' }],
  }] }, { dirtyIds: ['clock'] });
  assert.equal(clocks.store.sessions[0].title, 'local-new', 'metadata clock must be independent');
  assert.equal(clocks.store.sessions[0].notes, 'incoming-new-note', 'field clock must win independently');
  assert.equal(clocks.store.sessions[0].messages[0].id, 'new', 'activity clock must own transcript');
  assert.deepEqual(clocks.store.sessions[0].userMessageLog.map((x) => x.content), ['first', 'second']);

  const fieldClockLeft = {
    id: 'field-tie', title: 'same', updatedAt: 10, lastActivityAt: 10,
    notes: 'alpha', notesUpdatedAt: 50, messages: [],
  };
  const fieldClockRight = {
    ...fieldClockLeft,
    notes: 'omega',
  };
  const fieldTieForward = mergeSessionStoreDelta(
    { sessions: [fieldClockLeft] },
    { sessions: [fieldClockRight] },
    { dirtyIds: ['field-tie'] },
  ).store.sessions[0];
  const fieldTieReverse = mergeSessionStoreDelta(
    { sessions: [fieldClockRight] },
    { sessions: [fieldClockLeft] },
    { dirtyIds: ['field-tie'] },
  ).store.sessions[0];
  assert.deepEqual(fieldTieForward, fieldTieReverse, 'equal non-zero field clocks must converge bidirectionally');
  assert.equal(fieldTieForward.notes, 'omega');

  const reordered = mergeSessionStoreDelta(canonical, { sessions: [canonical.sessions[1], canonical.sessions[0]] }, { allDirty: true });
  assert.deepEqual(reordered.store.sessions.map((s) => s.id), ['c', 'a']);
  assert.equal(reordered.allDirty, true);

  console.log('main session merge: PASS');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
