import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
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
const sourcePath = path.join(repoRoot, 'electron', 'contextFabric.ts')
const substringPrefilterPath = path.join(repoRoot, 'electron', 'substringPrefilter.ts')
const workDir = await mkdtemp(path.join(os.tmpdir(), 'apex-context-fabric-'))
writeApexTransientOwnershipManifest(workDir)

const rewriteCoreImports = (output) => output.replace(
  /from ['"]\.\/substringPrefilter(?:\.js)?['"]/g,
  "from './substringPrefilter.mjs'",
)

const readTreeText = async (directory) => {
  const chunks = []
  for (const name of (await readdir(directory)).sort()) {
    const fullPath = path.join(directory, name)
    const info = await stat(fullPath)
    chunks.push(info.isDirectory() ? await readTreeText(fullPath) : await readFile(fullPath, 'utf8'))
  }
  return chunks.join('\n')
}

const loadMutant = async (mutatedSource, label) => {
  const transpiled = ts.transpileModule(mutatedSource, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax: true,
    },
    fileName: sourcePath,
    reportDiagnostics: true,
  })
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  )
  assert.deepEqual(errors, [], label + ' mutant must still transpile')
  const modulePath = path.join(workDir, 'context-fabric-mutant-' + label + '.mjs')
  await writeFile(modulePath, rewriteCoreImports(transpiled.outputText), 'utf8')
  return import(pathToFileURL(modulePath).href + '?mutant=' + Date.now())
}

const replaceExactlyOnce = (source, oldText, newText, label) => {
  const parts = source.split(oldText)
  assert.equal(parts.length, 2, label + ' mutation anchor must occur exactly once')
  return parts[0] + newText + parts[1]
}

const assertMutationKilled = async (source, label, oldText, newText, probe) => {
  const loaded = await loadMutant(replaceExactlyOnce(source, oldText, newText, label), label)
  let survived = true
  try {
    await probe(loaded.ContextFabric, path.join(workDir, 'mutation-' + label))
  } catch {
    survived = false
  }
  assert.equal(survived, false, label + ' mutation survived its executable probe')
}

