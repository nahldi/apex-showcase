import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import tsPackage from 'typescript'
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs'

const ts = tsPackage.default ?? tsPackage
const repoRoot = path.resolve(import.meta.dirname, '..')
const corePath = path.join(repoRoot, 'electron', 'contextFabric.ts')
const runtimePath = path.join(repoRoot, 'electron', 'contextFabricRuntime.ts')
const settlementPath = path.join(repoRoot, 'electron', 'contextFabricSettlement.ts')
const substringPrefilterPath = path.join(repoRoot, 'electron', 'substringPrefilter.ts')
const turnTerminalPath = path.join(repoRoot, 'electron', 'turnTerminal.ts')
const toolBudgetPath = path.join(repoRoot, 'electron', 'toolResultBudget.ts')
const toolImageResultPath = path.join(repoRoot, 'electron', 'toolImageResult.ts')
const secretMaskPath = path.join(repoRoot, 'src', 'lib', 'secretMask.ts')
const mainPath = path.join(repoRoot, 'electron', 'main.ts')
const workDir = await mkdtemp(path.join(os.tmpdir(), 'apex-context-fabric-integration-'))
writeApexTransientOwnershipManifest(workDir)

const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const parseFabricBlock = (block) => JSON.parse(
  block.slice('<context_fabric>\n'.length, -'\n</context_fabric>'.length),
)
const sessionDirectoryName = (sessionId) => {
  const readable = sessionId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'session'
  return readable + '-' + sha256(sessionId).slice(0, 12)
}

const transpile = (source, fileName) => {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax: true,
    },
    fileName,
    reportDiagnostics: true,
  })
  const errors = (output.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  assert.deepEqual(errors, [], fileName + ' must transpile')
  return output.outputText
}

