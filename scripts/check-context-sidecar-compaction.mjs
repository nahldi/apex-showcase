#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadFabric, loadRuntime, repoRoot } from './check-context-conservation.mjs'
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs'

const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const stableValue = (value) => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'bigint') return value.toString()
  if (value === undefined) return null
  if (Array.isArray(value)) return value.map(stableValue)
  if (typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
  return String(value)
}
const stableStringify = (value) => JSON.stringify(stableValue(value))
const receiptKey = (identity) => sha256(stableStringify({
  requestId: identity.requestId,
  toolCallId: identity.toolCallId,
  workerId: identity.workerId ?? null,
  workerAttemptId: identity.workerAttemptId ?? null,
})) + '.json'
const identityDigest = (identity) => sha256(stableStringify({
  requestId: identity.requestId,
  toolCallId: identity.toolCallId,
  toolName: identity.toolName,
  args: identity.args,
  workerId: identity.workerId ?? null,
  workerAttemptId: identity.workerAttemptId ?? null,
  dependencyEventIds: [...new Set(identity.dependencyEventIds ?? [])].sort(),
  dependencyScope: identity.dependencyScope ?? null,
  verifier: identity.verifier ?? null,
  atomIdentity: identity.atomIdentity ?? null,
}))
const envelopeFor = (identity, index) => {
  const result = { index, ok: index % 7 !== 0, lane: index % 3 }
  return {
    schemaVersion: 1,
    identityHash: identityDigest(identity),
    resultHash: sha256(stableStringify(result)),
    status: index % 7 === 0 ? 'failed' : 'completed',
    result,
  }
}
const identityFor = (index, prefix = 'bulk') => ({
  requestId: `${prefix}-request-${index}`,
  toolCallId: `${prefix}-call-${index}`,
  toolName: index % 2 ? 'write_file' : 'shell_command',
  args: { index, prefix },
})
const runtimeOptions = (rootDir) => ({
  rootDir,
  onError: () => undefined,
  sanitizeToolResult: (value) => value,
  isSuccessfulToolResult: (value) => value?.ok !== false,
})
const exposePack = (source) => source + '\nexport { ContextTerminalReceiptPack };\n'
const loadPackRuntime = (mutate = (source) => source) => loadRuntime({
  mutations: {
    'electron/contextFabricRuntime.ts': (source) => exposePack(mutate(source)),
  },
})
const writeInBatches = async (items, writer, width = 128) => {
  for (let offset = 0; offset < items.length; offset += width) {
    await Promise.all(items.slice(offset, offset + width).map(writer))
  }
}
const looseJsonNames = async (directory) => {
  const names = []
  for (const child of ['receipts', 'effects']) {
    const childPath = path.join(directory, child)
    try {
      for (const name of await readdir(childPath)) {
        if (name.endsWith('.json') && name !== 'terminal-v1.index.json') names.push(`${child}/${name}`)
      }
    } catch {}
  }
  return names
}

