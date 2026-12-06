#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { transform } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const mainPath = path.join(root, 'electron', 'main.ts')
const main = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n')
const START = '// CODEX_FILE_APPROVAL_CORRELATION_START'
const END = '// CODEX_FILE_APPROVAL_CORRELATION_END'

function between(source, start, end) {
  const a = source.indexOf(start)
  const b = a >= 0 ? source.indexOf(end, a + start.length) : -1
  return a >= 0 && b > a ? source.slice(a + start.length, b) : ''
}

function handlerSource(source) {
  const a = source.indexOf('private async handleCodexApprovalRequest(')
  const b = a >= 0 ? source.indexOf('/** item/tool/requestUserInput', a) : -1
  return a >= 0 && b > a ? source.slice(a, b) : ''
}

function serverRequestSource(source) {
  const a = source.indexOf("if (kind === 'server-request')")
  const b = a >= 0 ? source.indexOf("if (kind === 'notification')", a) : -1
  return a >= 0 && b > a ? source.slice(a, b) : ''
}

function structuralFailures(source) {
  const failures = []
  const block = between(source, START, END)
  const handler = handlerSource(source)
  const serverRequest = serverRequestSource(source)
  const resolver = source.includes('resolveCodexFileChangeApprovalTarget(')
  const clock = /fileChangeItemId\?: string;[\s\S]*fileChangeApprovalStartedAtMs\?: number;[\s\S]*fileChangeCandidatePaths\?: string\[\];/.test(source)
  if (!block || !resolver) failures.push('production correlation helper missing')
  if (!clock) failures.push('per-turn fileChange identity/path state missing')
  if (!/params\.item\?\.type === 'fileChange'/.test(source)
      || !/fileChangeItemId = meta\.id/.test(source)
      || !/fileChangeApprovalStartedAtMs =/.test(source)
      || !/fileChangeCandidatePaths = codexFileChangePaths\(\{ changes: params\.item\?\.changes \}\)/.test(source)) {
    failures.push('item/started does not retain authoritative id/start/paths')
  }
  if (!/const active = isFileChangeApproval \? fileChangeTarget\?\.active \|\| null : direct/.test(serverRequest)
      || !/const attributedItemId = isFileChangeApproval[\s\S]*fileChangeTarget\?\.clock\.fileChangeItemId[\s\S]*: params\.itemId/.test(serverRequest)) {
    failures.push('unresolved file approval can renew a direct or unrelated tool clock')
  }
  if (!handler) failures.push('approval handler missing')
  if (!/if \(!isExec && !fileChangeTarget\)/.test(handler)
      || !/idless-file-approval-fail-closed/.test(handler)
      || !/result: \{ decision: 'decline' \}/.test(handler)) {
    failures.push('ambiguous idless file approval is not synchronously declined')
  }
  const bypass = block.indexOf("permissionMode === 'bypassPermissions' || permissionMode === 'dontAsk'")
  const route = handler.indexOf('routeCodexApprovalByPermissionMode(')
  const gate = handler.indexOf('gateCodexApproval(method, approvalParams')
                                                                                
                                                                            
                                                                          
                                   
  const prompt = handler.indexOf('requestObservedOperatorDecision(')
  if (!(bypass >= 0 && route >= 0 && gate > route && prompt > gate)) {
    failures.push('bypass/dontAsk does not gate stored paths before any renderer prompt')
  }
  if (!/this\.noteCodexToolProgress\(active, method, \{ \.\.\.params, itemId \}, Date\.now\(\)\)/.test(handler)) {
    failures.push('approval arrival does not renew the exact item clock')
  }
  if (!/this\.noteCodexToolProgress\(active, 'serverRequest\/resolved', \{ itemId \}, Date\.now\(\)\)/.test(handler)) {
    failures.push('accepted response does not settle the exact approval phase')
  }
  if (!/this\.settleRejectedCodexApproval\(active, requestId, itemId, method, outcome\.reason\)/.test(handler)) {
    failures.push('decline does not retire only the resolved lifecycle')
  }
  return failures
}

