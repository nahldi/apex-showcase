import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const helper = readFileSync(new URL('../electron/contextTelemetry.ts', import.meta.url), 'utf8')
const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8')
const meter = readFileSync(new URL('../src/components/chat/ContextMeter.tsx', import.meta.url), 'utf8')

assert.match(helper, /export class ContextTelemetry/, 'ContextTelemetry must own per-session usage state')
assert.match(helper, /normalizeProviderUsage/, 'provider usage must pass through one normalizer')
assert.match(helper, /resolveContextBudget/, 'context budgets must use the defensive clamp')
assert.doesNotMatch(helper, /gpt-|grok-|kimi-|claude-/, 'model-family context limits must have one canonical resolver in main')
assert.match(helper, /cacheReadInputTokens/, 'Anthropic cached input must count toward live context')
assert.match(helper, /cachedInputTokens/, 'OpenAI cached input must be represented without double counting')
assert.match(main, /sessionContextTelemetry\s*=\s*new ContextTelemetry/, 'main must keep telemetry beside live model state')
assert.match(main, /function recordSessionContextUsage/, 'all providers must share one telemetry seam')
assert.match(main, /recordSessionContextUsage\(payload,\s*'openai'/, 'OpenAI usage must enter the shared telemetry seam')
assert.match(main, /recordSessionContextUsage\(payload,\s*provider/, 'streamed providers must enter the same telemetry seam')
assert.match(main, /sessionContextTelemetry\.beginTurn\(/, 'a turn must become active before provider usage arrives')
assert.match(main, /turnId:\s*turnPayload\.requestId/, 'provider request id must remain the stable telemetry turn id')
assert.match(main, /sessionContextTelemetry\.clear\(id\)/, 'session deletion must release telemetry')
assert.match(main, /const contextTelemetry = sessionId[\s\S]{0,300}sessionContextSnapshotForModel\(/, 'get_runtime must receive one isolated live-or-persisted snapshot')
assert.match(meter, /near(?:ing)? compaction/i, 'meter must explain the near-compaction state')
assert.doesNotMatch(meter, /message\.content\.length|JSON\.stringify\(.*messages/i, 'meter must not estimate tokens from characters')

function checkStableTurnId(source) {
  assert.match(source, /turnId:\s*turnPayload\.requestId/)
  assert.doesNotMatch(source, /turnId:\s*currentAssistantId/)
}
checkStableTurnId(main)
assert.throws(() => checkStableTurnId(main.replace('turnId: turnPayload.requestId', 'turnId: currentAssistantId.get(turnPayload.requestId)')), 'assistant-segment mutant must die')

for (const [name, mutant] of [
  ['OpenAI telemetry removed', main.replace(/recordSessionContextUsage\(payload,\s*'openai',[^;]+;/, '')],
  ['turn activation removed', main.replace(/sessionContextTelemetry\.beginTurn\([^;]+;/, '')],
]) {
  assert.notEqual(mutant, main, `${name} mutation did not apply`)
  assert.throws(() => {
    assert.match(mutant, /recordSessionContextUsage\(payload,\s*'openai'/)
    assert.match(mutant, /sessionContextTelemetry\.beginTurn\(/)
  }, `${name} mutant must die`)
}

console.log('context telemetry guard: ok (3 mutants killed)')