const root = await mkdtemp(path.join(os.tmpdir(), 'apex-context-sidecar-pack-'))
writeApexTransientOwnershipManifest(root)
let scaleRebuildMs = Number.NaN
let scaleLookupMs = Number.NaN
const exactOnceOutput = execFileSync(process.execPath, ['scripts/check-context-exact-once.mjs'], {
  cwd: repoRoot,
  encoding: 'utf8',
  windowsHide: true,
})
assert.match(exactOnceOutput, /dispatched->unknown recovery/, 'before/after dispatch crash oracle must stay green')
const runtimeSource = await readFile(path.join(repoRoot, 'electron', 'contextFabricRuntime.ts'), 'utf8')
const rebuildSource = runtimeSource.slice(
  runtimeSource.indexOf('private static async rebuildIndex('),
  runtimeSource.indexOf('private enqueue<T>', runtimeSource.indexOf('private static async rebuildIndex(')),
)
assert.match(rebuildSource, /readFileRangeFully/, 'pack index rebuild must stream bounded frames')
assert.doesNotMatch(rebuildSource, /fs\.readFile\(packPath\)/, 'pack index rebuild must never allocate the whole append-only pack')
assert.match(runtimeSource, /TERMINAL_RECEIPT_SHARD_COUNT = 512/, 'pack storage must shard keys into a fixed exact count')
assert.match(runtimeSource, /stat\.size > MAX_TERMINAL_RECEIPT_INDEX_BYTES \+ 1/, 'index bytes must be bounded before whole-file parse')
assert.match(runtimeSource, /Object\.keys\(entries\)\.length > MAX_TERMINAL_RECEIPT_SHARD_ENTRIES/, 'each shard must cap dense record count')
assert.match(runtimeSource, /MAX_TERMINAL_RECEIPT_BLOB_STORE_BYTES = 512 \* 1_024 \* 1_024/, 'large exact results need a bounded blob store')
assert.ok(512 * 64 * 1_024 <= 32 * 1_024 * 1_024, 'all shard indexes together must stay at or below 32 MiB')
const loaded = await loadPackRuntime()
try {
  const { ContextTerminalReceiptPack, ContextFabricRuntime } = loaded.module
  assert.equal(typeof ContextTerminalReceiptPack?.open, 'function', 'terminal pack must remain independently crash-testable')

                                                                          
                                                                             
  const scaleDir = path.join(root, 'scale-session')
  await mkdir(scaleDir, { recursive: true })
  const records = Array.from({ length: 20_000 }, (_, index) => {
    const identity = identityFor(index)
    return { key: receiptKey(identity), envelope: envelopeFor(identity, index) }
  })
  const pack = await ContextTerminalReceiptPack.open(scaleDir)
  await pack.appendRecords(records)
  await pack.close()
  const scaleReceiptDir = path.join(scaleDir, 'receipts')
  const scaleNames = await readdir(scaleReceiptDir)
  const packNames = scaleNames.filter((name) => /^terminal-v2-[a-f0-9]{3}\.pack$/.test(name))
  const indexNames = scaleNames.filter((name) => /^terminal-v2-[a-f0-9]{3}\.index\.json$/.test(name))
  assert.ok(packNames.length > 1 && packNames.length <= 512, '20k records must distribute across bounded shards')
  assert.equal(packNames.length, indexNames.length, 'every pack shard needs one replaceable index')
  assert.ok((await stat(path.join(scaleReceiptDir, packNames[0]))).size > 0, '20k sharded pack must be non-empty')
  for (const name of packNames) {
    assert.ok((await stat(path.join(scaleReceiptDir, name))).size <= 4 * 1_024 * 1_024,
      `${name} must stay under the per-shard pack bound`)
  }
  for (const name of indexNames) {
    const indexPath = path.join(scaleReceiptDir, name)
    assert.ok((await stat(indexPath)).size <= 64 * 1_024 + 1,
      `${name} must stay under the pre-parse byte bound`)
    const index = JSON.parse(await readFile(indexPath, 'utf8'))
    assert.ok(Object.keys(index.entries).length <= 256,
      `${name} must stay under the dense-record bound`)
  }
  await Promise.all(indexNames.map((name) => unlink(path.join(scaleReceiptDir, name))))
  const rebuildStarted = performance.now()
  const restartedPack = await ContextTerminalReceiptPack.open(scaleDir)
  scaleRebuildMs = performance.now() - rebuildStarted
  assert.ok(scaleRebuildMs < 2_000, `20k index rebuild crossed the ADR revisit trigger, observed ${scaleRebuildMs.toFixed(1)}ms`)
  const lookupStarted = performance.now()
  for (let index = 0; index < records.length; index += 1) {
    const restored = await restartedPack.lookup(records[index].key, records[index].envelope.identityHash)
    assert.deepEqual(restored, records[index].envelope, `packed receipt ${index} must survive index rebuild`)
  }
  await restartedPack.close()
  scaleLookupMs = performance.now() - lookupStarted
  assert.ok(scaleLookupMs < 20_000, `20k sharded exact lookup must stay bounded, observed ${scaleLookupMs.toFixed(1)}ms`)

                                                                            
                                                  
  const migrateDir = path.join(root, 'migrate-session')
  await mkdir(path.join(migrateDir, 'receipts'), { recursive: true })
  await mkdir(path.join(migrateDir, 'effects'), { recursive: true })
  const receiptRows = Array.from({ length: 600 }, (_, index) => {
    const identity = identityFor(index, 'loose-receipt')
    return { key: receiptKey(identity), envelope: envelopeFor(identity, index) }
  })
  const effectRows = Array.from({ length: 600 }, (_, index) => {
    const identity = identityFor(index, 'loose-effect')
    const envelope = envelopeFor(identity, index)
    return { key: receiptKey(identity), envelope }
  })
  await writeInBatches(receiptRows, ({ key, envelope }) => writeFile(path.join(migrateDir, 'receipts', key), stableStringify(envelope) + '\n'))
  await writeInBatches(effectRows, ({ key, envelope }, index) => writeFile(path.join(migrateDir, 'effects', key), stableStringify({
    schemaVersion: 2,
    identityHash: envelope.identityHash,
    state: envelope.status === 'completed' ? 'success' : 'failed',
    resultHash: envelope.resultHash,
    result: envelope.result,
    updatedAt: new Date(1_700_000_000_000 + index).toISOString(),
  }) + '\n'))
  const legacyIdentity = identityFor(700, 'legacy-implicit-status')
  const legacyEnvelope = envelopeFor(legacyIdentity, 701)
  const legacyKey = receiptKey(legacyIdentity)
  const { status: _legacyStatus, ...legacyWithoutStatus } = legacyEnvelope
  await writeFile(path.join(migrateDir, 'receipts', legacyKey), stableStringify(legacyWithoutStatus) + '\n')
  await writeFile(path.join(migrateDir, 'effects', legacyKey), stableStringify({
    schemaVersion: 2, identityHash: legacyEnvelope.identityHash, state: 'success',
    resultHash: legacyEnvelope.resultHash, result: legacyEnvelope.result, updatedAt: '2026-08-12T18:00:00.000Z',
  }) + '\n')
  const unresolvedRows = Array.from({ length: 128 }, (_, index) => {
    const identity = identityFor(index, 'unresolved')
    return { key: receiptKey(identity), digest: identityDigest(identity), state: ['intent', 'dispatched', 'unknown'][index % 3] }
  })
  await writeInBatches(unresolvedRows, ({ key, digest, state }) => writeFile(path.join(migrateDir, 'effects', key), stableStringify({
    schemaVersion: 2, identityHash: digest, state, updatedAt: '2026-08-12T18:00:00.000Z',
  }) + '\n'))
  const migratePack = await ContextTerminalReceiptPack.open(migrateDir)
  const migrated = await migratePack.compactLoose(true)
  assert.equal(migrated.unresolved, 128, 'all unresolved effects must remain loose')
  assert.ok(migrated.terminalLoose <= 1_024, 'terminal loose files must converge below the hard cap')
  assert.equal((await looseJsonNames(migrateDir)).filter((name) => name.startsWith('effects/')).length, 128)
  const migratedNames = await readdir(path.join(migrateDir, 'receipts'))
  assert.ok(migratedNames.some((name) => /^terminal-v2-[a-f0-9]{3}\.pack$/.test(name)))
  assert.ok(migratedNames.some((name) => /^terminal-v2-[a-f0-9]{3}\.index\.json$/.test(name)))
  await migratePack.close()

                                                                               
                                                                          
  const runtimeRoot = path.join(root, 'runtime')
  const sessionId = 'runtime-pack-replay'
  const identity = identityFor(1, 'runtime')
  let executions = 0
  const firstRuntime = new ContextFabricRuntime(runtimeOptions(runtimeRoot))
  const first = await firstRuntime.executeToolExactlyOnce(sessionId, identity, async () => {
    executions += 1
    return { ok: true, executions }
  })
  await firstRuntime.compactTerminalSidecars(sessionId, true)
  await firstRuntime.flushAndCloseAll()
  const [runtimeSessionName] = await readdir(runtimeRoot)
  const runtimeSessionDir = path.join(runtimeRoot, runtimeSessionName)
  const eventSegments = (await readdir(runtimeSessionDir)).filter((name) => /^events-\d+\.jsonl$/.test(name)).sort()
  const runtimeEvents = []
  for (const name of eventSegments) {
    for (const line of (await readFile(path.join(runtimeSessionDir, name), 'utf8')).split(/\r?\n/).filter(Boolean)) {
      runtimeEvents.push(JSON.parse(line))
    }
  }
  const completedReceipt = runtimeEvents.find((event) => event.kind === 'completed_tool_receipt')
  assert.match(String(completedReceipt?.data?.spillRef ?? ''), /^context-receipt:\/\/sha256\/[a-f0-9]{64}\/[a-f0-9]{64}$/,
    'canonical receipt must advertise a storage-independent private reference')
  const secondRuntime = new ContextFabricRuntime(runtimeOptions(runtimeRoot))
  assert.deepEqual(
    await secondRuntime.resolveTerminalReceipt(sessionId, completedReceipt.data.spillRef),
    first,
    'logical receipt reference must resolve the exact result after loose compaction',
  )
  assert.deepEqual(
    await secondRuntime.resolveTerminalReceipt(sessionId, `receipts/${receiptKey(identity)}`),
    first,
    'legacy loose-file references must resolve through the pack after upgrade',
  )
  assert.deepEqual(
    await secondRuntime.resolveTerminalReceipt(sessionId, `receipts/terminal-v1.pack#${receiptKey(identity)}`),
    first,
    'legacy exact-pack references must remain readable after upgrade',
  )
  await assert.rejects(
    secondRuntime.resolveTerminalReceipt('foreign-session', completedReceipt.data.spillRef),
    /missing from loose and packed storage/,
    'opaque receipt references must remain private to their owning session',
  )
  const second = await secondRuntime.executeToolExactlyOnce(sessionId, identity, async () => {
    executions += 1
    return { ok: true, executions }
  })
  assert.deepEqual(second, first)
  assert.equal(executions, 1, 'packed terminal receipt must block a duplicate external invocation')
  await secondRuntime.flushAndCloseAll()

                                                                           
                                                                               
                                                                  
  const imageRoot = path.join(root, 'runtime-image')
  const imageSession = 'runtime-image-pack-replay'
  const imageIdentity = identityFor(2, 'runtime-image')
  const imageData = 'QUJD'.repeat(560_000)
  const imageResult = `\0CAB_IMG\0${JSON.stringify({
    text: 'large image receipt',
    images: [{ media_type: 'image/png', data: imageData }],
  })}`
  assert.ok(imageResult.length > 2 * 1024 * 1024, 'image receipt fixture must exceed two MiB')
  const imageRuntime = new ContextFabricRuntime(runtimeOptions(imageRoot))
  assert.equal(await imageRuntime.executeToolExactlyOnce(imageSession, imageIdentity, async () => imageResult), imageResult)
  await imageRuntime.compactTerminalSidecars(imageSession, true)
  await imageRuntime.flushAndCloseAll()
  const imageRestart = new ContextFabricRuntime(runtimeOptions(imageRoot))
  const [imageSessionName] = await readdir(imageRoot)
  const imageEvents = []
  for (const name of (await readdir(path.join(imageRoot, imageSessionName))).filter((item) => /^events-\d+\.jsonl$/.test(item)).sort()) {
    for (const line of (await readFile(path.join(imageRoot, imageSessionName, name), 'utf8')).split(/\r?\n/).filter(Boolean)) {
      imageEvents.push(JSON.parse(line))
    }
  }
  const imageReceipt = imageEvents.find((event) => event.kind === 'completed_tool_receipt')
  assert.equal(await imageRestart.resolveTerminalReceipt(imageSession, imageReceipt.data.spillRef), imageResult,
    'multi-megabyte image receipt must resolve byte-exact after compaction')
  let followupExecutions = 0
  const followupIdentity = identityFor(3, 'runtime-image-followup')
  const followupResult = await imageRestart.executeToolExactlyOnce(imageSession, followupIdentity, async () => {
    followupExecutions += 1
    return { ok: true, afterLargeImage: true }
  })
  assert.deepEqual(followupResult, { ok: true, afterLargeImage: true },
    'large image compaction must not poison the next tool')
  assert.equal(followupExecutions, 1, 'subsequent tool must execute exactly once')
  await imageRestart.flushAndCloseAll()

                                                                              
  const blockedRoot = path.join(root, 'blocked')
  const blockedSession = 'unresolved-cap'
  const bootstrap = new ContextFabricRuntime(runtimeOptions(blockedRoot))
  await bootstrap.appendUserIntent(blockedSession, { requestId: 'bootstrap', text: 'bootstrap', provider: 'openai', model: 'gpt-5.6-sol' })
  await bootstrap.flushAndCloseAll()
  const [blockedSessionDir] = await readdir(blockedRoot)
  const blockedEffects = path.join(blockedRoot, blockedSessionDir, 'effects')
  await mkdir(blockedEffects, { recursive: true })
  await writeInBatches(unresolvedRows, ({ key, digest, state }) => writeFile(path.join(blockedEffects, key), stableStringify({
    schemaVersion: 2, identityHash: digest, state, updatedAt: '2026-08-12T18:00:00.000Z',
  }) + '\n'))
  const blockedRuntime = new ContextFabricRuntime(runtimeOptions(blockedRoot))
  let blockedExecutions = 0
  await assert.rejects(
    blockedRuntime.executeToolExactlyOnce(blockedSession, identityFor(999, 'blocked'), async () => {
      blockedExecutions += 1
      return { ok: true }
    }),
    /128|unresolved|reconciliation|admission/i,
  )
  assert.equal(blockedExecutions, 0, 'unresolved ceiling must fail closed before dispatch')
  await blockedRuntime.flushAndCloseAll()
} finally {
  await loaded.dispose()
}

                                                                           
                                                                                
