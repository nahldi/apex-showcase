import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'
import tsPackage from 'typescript'
import { bundleImport } from './check-context-conservation.mjs'

const ts = tsPackage.default ?? tsPackage
const repoRoot = path.resolve(import.meta.dirname, '..')
const mainPath = path.join(repoRoot, 'electron', 'main.ts')
const runtimePath = path.join(repoRoot, 'electron', 'contextFabricRuntime.ts')
const corePath = path.join(repoRoot, 'electron', 'contextFabric.ts')
const substringPrefilterPath = path.join(repoRoot, 'electron', 'substringPrefilter.ts')
const toolImageResultPath = path.join(repoRoot, 'electron', 'toolImageResult.ts')
const turnTerminalPath = path.join(repoRoot, 'electron', 'turnTerminal.ts')
const settlementGatePath = path.join(repoRoot, 'electron', 'contextFabricSettlement.ts')
const mainSource = await readFile(mainPath, 'utf8')
const mainAst = parse(mainSource, 'electron/main.ts')
const HELPER = 'settleAcceptedContextFabricView'
const BOUNDARIES = Object.freeze({
  codex: 'codex-turn/start',
  anthropic: 'anthropic-messages-2xx',
  moonshot: 'moonshot-chat-2xx',
  xaiResponses: 'xai-responses-2xx',
  xaiLegacy: 'xai-legacy-chat-2xx',
})
const SUPPORTED_ERROR_LOG_KEYS = ['detail', 'kind', 'message', 'provider', 'sessionId', 'severity', 'tool']
const SETTLEMENT_DETAIL_KEYS = [
  'baseDebtRoot', 'boundary', 'byteLength', 'canonicalAtomCount', 'canonicalAtomRoot',
  'deliveryId', 'failure', 'model', 'nextDebtCount', 'nextDebtRoot', 'pageAtomRoot',
  'partitionRoot', 'protocolVersion', 'requestId', 'retentionMode',
]
const failures = []
let checks = 0
let mutationsKilled = 0
let metadataMutationsKilled = 0
let providerPathMutationsKilled = 0
let dominanceMutationsKilled = 0
let retargetMutationsKilled = 0

function parse(source, fileName = 'fixture.ts') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  assert.equal(file.parseDiagnostics.length, 0, `${fileName} must parse`)
  return file
}

function walk(node, visit) {
  visit(node)
  node.forEachChild((child) => walk(child, visit))
}

function descendants(node, predicate) {
  const out = []
  walk(node, (child) => { if (predicate(child)) out.push(child) })
  return out
}

function ancestor(node, predicate) {
  for (let current = node?.parent; current; current = current.parent) {
    if (predicate(current)) return current
  }
  return undefined
}

function functionName(node) {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isFunctionExpression(node)) {
    return node.name && ts.isIdentifier(node.name) ? node.name.text : ''
  }
  if (ts.isArrowFunction(node)) {
    const parent = node.parent
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text
    if (ts.isPropertyAssignment(parent) && (ts.isIdentifier(parent.name) || ts.isStringLiteral(parent.name))) return parent.name.text
  }
  return ''
}

function topFunction(file, name) {
  return file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)
}

function expressionPath(node) {
  if (ts.isIdentifier(node)) return node.text
  if (node.kind === ts.SyntaxKind.ThisKeyword) return 'this'
  if (ts.isPropertyAccessExpression(node)) {
    const left = expressionPath(node.expression)
    return left ? `${left}.${node.name.text}` : node.name.text
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    const left = expressionPath(node.expression)
    return left ? `${left}.${node.argumentExpression.text}` : node.argumentExpression.text
  }
  if (ts.isParenthesizedExpression(node)) return expressionPath(node.expression)
  return ''
}

function callPath(call) {
  return expressionPath(call.expression)
}

function callsNamed(node, name) {
  return descendants(node, (child) => ts.isCallExpression(child) && callPath(child).split('.').at(-1) === name)
}

function awaited(call) {
  let current = call.parent
  while (current && (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current))) current = current.parent
  return !!current && ts.isAwaitExpression(current)
}

function containsIdentifier(node, name) {
  let found = false
  walk(node, (child) => { if (ts.isIdentifier(child) && child.text === name) found = true })
  return found
}

function containsNegatedIdentifier(node, name) {
  return descendants(node, (child) => ts.isPrefixUnaryExpression(child)
    && child.operator === ts.SyntaxKind.ExclamationToken
    && ts.isIdentifier(child.operand)
    && child.operand.text === name).length > 0
}

function propertyValue(object, name) {
  if (!ts.isObjectLiteralExpression(object)) return undefined
  const property = object.properties.find((item) => ts.isPropertyAssignment(item)
    && ((ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name)) && item.name.text === name))
  return property && ts.isPropertyAssignment(property) ? property.initializer : undefined
}

function statementOf(node) {
  return ancestor(node, ts.isStatement)
}

function containingFunction(node) {
  return ancestor(node, (parent) => ts.isFunctionLike(parent))
}

function transpile(source, fileName) {
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName,
    reportDiagnostics: true,
  })
  const errors = (result.diagnostics ?? []).filter((item) => item.category === ts.DiagnosticCategory.Error)
  assert.deepEqual(errors, [], `${fileName} must transpile`)
  return result.outputText
}

function compileHelper(source, label = 'helper') {
  const context = {
    __runtime: undefined,
    __recordAppError: undefined,
    __abandon: undefined,
    __checkpoint: undefined,
  }
  const wrapped = `
const contextFabricRuntime = {
  acknowledgeProviderView: (...args: any[]) => globalThis.__runtime.acknowledgeProviderView(...args),
};
const recordAppError = (...args: any[]) => globalThis.__recordAppError(...args);
const abandonContextFabricTurn = (...args: any[]) => globalThis.__abandon(...args);
const appendContextFabricRoundCheckpoint = (...args: any[]) => globalThis.__checkpoint(...args);
const finalizeTurnCheckpoint = (...args: any[]) => globalThis.__checkpoint(...args);
${source}
globalThis.__settle = ${HELPER};
`
  vm.createContext(context)
  vm.runInContext(transpile(wrapped, `${label}.ts`), context, { timeout: 1_000 })
  assert.equal(typeof context.__settle, 'function', `${label}: extracted helper must compile to a function`)
  return { context, fn: context.__settle }
}

function assertHelperStatic(source, label = 'helper') {
  const file = parse(source, `${label}.ts`)
  const fn = topFunction(file, HELPER)
  assert.ok(fn?.body, `${label}: ${HELPER} must be a top-level function declaration`)
  assert.equal(fn.parameters.length, 2, `${label}: helper must require prepared view plus exact settlement boundary`)
  assert.equal(fn.parameters[1].questionToken, undefined, `${label}: settlement boundary must not be optional`)
  assert.equal(fn.parameters[1].initializer, undefined, `${label}: settlement boundary must not have an implicit default`)
  const ackCalls = callsNamed(fn, 'acknowledgeProviderView')
  assert.equal(ackCalls.length, 1, `${label}: helper must consume exactly one acknowledgeProviderView Boolean`)
  assert.equal(awaited(ackCalls[0]), true, `${label}: acknowledgeProviderView must be awaited`)
  assert.equal(callsNamed(fn, 'recordAppError').length, 1, `${label}: helper must own exactly one structured error-log callsite`)
  for (const forbidden of [
    'abandonContextFabricTurn', 'abandonProviderView', 'prepareContextFabricTurn',
    'retargetPreparedDelivery', 'callClaudeStream', 'appendContextFabricRoundCheckpoint',
    'finalizeTurnCheckpoint', 'appendAssistantCheckpoint',
  ]) {
    assert.equal(callsNamed(fn, forbidden).length, 0, `${label}: helper must not call ${forbidden}`)
  }
  return fn
}

