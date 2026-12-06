import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const source = readFileSync(new URL('../electron/contextTelemetry.ts', import.meta.url), 'utf8')
const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const { ContextTelemetry, normalizeProviderUsage, resolveContextBudget, snapshotPersistedUsage } = mod
const loadTelemetry = async (candidate) => {
  const output = ts.transpileModule(candidate, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)
}

const activeLiveModelStart = main.indexOf('function activeSessionLiveModel')
const activeLiveModelEnd = main.indexOf('// Exact provider-reported context truth', activeLiveModelStart)
assert.ok(activeLiveModelStart >= 0 && activeLiveModelEnd > activeLiveModelStart, 'active live-model gate must exist')
const activeLiveModelSource = main.slice(activeLiveModelStart, activeLiveModelEnd)
const activeLiveModelFactory = (candidate) => new Function(
  'sessionLiveRequest',
  'sessionLiveModel',
  `${ts.transpileModule(candidate, { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } }).outputText}; return activeSessionLiveModel;`,
)
const liveModels = new Map([['s', { model: 'claude-fable-5', provider: 'claude' }]])
assert.equal(activeLiveModelFactory(activeLiveModelSource)(new Map(), liveModels)('s'), undefined, 'idle sessions cannot reuse the last live model')
assert.equal(activeLiveModelFactory(activeLiveModelSource)(new Map([['s', 'request-1']]), liveModels)('s')?.model, 'claude-fable-5', 'an active request may expose its actual live model')
assert.equal((main.match(/sessionLiveModel\.get/g) || []).length, 1, 'sessionLiveModel reads must stay inside the active-request gate')

const invalid = normalizeProviderUsage({ input_tokens: Number.NaN, output_tokens: -4, cache_read_input_tokens: Infinity })
assert.equal(invalid.contextTokens, 0, 'invalid and negative counts clamp to zero')

const openai = normalizeProviderUsage({ input_tokens: 100, output_tokens: 5, input_tokens_details: { cached_tokens: 80 } })
assert.equal(openai.totalInputTokens, 100, 'OpenAI cached input is already a subset')
assert.equal(openai.cachedInputTokens, 80)
const openaiFlattened = normalizeProviderUsage({ input_tokens: 100, cache_read_input_tokens: 80, _provider: 'openai' })
assert.equal(openaiFlattened.totalInputTokens, 100, 'OpenAI flattened cache reads are not double-counted')
const openaiNested = normalizeProviderUsage({ usage: { input_tokens: 100, cache_read_input_tokens: 80 }, _provider: 'openai' })
assert.equal(openaiNested.totalInputTokens, 100, 'OpenAI nested cache reads inherit the envelope provider tag')

const anthropic = normalizeProviderUsage({ input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 5 })
assert.equal(anthropic.totalInputTokens, 60, 'Anthropic cache buckets are additive')

const telemetry = new ContextTelemetry()
telemetry.beginTurn('a', 'turn-1', 'claude-fable-5')
telemetry.recordUsage('a', { input_tokens: 100, output_tokens: 10 }, { turnId: 'turn-1', contextUsed: 110, contextWindow: 200, source: 'live-provider' })
telemetry.recordUsage('a', { input_tokens: 100, output_tokens: 10 }, { turnId: 'turn-1', contextUsed: 110, contextWindow: 200, source: 'live-provider' })
assert.equal(telemetry.snapshot('a').cumulativeTokens, 110, 'cumulative snapshots are idempotent')
telemetry.recordUsage('a', { output_tokens_delta: 4 }, { turnId: 'turn-1', contextUsed: 114 })
assert.equal(telemetry.snapshot('a').cumulativeOutputTokens, 14, 'output deltas add')
telemetry.recordUsage('a', { input_tokens: 90, output_tokens: 8 }, { turnId: 'turn-1', contextUsed: 100 })
assert.equal(telemetry.snapshot('a').peakContextTokens, 114, 'same-turn retry cannot move the peak backwards')

telemetry.beginTurn('b', 'turn-b')
telemetry.recordUsage('b', { input_tokens: 7 }, { turnId: 'turn-b', contextUsed: 7 })
assert.equal(telemetry.snapshot('a').contextTokens, 114, 'sessions are isolated')
assert.equal(telemetry.snapshot('b').contextTokens, 7, 'sessions are isolated')
telemetry.clear('b')
assert.equal(telemetry.snapshot('b').contextTokens, 0, 'deleted sessions release telemetry')

