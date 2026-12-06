import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'electron', 'codexTurnAdmission.ts');
const source = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-codex-turn-admission-'));

let production;
try {
  const outfile = path.join(tempRoot, 'codexTurnAdmission.mjs');
  await build({
    entryPoints: [sourcePath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  });
  production = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

const {
  CodexAccountMutationBlockedError,
  CodexTurnAdmission,
  CodexTurnBlockedByAccountMutationError,
  codexTurnQueueKey,
} = production;

assert.equal(typeof CodexTurnAdmission, 'function', 'production CodexTurnAdmission export exists');
assert.equal(typeof codexTurnQueueKey, 'function', 'production queue-key helper exists');
assert.match(source, /runTurn<Result>[\s\S]{0,500}const lease = this\.admitTurn\(request\);[\s\S]{0,120}return lease\.run\(work, signal\);/,
  'runTurn performs admission synchronously before returning its execution promise');
assert.doesNotMatch(source, /private readonly activeBy|new Map<[^>]*CodexActiveTurn/,
  'admission bookkeeping stays independent from half-initialized active turns');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function sessionRequest(requestId, sessionId, extra = {}) {
  return {
    requestId,
    scope: { kind: 'session', sessionId, ...extra },
  };
}

function workerRequest(requestId, workerKey, parentSessionId = 'shared-parent') {
  return {
    requestId,
    scope: { kind: 'worker', workerKey, parentSessionId },
  };
}

function isolatedRequest(requestId, isolatedKey, parentSessionId = 'shared-parent') {
  return {
    requestId,
    scope: { kind: 'isolated', isolatedKey, parentSessionId },
  };
}

async function flush() {
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

async function assertDistinctScopesRunConcurrently(scopes, label) {
  const admissions = new CodexTurnAdmission();
  const release = deferred();
  const bothStarted = deferred();
  let active = 0;
  let maxActive = 0;
  let started = 0;
  const runs = scopes.map((request) => admissions.runTurn(request, async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    started++;
    if (started === scopes.length) bothStarted.resolve();
    await release.promise;
    active--;
  }));
  assert.equal(admissions.health().admittedTurns, scopes.length, `${label}: every sibling is admitted synchronously`);
  await bothStarted.promise;
  assert.equal(maxActive, scopes.length, `${label}: distinct keys retain concurrency`);
  release.resolve();
  await Promise.all(runs);
  await flush();
  assert.deepEqual(admissions.health(), {
    admittedTurns: 0,
    pendingMutations: 0,
    queueKeys: 0,
    sessionSnapshots: 0,
  }, `${label}: all leases and queue tails are released`);
}

                                                                                 
assert.equal(codexTurnQueueKey({ kind: 'session', sessionId: 'session-a', submittedSnapshot: { threadId: 'old' } }), 'session:session-a');
assert.equal(codexTurnQueueKey({ kind: 'session', sessionId: 'session-a', submittedSnapshot: { threadId: 'new' } }), 'session:session-a');
assert.equal(codexTurnQueueKey({ kind: 'thread', threadId: 'thread-a' }), 'thread:thread-a');
assert.notEqual(codexTurnQueueKey({ kind: 'worker', workerKey: 'worker-a' }), codexTurnQueueKey({ kind: 'worker', workerKey: 'worker-b' }));
assert.notEqual(codexTurnQueueKey({ kind: 'isolated', isolatedKey: 'consult-a' }), codexTurnQueueKey({ kind: 'isolated', isolatedKey: 'consult-b' }));
assert.throws(() => codexTurnQueueKey({ kind: 'session', sessionId: ' ' }), /sessionId is required/);
assert.throws(() => codexTurnQueueKey(null), /valid scope/);
assert.throws(() => codexTurnQueueKey({ kind: 'unknown', key: 'bad' }), /valid scope/);
{
  const admissions = new CodexTurnAdmission();
  assert.throws(() => admissions.admitTurn({ requestId: ' ', scope: { kind: 'thread', threadId: 'thread-a' } }), /requestId is required/);
  assert.throws(() => admissions.admitTurn({ requestId: 'bad-scope', scope: { kind: 'worker', workerKey: '' } }), /workerKey is required/);
  assert.throws(() => admissions.admitTurn({ requestId: 'bad-intent', scope: { kind: 'session', sessionId: 's', lineageIntent: 'replace' } }), /lineage intent/);
  const duplicate = admissions.admitTurn({ requestId: 'duplicate', scope: { kind: 'thread', threadId: 'thread-a' } });
  assert.throws(() => admissions.admitTurn({ requestId: 'duplicate', scope: { kind: 'thread', threadId: 'thread-b' } }), /already admitted/);
  duplicate.release();
  await flush();
  assert.equal(admissions.health().queueKeys, 0, 'validation failures and duplicate rejection do not leak queues');
}

                                                                                    
{
  const admissions = new CodexTurnAdmission();
  const started = deferred();
  const release = deferred();
  const turn = admissions.runTurn(sessionRequest('sync-turn', 'sync-session'), async () => {
    started.resolve();
    await release.promise;
    return 'done';
  });
  assert.equal(admissions.health().admittedTurns, 1, 'turn admission increments synchronously');
  assert.throws(
    () => admissions.acquireAccountMutation(),
    CodexAccountMutationBlockedError,
    'a synchronously admitted pre-thread turn blocks account mutation',
  );
  await started.promise;
  release.resolve();
  assert.equal(await turn, 'done');
  await flush();
  assert.equal(admissions.health().admittedTurns, 0);
}

                                                                                  
{
  const admissions = new CodexTurnAdmission();
  const cancelled = admissions.admitTurn(sessionRequest('lease-cancelled', 'lease-session'));
  let cancelledWorkRan = false;
  cancelled.release();
  const mutation = admissions.acquireAccountMutation();
  await assert.rejects(
    cancelled.run(async () => { cancelledWorkRan = true; }),
    /admission was released/,
  );
  assert.equal(cancelledWorkRan, false, 'release-before-run is terminal');
  mutation.release();

  const firstStarted = deferred();
  const releaseFirst = deferred();
  let successorStarted = false;
  const firstLease = admissions.admitTurn(sessionRequest('lease-running', 'lease-session'));
  const first = firstLease.run(async () => {
    firstStarted.resolve();
    await releaseFirst.promise;
  });
  const successor = admissions.runTurn(sessionRequest('lease-successor', 'lease-session'), async () => {
    successorStarted = true;
  });
  await firstStarted.promise;
  assert.throws(() => firstLease.release(), /owned by run/,
    'external release cannot resolve a running lease gate');
  await flush();
  assert.equal(successorStarted, false, 'successor stays queued after rejected external release');
  releaseFirst.resolve();
  await Promise.all([first, successor]);
  await assert.rejects(firstLease.run(async () => {}), /already consumed/,
    'a completed lease cannot be consumed twice');
  await flush();
  assert.equal(admissions.health().queueKeys, 0);
}

                                                                               
{
  const admissions = new CodexTurnAdmission();
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const order = [];
  let secondStarted = false;
  const first = admissions.runTurn(
    sessionRequest('fifo-1', 'fifo-session', { submittedSnapshot: { threadId: 'old-thread' } }),
    async () => {
      order.push('first-start');
      firstStarted.resolve();
      await releaseFirst.promise;
      order.push('first-end');
    },
  );
  const second = admissions.runTurn(
    sessionRequest('fifo-2', 'fifo-session', { submittedSnapshot: { threadId: 'new-thread' } }),
    async () => {
      secondStarted = true;
      order.push('second-start');
    },
  );
  assert.equal(admissions.health().admittedTurns, 2, 'running plus queued turns are both admitted');
  await firstStarted.promise;
  await flush();
  assert.equal(secondStarted, false, 'second same-session turn remains queued');
  assert.throws(() => admissions.acquireAccountMutation(), CodexAccountMutationBlockedError,
    'queued same-session turn remains visible to mutation gating');
  releaseFirst.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first-start', 'first-end', 'second-start']);
  await flush();
  assert.equal(admissions.health().queueKeys, 0, 'settled FIFO tail is removed');
}

                                                                                          
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const first = admissions.runTurn(sessionRequest('capture-first', 'capture-session'), async () => {
    firstStarted.resolve();
    await releaseFirst.promise;
  });
  const mutableRequest = sessionRequest('capture-second', 'capture-session', {
    submittedSnapshot: { threadId: 'captured-thread', nested: { value: 'captured' } },
  });
  const lease = admissions.admitTurn(mutableRequest);
  const second = lease.run(async (context) => {
    assert.equal(context.kind, 'session');
    assert.equal(context.requestId, 'capture-second');
    assert.equal(context.sessionId, 'capture-session');
    assert.equal(context.lineageIntent, 'inherit');
    assert.deepEqual(context.sessionSnapshot.value, {
      threadId: 'captured-thread',
      nested: { value: 'captured' },
    });
  });
  mutableRequest.requestId = 'mutated-request';
  mutableRequest.scope.sessionId = 'mutated-session';
  mutableRequest.scope.lineageIntent = 'reset';
  mutableRequest.scope.submittedSnapshot.threadId = 'mutated-thread';
  mutableRequest.scope.submittedSnapshot.nested.value = 'mutated';
  await firstStarted.promise;
  releaseFirst.resolve();
  await Promise.all([first, second]);
}

await assertDistinctScopesRunConcurrently(
  [sessionRequest('session-par-1', 'session-par-a'), sessionRequest('session-par-2', 'session-par-b')],
  'different sessions',
);
await assertDistinctScopesRunConcurrently(
  [workerRequest('worker-par-1', 'worker-a'), workerRequest('worker-par-2', 'worker-b')],
  'worker siblings sharing one parent session',
);
await assertDistinctScopesRunConcurrently(
  [isolatedRequest('isolated-par-1', 'consult-a'), isolatedRequest('isolated-par-2', 'consult-b')],
  'isolated consultations sharing one parent session',
);

                                                                               
{
  const admissions = new CodexTurnAdmission();
  let accountTail = Promise.resolve();
  const enqueueAccount = (work) => {
    const run = accountTail.then(work, work);
    accountTail = run.then(() => undefined, () => undefined);
    return run;
  };
  const firstStarted = deferred();
  const secondStarted = deferred();
  const releaseFirst = deferred();
  const releaseSecond = deferred();
  const first = admissions.runAccountMutation(() => enqueueAccount(async () => {
    firstStarted.resolve();
    await releaseFirst.promise;
  }), 'first mutation');
  const second = admissions.runAccountMutation(() => enqueueAccount(async () => {
    secondStarted.resolve();
    await releaseSecond.promise;
  }), 'second mutation');
  assert.equal(admissions.health().pendingMutations, 2, 'both active and queued mutations hold leases immediately');
  assert.throws(
    () => admissions.runTurn(sessionRequest('blocked-by-mutations', 'mutation-session'), async () => {}),
    CodexTurnBlockedByAccountMutationError,
    'mutation-first ordering blocks turn admission synchronously',
  );
  await firstStarted.promise;
  releaseFirst.resolve();
  await first;
  assert.equal(admissions.health().pendingMutations, 1, 'finishing the first mutation preserves the queued mutation gate');
  assert.throws(
    () => admissions.runTurn(sessionRequest('still-blocked', 'mutation-session'), async () => {}),
    CodexTurnBlockedByAccountMutationError,
  );
  await secondStarted.promise;
  releaseSecond.resolve();
  await second;
  assert.equal(admissions.health().pendingMutations, 0, 'the final mutation lease opens turn admission');
  await admissions.runTurn(sessionRequest('after-mutations', 'mutation-session'), async () => {});

  const failure = new Error('synchronous mutation registration failure');
  const failedMutation = admissions.runAccountMutation(() => { throw failure; });
  assert.equal(admissions.health().pendingMutations, 0, 'synchronous mutation failure releases its lease before returning');
  await assert.rejects(failedMutation, (error) => error === failure);

  const holdStarted = deferred();
  const releaseHold = deferred();
  const rejectedError = new Error('queued mutation rejected');
  const hold = admissions.runAccountMutation(() => enqueueAccount(async () => {
    holdStarted.resolve();
    await releaseHold.promise;
  }));
  const rejected = admissions.runAccountMutation(() => enqueueAccount(async () => {
    throw rejectedError;
  }));
  assert.equal(admissions.health().pendingMutations, 2, 'a queued rejecting mutation keeps admission closed');
  await holdStarted.promise;
  releaseHold.resolve();
  await hold;
  assert.equal(admissions.health().pendingMutations, 1, 'rejected queued work retains its lease until it runs');
  await assert.rejects(rejected, (error) => error === rejectedError);
  assert.equal(admissions.health().pendingMutations, 0, 'async rejection releases the final mutation lease');
}

                                                                             
{
  const admissions = new CodexTurnAdmission();
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const first = admissions.runTurn(sessionRequest('abort-first', 'abort-session'), async () => {
    firstStarted.resolve();
    await releaseFirst.promise;
  });
  const controller = new AbortController();
  let queuedCallbackRan = false;
  let successorCallbackRan = false;
  const queued = admissions.runTurn(sessionRequest('abort-queued', 'abort-session'), async () => {
    queuedCallbackRan = true;
  }, controller.signal);
  const successor = admissions.runTurn(sessionRequest('abort-successor', 'abort-session'), async () => {
    successorCallbackRan = true;
  });
  await firstStarted.promise;
  assert.equal(admissions.health().admittedTurns, 3);
  controller.abort(new Error('queued cancellation'));
  await assert.rejects(queued, /queued cancellation/);
  assert.equal(queuedCallbackRan, false, 'aborted queued turn never enters provider work');
  assert.equal(admissions.health().admittedTurns, 2, 'queued abort releases its own admission only');
  await flush();
  assert.equal(successorCallbackRan, false, 'a third FIFO node still waits for the running predecessor');
  assert.throws(() => admissions.acquireAccountMutation(), CodexAccountMutationBlockedError,
    'the predecessor and successor continue to block mutation');
  releaseFirst.resolve();
  await Promise.all([first, successor]);
  assert.equal(successorCallbackRan, true, 'the successor survives a middle-node abort');
  await flush();
  assert.equal(admissions.health().queueKeys, 0, 'middle-node abort eventually removes the FIFO tail');
  await admissions.runTurn(sessionRequest('abort-key-reuse', 'abort-session'), async () => 'reused');
  assert.equal(admissions.health().admittedTurns, 0, 'aborted FIFO key remains reusable without deadlock');
}

                                                                                 
{
  const admissions = new CodexTurnAdmission();
  const controller = new AbortController();
  const preThreadStarted = deferred();
  const preThread = admissions.runTurn(sessionRequest('pre-thread-abort', 'pre-thread-session'), async () => {
    preThreadStarted.resolve();
    await new Promise((resolve, reject) => {
      const onAbort = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', onAbort, { once: true });
      if (controller.signal.aborted) onAbort();
    });
  }, controller.signal);
  await preThreadStarted.promise;
  assert.equal(admissions.health().admittedTurns, 1);
  controller.abort(new Error('pre-thread cancellation'));
  await assert.rejects(preThread, /pre-thread cancellation/);
  assert.equal(admissions.health().admittedTurns, 0, 'pre-thread cancellation releases admission');

  const providerFailure = new Error('provider startup failed');
  const failed = admissions.runTurn(sessionRequest('provider-failure', 'pre-thread-session'), async () => {
    throw providerFailure;
  });
  assert.equal(admissions.health().admittedTurns, 1, 'failure path is admitted before provider startup');
  await assert.rejects(failed, (error) => error === providerFailure);
  assert.equal(admissions.health().admittedTurns, 0, 'provider failure releases admission');
  const mutation = admissions.acquireAccountMutation();
  mutation.release();
}

                                                                               
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  const firstStarted = deferred();
  const releaseFirst = deferred();
  let threadStarts = 0;
  let secondSource = '';
  const execute = async (context, wait) => {
    assert.equal(context.kind, 'session');
    let threadId = context.sessionSnapshot.value?.threadId;
    if (!threadId) {
      threadStarts++;
      threadId = `thread-${threadStarts}`;
      context.publishSessionSnapshot({
        threadId,
        providerState: { toolCatalogFingerprint: 'catalog-one' },
      });
    }
    if (wait) {
      firstStarted.resolve();
      await releaseFirst.promise;
    } else {
      secondSource = context.sessionSnapshot.source;
      assert.equal(context.sessionSnapshot.value?.providerState?.toolCatalogFingerprint, 'catalog-one');
    }
    return threadId;
  };
  const first = admissions.runTurn(
    sessionRequest('lineage-first', 'lineage-session', { submittedSnapshot: {} }),
    (context) => execute(context, true),
  );
  const second = admissions.runTurn(
    sessionRequest('lineage-second', 'lineage-session', { submittedSnapshot: {} }),
    (context) => execute(context, false),
  );
  await firstStarted.promise;
  releaseFirst.resolve();
  const [firstThread, secondThread] = await Promise.all([first, second]);
  assert.equal(threadStarts, 1, 'concurrent first turns create one provider lineage');
  assert.equal(firstThread, 'thread-1');
  assert.equal(secondThread, 'thread-1');
  assert.equal(secondSource, 'latest', 'queued first turn hydrates from its predecessor snapshot');
}

                                                                            
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  admissions.seedSessionSnapshot('reset-session', { threadId: 'old-thread' });
  const reset = admissions.runTurn(
    sessionRequest('reset-turn', 'reset-session', {
      lineageIntent: 'reset',
      submittedSnapshot: { threadId: '' },
    }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.source, 'reset');
      assert.equal(context.sessionSnapshot.value.threadId, '', 'reset does not inherit old lineage');
      context.publishSessionSnapshot({ threadId: 'fresh-thread' });
    },
  );
  const afterReset = admissions.runTurn(
    sessionRequest('after-reset', 'reset-session', { submittedSnapshot: { threadId: 'old-thread' } }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.value.threadId, 'fresh-thread', 'queued stale payload inherits reset successor');
    },
  );
  await Promise.all([reset, afterReset]);

  admissions.seedSessionSnapshot('rewind-session', { threadId: 'before-rewind' });
  const rewindMarker = { turnId: 'turn-to-replay' };
  const rewind = admissions.runTurn(
    sessionRequest('rewind-turn', 'rewind-session', {
      lineageIntent: 'rewind',
      submittedSnapshot: { threadId: 'before-rewind', rewind: rewindMarker },
      failureBarrierSnapshot: { threadId: undefined },
    }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.source, 'rewind');
      assert.deepEqual(context.sessionSnapshot.value.rewind, rewindMarker, 'rewind marker wins over cached provider state');
      context.publishSessionSnapshot({ threadId: 'after-rewind' });
    },
  );
  const afterRewind = admissions.runTurn(
    sessionRequest('after-rewind', 'rewind-session', { submittedSnapshot: { threadId: 'before-rewind' } }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.value.threadId, 'after-rewind');
    },
  );
  await Promise.all([rewind, afterRewind]);

  admissions.seedSessionSnapshot('failed-reset-session', { threadId: 'must-not-return' });
  const resetFailure = new Error('reset failed before thread start');
  const failedReset = admissions.runTurn(
    sessionRequest('failed-reset', 'failed-reset-session', { lineageIntent: 'reset' }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.present, true);
      assert.equal(context.sessionSnapshot.value, undefined, 'missing reset snapshot is an explicit tombstone');
      throw resetFailure;
    },
  );
  const afterFailedReset = admissions.runTurn(
    sessionRequest('after-failed-reset', 'failed-reset-session', {
      submittedSnapshot: { threadId: 'must-not-return' },
    }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.present, true);
      assert.equal(context.sessionSnapshot.value, undefined, 'failed reset barrier prevents stale lineage resurrection');
    },
  );
  await assert.rejects(failedReset, (error) => error === resetFailure);
  await afterFailedReset;
}

                                                                                
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  admissions.seedSessionSnapshot('cancelled-reset-session', { threadId: 'old-thread' });
  const firstStarted = deferred();
  const publishAndReleaseFirst = deferred();
  const first = admissions.runTurn(
    sessionRequest('cancelled-reset-first', 'cancelled-reset-session'),
    async (context) => {
      firstStarted.resolve();
      await publishAndReleaseFirst.promise;
      context.publishSessionSnapshot({ threadId: 'late-pre-reset-thread' });
    },
  );
  const controller = new AbortController();
  let resetWorkRan = false;
  const reset = admissions.runTurn(
    sessionRequest('cancelled-reset', 'cancelled-reset-session', { lineageIntent: 'reset' }),
    async () => { resetWorkRan = true; },
    controller.signal,
  );
  const after = admissions.runTurn(
    sessionRequest('after-cancelled-reset', 'cancelled-reset-session', {
      submittedSnapshot: { threadId: 'old-thread' },
    }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.present, true);
      assert.equal(context.sessionSnapshot.value, undefined,
        'the cancelled reset tombstone wins over a predecessor publication');
    },
  );
  await firstStarted.promise;
  controller.abort(new Error('cancel reset before start'));
  await assert.rejects(reset, /cancel reset before start/);
  assert.equal(resetWorkRan, false);
  publishAndReleaseFirst.resolve();
  await Promise.all([first, after]);
  assert.equal(admissions.sessionSnapshot('cancelled-reset-session').value, undefined);
}

                                                                                
                                                                           
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  admissions.seedSessionSnapshot('cancelled-rewind-session', { threadId: 'old-rewind-thread' });
  const firstStarted = deferred();
  const publishAndReleaseFirst = deferred();
  const first = admissions.runTurn(
    sessionRequest('cancelled-rewind-first', 'cancelled-rewind-session'),
    async (context) => {
      firstStarted.resolve();
      await publishAndReleaseFirst.promise;
      context.publishSessionSnapshot({ threadId: 'late-before-rewind' });
    },
  );
  const controller = new AbortController();
  let rewindWorkRan = false;
  const rewind = admissions.runTurn(
    sessionRequest('cancelled-rewind', 'cancelled-rewind-session', {
      lineageIntent: 'rewind',
      submittedSnapshot: { threadId: 'old-rewind-thread' },
      failureBarrierSnapshot: { threadId: undefined },
    }),
    async () => { rewindWorkRan = true; },
    controller.signal,
  );
  const after = admissions.runTurn(
    sessionRequest('after-cancelled-rewind', 'cancelled-rewind-session', {
      submittedSnapshot: { threadId: 'old-rewind-thread' },
    }),
    async (context) => {
      assert.equal(context.kind, 'session');
      assert.equal(context.sessionSnapshot.present, true);
      assert.equal(context.sessionSnapshot.value.threadId, undefined,
        'cancelled rewind cannot restore the unrewound provider thread');
    },
  );
  await firstStarted.promise;
  controller.abort(new Error('cancel rewind before start'));
  await assert.rejects(rewind, /cancel rewind before start/);
  assert.equal(rewindWorkRan, false);
  publishAndReleaseFirst.resolve();
  await Promise.all([first, after]);
  assert.equal(admissions.sessionSnapshot('cancelled-rewind-session').value.threadId, undefined);

  admissions.seedSessionSnapshot('failed-rewind-session', { threadId: 'failed-old-thread' });
  const rewindFailure = new Error('rewind failed before successor');
  const failed = admissions.runTurn(
    sessionRequest('failed-rewind', 'failed-rewind-session', {
      lineageIntent: 'rewind',
      submittedSnapshot: { threadId: 'failed-old-thread' },
      failureBarrierSnapshot: { threadId: undefined },
    }),
    async (context) => {
      assert.equal(context.sessionSnapshot.source, 'rewind');
      assert.equal(context.sessionSnapshot.value.threadId, 'failed-old-thread',
        'rewind work receives the old thread needed for native rollback');
      throw rewindFailure;
    },
  );
  await assert.rejects(failed, (error) => error === rewindFailure);
  await admissions.runTurn(
    sessionRequest('after-failed-rewind', 'failed-rewind-session', {
      submittedSnapshot: { threadId: 'failed-old-thread' },
    }),
    async (context) => {
      assert.equal(context.sessionSnapshot.value.threadId, undefined,
        'failed rewind retains its cleared-thread failure barrier');
    },
  );
}

                                                                              
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  admissions.seedSessionSnapshot('timeline-session', { threadId: 'base-thread' });
  const firstStarted = deferred();
  const releaseFirst = deferred();
  const first = admissions.runTurn(sessionRequest('timeline-first', 'timeline-session'), async (context) => {
    assert.equal(context.sessionSnapshot.value.threadId, 'base-thread');
    firstStarted.resolve();
    await releaseFirst.promise;
    context.publishSessionSnapshot({ threadId: 'first-thread' });
  });
  const second = admissions.runTurn(sessionRequest('timeline-second', 'timeline-session'), async (context) => {
    assert.equal(context.sessionSnapshot.value.threadId, 'first-thread',
      'an earlier inherit turn sees its predecessor, not a future barrier');
    context.publishSessionSnapshot({ threadId: 'second-thread' });
  });
  const reset = admissions.runTurn(
    sessionRequest('timeline-reset', 'timeline-session', {
      lineageIntent: 'reset',
      submittedSnapshot: { threadId: 'reset-input' },
    }),
    async (context) => {
      assert.equal(context.sessionSnapshot.source, 'reset');
      assert.equal(context.sessionSnapshot.value.threadId, 'reset-input');
      context.publishSessionSnapshot({ threadId: 'reset-successor' });
    },
  );
  await firstStarted.promise;
  releaseFirst.resolve();
  await Promise.all([first, second, reset]);
  assert.equal(admissions.sessionSnapshot('timeline-session').value.threadId, 'reset-successor');
}

                                                                              
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  let oldContext;
  await admissions.runTurn(sessionRequest('seed-fence-old', 'seed-fence-session'), async (context) => {
    oldContext = context;
  });
  admissions.seedSessionSnapshot('seed-fence-session', { threadId: 'trusted-seed' });
  oldContext.publishSessionSnapshot({ threadId: 'stale-publication' });
  assert.equal(admissions.sessionSnapshot('seed-fence-session').value.threadId, 'trusted-seed',
    'an older captured publisher cannot replace a later trusted seed');

  let predecessorContext;
  await admissions.runTurn(sessionRequest('sequence-old', 'sequence-fence-session'), async (context) => {
    predecessorContext = context;
  });
  await admissions.runTurn(
    sessionRequest('sequence-reset', 'sequence-fence-session', {
      lineageIntent: 'reset',
      submittedSnapshot: { threadId: '' },
    }),
    async (context) => context.publishSessionSnapshot({ threadId: 'newer-thread' }),
  );
  predecessorContext.publishSessionSnapshot({ threadId: 'too-late' });
  assert.equal(admissions.sessionSnapshot('sequence-fence-session').value.threadId, 'newer-thread',
    'sequence fencing rejects publication from an already-settled predecessor');
}

                                                                                         
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  const oldStarted = deferred();
  const releaseOld = deferred();
  let oldContext;
  const oldTurn = admissions.runTurn(sessionRequest('deleted-old-turn', 'reused-session'), async (context) => {
    oldContext = context;
    oldStarted.resolve();
    await releaseOld.promise;
  });
  await oldStarted.promise;
  admissions.forgetSession('reused-session');
  assert.equal(admissions.health().sessionSnapshots, 0, 'forget removes current session lineage');
  admissions.seedSessionSnapshot('reused-session', { threadId: 'new-incarnation' });
  oldContext.publishSessionSnapshot({ threadId: 'old-incarnation' });
  assert.equal(admissions.sessionSnapshot('reused-session').value.threadId, 'new-incarnation');
  releaseOld.resolve();
  await oldTurn;
  oldContext.publishSessionSnapshot({ threadId: 'old-after-settle' });
  await admissions.runTurn(sessionRequest('reused-new-turn', 'reused-session'), async (context) => {
    assert.equal(context.sessionSnapshot.value.threadId, 'new-incarnation');
  });
  assert.equal(admissions.sessionSnapshot('reused-session').value.threadId, 'new-incarnation',
    'old completion cannot repopulate or overwrite a reused session id');
}

                                                                                   
{
  const admissions = new CodexTurnAdmission({ copySnapshot: (snapshot) => structuredClone(snapshot) });
  const seed = { threadId: 'copy-seed', nested: { value: 'seed' } };
  admissions.seedSessionSnapshot('copy-session', seed);
  seed.nested.value = 'mutated-seed';
  const returned = admissions.sessionSnapshot('copy-session');
  assert.equal(returned.value.nested.value, 'seed');
  returned.value.nested.value = 'mutated-return';
  assert.equal(admissions.sessionSnapshot('copy-session').value.nested.value, 'seed');

  const published = { threadId: 'copy-published', nested: { value: 'published' } };
  await admissions.runTurn(sessionRequest('copy-publisher', 'copy-session'), async (context) => {
    context.publishSessionSnapshot(published);
  });
  published.nested.value = 'mutated-publication';
  assert.equal(admissions.sessionSnapshot('copy-session').value.nested.value, 'published');
}

console.log('check-codex-turn-admission: OK');