for (const [label, marker] of [
  ['after-pack-fsync', '// Context sidecar crash cut: pack fsync complete.'],
  ['before-loose-delete', '// Context sidecar crash cut: index checkpoint complete.'],
]) {
  const mutant = await loadPackRuntime((source) => {
    assert.ok(source.includes(marker), `${label} marker must exist`)
    return source.replace(marker, `${marker}\n    if (globalThis.__APEX_CONTEXT_PACK_CRASH__ === '${label}') throw new Error('injected ${label}')`)
  })
  const cutDir = path.join(root, `cut-${label}`)
  const identity = identityFor(1, label)
  const envelope = envelopeFor(identity, 1)
  const key = receiptKey(identity)
  let cutPack
  try {
    await mkdir(path.join(cutDir, 'receipts'), { recursive: true })
    await writeFile(path.join(cutDir, 'receipts', key), stableStringify(envelope) + '\n')
    globalThis.__APEX_CONTEXT_PACK_CRASH__ = label
    cutPack = await mutant.module.ContextTerminalReceiptPack.open(cutDir)
    await assert.rejects(cutPack.compactLoose(true), new RegExp(label))
  } finally {
    delete globalThis.__APEX_CONTEXT_PACK_CRASH__
    await cutPack?.close().catch(() => undefined)
    await mutant.dispose()
  }
  const recovery = await loadPackRuntime()
  try {
    const recovered = await recovery.module.ContextTerminalReceiptPack.open(cutDir)
    assert.deepEqual(await recovered.lookup(key, envelope.identityHash), envelope, `${label} must recover exact terminal result`)
    await recovered.close()
  } finally {
    await recovery.dispose()
  }
}

                                                                              
                                                                             