async function assertHelperBehavior(source, label = 'helper') {
  assertHelperStatic(source, label)
  const compiled = compileHelper(source, label)
  const delivery = {
    deliveryId: 'delivery-1', sessionId: 'session-1', provider: 'openai', requestId: 'request-1',
    consumer: { model: 'gpt-5.6-sol' }, requestedTarget: { model: 'requested-model-must-not-win' },
    protocolVersion: 2, retentionMode: 'persistent_thread', baseDebtRoot: 'base-root',
    nextDebtRoot: 'next-root', pageAtomRoot: 'page-root', partitionRoot: 'partition-root',
    canonicalAtomRoot: 'canonical-root', canonicalAtomCount: 17, nextDebtCount: 9, byteLength: 913,
  }
  const run = async (options = {}) => {
    const view = Object.prototype.hasOwnProperty.call(options, 'view') ? options.view : { delivery }
    const ack = Object.prototype.hasOwnProperty.call(options, 'ack') ? options.ack : true
    const boundary = Object.prototype.hasOwnProperty.call(options, 'boundary') ? options.boundary : BOUNDARIES.anthropic
    const events = { ack: 0, log: [], abandon: 0, checkpoint: 0 }
    compiled.context.__runtime = {
      acknowledgeProviderView: async () => {
        events.ack += 1
        if (ack && typeof ack === 'object' && ack.name === 'Error') throw ack
        return ack
      },
    }
    compiled.context.__recordAppError = (entry) => { events.log.push(entry) }
    compiled.context.__abandon = () => { events.abandon += 1; throw new Error('helper abandoned accepted delivery') }
    compiled.context.__checkpoint = () => { events.checkpoint += 1; throw new Error('helper marked accepted delivery completed') }
    let result
    let thrown
    try { result = await compiled.fn(view, boundary) } catch (error) { thrown = error }
    return { events, result, thrown }
  }

  const none = await run({ view: undefined })
  assert.equal(none.thrown, undefined, `${label}: no delivery must not throw`)
  assert.equal(none.result, 'none', `${label}: no delivery returns none`)
  assert.deepEqual(none.events, { ack: 0, log: [], abandon: 0, checkpoint: 0 }, `${label}: no delivery has no effects`)

  const yes = await run({ ack: true })
  assert.equal(yes.thrown, undefined, `${label}: true ACK must not throw`)
  assert.equal(yes.result, 'settled', `${label}: true ACK returns settled`)
  assert.equal(yes.events.ack, 1, `${label}: true ACK is attempted once`)
  assert.deepEqual(yes.events.log, [], `${label}: true ACK has no error log`)

  const throwingAck = vm.runInContext("new Error('durable write failed')", compiled.context)
  for (const [caseName, ack] of [['false ACK', false], ['throwing ACK', throwingAck]]) {
    const result = await run({ ack })
    assert.equal(result.thrown, undefined, `${label}: ${caseName} must not throw`)
    assert.equal(result.result, 'accepted_unsettled', `${label}: ${caseName} returns accepted_unsettled`)
    assert.equal(result.events.ack, 1, `${label}: ${caseName} attempts ACK once`)
    assert.equal(result.events.log.length, 1, `${label}: ${caseName} records exactly one error`)
    const entry = result.events.log[0]
    assert.equal(Object.keys(entry).sort().join(','), SUPPORTED_ERROR_LOG_KEYS.join(','),
      `${label}: ${caseName} uses only supported recordAppError fields and all required fields`)
    assert.equal(entry.kind, 'context-fabric-error', `${label}: ${caseName} error is structured as context-fabric-error`)
    assert.equal(entry.severity, 'error', `${label}: ${caseName} has error severity`)
    assert.equal(entry.sessionId, delivery.sessionId, `${label}: ${caseName} log identifies the session`)
    assert.equal(entry.provider, delivery.provider, `${label}: ${caseName} log identifies the provider`)
    assert.equal(entry.tool, BOUNDARIES.anthropic, `${label}: ${caseName} tool binds the exact settlement boundary`)
    assert.match(String(entry.message || ''), /accepted/i, `${label}: ${caseName} log states provider acceptance`)
    assert.match(String(entry.message || ''), /settle/i, `${label}: ${caseName} log states settlement failure`)
    assert.equal(typeof entry.detail, 'string', `${label}: ${caseName} detail is serialized JSON`)
    const detail = JSON.parse(entry.detail)
    assert.equal(Object.keys(detail).sort().join(','), SETTLEMENT_DETAIL_KEYS.join(','),
      `${label}: ${caseName} detail contains the complete delivery identity`)
    assert.deepEqual({
      requestId: detail.requestId, model: detail.model, boundary: detail.boundary,
      deliveryId: detail.deliveryId, protocolVersion: detail.protocolVersion,
      retentionMode: detail.retentionMode, baseDebtRoot: detail.baseDebtRoot,
      nextDebtRoot: detail.nextDebtRoot, pageAtomRoot: detail.pageAtomRoot,
      partitionRoot: detail.partitionRoot, canonicalAtomRoot: detail.canonicalAtomRoot,
      canonicalAtomCount: detail.canonicalAtomCount, nextDebtCount: detail.nextDebtCount,
      byteLength: detail.byteLength,
    }, {
      requestId: delivery.requestId, model: delivery.consumer.model, boundary: BOUNDARIES.anthropic,
      deliveryId: delivery.deliveryId, protocolVersion: delivery.protocolVersion,
      retentionMode: delivery.retentionMode, baseDebtRoot: delivery.baseDebtRoot,
      nextDebtRoot: delivery.nextDebtRoot, pageAtomRoot: delivery.pageAtomRoot,
      partitionRoot: delivery.partitionRoot, canonicalAtomRoot: delivery.canonicalAtomRoot,
      canonicalAtomCount: delivery.canonicalAtomCount, nextDebtCount: delivery.nextDebtCount,
      byteLength: delivery.byteLength,
    }, `${label}: ${caseName} detail values bind the accepted delivery`)
    assert.equal(detail.failure, caseName === 'throwing ACK' ? 'durable write failed' : 'acknowledgeProviderView returned false',
      `${label}: ${caseName} detail records the exact settlement failure`)
    assert.equal(result.events.abandon, 0, `${label}: ${caseName} never abandons`)
    assert.equal(result.events.checkpoint, 0, `${label}: ${caseName} never checkpoints`)
  }
  const requestedFallbackDelivery = {
    ...delivery, consumer: {}, requestedTarget: { model: 'requested-fallback-model' },
  }
  const requestedFallback = await run({ ack: false, view: { delivery: requestedFallbackDelivery } })
  assert.equal(JSON.parse(requestedFallback.events.log[0].detail).model, 'requested-fallback-model',
    `${label}: requestedTarget model is used only when consumer model is unavailable`)
}

function callbackCalls(fn) {
  return descendants(fn, (node) => ts.isCallExpression(node)
    && ['args.onAccepted', 'onAccepted'].includes(callPath(node)))
}

function responseRejectGuards(fn) {
  return descendants(fn, (node) => ts.isIfStatement(node)
    && descendants(node.expression, (child) => ts.isPropertyAccessExpression(child) && child.name.text === 'ok').length > 0
    && descendants(node.thenStatement, (child) => ts.isThrowStatement(child)).length > 0)
}

function readerCalls(fn) {
  return descendants(fn, (node) => ts.isCallExpression(node) && callPath(node).endsWith('.getReader'))
}

function assertAcceptedBoundary(file, functionNameValue, expectedBoundary) {
  const fn = topFunction(file, functionNameValue)
  assert.ok(fn?.body, `${functionNameValue}: provider function must exist`)
  const callbacks = callbackCalls(fn)
  assert.equal(callbacks.length, 1, `${functionNameValue}: acceptance callback must execute exactly once in source`)
  assert.equal(awaited(callbacks[0]), true, `${functionNameValue}: acceptance callback must be awaited`)
  const rejects = responseRejectGuards(fn)
  assert.ok(rejects.length >= 1, `${functionNameValue}: non-2xx/body rejection guard must throw`)
  const readers = readerCalls(fn)
  assert.equal(readers.length, 1, `${functionNameValue}: expected one response reader boundary`)
  const callbackPos = callbacks[0].getStart(file)
  assert.ok(rejects.some((guard) => guard.getEnd() < callbackPos), `${functionNameValue}: callback must occur only after successful response acceptance`)
  assert.ok(callbackPos < readers[0].getStart(file), `${functionNameValue}: callback must settle before response read starts`)
  assert.equal(callbacks[0].arguments.length, 1, `${functionNameValue}: acceptance callback must receive one exact boundary`)
  assert.ok(ts.isStringLiteralLike(callbacks[0].arguments[0]), `${functionNameValue}: settlement boundary must be an explicit literal`)
  assert.equal(callbacks[0].arguments[0].text, expectedBoundary, `${functionNameValue}: settlement boundary must identify the exact accepted wire operation`)
}

function objectCallback(call, property = 'onAccepted') {
  const options = call.arguments.find(ts.isObjectLiteralExpression)
  const value = options ? propertyValue(options, property) : undefined
  assert.ok(value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)), `${callPath(call)}: ${property} callback must be passed explicitly`)
  return value
}

function assertDynamicSettlementCallback(callback, viewName, label) {
  const calls = callsNamed(callback, HELPER)
  assert.equal(calls.length, 1, `${label}: callback must call ${HELPER} exactly once`)
  assert.equal(awaited(calls[0]), true, `${label}: settlement callback must await helper`)
  assert.equal(callback.parameters.length, 1, `${label}: callback must receive the provider's exact settlement boundary`)
  assert.ok(ts.isIdentifier(callback.parameters[0].name), `${label}: callback boundary must have an identifier binding`)
  const boundaryName = callback.parameters[0].name.text
  assert.equal(calls[0].arguments.length, 2, `${label}: helper receives accepted prepared view plus exact boundary`)
  assert.ok(ts.isIdentifier(calls[0].arguments[0]) && calls[0].arguments[0].text === viewName,
    `${label}: callback must read current ${viewName}, never a captured stale delivery`)
  assert.ok(ts.isIdentifier(calls[0].arguments[1]) && calls[0].arguments[1].text === boundaryName,
    `${label}: callback must forward the provider-bound settlement boundary unchanged`)
  return calls[0]
}

function assertLiteralBoundary(call, expected, label) {
  assert.equal(call.arguments.length, 2, `${label}: helper receives prepared view plus boundary`)
  assert.ok(ts.isStringLiteralLike(call.arguments[1]), `${label}: settlement boundary must be an explicit literal`)
  assert.equal(call.arguments[1].text, expected, `${label}: settlement boundary must identify the exact accepted wire operation`)
}