async function importCorrelation(source, label) {
  const block = between(source, START, END)
  assert.ok(block, 'missing production correlation block')
  const ts = `
    interface CodexToolLivenessClock {
      id: string
      name: string
      phaseStartedAt: number
      lastProgressAt: number
      fileChangeItemId?: string
      fileChangeApprovalStartedAtMs?: number
      fileChangeCandidatePaths?: string[]
    }
    interface CodexActiveTurn {
      done: boolean
      inFlightToolLiveness: Map<string, CodexToolLivenessClock>
    }
    ${block}
    export { resolveCodexFileChangeApprovalTarget, codexFileChangeApprovalParams, routeCodexApprovalByPermissionMode }
  `
  const built = await transform(ts, { loader: 'ts', format: 'esm', target: 'es2022', sourcefile: `${label}.ts` })
  return import(`data:text/javascript;base64,${Buffer.from(built.code).toString('base64')}#${encodeURIComponent(label)}`)
}

function clock(id, startedAtMs, candidatePaths) {
  return {
    id,
    name: 'codex_file_change',
    phaseStartedAt: startedAtMs,
    lastProgressAt: startedAtMs,
    fileChangeItemId: id,
    fileChangeApprovalStartedAtMs: startedAtMs,
    fileChangeCandidatePaths: candidatePaths,
  }
}

function active(id, state, done = false) {
  return { id, done, inFlightToolLiveness: new Map([[state.id, state]]) }
}

function fixtureFailures(mod) {
  const failures = []
  const expect = (condition, message) => { if (!condition) failures.push(message) }
  const aClock = clock('file-A', 1_001, ['C:\\repo-a\\src\\a.ts'])
  const bClock = clock('file-B', 2_002, ['C:\\repo-b\\src\\b.ts'])
  const turnA = active('turn-A', aClock)
  const turnB = active('turn-B', bClock)
  const exactParams = { startedAtMs: 1_001, reason: null, grantRoot: null }

  const exact = mod.resolveCodexFileChangeApprovalTarget(exactParams, null, [turnA, turnB])
  expect(exact?.active === turnA && exact?.clock === aClock, 'two-turn startedAtMs correlation chose the wrong origin')

  const rawWins = mod.resolveCodexFileChangeApprovalTarget(
    { itemId: 'file-B', startedAtMs: 1_001, reason: null, grantRoot: null },
    null,
    [turnA, turnB],
  )
  expect(rawWins?.active === turnB && rawWins?.clock === bClock, 'direct raw item id did not win')

  const crossSession = mod.resolveCodexFileChangeApprovalTarget(
    { itemId: 'file-A', startedAtMs: 1_001, reason: null, grantRoot: null },
    turnB,
    [turnA, turnB],
  )
  expect(crossSession === null, 'direct turn borrowed another session item')

  const unmatched = mod.resolveCodexFileChangeApprovalTarget(
    { startedAtMs: 9_999, reason: null, grantRoot: null },
    null,
    [turnA, turnB],
  )
  expect(unmatched === null, 'unmatched idless request borrowed a live turn')

  const ambiguousClock = clock('file-C', 1_001, ['C:\\repo-c\\src\\c.ts'])
  const ambiguous = mod.resolveCodexFileChangeApprovalTarget(
    exactParams,
    null,
    [turnA, turnB, active('turn-C', ambiguousClock)],
  )
  expect(ambiguous === null, 'ambiguous timestamp did not fail closed')

  const doneMatch = mod.resolveCodexFileChangeApprovalTarget(exactParams, null, [active('done-A', aClock, true), turnB])
  expect(doneMatch === null, 'completed turn remained eligible')

  const approvalParams = mod.codexFileChangeApprovalParams(
    {
      ...exactParams,
      path: 'C:\\wrong\\request-path.ts',
      additionalPermissions: ['network'],
      sandboxOverride: 'danger-full-access',
    },
    aClock,
  )
  expect(JSON.stringify(approvalParams.changes) === JSON.stringify([{ path: 'C:\\repo-a\\src\\a.ts' }]), 'stored candidate paths were not authoritative')
  expect(!Object.hasOwn(approvalParams, 'path') && !Object.hasOwn(approvalParams, 'grantRoot'), 'request path/root leaked into the policy input')
  expect(Array.isArray(approvalParams.additionalPermissions) && approvalParams.sandboxOverride === 'danger-full-access', 'security escalation envelope was dropped')
  return failures
}

