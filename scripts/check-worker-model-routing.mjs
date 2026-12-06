import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import tsPackage from 'typescript'

const ts = tsPackage.default ?? tsPackage
const repoRoot = path.resolve(import.meta.dirname, '..')
const modulePath = path.join(repoRoot, 'electron', 'workerModelRouting.ts')
const workDir = await mkdtemp(path.join(os.tmpdir(), 'apex-worker-model-routing-'))
let loadSequence = 0

const catalog = [
  { id: 'claude-opus-5', name: 'Opus 5', provider: 'claude' },
  { id: 'claude-opus-4-8', name: 'Opus 4.8', provider: 'claude' },
  { id: 'claude-fable-5', name: 'Fable 5', provider: 'claude' },
  { id: 'claude-sonnet-5', name: 'Sonnet 5', provider: 'claude' },
  { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', provider: 'openai' },
  { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', provider: 'openai' },
  { id: 'grok-4.3', name: 'Grok 4.3', provider: 'xai' },
  { id: 'kimi-k3', name: 'Kimi K3', provider: 'moonshot' },
]

const loadModule = async (label, mutate = (source) => source) => {
  const source = mutate(await readFile(modulePath, 'utf8'))
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: modulePath,
    reportDiagnostics: true,
  })
  const errors = (output.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  assert.deepEqual(errors, [], `${label} must transpile`)
  const target = path.join(workDir, `${loadSequence++}-${label}.mjs`)
  await writeFile(target, output.outputText, 'utf8')
  return import(pathToFileURL(target).href)
}

const exercise = (api) => {
  for (const alias of ['fable', 'fable-5', 'fable5', ' FABLE   5 ', 'claude-fable-5']) {
    assert.equal(api.resolveWorkerModelAlias(alias, catalog), 'claude-fable-5', alias)
  }
  const familyCases = new Map([
    ['opus', 'claude-opus-5'],
    ['Opus 4.8', 'claude-opus-4-8'],
    ['sonnet5', 'claude-sonnet-5'],
    ['sol', 'gpt-5.6-sol'],
    ['GPT 5 6 Terra', 'gpt-5.6-terra'],
    ['grok', 'grok-4.3'],
    ['KIMI', 'kimi-k3'],
  ])
  for (const [alias, expected] of familyCases) {
    assert.equal(api.resolveWorkerModelAlias(alias, catalog), expected, alias)
  }

  assert.throws(
    () => api.resolveWorkerModelAlias('not-a-real-model', catalog),
    (error) => error instanceof Error
      && error.message.includes('Accepted aliases')
      && error.message.includes('fable')
      && error.message.includes('claude-fable-5'),
  )

  const tasks = ['fable', 'not-a-real-model', 'grok']
  const results = tasks.map((model, index) => api.captureWorkerBatchModelResolution(
    index,
    () => api.resolveWorkerModelAlias(model, catalog),
  ))
  assert.deepEqual(results.map((result) => result.ok), [true, false, true])
  assert.equal(results[0].modelId, 'claude-fable-5')
  assert.match(results[1].error, /Accepted aliases/)
  assert.equal(results[2].modelId, 'grok-4.3')
}

const rejectMutation = async (label, mutate) => {
  const api = await loadModule(label, mutate)
  let rejected = false
  try { exercise(api) } catch { rejected = true }
  assert.equal(rejected, true, `${label} mutation must break the contract`)
}

try {
  exercise(await loadModule('production'))
  await rejectMutation('no-family-alias', (source) => source.replace(
    "if (provider === 'claude') return parts[0] ? [parts[0]] : [];",
    "if (provider === 'claude') return [];",
  ))
  await rejectMutation('batch-rethrows', (source) => source.replace(
    "return { index, ok: false, error: error instanceof Error ? error.message : String(error) };",
    'throw error;',
  ))
  await rejectMutation('unhelpful-error', (source) => source.replace(
    'Accepted aliases (case-insensitive; whitespace and separators are ignored):',
    'Known models:',
  ))
  console.log('check-worker-model-routing: PASS aliases=12 batch=3/3 mutations=3/3')
} finally {
  await rm(workDir, { recursive: true, force: true })
}
