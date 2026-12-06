#!/usr/bin/env node
                                                             
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const preloadPath = path.join(root, 'electron', 'preload.ts');
const typesPath = path.join(root, 'src', 'types.ts');

function count(source, needle) {
  return source.split(needle).length - 1;
}

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return source.slice(from, to);
}

function verify(main, preload, types) {
  assert.equal(count(main, "ipcMain.handle('compaction:request-yield'"), 1, 'exactly one yield IPC');
  assert.match(main, /input: \{ sessionId\?: string; requestId\?: string \}/, 'IPC takes exact string request id');
  assert.match(main, /recordCompactionYield\(sessionId, requestId\)/, 'IPC records both ids');
  assert.match(main, /function compactionYieldKey\(sessionId: string, requestId: string\)/, 'pair key helper');
  assert.match(main, /JSON\.stringify\(\[sessionId, requestId\]\)/, 'collision-safe pair key');
  assert.equal(count(main, 'function recordCompactionYield('), 1, 'no duplicate record helper');
  assert.equal(count(main, 'function consumeCompactionYield('), 1, 'no duplicate consume helper');
  assert.equal(count(main, 'function hasPendingCompactionYield('), 1, 'no duplicate pending helper');
  assert.match(main, /MAX_COMPACTION_YIELDS = \d+/, 'global receipt cap');
  assert.match(main, /COMPACTION_YIELD_TTL_MS = /, 'receipt TTL');
  assert.match(main, /while \(compactionYields\.size > MAX_COMPACTION_YIELDS\)/, 'cap enforcement');
  assert.match(main, /pruneCompactionYields\(\)/, 'TTL enforcement');

  assert.match(preload, /requestYield: \(sessionId: string, requestId: string\) =>\s*\n?\s*ipcRenderer\.invoke\('compaction:request-yield', \{ sessionId, requestId \}\)/, 'preload exact pair');
  assert.match(types, /requestYield: \(\s*sessionId: string,\s*requestId: string,\s*\) => Promise<\{ ok: boolean; error\?: string \}>/s, 'renderer type exact pair');

  const awaitBlock = section(main, "if (name === 'await_subagents')", "if (name === 'message_subagent')");
  assert.match(awaitBlock, /const waitRequestId = sessionLiveRequest\.get\(waitSessionId\) \|\| ''/, 'await binds live request');
  assert.match(awaitBlock, /hasPendingCompactionYield\(waitSessionId, waitRequestId\)/, 'await checks exact pair');
  assert.match(awaitBlock, /consumeCompactionYield\(waitSessionId, waitRequestId\)/, 'await consumes exact pair');
  assert.match(awaitBlock, /returnedEarly = 'compaction-requested'/, 'await returns compaction reason');
  assert.doesNotMatch(awaitBlock, /Promise\.all\(targets\.map/, 'one shared wake releases simultaneous waits');
  assert.match(awaitBlock, /if \(!returnedEarly\) \{[\s\S]*?\.notified = true;[\s\S]*?dropQueuedAgentNotesForJobs/, 'manual wake does not notify/drop');

  const messageBlock = section(main, "if (name === 'message_subagent')", "if (name === 'ask_user'");
  assert.match(messageBlock, /const waitRequestId = sessionLiveRequest\.get\(waitSessionId\) \|\| ''/, 'idle message binds live request');
  assert.match(messageBlock, /hasPendingCompactionYield\(waitSessionId, waitRequestId\)/, 'idle message checks exact pair');
  assert.match(messageBlock, /consumeCompactionYield\(waitSessionId, waitRequestId\)/, 'idle message consumes exact pair');
  assert.match(messageBlock, /returned_early: earlyReason/, 'idle message returns early');
  const earlyReturn = section(messageBlock, "if (winner.kind === 'operator-input')", 'return winner.value;');
  assert.doesNotMatch(earlyReturn, /requestSubagentStop|\.notified\s*=|dropQueuedAgentNotesForJobs|deliverSubagentResult|emitSubagentDoneInline/, 'manual wake has no worker/completion side effects');
}

function mutationMustFail(name, mutate, sources) {
  const changed = mutate({ ...sources });
  assert.throws(() => verify(changed.main, changed.preload, changed.types), undefined, name);
}

const sources = {
  main: fs.readFileSync(mainPath, 'utf8'),
  preload: fs.readFileSync(preloadPath, 'utf8'),
  types: fs.readFileSync(typesPath, 'utf8'),
};
verify(sources.main, sources.preload, sources.types);

mutationMustFail('IPC channel mutation', (s) => ({
  ...s,
  main: s.main.replace("'compaction:request-yield'", "'compaction:request-any'"),
}), sources);
mutationMustFail('request correlation mutation', (s) => ({
  ...s,
  main: s.main.replace('consumeCompactionYield(waitSessionId, waitRequestId)', 'consumeCompactionYield(waitSessionId)'),
}), sources);
mutationMustFail('simultaneous wait regression', (s) => {
  const block = section(s.main, "if (name === 'await_subagents')", "if (name === 'message_subagent')");
  return {
    ...s,
    main: s.main.replace(
      block,
      block.replace('await new Promise<void>((resolve) => {', 'await Promise.all(targets.map(() => new Promise<void>((resolve) => {'),
    ),
  };
}, sources);

console.log('check-compaction-worker-yield: PASS (source-bound + 3 mutation teeth)');