let loadSequence = 0
const loadRuntime = async (label, mutateRuntime = (source) => source, mutateCore = (source) => source) => {
  const moduleDir = path.join(workDir, `module-${loadSequence++}-${label}`)
  await import('node:fs/promises').then(({ mkdir }) => mkdir(moduleDir, { recursive: true }))
  const coreSource = mutateCore((await readFile(corePath, 'utf8')).replace(/\r\n/g, '\n'))
  const runtimeSource = mutateRuntime((await readFile(runtimePath, 'utf8')).replace(/\r\n/g, '\n'))
  const coreOutput = transpile(coreSource, corePath).replace(
    /from ['"]\.\/substringPrefilter(?:\.js)?['"]/g,
    "from './substringPrefilter.mjs'",
  )
  await writeFile(path.join(moduleDir, 'contextFabric.mjs'), coreOutput, 'utf8')
  await writeFile(path.join(moduleDir, 'substringPrefilter.mjs'), transpile(
    (await readFile(substringPrefilterPath, 'utf8')).replace(/\r\n/g, '\n'), substringPrefilterPath,
  ), 'utf8')
  await writeFile(path.join(moduleDir, 'turnTerminal.mjs'), transpile(
    (await readFile(turnTerminalPath, 'utf8')).replace(/\r\n/g, '\n'), turnTerminalPath,
  ), 'utf8')
  await writeFile(path.join(moduleDir, 'toolImageResult.mjs'), transpile((await readFile(toolImageResultPath, 'utf8')).replace(/\r\n/g, '\n'), toolImageResultPath), 'utf8')
  const toolBudgetOutput = transpile((await readFile(toolBudgetPath, 'utf8')).replace(/\r\n/g, '\n'), toolBudgetPath).replace(
    /from ['"]\.\/toolImageResult\.js['"]/g,
    "from './toolImageResult.mjs'",
  )
  await writeFile(path.join(moduleDir, 'toolResultBudget.mjs'), toolBudgetOutput, 'utf8')
  await writeFile(path.join(moduleDir, 'secretMask.mjs'), transpile((await readFile(secretMaskPath, 'utf8')).replace(/\r\n/g, '\n'), secretMaskPath), 'utf8')
  await writeFile(path.join(moduleDir, 'contextFabricSettlement.mjs'), transpile(
    (await readFile(settlementPath, 'utf8')).replace(/\r\n/g, '\n'), settlementPath,
  ), 'utf8')
  const runtimeOutput = transpile(runtimeSource, runtimePath)
    .replace(/from ['"]\.\/contextFabric\.js['"]/g, "from './contextFabric.mjs'")
    .replace(/from ['"]\.\/contextFabricSettlement\.js['"]/g, "from './contextFabricSettlement.mjs'")
    .replace(/from ['"]\.\/toolImageResult\.js['"]/g, "from './toolImageResult.mjs'")
    .replace(/from ['"]\.\/turnTerminal\.js['"]/g, "from './turnTerminal.mjs'")
  const runtimeModule = path.join(moduleDir, 'contextFabricRuntime.mjs')
  await writeFile(runtimeModule, runtimeOutput, 'utf8')
  return {
    ...await import(pathToFileURL(runtimeModule).href + '?oracle=' + Date.now()),
    ...await import(pathToFileURL(path.join(moduleDir, 'toolResultBudget.mjs')).href + '?oracle=' + Date.now()),
    ...await import(pathToFileURL(path.join(moduleDir, 'secretMask.mjs')).href + '?oracle=' + Date.now()),
  }
}

const forceLegacyProtocolForBranchCoverage = (source) => {
  const anchor = 'if (this.protocolVersion === CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION) {'
  assert.equal(source.split(anchor).length, 2, 'legacy branch coverage gate must occur exactly once')
  return source.replace(anchor, 'if (false) {')
}

const readTreeText = async (dir) => {
  const chunks = []
  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name)
      if (entry.isDirectory()) await walk(target)
      else chunks.push((await readFile(target, 'utf8')).replace(/\r\n/g, '\n'))
    }
  }
  await walk(dir)
  return chunks.join('\n')
}

const runPrimary = async (loaded, rootDir) => {
  const {
    ContextFabricRuntime,
    buildContextFabricProviderProfile,
    normalizeContextFabricReceiptResult,
    selectBoundedContextFabricHistory,
    shouldBoundProviderHistoryForFabric,
    budgetToolResult,
    maskSecrets,
  } = loaded
  assert.equal(typeof ContextFabricRuntime, 'function')
  assert.equal(typeof buildContextFabricProviderProfile, 'function')
  assert.equal(typeof normalizeContextFabricReceiptResult, 'function')
  assert.equal(typeof selectBoundedContextFabricHistory, 'function')
  assert.equal(typeof shouldBoundProviderHistoryForFabric, 'function')
  let runtime = new ContextFabricRuntime({
    rootDir,
    maxProviderViewChars: 4_096,
    snapshotContextUsageRatio: 0.55,
  })
  const sessionId = 'session-integration'
  const oldLongGoal = `OLD_LONG_GOAL_SENTINEL_${'g'.repeat(64)}`
  await runtime.appendUserIntent(sessionId, {
    requestId: 'request-1',
    text: 'Preserve this request across providers and restarts.',
  })
  assert.equal(await runtime.hasTrustworthyState(sessionId), false, 'a lone bootstrap intent cannot replace legacy history')
  await runtime.appendAssistantCheckpoint(sessionId, {
    requestId: 'request-1',
    status: 'interrupted',
    text: 'Continue from the durable interrupted checkpoint.',
    openLoops: ['Continue from the durable interrupted checkpoint.', oldLongGoal],
  })
  assert.equal(await runtime.hasTrustworthyState(sessionId), true, 'a durable checkpoint makes Fabric authoritative')

  const providerCases = [
    ['anthropic', 'claude-opus-5'],
    ['openai', 'gpt-5.6-sol'],
    ['xai', 'grok-4.3'],
    ['moonshot', 'kimi-k3'],
  ]
  for (const [provider, model] of providerCases) {
    const prepared = await runtime.prepareProviderView(
      sessionId,
      buildContextFabricProviderProfile(provider, model),
      { requestId: `request-${provider}`, recentDialogue: [{ role: 'user', text: 'tiny recent window' }] },
    )
    assert.equal(prepared.available, true, `${provider}: Fabric available`)
    assert.ok(prepared.block.startsWith('<context_fabric>'), `${provider}: delimited block`)
    assert.ok(prepared.block.endsWith('</context_fabric>'), `${provider}: closed block`)
    assert.ok(prepared.block.length <= 4_096, `${provider}: bounded profile view`)
    assert.match(prepared.block, /interrupted checkpoint/i, `${provider}: active interruption retained`)
    await runtime.acknowledgeProviderView(prepared.delivery)
  }

  const openAi = buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
  await runtime.appendCursorEvent(sessionId, {
    requestId: 'request-2',
    kind: 'provider',
    text: 'delta delivered exactly once',
  })
  const first = await runtime.prepareProviderView(sessionId, openAi, { requestId: 'request-2', recentDialogue: [] })
  assert.match(first.block, /delta delivered exactly once/)
  const rejectedRetry = await runtime.prepareProviderView(sessionId, openAi, { requestId: 'request-2', recentDialogue: [] })
  assert.equal(rejectedRetry.block, first.block, 'rejected attempt redelivers the same delta')
  assert.deepEqual(rejectedRetry.delivery, first.delivery, 'rejected attempt keeps exact cursor token')
  await runtime.acknowledgeProviderView(rejectedRetry.delivery)
  const resumed = await runtime.prepareProviderView(sessionId, openAi, { requestId: 'request-3', recentDialogue: [] })
  assert.equal(resumed.block, '', 'ordinary resumed second turn sends no unchanged Fabric block')

  const currentPrompt = 'CURRENT_NATIVE_PROMPT_MUST_NOT_ECHO'
  await runtime.appendCursorEvent(sessionId, {
    requestId: 'request-later-delta',
    kind: 'provider',
    text: 'LATER_SEMANTIC_DELTA_SENTINEL',
  })
  await runtime.appendUserIntent(sessionId, { requestId: 'request-later-delta', text: currentPrompt })
  const laterDelta = await runtime.prepareProviderView(sessionId, openAi, {
    requestId: 'request-later-delta',
    recentDialogue: [{ role: 'user', text: oldLongGoal }],
  })
  assert.match(laterDelta.block, /LATER_SEMANTIC_DELTA_SENTINEL/, 'later OpenAI turn sends its semantic delta')
  assert.ok(!laterDelta.block.includes('OLD_LONG_GOAL_SENTINEL'), 'later OpenAI delta omits old stable truth and dialogue')
  assert.ok(!laterDelta.block.includes(currentPrompt), 'later OpenAI delta does not echo the active prompt')
  assert.ok(laterDelta.delivery, 'later OpenAI delta returns an ACK token')
  const laterThrough = laterDelta.delivery.throughInclusive
  assert.equal(await runtime.acknowledgeProviderView(laterDelta.delivery), true, 'later OpenAI delta ACK advances')
  const afterLaterAck = await runtime.prepareProviderView(sessionId, openAi, {
    requestId: 'request-after-later-ack',
    recentDialogue: [],
  })
  assert.equal(afterLaterAck.block, '', 'later OpenAI delta is absent after ACK')
  assert.equal(afterLaterAck.delivery, undefined, 'ACKed OpenAI delta does not invent another delivery')

  const rawTranscript = `RAW_60K_SENTINEL_${'x'.repeat(60_000)}`
  const statelessMessages = [
    { role: 'user', content: 'older request' },
    { role: 'assistant', content: rawTranscript },
    { role: 'user', content: 'active stateless request' },
  ]
  const boundedSecond = selectBoundedContextFabricHistory(statelessMessages)
  const boundedThird = selectBoundedContextFabricHistory(statelessMessages)
  assert.ok(JSON.stringify(boundedSecond).length < 8_000, '60k stateless transcript is bounded on second turn')
  assert.ok(JSON.stringify(boundedThird).length < 8_000, '60k stateless transcript is bounded on third turn')
  assert.ok(!JSON.stringify(boundedSecond).includes('RAW_60K_SENTINEL'), 'bounded stateless history excludes raw transcript')

  const anthropic = buildContextFabricProviderProfile('anthropic', 'claude-opus-5')
  const statelessSecond = await runtime.prepareProviderView(sessionId, anthropic, {
    requestId: 'request-stateless-2',
    recentDialogue: boundedSecond.map((message) => ({ role: message.role, text: String(message.content) })),
  })
  const statelessSecondView = parseFabricBlock(statelessSecond.block)
  assert.equal(shouldBoundProviderHistoryForFabric(statelessSecond), true, 'stateless second turn remains bounded')
  assert.ok(
    statelessSecondView.stableTruth && typeof statelessSecondView.stableTruth === 'object',
    'bounded stable-truth projection appears on stateless second turn',
  )
  assert.match(statelessSecond.block, /delta delivered exactly once/, 'stateless provider receives its undelivered delta')
  assert.equal(await runtime.acknowledgeProviderView(statelessSecond.delivery), true, 'stateless second ACK advances')
  assert.ok(
    statelessSecond.delivery.throughInclusive > (statelessSecondView.deltaEvents.at(-1)?.seq ?? 0),
    'accepted stable-truth atoms advance the contiguous semantic frontier beyond the truncated delta page',
  )

  const statelessThird = await runtime.prepareProviderView(sessionId, anthropic, {
    requestId: 'request-stateless-3',
    recentDialogue: boundedThird.map((message) => ({ role: message.role, text: String(message.content) })),
  })
  const statelessThirdView = parseFabricBlock(statelessThird.block)
  assert.equal(shouldBoundProviderHistoryForFabric(statelessThird), true, 'stateless third turn remains bounded')
  assert.deepEqual(
    statelessThirdView.stableTruth,
    statelessSecondView.stableTruth,
    'the full bounded stable-truth projection repeats on every stateless turn',
  )
  assert.deepEqual(statelessThirdView.deltaEvents, [], 'ACKed stateless delta does not repeat')
  assert.equal(statelessThird.delivery, undefined, 'stable-truth resend does not invent a cursor ACK')

  await runtime.appendUserIntent(sessionId, {
    requestId: 'request-current-only',
    text: 'CURRENT_ONLY_INTENT_MUST_NOT_ECHO',
  })
  const currentOnly = await runtime.prepareProviderView(sessionId, openAi, {
    requestId: 'request-current-only',
    recentDialogue: [],
  })
  assert.equal(currentOnly.block, '', 'an only-current-intent OpenAI page has no visible Fabric block')
  assert.ok(currentOnly.delivery, 'an only-current-intent OpenAI page still returns an ACK token')
  assert.ok(currentOnly.delivery.throughInclusive > laterThrough, 'only-current-intent delivery advances through its sequence')
  assert.equal(await runtime.acknowledgeProviderView(currentOnly.delivery), true, 'only-current-intent acceptance advances the cursor')

  const toolRoundMessages = [
    { role: 'user', content: rawTranscript },
    { role: 'assistant', content: 'old answer' },
    { role: 'user', content: 'active tool request' },
    ...Array.from({ length: 8 }, (_, index) => index % 2 === 0
      ? { role: 'assistant', content: [{ type: 'tool_use', id: `tool-${index}`, name: 'probe', input: { index } }] }
      : { role: 'user', content: [{ type: 'tool_result', tool_use_id: `tool-${index - 1}`, content: `result-${index}` }] }),
  ]
  assert.deepEqual(
    selectBoundedContextFabricHistory(toolRoundMessages),
    toolRoundMessages.slice(2),
    'all tool-round messages from the active request stay intact',
  )
  const newThread = await runtime.prepareProviderView(sessionId, openAi, {
    requestId: 'request-new-thread',
    recentDialogue: [{ role: 'user', text: rawTranscript }],
    forceReplay: true,
  })
  assert.ok(newThread.block.length <= 4_096, 'new native thread Fabric view remains bounded')
  assert.ok(!newThread.block.includes(rawTranscript), 'new native thread never replays raw 60k history')
  assert.match(newThread.block, /interrupted checkpoint/i)
  assert.match(newThread.block, /OLD_LONG_GOAL_SENTINEL/, 'forceReplay sends full stable truth')

  let executions = 0
  const execute = async () => `mutated once #${++executions}`
  const identity = {
    requestId: 'request-tool',
    toolCallId: 'call-1',
    toolName: 'fake_mutation',
    args: { value: 1 },
  }
  const firstTool = await runtime.executeToolExactlyOnce(sessionId, identity, execute)
  const duplicate = await runtime.executeToolExactlyOnce(sessionId, identity, execute)
  assert.equal(duplicate, firstTool, 'duplicate mutating fake tool returns stored receipt')
  assert.equal(executions, 1, 'duplicate mutating fake tool executes once')
  await assert.rejects(
    runtime.executeToolExactlyOnce(sessionId, { ...identity, args: { value: 2 } }, execute),
    /identity|digest|mismatch/i,
    'args mismatch cannot reuse the prior receipt',
  )
  assert.equal(executions, 1, 'args mismatch fails before execution')

  const receiptSafetySession = 'receipt-safety'
  const quotedSecret = 'fake password with quoted spaces'
  const rawSentinelToken = 'CONTEXT_FABRIC_RAW_SENTINEL_'
  const rawSentinel = rawSentinelToken.repeat(8_000).slice(0, 200_000)
  const spillDir = path.join(rootDir, 'receipt-spill-outside-session')
  const normalizeReceipt = (raw) => normalizeContextFabricReceiptResult(
    raw,
    (text) => maskSecrets(text).masked,
    (masked) => budgetToolResult(masked, {
      maxChars: 16_000,
      toolName: 'context-fabric-receipt',
      spillDir,
    }).text,
  )
  const receiptRuntime = new ContextFabricRuntime({
    rootDir,
    sanitizeToolResult: (result) => result,
  })
  let unsafeExecutions = 0
  const unsafeIdentity = {
    requestId: 'request-sensitive-tool',
    toolCallId: 'call-sensitive-tool',
    toolName: 'fake_sensitive_tool',
    args: { value: 1 },
  }
  const unsafeRaw = `error: password = "${quotedSecret}"\n${rawSentinel}`
  const normalizedFirst = await receiptRuntime.executeToolExactlyOnce(
    receiptSafetySession,
    unsafeIdentity,
    async () => {
      unsafeExecutions++
      return normalizeReceipt(unsafeRaw)
    },
  )
  const normalizedReplay = await receiptRuntime.executeToolExactlyOnce(
    receiptSafetySession,
    unsafeIdentity,
    async () => {
      unsafeExecutions++
      return 'must not execute'
    },
  )
  assert.equal(unsafeExecutions, 1, 'sensitive fake tool executes exactly once')
  assert.equal(normalizedReplay, normalizedFirst, 'receipt replay is byte-identical to the first normalized error result')
  assert.match(normalizedFirst, /^error:/i, 'resolved error remains an error after normalization')
  assert.ok(!normalizedFirst.includes(quotedSecret), 'replayed resolved error is redacted')
  assert.ok(normalizedFirst.length <= 16_000, 'normalized error receipt stays within the provider inline bound')
  const receiptSessionDir = path.join(rootDir, sessionDirectoryName(receiptSafetySession))
  const receiptTree = await readTreeText(receiptSessionDir)
  assert.ok(!receiptTree.includes(quotedSecret), 'quoted secret never reaches the Context Fabric session directory')
  assert.ok(!receiptTree.includes(rawSentinel), 'the unbounded 200k sentinel never reaches the Context Fabric session directory')
  const receiptFiles = await readdir(path.join(receiptSessionDir, 'receipts'))
  const receiptEnvelope = JSON.parse((await readFile(path.join(receiptSessionDir, 'receipts', receiptFiles[0]), 'utf8')).replace(/\r\n/g, '\n'))
  assert.equal(receiptEnvelope.result, normalizedFirst, 'receipt sidecar stores the exact normalized result')
  assert.equal(receiptEnvelope.status, 'failed', 'resolved error is terminal but not mislabeled as a successful side effect')
  assert.ok(String(receiptEnvelope.result).length <= 16_000, 'stored sidecar result stays within the inline bound')
  const spillTree = await readTreeText(spillDir)
  assert.ok(!spillTree.includes(quotedSecret), 'spill artifact contains masked content, never the secret')
  await receiptRuntime.flushAndCloseAll()

  await runtime.noteContextUsage(sessionId, 0.58)
  await runtime.flushAndCloseAll()

  const sessionDir = path.join(rootDir, sessionDirectoryName(sessionId))
  const snapshotPath = path.join(sessionDir, 'snapshot-v1.json')
  await stat(snapshotPath)
  await writeFile(snapshotPath, '{"corrupt":true}\n', 'utf8')

  runtime = new ContextFabricRuntime({
    rootDir,
    maxProviderViewChars: 4_096,
    snapshotContextUsageRatio: 0.55,
  })
  const restarted = await runtime.prepareProviderView(
    sessionId,
    buildContextFabricProviderProfile('xai', 'grok-4.3'),
    { requestId: 'request-restart', recentDialogue: [], forceReplay: true },
  )
  assert.match(restarted.block, /interrupted checkpoint/i, 'interrupted checkpoint survives restart')
  assert.match(restarted.block, /mutated once/i, 'snapshot corruption replays authoritative ledger receipts')
  await runtime.flushAndCloseAll()

  const ledger = (await Promise.all(
    (await import('node:fs/promises').then(({ readdir }) => readdir(sessionDir)))
      .filter((name) => /^events-\d+\.jsonl$/.test(name))
      .map((name) => readFile(path.join(sessionDir, name), 'utf8')),
  )).join('\n')
  assert.match(ledger, /assistant_checkpoint/, 'close flushes semantic checkpoint')
  assert.match(ledger, /completed_tool_receipt/, 'tool receipt is durable before the next provider round')
}

const assertDurableSourceTimeOwnership = async (loaded, rootDir, runtimeSource) => {
  const { ContextFabricRuntime } = loaded
  const sessionId = 'durable-source-time-runtime'
  let runtime = new ContextFabricRuntime({ rootDir })
  const capturedAnchors = runtime.sourceTimeAnchors
  assert.equal(await runtime.appendUserIntent(sessionId, {
    requestId: 'durable-source-time-request',
    text: 'Durable source identity must survive runtime restart.',
  }), true)
  await runtime.commitSessionDeletion(sessionId, {
    deletionId: 'delete-durable-source-time-runtime',
    userDataDir: rootDir,
    scope: { kind: 'session', sessionId },
    allAtoms: true,
    replicas: [],
    policyVersion: 'context-fabric-test-v1',
  })
  if (capturedAnchors instanceof Map) {
    assert.equal(capturedAnchors.size, 0, 'session deletion must clear any runtime source-time residue')
  }
  assert.equal(Object.hasOwn(runtime, 'sourceTimeAnchors'), false,
    'durable ledger identity must not depend on an in-memory sourceTimeAnchors map')
  assert.equal(runtimeSource.includes(String.fromCharCode(0)), false,
    'runtime TypeScript source must contain no literal NUL byte')
  await runtime.flushAndCloseAll()

  const restartSession = 'durable-source-time-restart'
  runtime = new ContextFabricRuntime({ rootDir })
  const boundary = {
    requestId: 'durable-source-time-restart-request',
    text: 'Identical appendUserIntent must remain idempotent across runtime restart.',
  }
  assert.equal(await runtime.appendUserIntent(restartSession, boundary), true)
  await runtime.flushAndCloseAll()
  const sessionDir = path.join(rootDir, sessionDirectoryName(restartSession))
  const segmentName = (await readdir(sessionDir)).find((name) => /^events-\d+\.jsonl$/.test(name))
  assert.ok(segmentName, 'restart fixture must persist a ledger segment')
  const firstLine = ((await readFile(path.join(sessionDir, segmentName), 'utf8')).replace(/\r\n/g, '\n')).trim().split('\n')[0]
  const firstSourceTime = Date.parse(JSON.parse(firstLine).sourceTime)
  while (Date.now() <= firstSourceTime) await new Promise((resolve) => setTimeout(resolve, 1))
  runtime = new ContextFabricRuntime({ rootDir })
  assert.equal(await runtime.appendUserIntent(restartSession, boundary), true,
    'identical appendUserIntent must succeed after flush, close, and reopen')
  await runtime.flushAndCloseAll()
}

const assertDefaultV2Integration = async (loaded, rootDir) => {
  const { ContextFabricRuntime, buildContextFabricProviderProfile } = loaded
  const runtime = new ContextFabricRuntime({ rootDir })
  assert.equal(runtime.maxProviderViewChars, 8_000, 'default legacy view configuration remains 8,000')
  assert.equal(runtime.protocolVersion, 2, 'delivery protocol v2 is the explicit production default')
  try {
    await runtime.appendUserIntent('default-v2-integration', {
      requestId: 'default-v2-root',
      text: `Default v2 integration ${'\u{1F600}'.repeat(120)}`,
      constraints: Array.from({ length: 64 }, (_, index) => `default-v2-${index}`),
    })
    for (const [provider, model] of [
      ['anthropic', 'claude-opus-5'],
      ['openai', 'gpt-5.6-sol'],
      ['xai', 'grok-4.3'],
      ['moonshot', 'kimi-k3'],
    ]) {
      const prepared = await runtime.prepareProviderView(
        'default-v2-integration',
        buildContextFabricProviderProfile(provider, model),
        { requestId: `default-v2-${provider}`, forceReplay: true },
      )
      assert.equal(prepared.available, true, `${provider}: default v2 remains available`)
      assert.equal(prepared.delivery?.protocolVersion, 2, `${provider}: default delivery is v2`)
      assert.equal(parseFabricBlock(prepared.block).v, 2, `${provider}: final wire identifies v2`)
      assert.ok(Buffer.byteLength(prepared.block, 'utf8') <= 1_024,
        `${provider}: v2 final wire stays within 1,024 UTF-8 bytes`)
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
        `${provider}: v2 delivery remains acknowledgeable`)
    }
  } finally {
    await runtime.flushAndCloseAll()
  }
}

const assertLivePackagedRegressions = async (loaded, rootDir) => {
  const { ContextFabricRuntime, buildContextFabricProviderProfile } = loaded
  const failures = []
  const capture = async (label, run) => {
    try {
      await run()
    } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  await capture('assistant history survives provider switch', async () => {
    const errors = []
    const runtime = new ContextFabricRuntime({
      rootDir: path.join(rootDir, 'provider-switch'),
      onError: (error) => errors.push(String(error?.message ?? error)),
    })
    try {
      const dialogue = [{ role: 'assistant', text: 'same committed assistant history', sourceTime: '2026-08-11T20:00:00.000Z' }]
      const anthropic = buildContextFabricProviderProfile('anthropic', 'claude-opus-5')
      const openai = buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
      const first = await runtime.prepareProviderView('provider-switch', anthropic, { requestId: 'a1', recentDialogue: dialogue })
      const repeated = await runtime.prepareProviderView('provider-switch', anthropic, { requestId: 'a2', recentDialogue: dialogue })
      const switched = await runtime.prepareProviderView('provider-switch', openai, { requestId: 'o1', recentDialogue: dialogue })
      assert.equal(first.available && repeated.available, true, 'same-provider bootstrap control remains available')
      assert.equal(switched.available, true, 'provider switch must not collide one assistant-history identity with provider-specific content')
      assert.equal(errors.some((message) => message.includes('atom identity/content collision for sourceEventId')), false,
        'provider switch must not report a source identity collision')
    } finally {
      await runtime.flushAndCloseAll()
    }
  })

  for (const [provider, model] of [
    ['anthropic', 'claude-opus-5'],
    ['openai', 'gpt-5.6-sol'],
  ]) {
    await capture(`${provider} ACK survives in-flight canonical append`, async () => {
      const runtime = new ContextFabricRuntime({ rootDir: path.join(rootDir, `in-flight-${provider}`) })
      try {
        const sessionId = `in-flight-${provider}`
                                                                              
                                                                                
                                                                              
        for (let index = 0; index < 132; index += 1) {
          assert.equal(await runtime.appendUserIntent(sessionId, {
            requestId: `seed-${index}`,
            text: `prepare immutable page ${index}`,
          }), true, `${provider}: debt seed ${index} appends`)
        }
        const prepared = await runtime.prepareProviderView(
          sessionId,
          buildContextFabricProviderProfile(provider, model),
          { requestId: 'r1', recentDialogue: [] },
        )
        assert.ok(prepared.delivery, `${provider}: fixture prepares a delivery`)
        await runtime.appendAssistantCheckpoint(sessionId, {
          requestId: 'concurrent',
          status: 'interrupted',
          text: 'canonical append while provider request is in flight',
        })
        assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true,
          `${provider}: ACK validates against its saved scanSeq instead of future atoms`)
      } finally {
        await runtime.flushAndCloseAll()
      }
    })
  }

  assert.deepEqual(failures, [], `live packaged Context Fabric regressions:\n${failures.join('\n')}`)
}

const assertQuarantineUpgradeRecovery = async (broken, fixed, rootDir) => {
  const profile = broken.buildContextFabricProviderProfile('anthropic', 'claude-opus-5')
  const sessionId = 'quarantine-upgrade'
  const brokenRuntime = new broken.ContextFabricRuntime({ rootDir })
  let acceptedPage
  try {
    for (let index = 0; index < 132; index += 1) {
      assert.equal(await brokenRuntime.appendUserIntent(sessionId, {
        requestId: `seed-${index}`,
        text: `upgrade debt ${index}`,
      }), true)
    }
    acceptedPage = await brokenRuntime.prepareProviderView(sessionId, profile, { requestId: 'upgrade', recentDialogue: [] })
    assert.ok(acceptedPage.delivery, 'old runtime prepares the accepted page')
    await brokenRuntime.appendAssistantCheckpoint(sessionId, {
      requestId: 'after-prepare',
      status: 'interrupted',
      text: 'arrived while old provider request was in flight',
    })
    const rejected = await brokenRuntime.acknowledgeProviderViewReceipt(acceptedPage.delivery)
    assert.equal(rejected.status, 'accepted_unsettled', 'old runtime reproduces the persisted quarantine')
  } finally {
    await brokenRuntime.flushAndCloseAll()
  }

  const quarantinedBefore = JSON.parse((await readFile(path.join(rootDir, 'accepted-unsettled-deliveries.json'), 'utf8')).replace(/\r\n/g, '\n'))
  assert.equal(quarantinedBefore.rows.length, 1, 'old accepted page is durable before upgrade')
  const priorTuple = parseFabricBlock(acceptedPage.block).p[0]

  const fixedRuntime = new fixed.ContextFabricRuntime({ rootDir })
  try {
    const recovered = await fixedRuntime.prepareProviderView(sessionId, profile, { requestId: 'upgrade', recentDialogue: [] })
    assert.equal(recovered.available, true, 'fixed runtime reconciles locally before preparing more provider input')
    assert.notEqual(recovered.delivery?.deliveryId, acceptedPage.delivery.deliveryId, 'fixed runtime never reissues the accepted delivery')
    const nextTuple = parseFabricBlock(recovered.block).p[0]
    assert.ok(
      nextTuple[0] !== priorTuple[0] || Number(nextTuple[1]) > Number(priorTuple[1]),
      'fixed runtime advances the atom or UTF-8 offset instead of restarting the old page',
    )
    const quarantinedAfter = JSON.parse((await readFile(path.join(rootDir, 'accepted-unsettled-deliveries.json'), 'utf8')).replace(/\r\n/g, '\n'))
    assert.deepEqual(quarantinedAfter.rows, [], 'successful local reconciliation removes the durable quarantine row')
  } finally {
    await fixedRuntime.flushAndCloseAll()
  }
}

const assertResolvedReceiptNormalizer = (source) => {
  const start = source.indexOf('function normalizeContextFabricSuccessfulToolResult(')
  const end = source.indexOf('function toolFailed(', start)
  const normalizer = start >= 0 && end > start ? source.slice(start, end) : ''
  assert.ok(
    normalizer.includes('(text) => maskSecrets(text)')
      && normalizer.includes("budgetLiveToolResultText(maskedText, 'context-fabric-receipt')")
      && !normalizer.includes('return result;'),
    'every resolved Context Fabric result is masked and bounded before durable receipt persistence',
  )
}

const assertProviderOwnedContextFabricWire = (source) => {
  const callStart = source.indexOf('async function callClaudeStream(')
  const callEnd = source.indexOf('function midStreamRetryNotice(', callStart)
  assert.ok(callStart >= 0 && callEnd > callStart, 'callClaudeStream provider-owned wire boundary exists')
  const callSource = source.slice(callStart, callEnd)
  const nativePrepare = source.lastIndexOf('const fabricView = await prepareContextFabricTurn(', callStart)
  const nativeSource = source.slice(nativePrepare, nativePrepare + 4_000)
  assert.ok(
    callSource.includes('payload = withContextFabricSystemContext(payload, fabricView.block)')
      && !callSource.includes('injectContextFabricBlock(messages, fabricView.block)'),
    'Anthropic, xAI, and Moonshot carry Fabric only through provider-owned system context',
  )
  assert.ok(
    nativeSource.includes("'apex.context_fabric': { value: fabricView.block, kind: 'application' }")
      && nativeSource.includes('additionalContext:')
      && !nativeSource.includes("...(fabricView.block ? [{ type: 'text', text: fabricView.block"),
    'OpenAI carries Fabric through app-server application context, never turn/start user input',
  )
}

const assertMainRuntimeWiring = async () => {
  const source = (await readFile(mainPath, 'utf8')).replace(/\r\n/g, '\n')
  assertProviderOwnedContextFabricWire(source)
  const callStart = source.indexOf('async function callClaudeStream(')
  const callEnd = source.indexOf('function midStreamRetryNotice(', callStart)
  assert.ok(callStart >= 0 && callEnd > callStart, 'callClaudeStream integration boundary exists')
  const callSource = source.slice(callStart, callEnd)
  const openAiStart = callSource.indexOf("if (routedProvider === 'openai')")
  const xaiStart = callSource.indexOf("if (routedProvider === 'xai')")
  const moonshotStart = callSource.indexOf("if (routedProvider === 'moonshot' || routedProvider === 'local')")
  assert.ok(openAiStart >= 0 && xaiStart > openAiStart && moonshotStart > xaiStart, 'all provider routes are present')
  const openAiSource = callSource.slice(openAiStart, xaiStart)
  const xaiSource = callSource.slice(xaiStart, moonshotStart)
  const anthropicStart = callSource.indexOf('// Renderer-provided apiKey', moonshotStart)
  assert.ok(anthropicStart > moonshotStart, 'Anthropic route boundary exists after Moonshot')
  const moonshotSource = callSource.slice(moonshotStart, anthropicStart)

  assert.ok(/new ContextFabricRuntime\(\{\r?\n\s*rootDir: path\.join\(userDataDir, 'context-fabric'\)/.test(source), 'main owns one durable Fabric runtime')
  assertResolvedReceiptNormalizer(source)
  assert.ok(source.includes("isSuccessfulToolResult: (result) => !toolFailed(String(result ?? ''))"), 'main classifies durable resolved errors as failed receipts')
  assert.ok(source.includes('return contextFabricRuntime.executeToolExactlyOnce('), 'main mutating tools cross the exactly-once receipt boundary')
  const toolWrapperStart = source.indexOf('async function runTool(')
  const toolWrapperSource = source.slice(toolWrapperStart, toolWrapperStart + 8_000)
  assert.ok(
    toolWrapperStart >= 0
      && toolWrapperSource.includes('async () => normalizeContextFabricSuccessfulToolResult(')
      && toolWrapperSource.includes('await runTool(name, input, permissionMode, sessionId, signal, allowedToolNames)')
      && source.includes("budgetLiveToolResultText(maskedText, 'context-fabric-receipt')"),
    'main masks and losslessly budgets every resolved output before Context Fabric persistence',
  )
  const nativePrepare = source.lastIndexOf('const fabricView = await prepareContextFabricTurn(', callStart)
  const nativeSource = source.slice(nativePrepare, nativePrepare + 4_000)
  assert.ok(
    nativePrepare >= 0
      && nativeSource.includes("this.request('turn/start'")
      && nativeSource.includes('providerAccepted = true')
      && nativeSource.includes("settleAcceptedContextFabricView(fabricView, 'codex-turn/start')"),
    'OpenAI prepares a bounded view and settles only after native turn/start accepts it',
  )
  assert.ok(
    callSource.includes("if (routedProvider !== 'openai') {")
      && callSource.includes('fabricView = await prepareContextFabricTurn(payload, messages)')
      && callSource.includes('if (shouldBoundProviderHistoryForFabric(fabricView))')
      && callSource.includes('messages = boundedProviderHistoryForFabric(messages)'),
    'Anthropic, xAI, and Moonshot share one bounded provider preparation seam',
  )
  assert.ok(
    xaiSource.includes('onAccepted: async (boundary) => { xaiSettlement = await settleAcceptedContextFabricView(fabricView, boundary); }')
      && xaiSource.includes("if (xaiSettlement === 'accepted_unsettled') throw"),
    'xAI retains the shared settlement outcome and blocks accepted-unsettled fallback',
  )
  assert.ok(
    moonshotSource.includes('onAccepted: async (boundary) => { moonshotSettlement = await settleAcceptedContextFabricView(fabricView, boundary); }')
      && moonshotSource.includes("if (moonshotSettlement === 'accepted_unsettled') throw"),
    'Moonshot retains the shared settlement outcome and blocks accepted-unsettled retry',
  )
  assert.ok(openAiSource.includes('appendContextFabricRoundCheckpoint(payload, routedProvider, result)'), 'OpenAI writes a durable terminal checkpoint')
  const inspectorStart = source.indexOf("ipcMain.handle('context-intelligence:inspect'")
  const inspectorEnd = source.indexOf('const continuityDigestStore', inspectorStart)
  const inspectorSource = inspectorStart >= 0 && inspectorEnd > inspectorStart ? source.slice(inspectorStart, inspectorEnd) : ''
  assert.ok(
    inspectorSource.includes('contextFabricRuntime.inspectContext(sessionId, {')
      && inspectorSource.includes('consumer: contextFabricConsumerBySession.get(sessionId)')
      && inspectorSource.includes('budget: 2_048')
      && inspectorSource.includes("throw new Error('invalid Context Inspector session id')"),
    'Context Inspector IPC validates scope and returns only the receipt-backed kernel read model',
  )

  const identitiesStart = source.indexOf('function contextFabricTurnIdentities(')
  const identitiesEnd = source.indexOf('async function prepareContextFabricTurn(', identitiesStart)
  const identitiesSource = identitiesStart >= 0 && identitiesEnd > identitiesStart ? source.slice(identitiesStart, identitiesEnd) : ''
  for (const field of [
    'workspaceId', 'sessionLineageId', 'branchId', 'turnId', 'attemptId', 'actorKind', 'actorId',
    'workerId', 'workerAttemptId', 'provider', 'accountHash', 'threadHash', 'generation', 'model',
    'requestId', 'toolCallId', 'schemaEpoch', 'policyEpoch', 'consumerId', 'projectionEpoch',
  ]) {
    const property = new RegExp(`(?:^|[{,])\\s*${field}\\s*(?::|[,}])`, 'm')
    assert.ok(property.test(identitiesSource), `main producer/consumer identity must bind ${field}`)
  }
  assert.ok(
    identitiesSource.includes("payload.providerState?.openai?.codexThreadId")
      && identitiesSource.includes("getActiveAccountIdCheap()")
      && identitiesSource.includes("loadOpenAIAccountsStore().activeId")
      && identitiesSource.includes("payload.workerJobId"),
    'main identity binds real provider thread/account and worker lineage instead of session aliases',
  )

  const prepareStart = source.indexOf('async function prepareContextFabricTurn(')
  const prepareEnd = source.indexOf('async function appendContextFabricRoundCheckpoint(', prepareStart)
  const prepareSource = prepareStart >= 0 && prepareEnd > prepareStart ? source.slice(prepareStart, prepareEnd) : ''
  assert.equal((prepareSource.match(/consumer: identities\.consumer/g) || []).length, 2, 'intent and delivery use the same exact consumer identity')
  assert.equal((prepareSource.match(/requestedTarget: payload\.contextRequestedTarget/g) || []).length, 2, 'intent and delivery retain the requested model target')
  assert.equal((prepareSource.match(/fallbackLineage: payload\.contextFallbackLineage/g) || []).length, 2, 'intent and delivery retain ordered fallback lineage')
  assert.ok(
    /threadLease\.startedNew,\r?\n\s*threadId,/.test(source)
      && source.includes('contextFabricConsumerBySession.set(sessionId, identities.consumer)'),
    'OpenAI binds Fabric delivery to its accepted native thread and Inspector consumer',
  )
  assert.ok(
    source.includes("contextRequestedTarget: payload.contextRequestedTarget ?? { provider: 'anthropic', model }")
      && source.includes("{ provider: 'anthropic', model: FABLE_FALLBACK_MODEL, outcome: 'fallback'")
      && source.includes("{ provider: 'anthropic', model: OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL, outcome: 'fallback'"),
    'Anthropic compatibility retries preserve requested target and actual fallback lineage',
  )

  assert.ok(
    toolWrapperSource.includes("let effectClass: 'read_only' | 'mutating' = 'mutating'")
      && toolWrapperSource.includes('const risk = classifyActionRisk(name, input, {')
      && toolWrapperSource.includes("risk.tier === 'A' && risk.blastRadius === 'none'")
      && toolWrapperSource.includes("effectClass = 'read_only'")
      && toolWrapperSource.includes('effectClass,')
      && toolWrapperSource.includes('{ workerId: acting.agentId }')
      && toolWrapperSource.includes('{ workerAttemptId: `${acting.jobId}:${acting.jobStartedAt || 0}` }'),
    'exactly-once tool identity fail-closes effect class and fences worker attempts',
  )

  const removalStart = source.indexOf('for (const id of removedIds) {')
  const removalEnd = source.indexOf('writeJson(storeFile, index, true)', removalStart)
  const removalSource = removalStart >= 0 && removalEnd > removalStart ? source.slice(removalStart, removalEnd) : ''
  const deletionCommit = removalSource.indexOf('await contextFabricRuntime.commitSessionDeletion(id, {')
  const messageRemoval = removalSource.indexOf('await sessionStoreClient.remove(id)')
  assert.ok(
    deletionCommit >= 0 && messageRemoval > deletionCommit
      && removalSource.includes('allAtoms: true')
      && removalSource.includes("scope: { kind: 'session'")
      && removalSource.includes("{ name: 'session-messages', kind: 'local'")
      && removalSource.includes("{ name: 'episodic-memory-records', kind: 'external'")
      && removalSource.includes('contextFabricConsumerBySession.delete(id)'),
    'session deletion serve-blocks the canonical ledger and emits replica truth before legacy message removal',
  )

  assert.ok(
    source.includes('async function abandonContextFabricTurn(')
      && source.includes('await contextFabricRuntime.abandonProviderView(view.delivery)'),
    'main owns an explicit exact-token abandon boundary',
  )
  assert.ok(
    xaiSource.includes('contextFabricRuntime.retargetPreparedDelivery(fabricView.delivery, {')
      && xaiSource.includes('consumer: fallbackConsumer')
      && xaiSource.includes('fallback,')
      && xaiSource.includes('fabricView = { ...fabricView, delivery }')
      && xaiSource.includes('contextFallbackLineage: [...(payload.contextFallbackLineage || []), fallback]')
      && xaiSource.includes("const requiresCanonicalReprepare = retargetCode === 'ENOENT'")
      && xaiSource.includes('/frontier differs|unknown, stale, or already settled/i.test(retargetMessage)')
      && xaiSource.includes('if (!requiresCanonicalReprepare)')
      && xaiSource.includes('return await callClaudeStream({ ...args, payload: fallbackPayload })')
      && xaiSource.includes("if (xaiSettlement === 'accepted_unsettled') throw error")
      && xaiSource.includes('await abandonContextFabricTurn(fabricView)'),
    'xAI retargets only after accepted-unsettled is ruled out and canonical-reprepares missing settled pages',
  )
  assert.ok(
    moonshotSource.includes('onAccepted: async (boundary) => { moonshotSettlement = await settleAcceptedContextFabricView(fabricView, boundary); }')
      && moonshotSource.includes('catch (error)')
      && moonshotSource.includes("if (moonshotSettlement === 'accepted_unsettled') throw error")
      && moonshotSource.includes("if (moonshotSettlement === 'none') await abandonContextFabricTurn(fabricView)"),
    'Moonshot preserves accepted-unsettled debt and abandons only pre-accept views',
  )
  assert.ok(
    callSource.includes('const fallbackFromFable = async')
      && callSource.includes('const fallbackOpus5CyberSafeguard = async')
      && callSource.includes("contextRequestedTarget: payload.contextRequestedTarget ?? { provider: 'anthropic', model }")
      && callSource.includes("{ provider: 'anthropic', model: FABLE_FALLBACK_MODEL, outcome: 'fallback'")
      && callSource.includes("{ provider: 'anthropic', model: OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL, outcome: 'fallback'")
      && (callSource.match(/await abandonContextFabricTurn\(fabricView\)/g) || []).length >= 8,
    'Anthropic retries retain lineage and deterministic rejections settle prepared delivery state',
  )

  assert.ok(source.includes('contextFabricRuntime.flushAndCloseAll()'), 'before-quit snapshots and closes the Fabric runtime')
}

const assertMutationKilled = async (label, mutateRuntime, probe) => {
  const loaded = await loadRuntime(label, (source) => forceLegacyProtocolForBranchCoverage(mutateRuntime(source)))
  const rootDir = path.join(workDir, 'mutation-' + label)
  let survived = true
  try {
    await probe(loaded, rootDir)
  } catch {
    survived = false
  }
  assert.equal(survived, false, label + ' mutation survived its executable probe')
}

const assertDefaultV2MutationKilled = async (label, mutateRuntime, probe) => {
  const source = (await readFile(runtimePath, 'utf8')).replace(/\r\n/g, '\n')
  const mutated = mutateRuntime(source)
  assert.notEqual(mutated, source, label + ' mutation must change the runtime source')
  const loaded = await loadRuntime(label, () => mutated)
  const rootDir = path.join(workDir, 'mutation-' + label)
  let survived = true
  try {
    await probe(loaded, rootDir)
  } catch {
    survived = false
  }
  assert.equal(survived, false, label + ' mutation survived its executable probe')
}

try {
  const runtimeSource = (await readFile(runtimePath, 'utf8')).replace(/\r\n/g, '\n')
  const loaded = await loadRuntime('primary')
  await assertDurableSourceTimeOwnership(loaded, path.join(workDir, 'source-time-ownership'), runtimeSource)
  await assertLivePackagedRegressions(loaded, path.join(workDir, 'live-packaged-regressions'))
  const oldAckRuntime = await loadRuntime('old-ack-runtime', (source) => source.replace(
    ".filter((atom) => atom.state === 'active' && atom.seq <= current.scanSeq)",
    ".filter((atom) => atom.state === 'active')",
  ))
  await assertQuarantineUpgradeRecovery(oldAckRuntime, loaded, path.join(workDir, 'quarantine-upgrade'))

  await assertDefaultV2MutationKilled(
    'recent-dialogue-identity-omits-provider-scope',
    (source) => source.replace(
      "          sourceTime: item.sourceTime ?? null,\n          provider: profile.provider,\n          model: profile.model,\n          scope,",
      '          sourceTime: item.sourceTime ?? null,',
    ),
    assertLivePackagedRegressions,
  )

  await assertDefaultV2MutationKilled(
    'ack-reads-post-prepare-atoms',
    (source) => source.replace(
      ".filter((atom) => atom.state === 'active' && atom.seq <= current.scanSeq)",
      ".filter((atom) => atom.state === 'active')",
    ),
    assertLivePackagedRegressions,
  )

  await assertDefaultV2Integration(loaded, path.join(workDir, 'default-v2-primary'))
  const legacyLoaded = await loadRuntime('legacy-primary', forceLegacyProtocolForBranchCoverage)
  await runPrimary(legacyLoaded, path.join(workDir, 'primary-ledger'))
  await assertMainRuntimeWiring()
  const mainSource = (await readFile(mainPath, 'utf8')).replace(/\r\n/g, '\n')
  const userRoleWireMutation = mainSource.replace(
    'payload = withContextFabricSystemContext(payload, fabricView.block)',
    'messages = injectContextFabricBlock(messages, fabricView.block)',
  )
  assert.notEqual(userRoleWireMutation, mainSource, 'non-OpenAI user-role wire mutation must apply')
  assert.throws(
    () => assertProviderOwnedContextFabricWire(userRoleWireMutation),
    /provider-owned system context/,
    'restoring non-OpenAI user-role injection must be killed',
  )
  const codexUserInputMutation = mainSource
    .replace(
      '          ...providerOrchestratorTurnInput(payload, !threadLease.startedNew),',
      "          ...providerOrchestratorTurnInput(payload, !threadLease.startedNew),\n          ...(fabricView.block ? [{ type: 'text', text: fabricView.block, text_elements: [] }] : []),",
    )
    .replace(
      "            ...(fabricView.block ? {\n              additionalContext: {\n                'apex.context_fabric': { value: fabricView.block, kind: 'application' },\n              },\n            } : {}),\n",
      '',
    )
  assert.notEqual(codexUserInputMutation, mainSource, 'Codex user-input wire mutation must apply')
  assert.throws(
    () => assertProviderOwnedContextFabricWire(codexUserInputMutation),
    /application context/,
    'restoring Codex turn/start user input must be killed',
  )
  const bypassMutation = mainSource.replace(
    'function normalizeContextFabricSuccessfulToolResult(result: string): string {\n  return normalizeContextFabricReceiptResult(',
    "function normalizeContextFabricSuccessfulToolResult(result: string): string {\n  if (/^(?:error:|tool error:|permission denied:)/i.test(String(result ?? ''))) return result;\n  return normalizeContextFabricReceiptResult(",
  )
  assert.notEqual(bypassMutation, mainSource, 'error-result bypass mutation must apply')
  assert.throws(
    () => assertResolvedReceiptNormalizer(bypassMutation),
    /every resolved Context Fabric result/,
    'restoring the raw error-result bypass must be killed',
  )

  await assertMutationKilled(
    'failed-receipt-reruns',
    (source) => source.replace(
      "const status = this.isSuccessfulToolResult(result) ? 'completed' : 'failed'",
      "if (!this.isSuccessfulToolResult(result)) return result\n      const status = this.isSuccessfulToolResult(result) ? 'completed' : 'failed'",
    ),
    async ({ ContextFabricRuntime }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir })
      let executions = 0
      const identity = { requestId: 'failed-request', toolCallId: 'failed-call', toolName: 'mutating_fake', args: { n: 1 } }
      await runtime.executeToolExactlyOnce('failed-session', identity, async () => {
        executions++
        return 'error: remote write outcome unknown'
      })
      await runtime.executeToolExactlyOnce('failed-session', identity, async () => {
        executions++
        return 'must not execute'
      })
      assert.equal(executions, 1, 'a durable resolved failure never re-executes the same identity')
      await runtime.flushAndCloseAll()
    },
  )

  await assertMutationKilled(
    'receipt-normalize-after-persist',
                                                                            
                                                                           
                                                                             
                                                                            
                                                 
    (source) => source.replace(
      'budget(maskResult(text))',
      'maskResult(budget(text))',
    ),
    async ({ normalizeContextFabricReceiptResult }) => {
      let budgetInput = ''
      normalizeContextFabricReceiptResult(
        'password = "mutation secret with spaces"\n' + 'x'.repeat(200_000),
        (text) => text.replace(/mutation secret with spaces/g, '[masked]'),
        (text) => { budgetInput = text; return text.slice(0, 16_000) },
      )
      assert.ok(!budgetInput.includes('mutation secret with spaces'), 'masking must happen before the lossless budget/spill boundary')
    },
  )

  await assertMutationKilled(
    'stateless-first-delivery-only-bounding',
    (source) => source.replace(
      'return view.available',
      'return view.firstDelivery && view.available',
    ),
    async ({ shouldBoundProviderHistoryForFabric }) => {
      assert.equal(
        shouldBoundProviderHistoryForFabric({ block: '<context_fabric />', available: true, firstDelivery: false, hasMore: false }),
        true,
      )
    },
  )

  await assertMutationKilled(
    'openai-later-restores-full-truth',
    (source) => source.replace(
      "const fullReplay = profile.provider !== 'openai' || deliveredCursor === 0 || input.forceReplay === true",
      'const fullReplay = true',
    ),
    async ({ ContextFabricRuntime, buildContextFabricProviderProfile }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir })
      const profile = buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
      await runtime.appendUserIntent('s', { requestId: 'r1', text: 'OLD_MUTATION_GOAL' })
      await runtime.appendAssistantCheckpoint('s', { requestId: 'r1', status: 'interrupted', text: 'checkpoint' })
      const initial = await runtime.prepareProviderView('s', profile, { requestId: 'r1', recentDialogue: [] })
      await runtime.acknowledgeProviderView(initial.delivery)
      await runtime.appendCursorEvent('s', { requestId: 'r2', kind: 'provider', text: 'NEW_MUTATION_DELTA' })
      const later = await runtime.prepareProviderView('s', profile, { requestId: 'r2', recentDialogue: [] })
      assert.ok(!later.block.includes('OLD_MUTATION_GOAL'))
      assert.match(later.block, /NEW_MUTATION_DELTA/)
    },
  )

  await assertMutationKilled(
    'openai-later-echoes-current-intent',
    (source) => source.replace(
      "    if (event.kind === 'user_intent' && event.requestId === currentRequestId) {",
      '    if (false) {',
    ),
    async ({ ContextFabricRuntime, buildContextFabricProviderProfile }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir })
      const profile = buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
      await runtime.appendUserIntent('s', { requestId: 'r1', text: 'bootstrap' })
      await runtime.appendAssistantCheckpoint('s', { requestId: 'r1', status: 'completed', text: 'checkpoint' })
      const initial = await runtime.prepareProviderView('s', profile, { requestId: 'r1', recentDialogue: [] })
      await runtime.acknowledgeProviderView(initial.delivery)
      await runtime.appendUserIntent('s', { requestId: 'r2', text: 'CURRENT_MUTATION_PROMPT' })
      const later = await runtime.prepareProviderView('s', profile, { requestId: 'r2', recentDialogue: [] })
      assert.equal(later.block, '')
      assert.ok(later.delivery)
    },
  )

  await assertMutationKilled(
    'cursor-does-not-advance',
    (source) => source.replace(
      'consumer: delivery.consumer, throughInclusive: delivery.throughInclusive, viewHash: delivery.viewHash,',
      'consumer: delivery.consumer, throughInclusive: delivery.fromExclusive, viewHash: delivery.viewHash,',
    ),
    async ({ ContextFabricRuntime, buildContextFabricProviderProfile }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir })
      await runtime.appendUserIntent('s', { requestId: 'r', text: 'new delta' })
      const profile = buildContextFabricProviderProfile('openai', 'gpt-5.6-sol')
      const first = await runtime.prepareProviderView('s', profile, { requestId: 'r', recentDialogue: [] })
      await runtime.acknowledgeProviderView(first.delivery)
      const resumed = await runtime.prepareProviderView('s', profile, { requestId: 'r2', recentDialogue: [] })
      assert.equal(resumed.block, '')
    },
  )

  await assertMutationKilled(
    'args-mismatch-reuses',
    (source) => source.replaceAll('throw receiptMismatch()', 'return envelope'),
    async ({ ContextFabricRuntime }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir })
      let calls = 0
      const execute = async () => String(++calls)
      const base = { requestId: 'r', toolCallId: 'c', toolName: 'mutate', args: { x: 1 } }
      await runtime.executeToolExactlyOnce('s', base, execute)
      await assert.rejects(runtime.executeToolExactlyOnce('s', { ...base, args: { x: 2 } }, execute))
    },
  )

  await assertMutationKilled(
    'shutdown-skips-snapshot',
    (source) => source.replace('        await fabric.writeSnapshot()\n        await fabric.close()', "        throw new Error('mutant skipped snapshot')"),
    async ({ ContextFabricRuntime }, rootDir) => {
      const runtime = new ContextFabricRuntime({ rootDir, onError: () => {} })
      await runtime.appendUserIntent('s', { requestId: 'r', text: 'flush me' })
      await runtime.flushAndCloseAll()
      await stat(path.join(rootDir, sessionDirectoryName('s'), 'snapshot-v1.json'))
    },
  )

  console.log('context-fabric integration oracle: PASS (main runtime wired; 4 profiles; OpenAI native-thread delta-only/current-intent hidden/forceReplay full; stateless second/third bounded stable truth; provider-owned wire; quarantined upgrade recovery; bounded masked exactly-once receipt including errors; restart/snapshot; close; 13 mutations killed)')
} finally {
  await rm(workDir, { recursive: true, force: true })
  removeApexTransientOwnershipManifest(workDir)
}