telemetry.recordUsage('c', { input_tokens: 50_000 }, { contextUsed: 50_000, contextWindow: 8_192, source: 'live-provider' })
const clamped = telemetry.snapshot('c')
assert.equal(clamped.displayContextTokens, 8_192)
assert.equal(clamped.percent, 100)
assert.equal(clamped.remainingTokens, 0)
telemetry.recordUsage('c', { input_tokens: 1 }, { contextUsed: 1, source: 'persisted' })
assert.equal(telemetry.snapshot('c').source, 'live-provider', 'stale persisted data cannot outrank live provider data')

const persisted = new ContextTelemetry()
persisted.recordUsage('persisted', { input_tokens: 120 }, { contextUsed: 120, contextWindow: 10_000, source: 'persisted' })
assert.equal(persisted.snapshot('persisted').source, 'persisted', 'persisted usage is the measured fallback')
assert.ok(Number.isFinite(persisted.snapshot('persisted').percent))

const liveWindow = new ContextTelemetry()
liveWindow.beginTurn('live-window', 'fable-turn', 'claude-fable-5')
liveWindow.recordUsage('live-window', { input_tokens: 9_000 }, { turnId: 'fable-turn', modelId: 'claude-fable-5', contextUsed: 9_000, contextWindow: 1_000_000, source: 'live-provider' })
assert.equal(liveWindow.snapshot('live-window', 'claude-fable-5', 1_000_000).contextLimit, 1_000_000)
const idleModelSwitch = liveWindow.snapshot('live-window', 'gpt-5.6-sol', 258_400)
assert.equal(idleModelSwitch.contextLimit, 258_400, 'an idle model switch immediately replaces the prior model window')
assert.equal(idleModelSwitch.contextTokens, 0, 'an idle model switch cannot reuse the prior model current-round occupancy')
assert.equal(idleModelSwitch.source, 'catalog', 'an idle model switch cannot label prior-model usage live-provider')
liveWindow.recordUsage('near', { input_tokens: 8_500 }, { contextUsed: 8_500, contextEntry: 8_500, contextWindow: 10_000 })
assert.equal(liveWindow.snapshot('near').nearCompaction, true, 'durable 85% threshold marks near compaction')

const ordering = new ContextTelemetry()
ordering.beginTurn('ordered', 'old-turn', 'claude-fable-5')
ordering.recordUsage('ordered', { input_tokens: 900 }, { turnId: 'old-turn', modelId: 'claude-fable-5', contextUsed: 900, contextWindow: 1_000_000 })
ordering.beginTurn('ordered', 'new-turn', 'gpt-5.6-sol')
ordering.recordUsage('ordered', { input_tokens: 100 }, { turnId: 'new-turn', modelId: 'gpt-5.6-sol', contextUsed: 100, contextWindow: 258_400 })
ordering.recordUsage('ordered', { input_tokens: 950 }, { turnId: 'old-turn', modelId: 'claude-fable-5', contextUsed: 950, contextWindow: 1_000_000 })
const ordered = ordering.snapshot('ordered', 'gpt-5.6-sol', 258_400)
assert.equal(ordered.contextTokens, 100, 'late usage from a cancelled older turn is rejected')
assert.equal(ordered.contextLimit, 258_400, 'late usage cannot restore the older model window')

const restarted = snapshotPersistedUsage('restart', { input_tokens: 80, output_tokens: 20 }, {
  modelId: 'gpt-5.6-sol', contextLimit: 258_400, contextUsed: 100, contextEntry: 80, updatedAt: 123,
})
assert.equal(restarted.source, 'persisted', 'restart usage is explicitly labelled fallback')
assert.equal(restarted.updatedAt, 123)
assert.equal(restarted.contextLimit, 258_400)

assert.equal(resolveContextBudget(Infinity), 200_000)
assert.equal(resolveContextBudget(1), 8_192)
assert.equal(resolveContextBudget(9_000_000), 2_000_000)

let mutantsKilled = 0
const activeLiveModelMutant = activeLiveModelSource.replace(
  'sessionLiveRequest.has(sessionId)',
  'true',
)
await assert.rejects(async () => {
  assert.equal(activeLiveModelFactory(activeLiveModelMutant)(new Map(), liveModels)('s'), undefined)
})
mutantsKilled += 1

