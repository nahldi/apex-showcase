import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const scan = fs.readFileSync(path.join(root, 'electron/workspaceScan.ts'), 'utf8');

function slice(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `missing start anchor: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return source.slice(from, to);
}

const walk = slice(main, "ipcMain.handle('workspace:walkFiles'", '// Content search (grep-like)');
const search = slice(main, "'workspace:searchInFiles'", "ipcMain.handle('workspace:readFile'");
for (const [name, body] of [['walkFiles', walk], ['searchInFiles', search]]) {
  assert.doesNotMatch(body, /\b(?:readdirSync|readFileSync|statSync)\b/, `${name} handler must not perform synchronous filesystem scanning`);
  assert.match(body, /AbortController/);
  assert.match(body, /sender\.once\('destroyed', cancel\)/);
  assert.match(body, /mainOpTimer\('workspace:/, `${name} must feed main-operation attribution`);
}
assert.match(walk, /walkWorkspaceFiles/);
assert.match(search, /searchWorkspaceFiles/);
assert.match(scan, /fs\.promises\.readdir/);
assert.match(scan, /fs\.promises\.stat/);
assert.match(scan, /fs\.promises\.readFile/);
assert.match(scan, /setImmediate/);
assert.match(scan, /signal\?: AbortSignal/);
assert.match(scan, /20_000/);
assert.match(scan, /6_000/);
assert.match(scan, /1_000_000/);

const sessionSearch = slice(main, "if (name === 'session_search')", "return `error: unknown tool");
assert.match(sessionSearch, /await readWholeStoreCompatAsync\(\)/, 'session_search must hydrate through the async store client helper');
assert.doesNotMatch(sessionSearch, /readWholeStoreCompat\(\)/);
const runtime = slice(main, "if (name === 'get_runtime')", "if (name === 'capability_registry')");
assert.match(runtime, /sessionStoreClient\.readTail\(\s*[A-Za-z_$][\w$]*(?:\s+as\s+string)?\s*,\s*256\s*\)/, 'get_runtime must use the worker-backed tail API');
assert.doesNotMatch(runtime, /readSessionMessages\(sessionId\)/);
const timeBlock = slice(main, 'function providerTimeBlock', 'function providerHostNotice');
assert.match(timeBlock, /Array\.isArray\(payload\.messages\) \? payload\.messages : \[\]/, 'turn-context time assembly must reuse the already hydrated payload tail');
assert.doesNotMatch(timeBlock, /readSessionMessages|readWholeStoreCompat/);

const asyncHydration = slice(main, 'async function readWholeStoreCompatAsync', '// Read ONE session');
assert.match(asyncHydration, /mainOpTimer\('session-store:hydrate-all'/);
assert.match(asyncHydration, /sessionStoreClient\.read\(session\.id\)/);
assert.match(main, /async function mainOpTimer<T>/);
assert.match(main, /mainOpReceipts\.push/);
assert.match(main, /const owner = slowest \? ` owner=\$\{slowest\.name\} ownerDuration=\$\{Math\.round\(slowest\.durationMs\)\}ms`/, 'loop-lag receipt must name the slowest instrumented operation');
assert.match(main, /flightLog\(`LOOP-LAG[\s\S]*?\$\{owner\}`\)/, 'loop-lag flight log must include operation attribution');

console.log('check-mainthread-async-scan: PASS');
