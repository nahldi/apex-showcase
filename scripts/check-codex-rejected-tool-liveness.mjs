#!/usr/bin/env node
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'

const root = path.resolve(import.meta.dirname, '..')
const mainPath = path.join(root, 'electron', 'main.ts')
const source = fs.readFileSync(mainPath, 'utf8')

const startMarker = '/* CODEX_REJECTED_TOOL_LIFECYCLE_START */'
const endMarker = '/* CODEX_REJECTED_TOOL_LIFECYCLE_END */'
const start = source.indexOf(startMarker)
const end = source.indexOf(endMarker)

assert.notEqual(start, -1, 'main.ts must expose the rejected-tool lifecycle block')
assert.notEqual(end, -1, 'main.ts must close the rejected-tool lifecycle block')
assert.ok(end > start, 'rejected-tool lifecycle markers must be ordered')

const lifecycleSource = source.slice(start + startMarker.length, end)
assert.match(lifecycleSource, /function\s+retireRejectedCodexToolLifecycle\s*\(/)
assert.match(lifecycleSource, /function\s+shouldSuppressRejectedCodexToolTerminal\s*\(/)
assert.match(source, /return retireRejectedCodexToolLifecycle\(\{/)
assert.match(source, /forceCompletionProbe:\s*\(\) => \{ active\.forceProbeAfterToolSettlement = true; \}/)
assert.match(source, /terminateClearedCodexShells\(active\.threadId, new Set\(\[toolCallId\]\)\)/)
assert.match(source, /active\.forceProbeAfterToolSettlement === true[\s\S]*active\.forceProbeAfterToolSettlement = false/)
assert.match(source, /shouldSuppressRejectedCodexToolTerminal\(active\.failedToolIds, meta\.id\)/)

                                                        
                                                                                   
assert.match(source, /if \(itemMatches\.length === 1\) return itemMatches\[0\];\s*\n\s*if \(itemMatches\.length > 1\) return null;/,
  'activeForApproval must fall through on ZERO item matches (return on 1, null on >1)')
assert.doesNotMatch(source, /return itemMatches\.length === 1 \? itemMatches\[0\] : null;/,
  'the old hard-null item-id gate must stay dead')
                                                                                
assert.match(source, /typeof params\?\.grantRoot === 'string' && params\.grantRoot\s*\n\s*\? params\.grantRoot\s*\n\s*: typeof params\?\.cwd === 'string' \? params\.cwd : '';/,
  'root resolution must accept exec cwd when grantRoot is absent')
                                                                         
                                                   
{
  const unowned = source.indexOf("if (isExec && !active) {")
  assert.notEqual(unowned, -1, 'handleCodexApprovalRequest must fail closed on an unowned exec approval')
  const block = source.slice(unowned, unowned + 900)
  assert.match(block, /codex-approval-unowned/, 'unowned exec decline must record a codex-approval-unowned receipt')
  assert.match(block, /result: \{ decision: 'decline' \}/, 'unowned exec approval must decline synchronously')
  assert.match(block, /return;/, 'unowned exec decline must return before the prompt/timer path')
  const timerIdx = source.indexOf('const waitTimer = setTimeout', unowned)
  assert.ok(timerIdx === -1 || timerIdx > unowned + block.indexOf('return;'),
    'the unowned decline must precede the 60s waitTimer arm')
}
                                                                           
                                                        
for (const feature of ['multi_agent_mode', 'enable_fanout', 'collaboration_modes']) {
  assert.ok(source.includes(`'${feature}',`), `CODEX_DISABLED_NATIVE_TOOL_FEATURES must fence ${feature}`)
}

function compile(block) {
  const js = ts.transpileModule(
    `${block}
globalThis.__codexRejectedLifecycle = {
  retireRejectedCodexToolLifecycle,
  shouldSuppressRejectedCodexToolTerminal,
};
`,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.None,
      },
      reportDiagnostics: true,
    },
  )
  const errors = (js.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error)
  assert.equal(errors.length, 0, 'lifecycle block must transpile without diagnostics')
  const context = { console }
  vm.runInNewContext(js.outputText, context, {
    filename: 'codex-rejected-tool-lifecycle.vm.js',
  })
  return context.__codexRejectedLifecycle
}

function runLifecycleScenario(api) {
  const liveness = new Map()
  const timers = new Map()
  const correlations = new Map()
  const terminalItems = new Set()
  const clearedTimers = []
  const receipts = []
  const forcedCompletions = []
  const stops = []
  const terminations = []
  const syncs = []

  const state = {
    sessionId: 'session-a',
    liveness,
    timers,
    correlations,
    terminalItems,
    clearTimer: (timer) => clearedTimers.push(timer),
    emitToolResult: (receipt) => receipts.push(structuredClone(receipt)),
    forceCompletionProbe: (identity) => forcedCompletions.push(structuredClone(identity)),
    requestStopAfterTool: () => stops.push('stop'),
    terminateShell: (identity) => terminations.push(structuredClone(identity)),
    syncAfterRetirement: (settledAt) => syncs.push(settledAt),
  }

  const seed = (requestId, toolCallId, name) => {
    const timer = { toolCallId }
    correlations.set(requestId, toolCallId)
    liveness.set(toolCallId, { name })
    timers.set(toolCallId, timer)
    return timer
  }

  const exactTimer = seed('request-a', 'tool-a', 'codex_shell')
  const otherSessionTimer = seed('request-b', 'tool-session-b', 'codex_shell')
  const otherToolTimer = seed('request-c', 'tool-c', 'codex_file_change')

  const rejection = {
    sessionId: 'session-a',
    requestId: 'request-a',
    toolCallId: 'tool-a',
    method: 'item/commandExecution/requestApproval',
    reason: 'operator declined',
    settledAt: 4242,
  }

  assert.equal(
    api.retireRejectedCodexToolLifecycle(state, {
      ...rejection,
      sessionId: 'session-b',
      requestId: 'request-b',
      toolCallId: 'tool-session-b',
    }),
    false,
    'wrong session must not acquire terminal ownership',
  )
  assert.equal(correlations.get('request-b'), 'tool-session-b', 'wrong session correlation must survive')
  assert.equal(liveness.has('tool-session-b'), true, 'wrong session liveness must survive')
  assert.equal(timers.get('tool-session-b'), otherSessionTimer, 'wrong session timer must survive')

  assert.equal(
    api.retireRejectedCodexToolLifecycle(state, {
      ...rejection,
      toolCallId: 'tool-c',
    }),
    false,
    'wrong tool must not acquire terminal ownership',
  )
  assert.equal(correlations.get('request-c'), 'tool-c', 'wrong tool correlation must survive')
  assert.equal(liveness.has('tool-c'), true, 'wrong tool liveness must survive')
  assert.equal(timers.get('tool-c'), otherToolTimer, 'wrong tool timer must survive')

  assert.equal(
    api.retireRejectedCodexToolLifecycle(state, rejection),
    true,
    'first decline must own the exact terminal transition',
  )
  assert.equal(receipts.length, 1, 'one decline must synchronously emit exactly one tool_result')
  assert.deepEqual(
    receipts[0],
    {
      id: 'tool-a',
      name: 'codex_shell',
      result: 'error: Codex codex_shell rejected: operator declined',
    },
    'receipt must preserve the exact rejected item',
  )
  assert.equal(liveness.has('tool-a'), false, 'exact liveness entry must retire')
  assert.equal(timers.has('tool-a'), false, 'exact timer entry must retire')
  assert.equal(correlations.has('request-a'), false, 'exact correlation entry must retire')
  assert.deepEqual(clearedTimers, [exactTimer], 'exact timer must be cleared once')
  assert.deepEqual(syncs, [4242], 'liveness counters must synchronize once')
  assert.deepEqual(
    forcedCompletions,
    [{ sessionId: 'session-a', toolCallId: 'tool-a' }],
    'decline must force one exact completion probe',
  )
  assert.deepEqual(stops, ['stop'], 'decline must request stop-after-tool once')
  assert.deepEqual(
    terminations,
    [{ sessionId: 'session-a', toolCallId: 'tool-a' }],
    'decline must request exact shell termination once',
  )

  assert.equal(
    api.retireRejectedCodexToolLifecycle(state, rejection),
    false,
    'second decline must not reacquire terminal ownership',
  )
  assert.equal(receipts.length, 1, 'second decline must not duplicate tool_result')
  assert.equal(clearedTimers.length, 1, 'second decline must not clear another timer')
  assert.equal(forcedCompletions.length, 1, 'second decline must not force another probe')
  assert.equal(terminations.length, 1, 'second decline must not terminate twice')

  const beforeLateReceiptCount = receipts.length
  if (!api.shouldSuppressRejectedCodexToolTerminal(terminalItems, 'tool-a')) {
    receipts.push({ id: 'tool-a', name: 'codex_shell', result: 'late native completion' })
  }
  assert.equal(receipts.length, beforeLateReceiptCount, 'late native completion must not duplicate tool_result')
  assert.equal(
    api.shouldSuppressRejectedCodexToolTerminal(terminalItems, 'tool-c'),
    false,
    'wrong tool terminal must remain untouched',
  )

  assert.equal(correlations.get('request-b'), 'tool-session-b', 'other-session correlation must remain')
  assert.equal(liveness.has('tool-session-b'), true, 'other-session liveness must remain')
  assert.equal(timers.get('tool-session-b'), otherSessionTimer, 'other-session timer must remain')
  assert.equal(correlations.get('request-c'), 'tool-c', 'other-tool correlation must remain')
  assert.equal(liveness.has('tool-c'), true, 'other-tool liveness must remain')
  assert.equal(timers.get('tool-c'), otherToolTimer, 'other-tool timer must remain')
}

function mutated(block, from, to, label, replaceAll = false) {
  assert.ok(block.includes(from), `mutation tooth missing: ${label}`)
  return replaceAll ? block.split(from).join(to) : block.replace(from, to)
}

const api = compile(lifecycleSource)
runLifecycleScenario(api)

const mutations = [
  [
    'liveness cleanup',
    'state.liveness.delete(toolCallId);',
    'state.liveness.has(toolCallId);',
    false,
  ],
  [
    'timer cleanup',
    'state.timers.delete(toolCallId);',
    'state.timers.has(toolCallId);',
    false,
  ],
  [
    'correlation cleanup',
    'state.correlations.delete(requestId);',
    'state.correlations.has(requestId);',
    true,
  ],
  [
    'terminal ownership',
    'state.terminalItems.add(toolCallId);',
    'state.terminalItems.has(toolCallId);',
    false,
  ],
  [
    'tool receipt',
    'state.emitToolResult({ id: toolCallId, name: toolName, result });',
    'void ({ id: toolCallId, name: toolName, result });',
    false,
  ],
  [
    'forced completion probe',
    'state.forceCompletionProbe({ sessionId, toolCallId });',
    'void ({ sessionId, toolCallId });',
    false,
  ],
  [
    'exact shell termination',
    'state.terminateShell({ sessionId, toolCallId });',
    'void ({ sessionId, toolCallId });',
    false,
  ],
]

for (const [label, from, to, replaceAll] of mutations) {
  const block = mutated(lifecycleSource, from, to, label, replaceAll)
  assert.throws(
    () => runLifecycleScenario(compile(block)),
    undefined,
    `executable mutation must be caught: ${label}`,
  )
}

console.log('check-codex-rejected-tool-liveness: PASS')