try {
  const source = await readFile(sourcePath, 'utf8')
  for (const forbidden of ['readFileSync', 'writeFileSync', 'appendFileSync', 'mkdirSync', 'readdirSync', 'statSync']) {
    assert.equal(source.includes(forbidden), false, 'Context Fabric must not use ' + forbidden)
  }
  assert.equal(source.includes("from 'electron'"), false, 'Context Fabric core must stay Electron-independent')

  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      verbatimModuleSyntax: true,
    },
    fileName: sourcePath,
    reportDiagnostics: true,
  })
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  )
  assert.deepEqual(errors, [], 'contextFabric.ts must transpile without syntax errors')

  const prefilterOutput = ts.transpileModule(await readFile(substringPrefilterPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: substringPrefilterPath,
  }).outputText
  await writeFile(path.join(workDir, 'substringPrefilter.mjs'), prefilterOutput, 'utf8')
  const modulePath = path.join(workDir, 'context-fabric-fixture.mjs')
  await writeFile(modulePath, rewriteCoreImports(transpiled.outputText), 'utf8')
  const loaded = await import(pathToFileURL(modulePath).href + '?fixture=' + Date.now())
  const { ContextFabric, CONTEXT_FABRIC_SCHEMA_VERSION } = loaded
  assert.equal(CONTEXT_FABRIC_SCHEMA_VERSION, 1)
  assert.equal(typeof ContextFabric?.open, 'function')

  const traversalDirectory = path.join(workDir, 'traversal-root')
  const traversal = await ContextFabric.open({
    directory: traversalDirectory,
    sessionId: '../../outside\\..\\escape:session',
  })
  const traversalRelative = path.relative(path.resolve(traversalDirectory), traversal.sessionDirectory)
  assert.ok(
    traversalRelative.length > 0
      && !traversalRelative.startsWith('..' + path.sep)
      && traversalRelative !== '..'
      && !path.isAbsolute(traversalRelative),
    'session ids must not escape the Context Fabric root',
  )
  await traversal.close()

  const identityDirectory = path.join(workDir, 'durable-source-identity')
  const identitySession = 'source-identity-restart'
  const omittedTimeInput = {
    kind: 'user_intent',
    requestId: 'source-identity-request',
    provenance: { actor: 'user', source: 'chat', sourceEventId: 'source-identity-event' },
    data: { goal: 'Durable source identity survives restart.', constraints: ['same-content'] },
  }
  const firstIdentityOpen = await ContextFabric.open({
    directory: identityDirectory,
    sessionId: identitySession,
    now: () => Date.parse('2026-08-10T16:00:00.000Z'),
  })
  const firstIdentityEvent = await firstIdentityOpen.append(omittedTimeInput)
  await firstIdentityOpen.close()
  const reopenedIdentity = await ContextFabric.open({
    directory: identityDirectory,
    sessionId: identitySession,
    now: () => Date.parse('2026-08-10T16:00:01.000Z'),
  })
  const replayedIdentityEvent = await reopenedIdentity.append(omittedTimeInput)
  assert.equal(replayedIdentityEvent.id, firstIdentityEvent.id,
    'omitted sourceTime replay must remain idempotent after close and reopen')
  await assert.rejects(
    reopenedIdentity.append({
      ...omittedTimeInput,
      data: { goal: 'Changed content under the same source identity.', constraints: ['same-content'] },
    }),
    /identity\/content collision/,
    'changed semantic content under one source identity must still collide',
  )
  await assert.rejects(
    reopenedIdentity.append({ ...omittedTimeInput, sourceTime: '2026-08-10T16:00:02.000Z' }),
    /identity\/content collision/,
    'an explicit caller-supplied differing sourceTime must still collide',
  )
  await reopenedIdentity.close()

  const tornDirectory = path.join(workDir, 'torn-ledger')
  const torn = await ContextFabric.open({ directory: tornDirectory, sessionId: 'torn-final-tail' })
  await torn.appendMany([
    {
      kind: 'user_intent',
      sourceTime: '2026-08-04T10:00:00.000Z',
      provenance: { actor: 'user', source: 'fixture' },
      data: { goal: 'Recover only the torn final record', constraints: [] },
    },
    {
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T10:00:01.000Z',
      provenance: { actor: 'assistant', source: 'fixture' },
      data: { summary: 'Last committed event', openLoops: [] },
    },
  ])
  const tornSessionDirectory = torn.sessionDirectory
  await torn.close()
  const [tornSegmentName] = (await readdir(tornSessionDirectory))
    .filter((name) => /^events-\d+\.jsonl$/.test(name))
    .sort()
  const tornSegmentPath = path.join(tornSessionDirectory, tornSegmentName)
  const committedLedger = await readFile(tornSegmentPath, 'utf8')
  assert.ok(committedLedger.endsWith('\n'))
  await writeFile(tornSegmentPath, committedLedger + '{"schemaVersion":1,"kind":"assistant_', 'utf8')
  const recoveredTail = await ContextFabric.open({ directory: tornDirectory, sessionId: 'torn-final-tail' })
  assert.equal(recoveredTail.eventCount, 2, 'a torn final record must roll back to the last verified event')
  await recoveredTail.close()
  assert.equal(
    await readFile(tornSegmentPath, 'utf8'),
    committedLedger,
    'torn-tail recovery must truncate exactly to the last verified newline',
  )
  const corruptLines = committedLedger.trimEnd().split('\n')
  corruptLines[0] = '{"schemaVersion":'
  await writeFile(tornSegmentPath, corruptLines.join('\n') + '\n', 'utf8')
  await assert.rejects(
    ContextFabric.open({ directory: tornDirectory, sessionId: 'torn-final-tail' }),
    /invalid JSON/,
    'terminated or non-final corruption must stay fail-closed',
  )

  const internalDirectory = path.join(workDir, 'internal-ledger-corruption')
  const internal = await ContextFabric.open({
    directory: internalDirectory,
    sessionId: 'non-final-tail',
    maxSegmentBytes: 4_096,
  })
  await internal.appendMany(Array.from({ length: 20 }, (_, index) => ({
    kind: 'assistant_checkpoint',
    provenance: { actor: 'assistant', source: 'fixture' },
    data: { summary: 'segment ' + index + ' ' + 'x'.repeat(900), openLoops: [] },
  })))
  const internalSessionDirectory = internal.sessionDirectory
  await internal.close()
  const internalSegments = (await readdir(internalSessionDirectory))
    .filter((name) => /^events-\d+\.jsonl$/.test(name))
    .sort()
  assert.ok(internalSegments.length > 1)
  const nonFinalPath = path.join(internalSessionDirectory, internalSegments[0])
  const nonFinalText = await readFile(nonFinalPath, 'utf8')
  await writeFile(nonFinalPath, nonFinalText.slice(0, -16), 'utf8')
  await assert.rejects(
    ContextFabric.open({ directory: internalDirectory, sessionId: 'non-final-tail' }),
    /unterminated non-final record/,
    'an unterminated tail in any non-final segment must fail closed',
  )

  const concurrentDirectory = path.join(workDir, 'concurrent-open')
  const concurrentA = await ContextFabric.open({ directory: concurrentDirectory, sessionId: 'shared-session' })
  const concurrentB = await ContextFabric.open({ directory: concurrentDirectory, sessionId: 'shared-session' })
  const concurrentEvents = await Promise.all([
    concurrentA.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T10:10:00.000Z',
      provenance: { actor: 'assistant', source: 'instance-a' },
      data: { summary: 'instance A', openLoops: [] },
    }),
    concurrentB.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T10:10:01.000Z',
      provenance: { actor: 'assistant', source: 'instance-b' },
      data: { summary: 'instance B', openLoops: [] },
    }),
  ])
  assert.deepEqual(
    concurrentEvents.map((event) => event.seq).sort((a, b) => a - b),
    [1, 2],
    'concurrent opens must allocate one serialized sequence',
  )
  const duplicateReceipts = await Promise.all([concurrentA, concurrentB].map((instance, index) => (
    instance.append({
      kind: 'completed_tool_receipt',
      sourceTime: '2026-08-04T10:10:0' + (index + 2) + '.000Z',
      requestId: 'concurrent-request',
      toolCallId: 'same-tool-call',
      provenance: { actor: 'tool', source: 'instance-' + index },
      data: { toolName: 'fixture_tool', status: 'completed', summary: 'exactly once' },
    })
  )))
  assert.equal(duplicateReceipts[0].id, duplicateReceipts[1].id)
  await concurrentA.close()
  await concurrentB.close()
  const concurrentRestart = await ContextFabric.open({
    directory: concurrentDirectory,
    sessionId: 'shared-session',
  })
  assert.equal(concurrentRestart.eventCount, 3)
  assert.equal(
    concurrentRestart.lookupCompletedToolReceipt('concurrent-request', 'same-tool-call')?.seq,
    3,
  )
  await concurrentRestart.close()

  let fixtureNow = Date.parse('2026-08-04T10:20:00.000Z')
  const expiry = await ContextFabric.open({
    directory: path.join(workDir, 'expiry'),
    sessionId: 'expiry-clock',
    now: () => fixtureNow,
  })
  await expiry.append({
    kind: 'assistant_checkpoint',
    sourceTime: '2026-08-04T10:19:00.000Z',
    provenance: { actor: 'assistant', source: 'fixture' },
    data: {
      summary: 'Expiring state',
      claims: [{ key: 'lease.state', value: 'active', expiresAt: '2026-08-04T10:21:00.000Z' }],
      openLoops: [],
    },
  })
  assert.equal(expiry.project().activeClaims.some((claim) => claim.key === 'lease.state'), true)
  fixtureNow = Date.parse('2026-08-04T10:22:00.000Z')
  const expiredProjection = expiry.project()
  assert.equal(expiredProjection.asOf, '2026-08-04T10:22:00.000Z')
  assert.equal(
    expiredProjection.activeClaims.some((claim) => claim.key === 'lease.state'),
    false,
    'expiry must use the injected view-time clock even when no newer event arrives',
  )
  await expiry.close()

  const paging = await ContextFabric.open({ directory: path.join(workDir, 'paging'), sessionId: 'delta-pages' })
  await paging.appendMany(Array.from({ length: 80 }, (_, index) => ({
    kind: 'assistant_checkpoint',
    sourceTime: new Date(Date.parse('2026-08-04T10:30:00.000Z') + index * 1000).toISOString(),
    provenance: { actor: 'assistant', source: 'fixture' },
    data: { summary: 'delta event ' + (index + 1), openLoops: [] },
  })))
  const firstPage = paging.compileProviderView({ profile: 'openai', budget: 8_192, cursor: 0 })
  assert.equal(firstPage.deltaEvents[0]?.seq, 1, 'delta paging must start immediately after the cursor')
  assert.equal(firstPage.deltaCursor.throughInclusive, firstPage.deltaEvents.at(-1)?.seq)
  assert.equal(firstPage.deltaCursor.hasMore, true)
  const secondPage = paging.compileProviderView({
    profile: 'openai',
    budget: 8_192,
    cursor: firstPage.deltaCursor.throughInclusive,
  })
  assert.equal(secondPage.deltaEvents[0]?.seq, firstPage.deltaCursor.throughInclusive + 1)
  assert.equal(secondPage.deltaCursor.hasMore, false)
  assert.deepEqual(
    [...firstPage.deltaEvents, ...secondPage.deltaEvents].map((event) => event.seq),
    Array.from({ length: 80 }, (_, index) => index + 1),
    'advancing the returned cursor must not skip an older delta page',
  )
  await paging.appendMany(Array.from({ length: 20 }, (_, index) => ({
    kind: 'file_touch',
    sourceTime: new Date(Date.parse('2026-08-04T10:32:00.000Z') + index * 1000).toISOString(),
    provenance: { actor: 'assistant', source: 'fixture' },
    data: {
      path: 'C:/workspace/lower-value-metadata-' + index + '-' + 'x'.repeat(180) + '.ts',
      action: 'read',
    },
  })))
  const interruptedDialogue = [
    { role: 'assistant', text: '[interrupted] partial assistant checkpoint' },
    { role: 'user', text: 'INTERRUPTED_TURN_RECOVERY_MARKER resume from the durable boundary' },
  ]
  const interruptedView = paging.compileProviderView({
    profile: 'openai',
    budget: 512,
    cursor: paging.lastSeq,
    recentDialogue: interruptedDialogue,
  })
  assert.equal(
    interruptedView.recentDialogue.at(-1)?.text.includes('INTERRUPTED_TURN_RECOVERY_MARKER'),
    true,
    'active interrupted-turn continuation must survive ahead of lower-value metadata',
  )
  assert.equal(
    interruptedView.recentDialogue.at(0)?.text.includes('[interrupted]'),
    true,
    'the partial assistant checkpoint and resume instruction must stay together',
  )
  assert.ok(
    interruptedView.omitted.stableItems > 0,
    'lower-value stable metadata must be pruned before active interrupted-turn continuation',
  )
  await paging.close()

  const redactionDirectory = path.join(workDir, 'redaction')
  const redaction = await ContextFabric.open({ directory: redactionDirectory, sessionId: 'spaced-secrets' })
  await redaction.append({
    kind: 'user_intent',
    sourceTime: '2026-08-04T11:00:00.000Z',
    provenance: { actor: 'user', source: 'fixture' },
    data: {
      goal: 'password: "correct horse battery staple"; JSON {"token": "delta echo foxtrot"}; continue safely',
      constraints: [
        "refresh_token='alpha beta gamma'; keep the boundary",
        'Authorization: "Bearer hotel india juliet"',
      ],
    },
  })
  const redactionText = await readTreeText(redaction.sessionDirectory)
  const redactionView = JSON.stringify(redaction.compileProviderView({ profile: 'openai', budget: 2_048 }))
  for (const leaked of [
    'correct horse battery staple',
    'horse battery staple',
    'alpha beta gamma',
    'delta echo foxtrot',
    'hotel india juliet',
  ]) {
    assert.equal(redactionText.includes(leaked), false, 'ledger leaked spaced secret: ' + leaked)
    assert.equal(redactionView.includes(leaked), false, 'provider view leaked spaced secret: ' + leaked)
  }
  await redaction.close()

  const directory = path.join(workDir, 'durable')
  const sessionId = 'fixture/session:10k'
  let projectionNow = Date.parse('2026-08-05T00:00:00.000Z')
  const fabric = await ContextFabric.open({ directory, sessionId, maxSegmentBytes: 32 * 1024, now: () => projectionNow })
  const exactReceiptInput = {
    toolName: 'fixture_tool',
    status: 'completed',
    summary: 'Tool completed with password=hunter2-fixture',
    result: 'FULL_TOOL_BODY_DO_NOT_LEDGER:' + 'z'.repeat(100_000) + ':sk-tool-secret-fixture',
    spillRef: 'spill://fixture/tool-call-once',
  }

  const seed = await fabric.appendMany([
    {
      kind: 'user_intent',
      sourceTime: '2026-08-04T12:00:00.000Z',
      requestId: 'request-root',
      provenance: { actor: 'user', source: 'chat' },
      data: {
        goal: 'Build durable context with key sk-fixture-raw-secret-1234567890',
        constraints: ['No raw history replay', 'Authorization: Bearer raw-bearer-fixture'],
      },
    },
    {
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T12:00:01.000Z',
      requestId: 'request-root',
      provenance: { actor: 'assistant', provider: 'openai', model: 'gpt-fixture' },
      data: {
        summary: 'Initial state',
        claims: [{ key: 'project.status', value: 'stale', confidence: 0.9 }],
        openLoops: ['Implement the core'],
      },
    },
    {
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T12:00:02.000Z',
      provenance: { actor: 'assistant', provider: 'anthropic' },
      data: { summary: 'Region claim A', claims: [{ key: 'deploy.region', value: 'us-east' }] },
    },
    {
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-04T12:00:03.000Z',
      provenance: { actor: 'assistant', provider: 'xai' },
      data: { summary: 'Region claim B', claims: [{ key: 'deploy.region', value: 'eu-west' }] },
    },
    {
      kind: 'todo',
      sourceTime: '2026-08-04T12:00:04.000Z',
      provenance: { actor: 'system', source: 'todo-store' },
      data: { todoId: 'todo-core', text: 'Implement the core', status: 'in_progress' },
    },
    {
      kind: 'worker_state',
      sourceTime: '2026-08-04T12:00:05.000Z',
      provenance: { actor: 'worker', source: 'workflow' },
      data: { workerId: 'worker-a', status: 'running', task: 'fixture work', provider: 'moonshot' },
    },
    {
      kind: 'completed_tool_receipt',
      sourceTime: '2026-08-04T12:00:06.000Z',
      requestId: 'request-root',
      toolCallId: 'tool-call-once',
      provenance: { actor: 'tool', source: 'shell' },
      data: exactReceiptInput,
    },
    {
      kind: 'decision',
      sourceTime: '2026-08-04T12:00:07.000Z',
      provenance: { actor: 'assistant', provider: 'openai' },
      data: { key: 'architecture', value: 'event-sourced', rationale: 'Replayable truth' },
    },
    {
      kind: 'file_touch',
      sourceTime: '2026-08-04T12:00:08.000Z',
      provenance: { actor: 'assistant', source: 'editor' },
      data: { path: 'electron/contextFabric.ts', action: 'created' },
    },
    {
      kind: 'provider_cursor',
      sourceTime: '2026-08-04T12:00:09.000Z',
      provenance: { actor: 'system', provider: 'openai' },
      data: { provider: 'openai', seq: 8 },
    },
  ])
  assert.equal(seed[0].seq, 1)
  assert.equal(seed[6].seq, 7)
  assert.match(seed[6].data.resultHash, /^[a-f0-9]{64}$/)
  assert.equal('result' in seed[6].data, false)

  const correction = await fabric.append({
    kind: 'correction',
    sourceTime: '2026-08-04T12:00:10.000Z',
    requestId: 'request-root',
    provenance: { actor: 'user', source: 'chat' },
    supersedes: [seed[1].id],
    data: {
      targetEventIds: [seed[1].id],
      reason: 'The initial status was stale',
      claim: { key: 'project.status', value: 'fresh', confidence: 1 },
    },
  })
  assert.equal(correction.seq, 11)

  const bulk = []
  const providers = ['openai', 'anthropic', 'xai', 'moonshot']
  const baseTime = Date.parse('2026-08-04T12:01:00.000Z')
  for (let index = 0; index < 9_989; index += 1) {
    const sourceTime = new Date(baseTime + index * 1000).toISOString()
    if (index % 13 === 0) {
      bulk.push({
        kind: 'provider_cursor',
        sourceTime,
        provenance: { actor: 'system', provider: providers[index % 4] },
        data: { provider: providers[index % 4], seq: 11 + index },
      })
    } else if (index % 7 === 0) {
      bulk.push({
        kind: 'todo',
        sourceTime,
        provenance: { actor: 'system', source: 'fixture' },
        data: {
          todoId: 'todo-' + (index % 37),
          text: 'Bounded fixture todo ' + (index % 37),
          status: index % 14 === 0 ? 'completed' : 'pending',
        },
      })
    } else if (index % 5 === 0) {
      bulk.push({
        kind: 'file_touch',
        sourceTime,
        provenance: { actor: 'assistant', source: 'fixture' },
        data: {
          path: 'fixture/file-' + (index % 83) + '.ts',
          action: index % 10 === 0 ? 'read' : 'modified',
        },
      })
    } else {
      bulk.push({
        kind: 'assistant_checkpoint',
        sourceTime,
        requestId: 'fixture-request-' + Math.floor(index / 100),
        provenance: { actor: 'assistant', provider: providers[index % 4] },
        data: { summary: 'Bounded checkpoint ' + index, openLoops: [] },
      })
    }
  }
  await fabric.appendMany(bulk)

  const projection = fabric.project()
  assert.equal(projection.eventCount, 10_000)
  assert.match(projection.truthHash, /^[a-f0-9]{64}$/)
  assert.equal(projection.activeClaims.find((claim) => claim.key === 'project.status')?.value, 'fresh')
  assert.equal(
    projection.activeClaims.some((claim) => claim.key === 'project.status' && claim.value === 'stale'),
    false,
  )
  const regionConflict = projection.unresolvedConflicts.find((conflict) => conflict.key === 'deploy.region')
  assert.ok(regionConflict, 'contradictory unsuperseded claims must remain visible')
  assert.deepEqual(new Set(regionConflict.values), new Set(['us-east', 'eu-west']))
  projectionNow += 1
  assert.strictEqual(fabric.project(), projection, 'unchanged projection must not rebuild on the next millisecond')
  const firstAtoms = fabric.listDeliveryAtoms()
  const secondAtoms = fabric.listDeliveryAtoms()
  assert.strictEqual(firstAtoms[0], secondAtoms[0], 'unchanged delivery atoms must reuse their content hashes')

  const receipt = fabric.lookupCompletedToolReceipt('request-root', 'tool-call-once')
  assert.equal(receipt?.id, seed[6].id)
  assert.equal(fabric.lookupCompletedToolReceipt('request-root', 'wrong-call'), undefined)
  const duplicate = await fabric.append({
    kind: 'completed_tool_receipt',
    sourceTime: '2026-08-04T16:00:00.000Z',
    requestId: 'request-root',
    toolCallId: 'tool-call-once',
    provenance: { actor: 'tool', source: 'resume' },
    data: exactReceiptInput,
  })
  assert.equal(duplicate.id, seed[6].id)
  assert.equal(fabric.project().eventCount, 10_000)
  await assert.rejects(
    fabric.append({
      kind: 'completed_tool_receipt',
      sourceTime: '2026-08-04T16:00:01.000Z',
      requestId: 'request-root',
      toolCallId: 'tool-call-once',
      provenance: { actor: 'tool', source: 'divergent-resume' },
      data: { toolName: 'fixture_tool', status: 'completed', summary: 'divergent terminal content' },
    }),
    /completed receipt identity\/content collision/,
    'same receipt identity with divergent terminal content must fail closed',
  )

  const dialogue = Array.from({ length: 40 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    text: 'recent dialogue ' + index + ' ' + 'long '.repeat(100) + 'sk-dialogue-secret-fixture',
    sourceTime: new Date(baseTime + index).toISOString(),
  }))
  for (const profile of providers) {
    const view = fabric.compileProviderView({
      profile,
      budget: 2_048,
      query: 'durable context architecture region fixture todo',
      cursor: 9_950,
      recentDialogue: dialogue,
    })
    assert.equal(view.profile, profile)
    assert.equal(view.truthHash, projection.truthHash)
    assert.ok(view.estimatedTokens <= view.budget, profile + ' view exceeded its budget')
    assert.ok(view.deltaEvents.every((event) => event.seq > 9_950))
    assert.ok(view.deltaEvents.length < 50, profile + ' replayed raw history')
    assert.ok(view.provenance.eventIds.length > 0)
    const encoded = JSON.stringify(view)
    assert.equal(encoded.includes('sk-dialogue-secret-fixture'), false)
    assert.equal(encoded.includes('FULL_TOOL_BODY_DO_NOT_LEDGER'), false)
  }

  const firstHash = projection.truthHash
  const snapshotPath = await fabric.writeSnapshot()
  assert.equal(snapshotPath, fabric.snapshotPath)
  await fabric.close()

  const restarted = await ContextFabric.open({ directory, sessionId, maxSegmentBytes: 32 * 1024 })
  assert.equal(restarted.snapshotAccepted, true, 'valid warm snapshot should be hash-accepted')
  assert.equal(restarted.project().truthHash, firstHash, 'restart must preserve projected truth')
  await restarted.close()

  await unlink(snapshotPath)
  const rebuilt = await ContextFabric.open({ directory, sessionId, maxSegmentBytes: 32 * 1024 })
  assert.equal(rebuilt.snapshotAccepted, false)
  assert.equal(rebuilt.project().truthHash, firstHash, 'ledger replay must not depend on snapshot')
  assert.equal(rebuilt.lookupCompletedToolReceipt('request-root', 'tool-call-once')?.id, seed[6].id)
  await rebuilt.close()

  const sessionDirectory = path.dirname(snapshotPath)
  const persisted = await readTreeText(sessionDirectory)
  for (const leaked of [
    'sk-fixture-raw-secret-1234567890',
    'raw-bearer-fixture',
    'hunter2-fixture',
    'sk-tool-secret-fixture',
    'FULL_TOOL_BODY_DO_NOT_LEDGER',
  ]) {
    assert.equal(persisted.includes(leaked), false, 'ledger leaked ' + leaked)
  }
  const segments = (await readdir(sessionDirectory)).filter((name) => /^events-\d+\.jsonl$/.test(name))
  assert.ok(segments.length > 1, '10,000-event fixture must exercise segmented persistence')


  await assertMutationKilled(
    source,
    'traversal',
    `  return readable + '-' + sha256(sessionId).slice(0, 12);`,
    `  return sessionId;`,
    async (MutantContextFabric, mutationDirectory) => {
      const root = path.join(mutationDirectory, 'root')
      const mutant = await MutantContextFabric.open({ directory: root, sessionId: '../escaped' })
      try {
        const relative = path.relative(path.resolve(root), mutant.sessionDirectory)
        assert.ok(relative !== '..' && !relative.startsWith('..' + path.sep))
      } finally {
        await mutant.close()
      }
    },
  )

  await assertMutationKilled(
    source,
    'torn-tail',
    `    if (tornFinalTail) {
      await durableTruncate(filePath, lastVerifiedOffset);
    }`,
    `    if (false && tornFinalTail) {
      await durableTruncate(filePath, lastVerifiedOffset);
    }`,
    async (MutantContextFabric, mutationDirectory) => {
      const mutant = await MutantContextFabric.open({ directory: mutationDirectory, sessionId: 'tail' })
      await mutant.append({
        kind: 'assistant_checkpoint',
        provenance: { actor: 'assistant', source: 'mutation' },
        data: { summary: 'committed', openLoops: [] },
      })
      const segment = path.join(
        mutant.sessionDirectory,
        (await readdir(mutant.sessionDirectory)).find((name) => /^events-\d+\.jsonl$/.test(name)),
      )
      await mutant.close()
      const committed = await readFile(segment, 'utf8')
      await writeFile(segment, committed + '{"schemaVersion":', 'utf8')
      const reopened = await MutantContextFabric.open({ directory: mutationDirectory, sessionId: 'tail' })
      await reopened.close()
      assert.equal(await readFile(segment, 'utf8'), committed)
    },
  )

  await assertMutationKilled(
    source,
    'concurrent-open',
    `    const previous = SESSION_WRITE_TAILS.get(this.sessionDirectory) ?? Promise.resolve();`,
    `    const previous = Promise.resolve();`,
    async (MutantContextFabric, mutationDirectory) => {
      const instances = []
      for (let index = 0; index < 16; index += 1) {
        instances.push(await MutantContextFabric.open({
          directory: mutationDirectory,
          sessionId: 'shared',
        }))
      }
      try {
        const events = await Promise.all(instances.map((instance, index) => instance.append({
          kind: 'assistant_checkpoint',
          provenance: { actor: 'assistant', source: 'mutation-' + index },
          data: { summary: 'concurrent ' + index, openLoops: [] },
        })))
        assert.deepEqual(
          events.map((event) => event.seq).sort((a, b) => a - b),
          Array.from({ length: instances.length }, (_, index) => index + 1),
        )
      } finally {
        await Promise.all(instances.map((instance) => instance.close()))
      }
    },
  )

  await assertMutationKilled(
    source,
    'expiry-clock',
    `    const effectiveAsOf = explicitAsOf ?? new Date(this.now()).toISOString();`,
    `    const effectiveAsOf = explicitAsOf ?? this.events.at(-1)?.sourceTime ?? new Date(this.now()).toISOString();`,
    async (MutantContextFabric, mutationDirectory) => {
      let now = Date.parse('2026-08-04T10:00:00.000Z')
      const mutant = await MutantContextFabric.open({
        directory: mutationDirectory,
        sessionId: 'expiry',
        now: () => now,
      })
      try {
        await mutant.append({
          kind: 'assistant_checkpoint',
          sourceTime: '2026-08-04T09:59:00.000Z',
          provenance: { actor: 'assistant', source: 'mutation' },
          data: {
            summary: 'expires',
            claims: [{ key: 'lease', value: 'active', expiresAt: '2026-08-04T10:01:00.000Z' }],
            openLoops: [],
          },
        })
        now = Date.parse('2026-08-04T10:02:00.000Z')
        assert.equal(mutant.project().activeClaims.some((claim) => claim.key === 'lease'), false)
      } finally {
        await mutant.close()
      }
    },
  )

  await assertMutationKilled(
    source,
    'delta-cursor',
    `  view.deltaCursor.throughInclusive = acceptedViewFrontier(events, projection, view, cursor);`,
    `  view.deltaCursor.throughInclusive = events.at(-1)?.seq ?? cursor;`,
    async (MutantContextFabric, mutationDirectory) => {
      const mutant = await MutantContextFabric.open({ directory: mutationDirectory, sessionId: 'cursor' })
      try {
        await mutant.appendMany(Array.from({ length: 80 }, (_, index) => ({
          kind: 'assistant_checkpoint',
          provenance: { actor: 'assistant', source: 'mutation' },
          data: { summary: 'delta ' + index, openLoops: [] },
        })))
        const first = mutant.compileProviderView({ profile: 'openai', budget: 8_192, cursor: 0 })
        const second = mutant.compileProviderView({
          profile: 'openai',
          budget: 8_192,
          cursor: first.deltaCursor.throughInclusive,
        })
        assert.deepEqual(
          [...first.deltaEvents, ...second.deltaEvents].map((event) => event.seq),
          Array.from({ length: 80 }, (_, index) => index + 1),
        )
      } finally {
        await mutant.close()
      }
    },
  )

  await assertMutationKilled(
    source,
    'redaction',
    `  const raw = redactSecrets(typeof value === 'string' ? value : String(value ?? ''));`,
    `  const raw = typeof value === 'string' ? value : String(value ?? '');`,
    async (MutantContextFabric, mutationDirectory) => {
      const mutant = await MutantContextFabric.open({ directory: mutationDirectory, sessionId: 'redaction' })
      try {
        await mutant.append({
          kind: 'user_intent',
          provenance: { actor: 'user', source: 'mutation' },
          data: { goal: 'password: "mutation secret with spaces"', constraints: [] },
        })
        assert.equal((await readTreeText(mutant.sessionDirectory)).includes('mutation secret with spaces'), false)
      } finally {
        await mutant.close()
      }
    },
  )

  await assertMutationKilled(
    source,
    'interrupted-retention',
    `  const protectedRecentDialogue = new Set(
    view.recentDialogue.slice(interruptedContinuationStart(view.recentDialogue)),
  );`,
    `  const protectedRecentDialogue = new Set<RecentDialogueItem>();`,
    async (MutantContextFabric, mutationDirectory) => {
      const mutant = await MutantContextFabric.open({ directory: mutationDirectory, sessionId: 'interrupted' })
      try {
        await mutant.appendMany(Array.from({ length: 20 }, (_, index) => ({
          kind: 'file_touch',
          provenance: { actor: 'assistant', source: 'mutation' },
          data: {
            path: 'C:/workspace/metadata-' + index + '-' + 'x'.repeat(180),
            action: 'read',
          },
        })))
        const view = mutant.compileProviderView({
          profile: 'openai',
          budget: 512,
          cursor: mutant.lastSeq,
          recentDialogue: [
            { role: 'assistant', text: '[interrupted] partial checkpoint' },
            { role: 'user', text: 'INTERRUPTED_TURN_RECOVERY_MARKER resume' },
          ],
        })
        assert.equal(
          view.recentDialogue.some((item) => item.text.includes('INTERRUPTED_TURN_RECOVERY_MARKER')),
          true,
        )
      } finally {
        await mutant.close()
      }
    },
  )
  console.log(
    'context-fabric guard: green (events=10000, segments=' + segments.length
      + ', truth=' + firstHash.slice(0, 16) + ', profiles=4, mutants=7)',
  )
} finally {
  await rm(workDir, { recursive: true, force: true })
  removeApexTransientOwnershipManifest(workDir)
}