function assertXaiRetargetCatchHandlesMissingPrepared(retargetCall, file, label) {
  const retargetTry = ancestor(retargetCall, ts.isTryStatement)
  const catchClause = retargetTry?.catchClause
  assert.ok(catchClause?.variableDeclaration && ts.isIdentifier(catchClause.variableDeclaration.name),
    `${label}: retarget failure must have a named catch boundary`)
  const errorName = catchClause.variableDeclaration.name.text
  const throwingGuard = descendants(catchClause.block, (node) => ts.isIfStatement(node)
    && descendants(node.thenStatement, (child) => ts.isThrowStatement(child)
      && ts.isIdentifier(child.expression) && child.expression.text === errorName).length > 0)[0]
  assert.ok(throwingGuard, `${label}: retarget catch must preserve unrecognized failures`)
  const guardIndex = catchClause.block.statements.findIndex((statement) => statement === throwingGuard)
  const setup = catchClause.block.statements.slice(0, guardIndex)
    .filter(ts.isVariableStatement)
    .map((statement) => statement.getText(file)).join('\n')
  const extracted = `function acceptsRetargetError(${errorName}: unknown): boolean {
    ${setup}
    return !(${throwingGuard.expression.getText(file)});
  }
  globalThis.__acceptRetargetError = (code: string, message: string) => {
    const error = Object.assign(new Error(message), { code });
    return acceptsRetargetError(error);
  };`
  const context = {}
  vm.createContext(context)
  vm.runInContext(transpile(extracted, `${label}-retarget-catch.ts`), context, { timeout: 1_000 })
  assert.equal(context.__acceptRetargetError('ENOENT', 'ENOENT: no such file or directory, open delivery.prepared.json'), true,
    `${label}: settled v2 page unlink must canonical-reprepare on exact ENOENT`)
  assert.equal(context.__acceptRetargetError('', 'Context Fabric delivery token is unknown, stale, or already settled'), true,
    `${label}: already-settled or missing prepared token must canonical-reprepare`)
  assert.equal(context.__acceptRetargetError('', 'Context Fabric fallback consumer lineage frontier differs; provider view must be recompiled'), true,
    `${label}: frontier mismatch must retain canonical reprepare`)
  assert.equal(context.__acceptRetargetError('EACCES', 'permission denied'), false,
    `${label}: unrelated retarget errors must still surface`)
}

function settlementCapture(call) {
  for (let current = call.parent; current && !ts.isStatement(current); current = current.parent) {
    if (ts.isBinaryExpression(current)
      && current.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(current.left)
      && containsIdentifier(current.right, HELPER)) return current.left.text
    if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name) && current.initializer
      && containsIdentifier(current.initializer, HELPER)) return current.name.text
  }
  return undefined
}

function hasAcceptedUnsettledComparison(node, stateName) {
  return descendants(node, (child) => ts.isBinaryExpression(child)
    && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(child.operatorToken.kind)
    && ((ts.isIdentifier(child.left) && child.left.text === stateName
      && ts.isStringLiteralLike(child.right) && child.right.text === 'accepted_unsettled')
      || (ts.isIdentifier(child.right) && child.right.text === stateName
        && ts.isStringLiteralLike(child.left) && child.left.text === 'accepted_unsettled'))).length > 0
}

function acceptedUnsettledComparisonKind(node, stateName) {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  if (!ts.isBinaryExpression(node)) return 'none'
  const exactOperands = (ts.isIdentifier(node.left) && node.left.text === stateName
    && ts.isStringLiteralLike(node.right) && node.right.text === 'accepted_unsettled')
    || (ts.isIdentifier(node.right) && node.right.text === stateName
      && ts.isStringLiteralLike(node.left) && node.left.text === 'accepted_unsettled')
  if (!exactOperands) return 'none'
  if ([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(node.operatorToken.kind)) return 'equal'
  if ([ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(node.operatorToken.kind)) return 'not-equal'
  return 'none'
}

function nodeContains(outer, inner) {
  return inner.getStart(inner.getSourceFile()) >= outer.getStart(outer.getSourceFile())
    && inner.getEnd() <= outer.getEnd()
}

function terminalGuardStatement(statement, stateName) {
  if (!ts.isIfStatement(statement) || acceptedUnsettledComparisonKind(statement.expression, stateName) !== 'equal') return false
  return ts.isThrowStatement(statement.thenStatement)
    || ts.isReturnStatement(statement.thenStatement)
    || (ts.isBlock(statement.thenStatement)
      && statement.thenStatement.statements.length > 0
      && (ts.isThrowStatement(statement.thenStatement.statements.at(-1))
        || ts.isReturnStatement(statement.thenStatement.statements.at(-1))))
}

function effectDominatedBySettlement(effect, stateName, scope) {
  for (let current = effect.parent; current && current !== scope; current = current.parent) {
    if (ts.isIfStatement(current)) {
      const kind = acceptedUnsettledComparisonKind(current.expression, stateName)
      if (kind === 'not-equal' && nodeContains(current.thenStatement, effect)) return true
      if (kind === 'equal' && current.elseStatement && nodeContains(current.elseStatement, effect)) return true
    }
    if (ts.isBlock(current)) {
      let direct = effect
      while (direct.parent && direct.parent !== current) direct = direct.parent
      const index = current.statements.findIndex((statement) => statement === direct)
      if (index >= 0 && current.statements.slice(0, index).some((statement) => terminalGuardStatement(statement, stateName))) return true
    }
  }
  return false
}

function settlementProviderLabel(call) {
  const boundary = call.arguments[1]
  if (boundary && ts.isStringLiteralLike(boundary)) return boundary.text
  const providerCall = ancestor(call, (node) => ts.isCallExpression(node)
    && ['xaiChat', 'moonshotChat'].includes(callPath(node)))
  return providerCall ? callPath(providerCall) : 'unknown-provider'
}

function settlementProviderScope(call) {
  const providerIf = ancestor(call, (node) => ts.isIfStatement(node)
    && descendants(node.expression, (child) => ts.isIdentifier(child) && child.text === 'routedProvider').length > 0)
  if (providerIf) return providerIf
  return outerProviderFunction(call)
}

function outerProviderFunction(node) {
  let scope = containingFunction(node)
  while (scope && (ts.isArrowFunction(scope) || ts.isFunctionExpression(scope))) {
    const outer = containingFunction(scope)
    if (!outer) break
    scope = outer
  }
  return scope
}

function dangerousProviderEffects(scope, call, label) {
  const alwaysDangerous = new Set([
    'abandonContextFabricTurn', 'retargetPreparedDelivery', 'callClaudeStream',
    'fallbackFromFable', 'fallbackOpus5CyberSafeguard',
  ])
  if (label === BOUNDARIES.codex) alwaysDangerous.add('ensureThreadWithRecovery')
  return descendants(scope, (node) => {
    if (!ts.isCallExpression(node) || node.getStart(node.getSourceFile()) <= call.getStart(call.getSourceFile())) return false
    const name = callPath(node).split('.').at(-1)
    if (alwaysDangerous.has(name)) return true
    return name === 'runXai' && node.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === 'XAI_FALLBACK_MODEL')
  })
}

function assertSettlementOutcomeInventory(file) {
  const calls = callsNamed(file, HELPER)
  assert.equal(calls.length, 4, `settlement outcome inventory: expected 4 helper callsites, found ${calls.length}`)
  const captured = calls.map((call) => ({ call, stateName: settlementCapture(call) }))
  assert.equal(captured.filter((item) => item.stateName).length, calls.length,
    'settlement outcome inventory: every helper result must be assigned to durable per-attempt state')
  for (const { call, stateName } of captured) {
    const scope = outerProviderFunction(call)
    assert.ok(scope?.body && stateName, 'settlement outcome inventory: outer provider scope missing')
    const declarations = descendants(scope, (node) => ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name) && node.name.text === stateName)
    assert.equal(declarations.length, 1, `settlement outcome ${stateName}: state must have one outer per-attempt declaration`)
    const label = settlementProviderLabel(call)
    const providerScope = settlementProviderScope(call)
    assert.ok(providerScope, `settlement outcome ${stateName}: ${label} provider scope missing`)
    const effects = dangerousProviderEffects(providerScope, call, label)
    assert.ok(effects.length >= 1, `settlement outcome ${stateName}: ${label} dangerous failure-path inventory is empty`)
    for (const effect of effects) {
      assert.equal(effectDominatedBySettlement(effect, stateName, providerScope), true,
        `settlement outcome ${stateName}: accepted_unsettled must dominate ${callPath(effect)} in ${label}`)
    }
    const guards = descendants(providerScope, (node) => ts.isIfStatement(node) && hasAcceptedUnsettledComparison(node.expression, stateName))
    assert.ok(guards.length >= 1, `settlement outcome ${stateName}: ${label} needs an effective accepted_unsettled guard`)
    for (const guard of guards) {
      const catchClause = ancestor(guard, ts.isCatchClause)
      if (!catchClause) continue
      const resets = descendants(catchClause.block, (node) => ts.isBinaryExpression(node)
        && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isIdentifier(node.left) && node.left.text === stateName
        && ts.isStringLiteralLike(node.right) && node.right.text === 'none'
        && node.getStart(file) < guard.getStart(file))
      assert.equal(resets.length, 0, `settlement outcome ${stateName}: catch must not reset state before its accepted_unsettled guard`)
    }
  }
}

function assertNonCompletionCheckpoint(fn, completionName, label) {
  const finalizers = callsNamed(fn, 'finalizeTurnCheckpoint')
  assert.ok(finalizers.length >= 1, `${label}: terminal checkpoint owner must remain present`)
  const terminal = finalizers.at(-1)
  const args = terminal.arguments
  const options = args.find(ts.isObjectLiteralExpression)
  const signal = options ? propertyValue(options, 'signal') : undefined
  assert.ok(signal && ts.isObjectLiteralExpression(signal), `${label}: terminal checkpoint must carry a signal object`)
  const stopReason = propertyValue(signal, 'stopReason')
  const aborted = propertyValue(signal, 'aborted')
  assert.ok(stopReason && containsIdentifier(stopReason, completionName), `${label}: completed stopReason must be gated by actual stream completion`)
  assert.ok(aborted && containsNegatedIdentifier(aborted, completionName), `${label}: accepted stream failure must checkpoint as interrupted, not completed`)
}