const fabricLoaded = await loadFabric()
try {
  const deletionRoot = path.join(root, 'deletion')
  const fabric = await fabricLoaded.module.ContextFabric.open({ directory: deletionRoot, sessionId: 'delete-packed-session' })
  const event = await fabric.append({
    kind: 'user_intent', requestId: 'delete-request',
    provenance: { actor: 'user', source: 'fixture' },
    data: { goal: 'Delete the packed session.', constraints: [] },
  })
  const packDir = path.join(fabric.sessionDirectory, 'receipts')
  await mkdir(packDir, { recursive: true })
  await writeFile(path.join(packDir, 'terminal-v1.pack'), 'fixture')
  await writeFile(path.join(packDir, 'terminal-v1.index.json'), '{}')
  await writeFile(path.join(packDir, 'terminal-v2-000.pack'), 'fixture')
  await writeFile(path.join(packDir, 'terminal-v2-000.index.json'), '{}')
  await mkdir(path.join(packDir, 'terminal-blobs'), { recursive: true })
  await writeFile(path.join(packDir, 'terminal-blobs', `${'a'.repeat(64)}.json`), '{}')
  await fabric.commitDeletion({
    deletionId: 'delete-pack', sessionId: 'delete-packed-session', allAtoms: true,
    targetAtomIds: [event.id], scope: 'session', policyVersion: '1', userDataDir: deletionRoot, replicas: [],
  })
  await assert.rejects(stat(path.join(packDir, 'terminal-v1.pack')), /ENOENT/)
  await assert.rejects(stat(path.join(packDir, 'terminal-v1.index.json')), /ENOENT/)
  await assert.rejects(stat(path.join(packDir, 'terminal-v2-000.pack')), /ENOENT/)
  await assert.rejects(stat(path.join(packDir, 'terminal-v2-000.index.json')), /ENOENT/)
  await assert.rejects(stat(path.join(packDir, 'terminal-blobs')), /ENOENT/)
  await fabric.close()
} finally {
  await fabricLoaded.dispose()
  await rm(root, { recursive: true, force: true })
  removeApexTransientOwnershipManifest(root)
}

console.log(`context sidecar compaction: ok (20k mixed receipts, rebuild=${scaleRebuildMs.toFixed(1)}ms, lookup=${scaleLookupMs.toFixed(1)}ms, <=1024 loose, crash cuts=4, unresolved cap=128, deletion clean)`)