async function permissionRouteFailures(mod) {
  const failures = []
  const expect = (condition, message) => { if (!condition) failures.push(message) }
  for (const mode of ['bypassPermissions', 'dontAsk']) {
    let gateCalls = 0
    let promptCalls = 0
    const result = await mod.routeCodexApprovalByPermissionMode(
      mode,
      async () => { gateCalls += 1; return 'gate' },
      async () => { promptCalls += 1; return 'prompt' },
    )
    expect(result === 'gate' && gateCalls === 1 && promptCalls === 0, `${mode} reached requestPermission`)
  }
  for (const mode of ['default', 'auto', 'acceptEdits', 'plan']) {
    let gateCalls = 0
    let promptCalls = 0
    const result = await mod.routeCodexApprovalByPermissionMode(
      mode,
      async () => { gateCalls += 1; return 'gate' },
      async () => { promptCalls += 1; return 'prompt' },
    )
    expect(result === 'prompt' && gateCalls === 0 && promptCalls === 1, `${mode} prompt semantics changed`)
  }
  return failures
}

const structural = structuralFailures(main)
if (structural.length) {
  for (const failure of structural) console.error(`FAIL: ${failure}`)
  process.exitCode = 1
} else {
  const mod = await importCorrelation(main, 'codex-file-approval')
  const behavior = [...fixtureFailures(mod), ...await permissionRouteFailures(mod)]
  for (const failure of behavior) console.error(`FAIL: ${failure}`)
  if (behavior.length) process.exitCode = 1

  const block = between(main, START, END)
  const ambiguousMutant = main.replace(block, block.replaceAll('matches.length === 1 ? matches[0] : null', 'matches.length > 0 ? matches[0] : null'))
  assert.notEqual(ambiguousMutant, main, 'mutation anchor missing: unique-only resolver')
  const mutantMod = await importCorrelation(ambiguousMutant, 'codex-file-approval-ambiguous-mutant')
  assert.ok(fixtureFailures(mutantMod).length > 0, 'mutation survived: ambiguous correlation was not detected')

  const bypassMutant = main.replace(
    block,
    block.replace("permissionMode === 'bypassPermissions' || permissionMode === 'dontAsk'", 'false'),
  )
  assert.notEqual(bypassMutant, main, 'mutation anchor missing: bypass predicate')
  const bypassMod = await importCorrelation(bypassMutant, 'codex-file-approval-bypass-mutant')
  assert.ok((await permissionRouteFailures(bypassMod)).length > 0, 'mutation survived: bypass reached requestPermission')
  assert.ok(structuralFailures(bypassMutant).length > 0, 'mutation survived: bypass prompt isolation was not detected')

  const settleMutant = main.replace(
    "this.noteCodexToolProgress(active, 'serverRequest/resolved', { itemId }, Date.now());",
    '',
  )
  assert.notEqual(settleMutant, main, 'mutation anchor missing: approval settlement')
  assert.ok(structuralFailures(settleMutant).length > 0, 'mutation survived: approval settlement loss was not detected')

  if (!process.exitCode) console.log('check-codex-idless-file-approval: ok (behavior + lifecycle + 3 mutation assertions)')
}