function assertOpenAiIntegration(file) {
  const starts = descendants(file, (node) => ts.isCallExpression(node)
    && callPath(node) === 'this.request'
    && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])
    && node.arguments[0].text === 'turn/start')
  assert.equal(starts.length, 1, 'OpenAI: one native turn/start acceptance boundary expected')
  const start = starts[0]
  const method = containingFunction(start)
  assert.ok(method && ts.isMethodDeclaration(method), 'OpenAI: turn/start must remain inside bridge method')
  const loop = ancestor(start, ts.isWhileStatement)
  assert.ok(loop, 'OpenAI: turn/start must remain inside bounded reconnect loop')
  const settlements = callsNamed(loop, HELPER).filter((call) => call.getStart(file) > start.getEnd())
  assert.equal(settlements.length, 1, 'OpenAI: settle exactly once after successful turn/start')
  assert.equal(awaited(settlements[0]), true, 'OpenAI: settlement must be awaited')
  assertLiteralBoundary(settlements[0], BOUNDARIES.codex, 'OpenAI')

  const trueAssignments = descendants(loop, (node) => ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isIdentifier(node.left)
    && node.right.kind === ts.SyntaxKind.TrueKeyword
    && node.getStart(file) > start.getEnd()
    && node.getEnd() < settlements[0].getStart(file))
  assert.ok(trueAssignments.length >= 1, 'OpenAI: provider acceptance latch must flip before settlement')
  const acceptedName = trueAssignments[0].left.text
  const declaration = descendants(loop, (node) => ts.isVariableDeclaration(node)
    && ts.isIdentifier(node.name) && node.name.text === acceptedName && node.initializer?.kind === ts.SyntaxKind.FalseKeyword)
  assert.equal(declaration.length, 1, 'OpenAI: acceptance latch must reset false for every offered turn')

  const catchClause = descendants(loop, (node) => ts.isCatchClause(node)
    && callsNamed(node, 'recoverBridge').length > 0).at(0)
  assert.ok(catchClause, 'OpenAI: reconnect catch must remain explicit')
  const reissue = descendants(catchClause, (node) => ts.isIfStatement(node)
    && callsNamed(node.thenStatement, 'ensureThreadWithRecovery').length > 0
    && descendants(node.thenStatement, ts.isContinueStatement).length > 0).at(0)
  assert.ok(reissue, 'OpenAI: reconnect reissue branch must remain explicit')
  assert.ok(containsNegatedIdentifier(reissue.expression, acceptedName), 'OpenAI: known-accepted turns must never be reissued')
  const guardedAbandon = descendants(catchClause, (node) => ts.isIfStatement(node)
    && containsNegatedIdentifier(node.expression, acceptedName)
    && callsNamed(node.thenStatement, 'abandonContextFabricTurn').some(awaited)).at(0)
  assert.ok(guardedAbandon, 'OpenAI: rejected reconnect must await abandon while accepted delivery remains durable')
  const ensure = callsNamed(reissue, 'ensureThreadWithRecovery')[0]
  const abandonCall = callsNamed(guardedAbandon.thenStatement, 'abandonContextFabricTurn').find(awaited)
  assert.ok(abandonCall.getStart(file) < ensure.getStart(file), 'OpenAI: old rejected view must be abandoned before preparing a new consumer')

  const completionAssignments = descendants(method, (node) => ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isIdentifier(node.left)
    && node.right.kind === ts.SyntaxKind.TrueKeyword
    && node.getStart(file) > settlements[0].getEnd()
    && ancestor(node, ts.isTryStatement))
  const completion = completionAssignments.find((item) => item.left.text !== acceptedName)
  assert.ok(completion, 'OpenAI: stream completion needs an independent latch after accepted settlement')
  assertNonCompletionCheckpoint(method, completion.left.text, 'OpenAI')
}

function assertProviderIntegration(source, label = 'production') {
  const file = parse(source, `${label}.ts`)
  const helper = topFunction(file, HELPER)
  assert.ok(helper, `${label}: ${HELPER} is missing`)
  assertAckOwnership(file, label)

  assertAcceptedBoundary(file, 'moonshotChat', BOUNDARIES.moonshot)
  assertAcceptedBoundary(file, 'xaiChat', BOUNDARIES.xaiResponses)
  assertAcceptedBoundary(file, 'xaiChatCompletionsLegacy', BOUNDARIES.xaiLegacy)

  const callClaude = topFunction(file, 'callClaudeStream')
  assert.ok(callClaude?.body, `${label}: callClaudeStream must exist`)
  const moonshotCalls = callsNamed(callClaude, 'moonshotChat')
  assert.equal(moonshotCalls.length, 1, 'Kimi: one moonshotChat callsite expected')
  assertDynamicSettlementCallback(objectCallback(moonshotCalls[0]), 'fabricView', 'Kimi')

  const xaiCalls = callsNamed(callClaude, 'xaiChat')
  assert.equal(xaiCalls.length, 1, 'xAI: one xaiChat construction callsite expected')
  assertDynamicSettlementCallback(objectCallback(xaiCalls[0]), 'fabricView', 'xAI')
  const xaiCallback = objectCallback(xaiCalls[0])
  const callbackFunction = containingFunction(xaiCalls[0])
  assert.ok(callbackFunction && functionName(callbackFunction) === 'runXai', 'xAI: callback must travel through runXai for Responses and legacy fallback')
  assert.equal(callsNamed(xaiCallback, 'abandonContextFabricTurn').length, 0, 'xAI: accepted callback never abandons')

  const retargetCalls = callsNamed(callClaude, 'retargetPreparedDelivery')
  assert.equal(retargetCalls.length, 1, 'xAI: fallback retarget must stay singular')
  assertXaiRetargetCatchHandlesMissingPrepared(retargetCalls[0], file, 'xAI')
  const deliveryDeclaration = ancestor(retargetCalls[0], ts.isVariableDeclaration)
  assert.ok(deliveryDeclaration && ts.isIdentifier(deliveryDeclaration.name), 'xAI: retargeted delivery must be bound')
  const assignments = descendants(callClaude, (node) => ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isIdentifier(node.left) && node.left.text === 'fabricView'
    && containsIdentifier(node.right, deliveryDeclaration.name.text))
  assert.ok(assignments.length >= 1, 'xAI: retarget result must replace current fabricView before fallback request')
  const fallbackRuns = callsNamed(callClaude, 'runXai').filter((call) => call.arguments.some((arg) => ts.isIdentifier(arg) && arg.text === 'XAI_FALLBACK_MODEL'))
  assert.ok(fallbackRuns.length >= 1, 'xAI: verified fallback request must remain present')
  assert.ok(assignments[0].getEnd() < fallbackRuns.at(-1).getStart(file), 'xAI: fallback must use retargeted current view')

  const anthropicReaders = readerCalls(callClaude)
  assert.equal(anthropicReaders.length, 1, 'Anthropic: one stream reader boundary expected in callClaudeStream')
  const anthropicReader = anthropicReaders[0]
  const anthropicSettles = callsNamed(callClaude, HELPER).filter((call) => call.getStart(file) < anthropicReader.getStart(file)
    && call.arguments[1] && ts.isStringLiteralLike(call.arguments[1]) && call.arguments[1].text === BOUNDARIES.anthropic)
  assert.equal(anthropicSettles.length, 1, 'Anthropic: settle once after 2xx and before read')
  assert.equal(awaited(anthropicSettles[0]), true, 'Anthropic: settlement must be awaited')
  assertLiteralBoundary(anthropicSettles[0], BOUNDARIES.anthropic, 'Anthropic')
  const guards = responseRejectGuards(callClaude).filter((guard) => guard.getEnd() < anthropicSettles[0].getStart(file))
  assert.ok(guards.length >= 1, 'Anthropic: non-2xx must reject before settlement')
  assertOpenAiIntegration(file)
  assertSettlementOutcomeInventory(file)
}

function assertAckOwnership(file, label) {
  const helper = topFunction(file, HELPER)
  const directAcks = descendants(file, (node) => ts.isCallExpression(node) && callPath(node).endsWith('.acknowledgeProviderView'))
  assert.equal(directAcks.length, 1,
    `${label}: found ${directAcks.length} direct acknowledgeProviderView callsites; expected one Boolean-consuming helper owner`)
  assert.ok(helper, `${label}: ${HELPER} is missing`)
  assert.equal(containingFunction(directAcks[0]), helper, `${label}: no provider callsite may discard acknowledgeProviderView Boolean`)
}

async function assertBoundaryBehavior(source, label) {
  const file = parse(source, `${label}.ts`)
  assertAcceptedBoundary(file, 'providerBoundary', BOUNDARIES.anthropic)
  const output = transpile(`${source}\nglobalThis.__boundary = providerBoundary;`, `${label}.ts`)
  const context = {}
  vm.createContext(context)
  vm.runInContext(output, context, { timeout: 1_000 })
  const events = []
  const body = { getReader: () => { events.push('reader'); return { read: async () => { events.push('read'); return { done: true } } } } }
  await context.__boundary({ ok: true, body }, async (boundary) => { events.push(`accepted:${boundary}`) })
  assert.deepEqual(events, [`accepted:${BOUNDARIES.anthropic}`, 'reader', 'read'], `${label}: exact acceptance boundary precedes all reads`)
  let rejected = false
  let ackCount = 0
  try { await context.__boundary({ ok: false, body }, async () => { ackCount += 1 }) } catch { rejected = true }
  assert.equal(rejected, true, `${label}: non-2xx rejects`)
  assert.equal(ackCount, 0, `${label}: non-2xx never calls acceptance callback`)
}

