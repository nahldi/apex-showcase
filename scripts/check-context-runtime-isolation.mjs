import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const helper = readFileSync(new URL('../electron/contextTelemetry.ts', import.meta.url), 'utf8')
const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8')

assert.match(helper, /MIN_CONTEXT_BUDGET\s*=\s*8_192/, 'context budget needs a sane lower clamp')
assert.match(helper, /MAX_CONTEXT_BUDGET\s*=\s*2_000_000/, 'context budget needs a defensive upper clamp')
assert.doesNotMatch(helper, /gpt-|grok-|kimi-|claude-/, 'the reducer must not duplicate the canonical model catalog')
const runToolStart = main.indexOf('async function runTool')
assert.ok(runToolStart >= 0, 'runTool implementation must exist')
const runtimeStart = main.indexOf("name === 'get_runtime'", runToolStart)
assert.ok(runtimeStart >= 0, 'get_runtime handler must exist')
const runtimeBlock = main.slice(runtimeStart, runtimeStart + 24_000)
assert.match(runtimeBlock, /sessionContextSnapshotForModel\(\s*sessionId\s*,/, 'get_runtime must read only the requested session snapshot')
assert.doesNotMatch(runtimeBlock, /snapshot\(\s*(?:activeSession|readActiveSession|payload\.)/, 'get_runtime must not substitute an active or renderer-supplied session')
assert.doesNotMatch(runtimeBlock, /Array\.from\(sessionContextTelemetry/, 'get_runtime must not aggregate unrelated sessions')

function checkRuntimeIsolation(source) {
  const toolStart = source.indexOf('async function runTool')
  assert.ok(toolStart >= 0)
  const start = source.indexOf("name === 'get_runtime'", toolStart)
  assert.ok(start >= 0)
  assert.match(source.slice(start, start + 24_000), /sessionContextSnapshotForModel\(\s*sessionId\s*,/)
  assert.match(source.slice(start, start + 24_000), /usage_snapshot_source:\s*contextTelemetry\?\.source/)
  assert.doesNotMatch(source.slice(start, start + 24_000), /liveContextUsed\s*\|\|\s*persistedContextUsed/)
}
const replaceSnapshotSession = (replacement) => main.replace(
  /sessionContextSnapshotForModel\(\s*sessionId\s*,/,
  `sessionContextSnapshotForModel(${replacement},`,
)
assert.throws(() => checkRuntimeIsolation(replaceSnapshotSession("readActiveSession()?.id")), 'active-session mutant must die')
assert.throws(() => checkRuntimeIsolation(replaceSnapshotSession("payload.sessionId")), 'renderer-payload mutant must die')

console.log('context runtime isolation guard: ok (2 mutants killed)')