const clampMutant = source.replace(
  'return Math.min(MAX_CONTEXT_BUDGET, Math.max(MIN_CONTEXT_BUDGET, explicit))',
  'return explicit',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(clampMutant)
  assert.equal(mutant.resolveContextBudget(1), 8_192)
})
mutantsKilled += 1

const nestedProviderMutant = source.replace(
  '? { ...nested, _provider: nested._provider ?? top._provider ?? message?._provider }',
  '? nested',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(nestedProviderMutant)
  const value = mutant.normalizeProviderUsage({ usage: { input_tokens: 100, cache_read_input_tokens: 80 }, _provider: 'openai' })
  assert.equal(value.totalInputTokens, 100)
})
mutantsKilled += 1

const orderingMutant = source.replace(
  'if (id !== state.activeTurnId) return this.snapshot(sessionId, config.modelId, config.contextWindow)',
  'state.activeTurnId = id',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(orderingMutant)
  const value = new mutant.ContextTelemetry()
  value.beginTurn('s', 'old', 'claude-fable-5')
  value.recordUsage('s', { input_tokens: 900 }, { turnId: 'old', modelId: 'claude-fable-5', contextUsed: 900, contextWindow: 1_000_000 })
  value.beginTurn('s', 'new', 'gpt-5.6-sol')
  value.recordUsage('s', { input_tokens: 100 }, { turnId: 'new', modelId: 'gpt-5.6-sol', contextUsed: 100, contextWindow: 258_400 })
  value.recordUsage('s', { input_tokens: 950 }, { turnId: 'old', modelId: 'claude-fable-5', contextUsed: 950, contextWindow: 1_000_000 })
  assert.equal(value.snapshot('s', 'gpt-5.6-sol', 258_400).contextTokens, 100)
})
mutantsKilled += 1

const modelMutant = source.replace(
  'state.advertisedModelId === normalizedModelId',
  'true',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(modelMutant)
  const value = new mutant.ContextTelemetry()
  value.beginTurn('s', 'fable', 'claude-fable-5')
  value.recordUsage('s', { input_tokens: 1 }, { turnId: 'fable', modelId: 'claude-fable-5', contextWindow: 1_000_000 })
  assert.equal(value.snapshot('s', 'gpt-5.6-sol', 258_400).contextLimit, 258_400)
})
mutantsKilled += 1

const idleModelCountMutant = source.replace(
  'if (modelMismatch) {',
  'if (false) {',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(idleModelCountMutant)
  const value = new mutant.ContextTelemetry()
  value.beginTurn('s', 'fable', 'claude-fable-5')
  value.recordUsage('s', { input_tokens: 9_000 }, { turnId: 'fable', modelId: 'claude-fable-5', contextUsed: 9_000, contextWindow: 1_000_000, source: 'live-provider' })
  assert.equal(value.snapshot('s', 'gpt-5.6-sol', 258_400).contextTokens, 0)
})
mutantsKilled += 1

const idleModelSourceMutant = source.replace(
  'const empty = emptySnapshot(contextLimit)',
  "const empty = { ...emptySnapshot(contextLimit), source: state.source ?? 'catalog' }",
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(idleModelSourceMutant)
  const value = new mutant.ContextTelemetry()
  value.beginTurn('s', 'fable', 'claude-fable-5')
  value.recordUsage('s', { input_tokens: 9_000 }, { turnId: 'fable', modelId: 'claude-fable-5', contextUsed: 9_000, contextWindow: 1_000_000, source: 'live-provider' })
  assert.equal(value.snapshot('s', 'gpt-5.6-sol', 258_400).source, 'catalog')
})
mutantsKilled += 1

const priorityMutant = source.replace(
  "if (nextSource === 'live-provider' || state.source !== 'live-provider') state.source = nextSource",
  'state.source = nextSource',
)
await assert.rejects(async () => {
  const mutant = await loadTelemetry(priorityMutant)
  const value = new mutant.ContextTelemetry()
  value.recordUsage('s', { input_tokens: 20 }, { contextUsed: 20, source: 'live-provider' })
  value.recordUsage('s', { input_tokens: 1 }, { contextUsed: 1, source: 'persisted' })
  assert.equal(value.snapshot('s').source, 'live-provider')
})
mutantsKilled += 1

console.log(`context telemetry behavioral guard: ok (${mutantsKilled} mutants killed)`)
