#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-elxr-inbox-boundary-'));
const boundaryPath = path.join(root, 'electron', 'elxrInboxBoundary.ts');
const mainPath = path.join(root, 'electron', 'main.ts');
const failures = [];
let checks = 0;
let mutantsKilled = 0;

const EXPECTED_TOOLS = Object.freeze([
  'elxr_inbox',
  'mcp__gmail__accounts_current',
  'mcp__gmail__accounts_list',
  'mcp__gmail__get_attachment',
  'mcp__gmail__get_message',
  'mcp__gmail__get_thread',
  'mcp__gmail__list_messages',
  'mcp__gmail__preview_message',
  'mcp__gmail__search_threads',
]);

async function check(name, run) {
  checks += 1;
  try { await run(); }
  catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

function allowlistOracle(value) {
  const actual = [...value].map(String).sort();
  assert.deepEqual(actual, EXPECTED_TOOLS, 'inbox allowlist must be the exact read-only Gmail and elxr_inbox set');
  for (const banned of ['mcp__gmail__send_message', 'mcp__gmail__reply_to_thread', 'mcp__gmail__create_draft', 'bash', 'browser_eval']) {
    assert.equal(actual.includes(banned), false, `unattended inbox must never offer or dispatch ${banned}`);
  }
}

function stateOracle(reduce, due) {
  const initial = { lastAttemptAt: null, lastSuccessAt: null, lastFailureAt: null, lastFailure: null };
  const attempted = reduce(initial, { type: 'attempt', at: 1_000 });
  assert.equal(attempted.lastAttemptAt, 1_000, 'attempt must be recorded when work starts');
  assert.equal(attempted.lastSuccessAt, null, 'attempt must not impersonate success');
  const failed = reduce(attempted, { type: 'failure', at: 2_000, error: 'gmail unavailable' });
  assert.equal(failed.lastSuccessAt, null, 'failure must not advance the success freshness clock');
  assert.equal(failed.lastFailureAt, 2_000, 'failure timestamp must be recorded');
  assert.match(String(failed.lastFailure || ''), /gmail unavailable/, 'failure reason must remain operator-visible');
  assert.equal(due(failed, 2_001, 3_600_000), true, 'failed work must remain eligible regardless of a recent attempt');
  const succeeded = reduce(failed, { type: 'success', at: 3_000 });
  assert.equal(succeeded.lastSuccessAt, 3_000, 'success clock advances only after completed Gmail read');
  assert.equal(succeeded.lastFailure, null, 'later success clears the active failure reason');
  assert.equal(due(succeeded, 3_001, 3_600_000), false, 'fresh success must enforce the bounded interval');
  assert.equal(due(succeeded, 3_603_001, 3_600_000), true, 'expired success must become due');
}

const referenceReduce = (state, event) => {
  if (event.type === 'attempt') return { ...state, lastAttemptAt: event.at };
  if (event.type === 'failure') return { ...state, lastFailureAt: event.at, lastFailure: event.error };
  if (event.type === 'success') return { ...state, lastSuccessAt: event.at, lastFailure: null };
  return state;
};
const referenceDue = (state, now, interval) => state.lastSuccessAt == null || now - state.lastSuccessAt > interval;

try {
  allowlistOracle(EXPECTED_TOOLS);
  stateOracle(referenceReduce, referenceDue);
  for (const mutant of [
    [...EXPECTED_TOOLS, 'mcp__gmail__send_message'],
    EXPECTED_TOOLS.filter((name) => name !== 'elxr_inbox'),
  ]) {
    assert.throws(() => allowlistOracle(mutant));
    mutantsKilled += 1;
  }
  for (const mutant of [
    (state, event) => event.type === 'attempt' ? { ...state, lastAttemptAt: event.at, lastSuccessAt: event.at } : referenceReduce(state, event),
    (state, event) => event.type === 'failure' ? { ...state, lastFailureAt: null, lastFailure: null } : referenceReduce(state, event),
  ]) {
    assert.throws(() => stateOracle(mutant, referenceDue));
    mutantsKilled += 1;
  }
  assert.throws(() => stateOracle(referenceReduce, (state, now, interval) => state.lastAttemptAt == null || now - state.lastAttemptAt > interval));
  mutantsKilled += 1;

  let boundary = null;
  await check('production boundary helper exists and executes', async () => {
    assert.equal(fs.existsSync(boundaryPath), true, 'electron/elxrInboxBoundary.ts is missing');
    const outfile = path.join(scratch, 'elxrInboxBoundary.mjs');
    await build({ entryPoints: [boundaryPath], outfile, bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'silent' });
    boundary = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
    allowlistOracle(boundary.ELXR_INBOX_ALLOWED_TOOLS);
    assert.equal(typeof boundary.reduceElxrInboxSyncState, 'function', 'reduceElxrInboxSyncState export is missing');
    assert.equal(typeof boundary.elxrInboxSyncDue, 'function', 'elxrInboxSyncDue export is missing');
    assert.equal(typeof boundary.runElxrInboxSyncLifecycle, 'function', 'runElxrInboxSyncLifecycle export is missing');
    stateOracle(boundary.reduceElxrInboxSyncState, boundary.elxrInboxSyncDue);
    let busy = true;
    let controller = {};
    let workRuns = 0;
    let persistCalls = 0;
    const first = await boundary.runElxrInboxSyncLifecycle({
      initialState: { lastAttemptAt: null, lastSuccessAt: null, lastFailureAt: null, lastFailure: null },
      now: () => 1_000 + persistCalls,
      persist: () => { persistCalls += 1; throw new Error('disk full'); },
      work: async () => { workRuns += 1; },
      release: () => { busy = false; controller = null; },
    });
    assert.equal(workRuns, 0, 'work must not start when durable attempt persistence fails');
    assert.equal(busy, false, 'failed attempt persistence must release the busy latch');
    assert.equal(controller, null, 'failed attempt persistence must release the abort controller');
    assert.match(String(first.lastFailure || ''), /disk full/, 'attempt persistence failure must remain in runtime state');

    busy = true;
    controller = {};
    const persisted = [];
    const second = await boundary.runElxrInboxSyncLifecycle({
      initialState: first,
      now: (() => { let value = 2_000; return () => value++; })(),
      persist: (state) => { persisted.push({ ...state }); },
      work: async () => { workRuns += 1; },
      release: () => { busy = false; controller = null; },
    });
    assert.equal(workRuns, 1, 'a later retry must run after the failed persistence attempt');
    assert.equal(second.lastSuccessAt, 2_001, 'later successful retry must advance success state');
    assert.equal(busy, false);
    assert.equal(controller, null);
    assert.equal(persisted.length, 2, 'successful lifecycle must persist attempt then success exactly once each');
  });

  await check('offer and dispatch use the same exact boundary', () => {
    const main = fs.readFileSync(mainPath, 'utf8');
    const boundaryImport = main.match(/import \{([^}]*)\} from '\.\/elxrInboxBoundary\.js'/s)?.[1] || '';
    for (const name of ['ELXR_INBOX_ALLOWED_TOOLS', 'elxrInboxSyncDue', 'runElxrInboxSyncLifecycle']) {
      assert.match(boundaryImport, new RegExp(`\\b${name}\\b`), `main must import ${name} from the shared inbox boundary`);
    }
    const start = main.indexOf('async function elxrDaemonInboxSync(');
    const end = main.indexOf('\n// FIREHOSE discovery:', start);
    assert.ok(start >= 0 && end > start, 'elxrDaemonInboxSync body is missing');
    const body = main.slice(start, end);
    assert.match(body, /allowedTools:\s*\[\.\.\.ELXR_INBOX_ALLOWED_TOOLS\]/,
      'provider offer must be filtered to the exact inbox allowlist');
    assert.match(body, /runTool\([\s\S]*?ELXR_INBOX_ALLOWED_TOOLS[\s\S]*?executionIdentity|runTool\([\s\S]*?ELXR_INBOX_ALLOWED_TOOLS/,
      'dispatch must enforce the same exact inbox allowlist');
    assert.match(main, /elxrInboxSyncDue\(/, 'heartbeat freshness must use last successful sync, not last attempt');
    assert.match(body, /runElxrInboxSyncLifecycle\(/, 'main must delegate attempt persistence and cleanup to the executable lifecycle boundary');
    assert.match(body, /release:\s*\(\)\s*=>\s*\{[\s\S]*?inboxSyncBusy\s*=\s*false[\s\S]*?inboxAbort[\s\S]*?=\s*null/s,
      'main lifecycle release must clear both the busy latch and owned abort controller');
  });
} catch (error) {
  failures.push(`guard setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-elxr-inbox-boundary: RED ${failures.length}/${checks} production checks failed; ${mutantsKilled}/5 mutants killed`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`check-elxr-inbox-boundary: PASS ${checks}/${checks}; ${mutantsKilled}/5 mutants killed`);
