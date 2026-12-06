import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import tsPackage from 'typescript'

const ts = tsPackage.default ?? tsPackage
const repoRoot = path.resolve(import.meta.dirname, '..')
const modulePath = path.join(repoRoot, 'electron', 'turnTerminalConflict.ts')
const workDir = await mkdtemp(path.join(os.tmpdir(), 'apex-turn-terminal-conflict-'))
let loadSequence = 0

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
  const logged = []
  const settle = (attemptedDisposition) => {
    const decision = api.decideTurnTerminalConflictLog({
      requestId: 'sub-590364f9d9fb',
      existingDisposition: 'completed',
      attemptedDisposition,
      existingOwners: ['codex-bridge'],
      attemptedOwner: 'chat-turn',
    })
    if (decision.shouldLog) logged.push(decision.message)
    return decision
  }

  const duplicate = settle('completed')
  assert.deepEqual(duplicate, { shouldLog: false, message: null })
  const disagreement = settle('interrupted')
  assert.equal(disagreement.shouldLog, true)
  assert.equal(logged.length, 1)
  assert.match(logged[0], /terminal winner for sub-590364f9d9fb/)
  assert.match(logged[0], /kept completed from codex-bridge/)
  assert.match(logged[0], /because it committed first/)
  assert.match(logged[0], /refused interrupted from chat-turn/)
}

const rejectMutation = async (label, mutate) => {
  const api = await loadModule(label, mutate)
  let rejected = false
  try { exercise(api) } catch { rejected = true }
  assert.equal(rejected, true, `${label} mutation must break the contract`)
}

try {
  exercise(await loadModule('production'))
  await rejectMutation('invert-equality', (source) => source.replace(
    'input.existingDisposition === input.attemptedDisposition',
    'input.existingDisposition !== input.attemptedDisposition',
  ))
  await rejectMutation('hide-real-conflict', (source) => source.replace(
    'shouldLog: true,',
    'shouldLog: false,',
  ))
  console.log('check-turn-terminal-conflict-log: PASS duplicate_logs=0 disagreement_logs=1 mutations=2/2')
} finally {
  await rm(workDir, { recursive: true, force: true })
}