async function loadRuntime(root) {
  const moduleDir = path.join(root, 'compiled-runtime')
  await mkdir(moduleDir, { recursive: true })
  const core = transpile(await readFile(corePath, 'utf8'), 'contextFabric.ts')
    .replace(/from ['"]\.\/substringPrefilter(?:\.js)?['"]/g, "from './substringPrefilter.mjs'")
  const runtime = transpile(await readFile(runtimePath, 'utf8'), 'contextFabricRuntime.ts')
    .replace(/from ['"]\.\/contextFabric\.js['"]/g, "from './contextFabric.mjs'")
    .replace(/from ['"]\.\/toolImageResult\.js['"]/g, "from './toolImageResult.mjs'")
    .replace(/from ['"]\.\/turnTerminal\.js['"]/g, "from './turnTerminal.mjs'")
    .replace(/from ['"]\.\/contextFabricSettlement\.js['"]/g, "from './contextFabricSettlement.mjs'")
  await Promise.all([
    writeFile(path.join(moduleDir, 'contextFabric.mjs'), core, 'utf8'),
    writeFile(path.join(moduleDir, 'contextFabricRuntime.mjs'), runtime, 'utf8'),
    writeFile(path.join(moduleDir, 'substringPrefilter.mjs'), transpile(await readFile(substringPrefilterPath, 'utf8'), 'substringPrefilter.ts'), 'utf8'),
    writeFile(path.join(moduleDir, 'toolImageResult.mjs'), transpile(await readFile(toolImageResultPath, 'utf8'), 'toolImageResult.ts'), 'utf8'),
    writeFile(path.join(moduleDir, 'turnTerminal.mjs'), transpile(await readFile(turnTerminalPath, 'utf8'), 'turnTerminal.ts'), 'utf8'),
    writeFile(path.join(moduleDir, 'contextFabricSettlement.mjs'), transpile(await readFile(settlementGatePath, 'utf8'), 'contextFabricSettlement.ts'), 'utf8'),
  ])
  return import(pathToFileURL(path.join(moduleDir, 'contextFabricRuntime.mjs')).href + `?oracle=${Date.now()}`)
}

async function assertPreparedPageSurvivesFalseAck(helperSource) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-context-settlement-'))
  try {
    const loaded = await loadRuntime(temp)
    const dataRoot = path.join(temp, 'data')
    const profile = loaded.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
    const sessionId = 'settlement-reopen'
    const consumer = {
      workspaceId: 'workspace', sessionLineageId: sessionId, branchId: 'main', turnId: 'projection',
      attemptId: 'attempt', actorKind: 'assistant', actorId: 'main', workerId: null, workerAttemptId: null,
      provider: 'openai', accountHash: 'account', threadHash: 'thread', generation: 1,
      model: 'gpt-5.6-sol', requestId: 'projection', toolCallId: null, schemaEpoch: 1, policyEpoch: 1,
      consumerId: 'openai-main', projectionEpoch: 2,
    }
    let runtime = new loaded.ContextFabricRuntime({ rootDir: dataRoot })
    await runtime.appendUserIntent(sessionId, { requestId: 'request-1', text: 'PERSISTENT_DEBT_SENTINEL' })
    await runtime.appendAssistantCheckpoint(sessionId, {
      requestId: 'request-0', status: 'interrupted', text: 'prepared state must survive false ACK and reopen',
    })
    const prepared = await runtime.prepareProviderView(sessionId, profile, { requestId: 'request-1', consumer })
    assert.ok(prepared.delivery, 'persistence: delivery must be prepared')
    const compiled = compileHelper(helperSource, 'production-helper-persistence')
    const logs = []
    compiled.context.__runtime = runtime
    compiled.context.__recordAppError = (entry) => logs.push(entry)
    compiled.context.__abandon = () => { throw new Error('accepted false ACK was abandoned') }
    compiled.context.__checkpoint = () => { throw new Error('accepted false ACK was checkpointed') }
    const tampered = { ...prepared, delivery: { ...prepared.delivery, viewHash: '0'.repeat(64) } }
    assert.equal(await compiled.fn(tampered, BOUNDARIES.codex), 'accepted_unsettled', 'persistence: false ACK remains unsettled')
    assert.equal(logs.length, 1, 'persistence: false ACK logs once')
    await runtime.flushAndCloseAll()

    runtime = new loaded.ContextFabricRuntime({ rootDir: dataRoot })
    const reopened = await runtime.prepareProviderView(sessionId, profile, { requestId: 'request-2', consumer })
    let providerSends = 1
    if (reopened.delivery?.deliveryId === prepared.delivery.deliveryId) providerSends += 1
    assert.equal(providerSends, 1, 'persistence: restart reconciliation happens before any resend of the accepted delivery')
    assert.notEqual(reopened.delivery?.deliveryId, prepared.delivery.deliveryId, 'persistence: reconciled delivery advances before reprepare')
    await runtime.flushAndCloseAll()
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

const HELPER_CONTROL = String.raw`
async function settleAcceptedContextFabricView(
  view: PreparedContextFabricView | undefined,
  boundary: 'codex-turn/start' | 'anthropic-messages-2xx' | 'moonshot-chat-2xx' | 'xai-responses-2xx' | 'xai-legacy-chat-2xx',
): Promise<'none' | 'settled' | 'accepted_unsettled'> {
  const delivery = view?.delivery;
  if (!delivery) return 'none';
  let acknowledged = false;
  let failure = 'acknowledgeProviderView returned false';
  try {
    acknowledged = await contextFabricRuntime.acknowledgeProviderView(delivery);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  if (acknowledged) return 'settled';
  const model = delivery.consumer?.model ?? delivery.requestedTarget?.model ?? null;
  recordAppError({
    kind: 'context-fabric-error',
    severity: 'error',
    sessionId: delivery.sessionId,
    provider: delivery.provider,
    tool: boundary,
    message: 'Provider accepted context, but Context Fabric settlement did not complete.',
    detail: JSON.stringify({
      requestId: delivery.requestId ?? null,
      model,
      boundary,
      deliveryId: delivery.deliveryId ?? null,
      protocolVersion: delivery.protocolVersion ?? null,
      retentionMode: delivery.retentionMode ?? null,
      baseDebtRoot: delivery.baseDebtRoot ?? null,
      nextDebtRoot: delivery.nextDebtRoot ?? null,
      pageAtomRoot: delivery.pageAtomRoot ?? null,
      partitionRoot: delivery.partitionRoot ?? null,
      canonicalAtomRoot: delivery.canonicalAtomRoot ?? null,
      canonicalAtomCount: delivery.canonicalAtomCount ?? null,
      nextDebtCount: delivery.nextDebtCount ?? null,
      byteLength: delivery.byteLength ?? null,
      failure,
    }),
  });
  return 'accepted_unsettled';
}`

const BOUNDARY_CONTROL = String.raw`
async function providerBoundary(response: any, onAccepted: (boundary: string) => Promise<void>): Promise<void> {
  if (!response.ok || !response.body) throw new Error('provider rejected');
  await onAccepted('anthropic-messages-2xx');
  const reader = response.body.getReader();
  await reader.read();
}`

const XAI_CONTROL = String.raw`
async function xaiChat(args: any) {
  const res = await fetch('/responses');
  if (!res.ok || !res.body) throw new Error('rejected');
  await args.onAccepted('xai-responses-2xx');
  const reader = res.body.getReader();
  await reader.read();
}
async function xaiChatCompletionsLegacy(args: any) {
  const res = await fetch('/chat/completions');
  if (!res.ok || !res.body) throw new Error('rejected');
  await args.onAccepted('xai-legacy-chat-2xx');
  const reader = res.body.getReader();
  await reader.read();
}
async function moonshotChat(args: any) {
  const res = await fetch('/chat/completions');
  if (!res.ok || !res.body) throw new Error('rejected');
  await args.onAccepted('moonshot-chat-2xx');
  const reader = res.body.getReader();
  await reader.read();
}
async function callClaudeStream() {
  let fabricView: any = await prepareContextFabricTurn();
  const runXai = (model: string) => xaiChat({ model, onAccepted: async (boundary: any) => await settleAcceptedContextFabricView(fabricView, boundary) });
  try { await runXai('grok-primary'); } catch {
    const delivery = await contextFabricRuntime.retargetPreparedDelivery(fabricView.delivery, {});
    fabricView = { ...fabricView, delivery };
    await runXai(XAI_FALLBACK_MODEL);
  }
  await moonshotChat({ onAccepted: async (boundary: any) => await settleAcceptedContextFabricView(fabricView, boundary) });
}
`

const OPENAI_CONTROL = String.raw`
class Bridge {
  async chat() {
    let streamCompleted = false;
    while (true) {
      let fabricView = await prepareContextFabricTurn();
      let providerAccepted = false;
      try {
        await this.request('turn/start', {});
        providerAccepted = true;
        await settleAcceptedContextFabricView(fabricView, 'codex-turn/start');
        await new Promise((resolve) => resolve(undefined));
        streamCompleted = true;
        break;
      } catch (error) {
        await this.recoverBridge(error);
        if (!providerAccepted) await abandonContextFabricTurn(fabricView);
        if (!providerAccepted && preStreamRecoveryReissues < 1) {
          await this.ensureThreadWithRecovery();
          continue;
        }
        break;
      }
    }
    await finalizeTurnCheckpoint('session', {
      signal: {
        stopReason: streamCompleted ? 'end_turn' : null,
        aborted: !streamCompleted,
      },
    });
  }
}`

const PROVIDER_PATH_CONTROL = String.raw`
type SettlementOutcome = 'none' | 'settled' | 'accepted_unsettled';
type ProviderPath = 'moonshot' | 'xai-responses' | 'xai-legacy' | 'anthropic';
interface ProviderPathDeps {
  onAccepted(boundary: string): Promise<SettlementOutcome>;
  read(): Promise<void>;
  abandon(): Promise<void>;
  retarget(): Promise<void>;
  recurse(): Promise<'retried'>;
  isModelUnavailable(error: unknown): boolean;
  isRetryable(error: unknown): boolean;
}
async function runAcceptedProviderPath(
  provider: ProviderPath,
  boundary: string,
  deps: ProviderPathDeps,
): Promise<'completed' | 'retried'> {
  let settlement: SettlementOutcome = 'none';
  try {
    settlement = await deps.onAccepted(boundary);
    await deps.read();
    return 'completed';
  } catch (error) {
    if (settlement === 'accepted_unsettled') throw error;
    if ((provider === 'xai-responses' || provider === 'xai-legacy') && deps.isModelUnavailable(error)) {
      await deps.retarget();
      return deps.recurse();
    }
    await deps.abandon();
    if (provider === 'anthropic' && deps.isRetryable(error)) return deps.recurse();
    throw error;
  }
}`

const XAI_RETARGET_RECOVERY_CONTROL = String.raw`
type SettlementOutcome = 'none' | 'settled' | 'accepted_unsettled';
function shouldCanonicalReprepare(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code || '');
  const message = error instanceof Error ? error.message : String(error || '');
  return code === 'ENOENT'
    || /frontier differs/i.test(message)
    || /unknown, stale, or already settled/i.test(message);
}
async function recoverXaiFallback(
  settlement: SettlementOutcome,
  delivery: unknown,
  deps: { retarget(delivery: unknown): Promise<unknown>; reprepare(): Promise<unknown> },
): Promise<{ kind: 'retargeted' | 'reprepared'; value: unknown }> {
  if (settlement === 'accepted_unsettled') throw new Error('accepted_unsettled blocks fallback');
  if (!delivery) return { kind: 'reprepared', value: await deps.reprepare() };
  try {
    return { kind: 'retargeted', value: await deps.retarget(delivery) };
  } catch (error) {
    if (!shouldCanonicalReprepare(error)) throw error;
    return { kind: 'reprepared', value: await deps.reprepare() };
  }
}`

function assertStrictTypeScript(source, label) {
  const fileName = path.join(repoRoot, `.context-settlement-${label}.ts`)
  const options = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile.bind(host)
  host.fileExists = (candidate) => path.resolve(candidate) === path.resolve(fileName) || ts.sys.fileExists(candidate)
  host.readFile = (candidate) => path.resolve(candidate) === path.resolve(fileName) ? source : ts.sys.readFile(candidate)
  host.getSourceFile = (candidate, languageVersion, onError, shouldCreateNewSourceFile) =>
    path.resolve(candidate) === path.resolve(fileName)
      ? ts.createSourceFile(fileName, source, languageVersion, true, ts.ScriptKind.TS)
      : getSourceFile(candidate, languageVersion, onError, shouldCreateNewSourceFile)
  const program = ts.createProgram([fileName], options, host)
  const errors = ts.getPreEmitDiagnostics(program).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  assert.deepEqual(errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')), [],
    `${label}: strict TypeScript diagnostics`)
}

function compileProviderPath(source, label) {
  assertStrictTypeScript(source, label)
  const context = {}
  vm.createContext(context)
  vm.runInContext(transpile(`${source}\nglobalThis.__runProviderPath = runAcceptedProviderPath;`, `${label}.ts`), context, { timeout: 1_000 })
  assert.equal(typeof context.__runProviderPath, 'function', `${label}: provider path must compile`)
  return context.__runProviderPath
}

function compileXaiRetargetRecovery(source, label) {
  assertStrictTypeScript(source, label)
  const context = {}
  vm.createContext(context)
  vm.runInContext(transpile(`${source}\nglobalThis.__recoverXaiFallback = recoverXaiFallback;`, `${label}.ts`), context, { timeout: 1_000 })
  assert.equal(typeof context.__recoverXaiFallback, 'function', `${label}: recovery control must compile`)
  return context.__recoverXaiFallback
}

async function assertRealRuntimeXaiRetargetRecovery(source, label) {
  const recover = compileXaiRetargetRecovery(source, label)
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-xai-retarget-settlement-'))
  let runtime
  try {
    const loaded = await loadRuntime(temp)
    runtime = new loaded.ContextFabricRuntime({ rootDir: path.join(temp, 'data') })
    const sessionId = `xai-settled-${label}`
    const requestedModel = 'grok-requested'
    const fallbackModel = 'grok-fallback'
    const requestedProfile = loaded.buildContextFabricProviderProfile('xai', requestedModel)
    const fallbackProfile = loaded.buildContextFabricProviderProfile('xai', fallbackModel)
    const requestedConsumer = {
      workspaceId: 'workspace', sessionLineageId: sessionId, branchId: 'main', turnId: 'projection',
      attemptId: 'attempt', actorKind: 'assistant', actorId: 'main', workerId: null, workerAttemptId: null,
      provider: 'xai', accountHash: 'account', threadHash: 'thread', generation: 1,
      model: requestedModel, requestId: 'projection', toolCallId: null, schemaEpoch: 1, policyEpoch: 1,
      consumerId: 'xai-main', projectionEpoch: 2,
    }
    const fallbackConsumer = { ...requestedConsumer, model: fallbackModel }
    await runtime.appendUserIntent(sessionId, { requestId: 'request-1', text: 'XAI_SETTLED_RETARGET_SENTINEL' })
    const prepared = await runtime.prepareProviderView(sessionId, requestedProfile, {
      requestId: 'request-1', consumer: requestedConsumer,
    })
    assert.ok(prepared.delivery, `${label}: requested xAI v2 page must be prepared`)
    assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
      `${label}: xAI 2xx ACK must settle and unlink prepared v2 page`)
    let observedRetargetError
    const sameLineageFallback = { provider: 'xai', model: requestedModel, outcome: 'fallback', reason: 'model unavailable' }
    const canonicalFallback = { provider: 'xai', model: fallbackModel, outcome: 'fallback', reason: 'model unavailable' }
    const deps = {
      retarget: async (delivery) => {
        try {
          return await runtime.retargetPreparedDelivery(delivery, {
            consumer: requestedConsumer, fallback: sameLineageFallback,
          })
        } catch (error) {
          observedRetargetError = error
          throw error
        }
      },
      reprepare: () => runtime.prepareProviderView(sessionId, fallbackProfile, {
        requestId: 'request-fallback', consumer: fallbackConsumer,
        requestedTarget: { provider: 'xai', model: requestedModel }, fallbackLineage: [canonicalFallback],
      }),
    }
    const recovered = await recover('settled', prepared.delivery, deps)
    assert.equal(observedRetargetError?.code, 'ENOENT', `${label}: real settled-page retarget must expose exact ENOENT`)
    assert.equal(recovered.kind, 'reprepared', `${label}: settled missing source must canonical-reprepare`)
    assert.equal(recovered.value?.delivery?.consumer?.model, fallbackModel,
      `${label}: canonical reprepare must mint the fallback consumer view`)
    const noneRecovered = await recover('none', undefined, {
      retarget: async () => { throw new Error('none must not retarget') }, reprepare: deps.reprepare,
    })
    assert.equal(noneRecovered.kind, 'reprepared', `${label}: none model-unavailable path may canonical-reprepare`)
    let unsettledError
    try {
      await recover('accepted_unsettled', prepared.delivery, {
        retarget: async () => { throw new Error('accepted_unsettled retargeted') },
        reprepare: async () => { throw new Error('accepted_unsettled reprepared') },
      })
    } catch (error) { unsettledError = error }
    assert.match(String(unsettledError?.message || unsettledError), /accepted_unsettled blocks fallback/,
      `${label}: accepted_unsettled must still dominate fallback`)
  } finally {
    try { await runtime?.flushAndCloseAll() } catch {}
    await rm(temp, { recursive: true, force: true })
  }
}

async function assertProviderPathBehavior(source, label) {
  const runPath = compileProviderPath(source, label)
  const providerCases = [
    ['moonshot', BOUNDARIES.moonshot, 'stream-failure'],
    ['xai-responses', BOUNDARIES.xaiResponses, 'model-unavailable'],
    ['xai-legacy', BOUNDARIES.xaiLegacy, 'model-unavailable'],
    ['anthropic', BOUNDARIES.anthropic, 'retryable'],
  ]
  for (const ackMode of ['false', 'throw']) {
    for (const [provider, boundary, errorKind] of providerCases) {
      const helper = compileHelper(HELPER_CONTROL, `${label}-${provider}-${ackMode}`)
      const events = { abandon: 0, retarget: 0, recurse: 0, logs: 0 }
      const ackError = vm.runInContext("new Error('settlement write failed')", helper.context)
      helper.context.__runtime = { acknowledgeProviderView: async () => {
        if (ackMode === 'throw') throw ackError
        return false
      } }
      helper.context.__recordAppError = () => { events.logs += 1 }
      helper.context.__abandon = () => { throw new Error('helper abandon forbidden') }
      helper.context.__checkpoint = () => { throw new Error('helper checkpoint forbidden') }
      const readError = Object.assign(new Error(`${provider} reader failed`), { kind: errorKind })
      const deps = {
        onAccepted: (acceptedBoundary) => helper.fn({ delivery: {
          deliveryId: 'delivery', sessionId: 'session', provider, requestId: 'request', consumer: { model: 'model' },
        } }, acceptedBoundary),
        read: async () => { throw readError },
        abandon: async () => { events.abandon += 1 },
        retarget: async () => { events.retarget += 1 },
        recurse: async () => { events.recurse += 1; return 'retried' },
        isModelUnavailable: (error) => error?.kind === 'model-unavailable',
        isRetryable: (error) => error?.kind === 'retryable',
      }
      let thrown
      try { await runPath(provider, boundary, deps) } catch (error) { thrown = error }
      assert.equal(thrown, readError, `${label}: ${provider} ${ackMode} settlement preserves reader failure`)
      assert.deepEqual(events, { abandon: 0, retarget: 0, recurse: 0, logs: 1 },
        `${label}: ${provider} ${ackMode} accepted_unsettled forbids abandon and reissue paths`)
    }
  }

  const settledXai = { abandon: 0, retarget: 0, recurse: 0 }
  const xaiResult = await runPath('xai-responses', BOUNDARIES.xaiResponses, {
    onAccepted: async () => 'settled', read: async () => { throw Object.assign(new Error('unavailable'), { kind: 'model-unavailable' }) },
    abandon: async () => { settledXai.abandon += 1 }, retarget: async () => { settledXai.retarget += 1 },
    recurse: async () => { settledXai.recurse += 1; return 'retried' },
    isModelUnavailable: (error) => error?.kind === 'model-unavailable', isRetryable: () => false,
  })
  assert.equal(xaiResult, 'retried', `${label}: settled xAI may retain fallback`)
  assert.deepEqual(settledXai, { abandon: 0, retarget: 1, recurse: 1 }, `${label}: settled xAI fallback behavior remains available`)

  const settledAnthropic = { abandon: 0, retarget: 0, recurse: 0 }
  const anthropicResult = await runPath('anthropic', BOUNDARIES.anthropic, {
    onAccepted: async () => 'settled', read: async () => { throw Object.assign(new Error('retryable'), { kind: 'retryable' }) },
    abandon: async () => { settledAnthropic.abandon += 1 }, retarget: async () => { settledAnthropic.retarget += 1 },
    recurse: async () => { settledAnthropic.recurse += 1; return 'retried' },
    isModelUnavailable: () => false, isRetryable: (error) => error?.kind === 'retryable',
  })
  assert.equal(anthropicResult, 'retried', `${label}: settled Anthropic may retain retry`)
  assert.deepEqual(settledAnthropic, { abandon: 1, retarget: 0, recurse: 1 }, `${label}: settled Anthropic retry behavior remains available`)
}

function badLogMetadataMutation(source) {
  const file = parse(source, 'bad-log-metadata-source.ts')
  const helper = topFunction(file, HELPER)
  const call = callsNamed(helper, 'recordAppError')[0]
  const object = call?.arguments[0]
  assert.ok(object && ts.isObjectLiteralExpression(object), 'bad-log mutation needs structured recordAppError control')
  const replacement = String.raw`{
    kind: 'context-fabric-error',
    sessionId: delivery.sessionId,
    provider: delivery.provider,
    message: 'Provider accepted context, but Context Fabric settlement did not complete.',
    detail: failure,
  }`
  return source.slice(0, object.getStart(file)) + replacement + source.slice(object.getEnd())
}

function missingDetailFieldMutation(source, fieldName) {
  const file = parse(source, `missing-detail-${fieldName}.ts`)
  const helper = topFunction(file, HELPER)
  const call = callsNamed(helper, 'recordAppError')[0]
  const logObject = call?.arguments[0]
  assert.ok(logObject && ts.isObjectLiteralExpression(logObject), `detail mutation ${fieldName}: recordAppError object missing`)
  const detailValue = propertyValue(logObject, 'detail')
  assert.ok(detailValue && ts.isCallExpression(detailValue) && callPath(detailValue) === 'JSON.stringify',
    `detail mutation ${fieldName}: JSON detail missing`)
  const detailObject = detailValue.arguments[0]
  assert.ok(detailObject && ts.isObjectLiteralExpression(detailObject), `detail mutation ${fieldName}: detail object missing`)
  const property = detailObject.properties.find((item) =>
    (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item))
    && (ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name))
    && item.name.text === fieldName)
  assert.ok(property, `detail mutation ${fieldName}: required control property missing`)
  return source.slice(0, property.getStart(file)) + `${fieldName}: undefined` + source.slice(property.getEnd())
}

async function assertMutationTeeth() {
  await assertHelperBehavior(HELPER_CONTROL, 'helper-control')
  await assertBoundaryBehavior(BOUNDARY_CONTROL, 'boundary-control')
  await assertProviderPathBehavior(PROVIDER_PATH_CONTROL, 'provider-path-control')
  await assertRealRuntimeXaiRetargetRecovery(XAI_RETARGET_RECOVERY_CONTROL, 'xai-retarget-control')

  const helperMutants = [
    ['false-to-throw', HELPER_CONTROL.replace("return 'accepted_unsettled';", "throw new Error('settlement failed');")],
    ['remove-log', HELPER_CONTROL.replace(/\n\s*recordAppError\(\{[\s\S]*?\n\s*\}\);/, '')],
    ['abandon-on-false', HELPER_CONTROL.replace("return 'accepted_unsettled';", "await abandonContextFabricTurn(view);\n  return 'accepted_unsettled';")],
    ['completed-checkpoint-inside-helper', HELPER_CONTROL.replace("return 'accepted_unsettled';", "await appendContextFabricRoundCheckpoint({ status: 'completed' });\n  return 'accepted_unsettled';")],
    ['ignore-ack-boolean', HELPER_CONTROL.replace('if (acknowledged)', 'if (true)')],
    ['bad-log-metadata', badLogMetadataMutation(HELPER_CONTROL)],
  ]
  for (const [name, mutant] of helperMutants) {
    assert.notEqual(mutant, HELPER_CONTROL, `mutation ${name} must alter helper control`)
    let killed = false
    try { await assertHelperBehavior(mutant, `mutant-${name}`) } catch { killed = true }
    assert.equal(killed, true, `oracle must kill ${name}`)
    mutationsKilled += 1
  }

  for (const fieldName of SETTLEMENT_DETAIL_KEYS) {
    const mutant = missingDetailFieldMutation(HELPER_CONTROL, fieldName)
    let killed = false
    try { await assertHelperBehavior(mutant, `mutant-missing-detail-${fieldName}`) } catch { killed = true }
    assert.equal(killed, true, `oracle must kill missing detail field ${fieldName}`)
    metadataMutationsKilled += 1
  }

  const boundaryMutants = [
    ['ack-before-acceptance', BOUNDARY_CONTROL.replace("  if (!response.ok", "  await onAccepted('anthropic-messages-2xx');\n  if (!response.ok").replace("  await onAccepted('anthropic-messages-2xx');\n  const reader", '  const reader')],
    ['late-ack-only', BOUNDARY_CONTROL.replace("  await onAccepted('anthropic-messages-2xx');\n  const reader", '  const reader').replace('  await reader.read();', "  await reader.read();\n  await onAccepted('anthropic-messages-2xx');")],
  ]
  for (const [name, mutant] of boundaryMutants) {
    assert.notEqual(mutant, BOUNDARY_CONTROL, `mutation ${name} must alter boundary control`)
    let killed = false
    try { await assertBoundaryBehavior(mutant, `mutant-${name}`) } catch { killed = true }
    assert.equal(killed, true, `oracle must kill ${name}`)
    mutationsKilled += 1
  }

  assertProviderFixture(XAI_CONTROL)
  const staleXai = XAI_CONTROL
    .replace("  const runXai = (model: string) =>", "  const staleFabricView = fabricView;\n  const runXai = (model: string) =>")
    .replace('settleAcceptedContextFabricView(fabricView, boundary)', 'settleAcceptedContextFabricView(staleFabricView, boundary)')
  let staleKilled = false
  try { assertProviderFixture(staleXai) } catch { staleKilled = true }
  assert.equal(staleKilled, true, 'oracle must kill capture-stale-xAI-delivery')
  mutationsKilled += 1

  assertOpenAiIntegration(parse(OPENAI_CONTROL, 'openai-control.ts'))
  const reconnectReordered = OPENAI_CONTROL.replace(
    "        if (!providerAccepted) await abandonContextFabricTurn(fabricView);\n        if (!providerAccepted && preStreamRecoveryReissues < 1) {\n          await this.ensureThreadWithRecovery();",
    "        if (!providerAccepted && preStreamRecoveryReissues < 1) {\n          await this.ensureThreadWithRecovery();\n          if (!providerAccepted) await abandonContextFabricTurn(fabricView);",
  )
  let reorderKilled = false
  try { assertOpenAiIntegration(parse(reconnectReordered, 'mutant-reconnect-reorder.ts')) } catch { reorderKilled = true }
  assert.equal(reorderKilled, true, 'oracle must kill reconnect-reorder')
  mutationsKilled += 1

  const gateRemoved = OPENAI_CONTROL.replace('if (!providerAccepted && preStreamRecoveryReissues < 1)', 'if (preStreamRecoveryReissues < 1)')
  let gateKilled = false
  try { assertOpenAiIntegration(parse(gateRemoved, 'mutant-remove-accepted-turn-gate.ts')) } catch { gateKilled = true }
  assert.equal(gateKilled, true, 'oracle must kill remove-accepted-turn-gate')
  mutationsKilled += 1

  const providerPathMutants = [
    ['discard-callback-result', PROVIDER_PATH_CONTROL.replace(
      'settlement = await deps.onAccepted(boundary);',
      'await deps.onAccepted(boundary);',
    )],
    ['unconditional-catch-abandon', PROVIDER_PATH_CONTROL.replace(
      '  } catch (error) {\n    if (settlement',
      '  } catch (error) {\n    await deps.abandon();\n    if (settlement',
    )],
    ['unconditional-recursive-retry', PROVIDER_PATH_CONTROL.replace(
      '  } catch (error) {\n    if (settlement',
      '  } catch (error) {\n    await deps.recurse();\n    if (settlement',
    )],
    ['reset-state-before-catch-guard', PROVIDER_PATH_CONTROL.replace(
      '  } catch (error) {\n    if (settlement',
      "  } catch (error) {\n    settlement = 'none';\n    if (settlement",
    )],
    ['xai-fallback-after-accepted-unsettled', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled' && provider !== 'xai-responses' && provider !== 'xai-legacy') throw error;",
    )],
  ]
  for (const [name, mutant] of providerPathMutants) {
    assert.notEqual(mutant, PROVIDER_PATH_CONTROL, `provider-path mutation ${name} must alter control`)
    let killed = false
    try { await assertProviderPathBehavior(mutant, `mutant-${name}`) } catch { killed = true }
    assert.equal(killed, true, `oracle must kill provider-path mutant ${name}`)
    providerPathMutationsKilled += 1
  }

  const dominanceMutants = [
    ['no-op-accepted-unsettled-comparison', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled') { void settlement; }",
    )],
    ['moonshot-guard-bypass', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled' && provider !== 'moonshot') throw error;",
    )],
    ['xai-responses-guard-bypass', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled' && provider !== 'xai-responses') throw error;",
    )],
    ['xai-legacy-guard-bypass', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled' && provider !== 'xai-legacy') throw error;",
    )],
    ['anthropic-guard-bypass', PROVIDER_PATH_CONTROL.replace(
      "if (settlement === 'accepted_unsettled') throw error;",
      "if (settlement === 'accepted_unsettled' && provider !== 'anthropic') throw error;",
    )],
  ]
  for (const [name, mutant] of dominanceMutants) {
    assert.notEqual(mutant, PROVIDER_PATH_CONTROL, `dominance mutation ${name} must alter control`)
    let killed = false
    try { await assertProviderPathBehavior(mutant, `mutant-${name}`) } catch { killed = true }
    assert.equal(killed, true, `oracle must kill dominance mutant ${name}`)
    dominanceMutationsKilled += 1
  }

  const frontierOnlyRetarget = XAI_RETARGET_RECOVERY_CONTROL.replace(
    "return code === 'ENOENT'\n    || /frontier differs/i.test(message)\n    || /unknown, stale, or already settled/i.test(message);",
    'return /frontier differs/i.test(message);',
  )
  assert.notEqual(frontierOnlyRetarget, XAI_RETARGET_RECOVERY_CONTROL,
    'retarget mutation frontier-only must alter recovery control')
  let frontierOnlyKilled = false
  try { await assertRealRuntimeXaiRetargetRecovery(frontierOnlyRetarget, 'mutant-frontier-only-retarget') } catch { frontierOnlyKilled = true }
  assert.equal(frontierOnlyKilled, true, 'oracle must kill retarget mutant that only accepts /frontier differs/')
  retargetMutationsKilled += 1
}

function assertProviderFixture(source) {
  const file = parse(`${HELPER_CONTROL}\n${source}`, 'provider-fixture.ts')
  assertAcceptedBoundary(file, 'moonshotChat', BOUNDARIES.moonshot)
  assertAcceptedBoundary(file, 'xaiChat', BOUNDARIES.xaiResponses)
  assertAcceptedBoundary(file, 'xaiChatCompletionsLegacy', BOUNDARIES.xaiLegacy)
  const callClaude = topFunction(file, 'callClaudeStream')
  const xaiCall = callsNamed(callClaude, 'xaiChat')[0]
  assertDynamicSettlementCallback(objectCallback(xaiCall), 'fabricView', 'xAI fixture')
  const kimiCall = callsNamed(callClaude, 'moonshotChat')[0]
  assertDynamicSettlementCallback(objectCallback(kimiCall), 'fabricView', 'Kimi fixture')
}

async function check(name, fn) {
  checks += 1
  try { await fn() } catch (error) {
    failures.push({ name, detail: error instanceof Error ? error.message : String(error) })
  }
}

async function assertAcceptedUnsettledRestartGate() {
  assert.equal(await readFile(settlementGatePath, 'utf8').then(() => true, () => false), true,
    'electron/contextFabricSettlement.ts must exist')
  const gateSource = await readFile(settlementGatePath, 'utf8')
  const runtimeSource = await readFile(runtimePath, 'utf8')
  for (const forbidden of ['abandonProviderView(', 'release(', 'fallback(', 'reprepare(']) {
    assert.equal(gateSource.includes(forbidden), false, `accepted delivery gate must not invoke ${forbidden}`)
  }
  assert.match(gateSource, /singleflight|flights/i, 'accepted delivery gate must own per-delivery singleflight')
  const prepareStart = runtimeSource.indexOf('async prepareProviderView(')
  const quarantineCheck = runtimeSource.indexOf('isQuarantined(', prepareStart)
  const reconcileCall = runtimeSource.indexOf('reconcileProviderViewReceipt(', quarantineCheck)
  assert.ok(prepareStart >= 0 && quarantineCheck > prepareStart && reconcileCall > quarantineCheck,
    'prepareProviderView must reconcile durable quarantine before returning any provider-sendable view')
  const loaded = await bundleImport('electron/contextFabricSettlement.ts')
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-accepted-unsettled-'))
  try {
    const stateFile = path.join(temp, 'accepted-unsettled.json')
    const delivery = { deliveryId: 'delivery-restart-1', sessionId: 'session-1', requestId: 'request-1', provider: 'openai' }
    let providerSends = 0
    const acceptedUnsettled = () => {
      providerSends += 1
      return { status: 'accepted_unsettled', retrySafe: false, deliveryId: delivery.deliveryId, cause: 'disk unavailable' }
    }
    let gate = new loaded.module.AcceptedUnsettledDeliveryGate({ stateFile, bootId: 'boot-1' })
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => gate.settleAccepted(delivery, async () => {
      await new Promise((resolve) => setImmediate(resolve))
      return acceptedUnsettled()
    })))
    for (let attempt = 0; attempt < concurrent.length; attempt += 1) {
      const receipt = concurrent[attempt]
      assert.equal(receipt.status, 'accepted_unsettled', `attempt ${attempt + 1}: stays quarantined`)
      assert.equal(receipt.retrySafe, false, `attempt ${attempt + 1}: never provider-retry safe`)
      assert.equal(receipt.deliveryId, delivery.deliveryId, `attempt ${attempt + 1}: exact typed delivery identity`)
    }
    assert.equal(providerSends, 1, 'five concurrent scheduler attempts invoke provider send exactly once')

    gate = new loaded.module.AcceptedUnsettledDeliveryGate({ stateFile, bootId: 'boot-2' })
    const afterRestart = await gate.settleAccepted(delivery, acceptedUnsettled)
    assert.equal(afterRestart.status, 'accepted_unsettled', 'restart reloads durable quarantine')
    assert.equal(providerSends, 1, 'restart reconcile cannot reissue accepted provider delivery')

    let reconcileCalls = 0
    const reconciled = await gate.reconcile(delivery, async () => {
      reconcileCalls += 1
      return { status: 'acked', retrySafe: false, deliveryId: delivery.deliveryId }
    })
    assert.equal(reconciled.status, 'acked', 'reconcile settles the exact quarantined delivery')
    assert.equal(reconcileCalls, 1, 'reconcile callback runs once')
    assert.equal(gate.isQuarantined(delivery.deliveryId), false, 'reconciled delivery leaves quarantine')

    let continued = 0
    const next = await gate.settleAccepted(delivery, async () => {
      continued += 1
      return { status: 'acked', retrySafe: false, deliveryId: delivery.deliveryId }
    })
    assert.equal(next.status, 'acked', 'reconciled delivery can continue')
    assert.equal(continued, 1, 'post-reconcile settlement executes once')
  } finally {
    await loaded.dispose()
    await rm(temp, { recursive: true, force: true })
  }
}

await check('oracle mutation controls', assertMutationTeeth)

const productionHelper = topFunction(mainAst, HELPER)
await check('production extracted settlement behavior', async () => {
  assert.ok(productionHelper?.body, `${HELPER} is absent from electron/main.ts`)
  const source = productionHelper.getText(mainAst)
  await assertHelperBehavior(source, 'production-helper')
  await assertPreparedPageSurvivesFalseAck(source)
})

await check('production ACK Boolean ownership', async () => {
  assertAckOwnership(mainAst, 'production')
})

await check('accepted-unsettled five-retry restart quarantine', assertAcceptedUnsettledRestartGate)

await check('production provider acceptance integration', async () => {
  assertProviderIntegration(mainSource)
})

const sourceHash = createHash('sha256').update(await readFile(import.meta.filename)).digest('hex')
if (failures.length) {
  console.error(`check:context-fabric-main-settlement RED (${failures.length} of ${checks} checks failed; ${mutationsKilled}/11 named mutations killed; ${metadataMutationsKilled}/${SETTLEMENT_DETAIL_KEYS.length} detail-field mutations killed; ${providerPathMutationsKilled}/5 provider-path mutations killed; ${dominanceMutationsKilled}/5 dominance mutations killed; ${retargetMutationsKilled}/1 retarget mutations killed; sha256 ${sourceHash})`)
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.detail}`)
  process.exit(1)
}

console.log(`check:context-fabric-main-settlement passed (${checks} checks; ${mutationsKilled}/11 named mutations killed; ${metadataMutationsKilled}/${SETTLEMENT_DETAIL_KEYS.length} detail-field mutations killed; ${providerPathMutationsKilled}/5 provider-path mutations killed; ${dominanceMutationsKilled}/5 dominance mutations killed; ${retargetMutationsKilled}/1 retarget mutations killed; sha256 ${sourceHash})`)
