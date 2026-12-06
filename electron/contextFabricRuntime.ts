import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import {
  ContextFabric,
  contextConsumerLineageKey,
  type ContextAtomIdentity,
  type ContextConsumerIdentity,
  type ContextDeliveryAtom,
  type ContextDeletionRequest,
  type ContextDeletionReceipt,
  type ContextFabricProjection,
  type ContextFabricEventInput,
  type ContextProofBinding,
  type ContextSupportEdge,
  type CompletionAssessment,
  type ProviderProfile,
  type ProviderView,
  type RecentDialogueItem,
  type SupportInvalidationReason,
  type VerifierReceiptBinding,
} from './contextFabric.js'
import { transformToolResultText } from './toolImageResult.js'
import { checkpointStatusFor, type TerminalDisposition } from './turnTerminal.js'
import {
  AcceptedUnsettledDeliveryGate,
  type ArchivedQuarantineRow,
  type QuarantineRow,
} from './contextFabricSettlement.js'

const DEFAULT_MAX_PROVIDER_VIEW_CHARS = 8_000
export const CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION = 2 as const
export const STATELESS_LOCAL_DELIVERY_COVERAGE = true as const

export interface ContextFabricAckReceipt {
  status: 'acked' | 'accepted_unsettled'
  retrySafe: boolean
  deliveryId: string
  cause?: string
  expected?: string
  actual?: string
}
export const CONTEXT_FABRIC_V2_MAX_WIRE_BYTES = 1_024
const DEFAULT_SNAPSHOT_RATIO = 0.575
const MAX_BOUNDARY_TEXT = 4_096
const MAX_RECEIPT_RESULT_CHARS = 64_000
const MAX_CONTEXT_DEBT_STATE_ATOMS = 128
const MAX_STATELESS_LOCAL_CREDIT_POSITIONS = 65_536
const STATELESS_FRONTIER_NOTE = 'stateless q[1]=provider-persistent frontier: 0 by design, not first-delivery; local ACK coverage is app-owned and advances offset'
                                                                            
                                                                                
                                                                               
const TOOL_TAIL_JOIN_BARRIER_MS = 2_000
const FABRIC_OPEN_ERROR_CODE = 'context-fabric-open'

export interface ContextFabricRuntimeOptions {
  rootDir: string
  maxProviderViewChars?: number
  protocolVersion?: typeof CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION
  snapshotContextUsageRatio?: number
  onError?: (error: unknown, context: string, sessionId?: string) => void
  sanitizeToolResult?: (result: unknown) => unknown
  isSuccessfulToolResult?: (result: unknown) => boolean
}

export interface ContextFabricProviderProfile {
  provider: ProviderProfile
  model: string
  consumer?: ContextConsumerIdentity
}

export interface ContextModelTarget { provider: string; model: string }
export interface ContextFallbackTarget extends ContextModelTarget { outcome: string; reason?: string }

export interface ContextFabricDelivery {
  deliveryId?: string
  sessionId: string
  provider: ProviderProfile
  requestId: string
  consumer: ContextConsumerIdentity
  requestedTarget?: ContextModelTarget
  fallbackLineage?: ContextFallbackTarget[]
  fromExclusive: number
  throughInclusive: number
  viewHash: string
  protocolVersion?: typeof CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION
  retentionMode?: 'persistent_thread' | 'stateless_request'
  generationHash?: string
  baseDebtRoot?: string
  nextDebtRoot?: string
  baseLocalDebtRoot?: string
  nextLocalDebtRoot?: string
  localFromExclusive?: number
  localThroughInclusive?: number
  pageAtomRoot?: string
  partitionRoot?: string
  canonicalAtomRoot?: string
  canonicalAtomCount?: number
  nextDebtCount?: number
  byteLength?: number
}

export interface PreparedContextFabricView {
  block: string
  delivery?: ContextFabricDelivery
  available: boolean
  firstDelivery: boolean
  hasMore: boolean
  settlement?: ContextFabricAckReceipt
}

export function shouldBoundProviderHistoryForFabric(view: PreparedContextFabricView): boolean {
  return view.available
}

function messageContainsToolBlock(message: { content: unknown }, types: ReadonlySet<string>): boolean {
  return Array.isArray(message.content)
    && message.content.some((block) => block && typeof block === 'object' && types.has(String((block as { type?: unknown }).type || '')))
}

function providerMessageChars(message: { role: string; content: unknown }): number {
  try {
    const content = typeof message.content === 'string'
      ? message.content
      : JSON.stringify(message.content)
    return message.role.length + content.length + 32
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

   
                                                                           
                                                                                
                                                                            
                       
   
export function selectBoundedContextFabricHistory<T extends { role: string; content: unknown }>(
  messages: readonly T[],
  recentMessageCount = 4,
  recentHistoryCharBudget = 8_000,
): T[] {
  if (messages.length === 0) return []
  const toolResultType = new Set(['tool_result'])
  let activeUserIndex = -1
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === 'user' && !messageContainsToolBlock(message, toolResultType)) {
      activeUserIndex = index
      break
    }
  }
  if (activeUserIndex < 0) activeUserIndex = messages.length - 1

  const activeRequest = messages.slice(activeUserIndex)
  const maxHistoricalMessages = Math.max(0, recentMessageCount - Math.min(activeRequest.length, recentMessageCount))
  const retainedHistory: T[] = []
  let remainingChars = Math.max(0, recentHistoryCharBudget)
  for (
    let index = activeUserIndex - 1;
    index >= 0 && retainedHistory.length < maxHistoricalMessages;
    index -= 1
  ) {
    const chars = providerMessageChars(messages[index])
    if (chars > remainingChars) break
    retainedHistory.unshift(messages[index])
    remainingChars -= chars
  }
  return [...retainedHistory, ...activeRequest]
}

export interface ContextFabricToolIdentity {
  requestId: string
  toolCallId: string
  toolName: string
  args: unknown
  effectClass?: 'read_only' | 'mutating'
  workerId?: string
  workerAttemptId?: string
  dependencyEventIds?: string[]
  dependencyScope?: string
  verifier?: { obligationId: string; scope: string; verifierId: string }
  atomIdentity?: ContextAtomIdentity
}

export interface ProofObligationBoundary {
  requestId: string
  obligationId: string
  statement: string
  required: boolean
  scope: string
  support: ContextSupportEdge[]
  verifierReceiptIds?: string[]
  waiverApprovalReceiptId?: string
  identity: ContextAtomIdentity
}

export interface SupportInvalidationBoundary {
  requestId: string
  targetEventIds: string[]
  reason: SupportInvalidationReason
  detail?: string
  scope: string
  identity: ContextAtomIdentity
  operatorInitiated?: boolean
}

export interface OperatorApprovalBoundary {
  requestId: string
  approvalId: string
  obligationId: string
  scope: string
  approvedBy: string
  identity: ContextAtomIdentity
}

export interface UserIntentBoundary {
  requestId: string
  text: string
  constraints?: string[]
  provider?: string
  model?: string
  identity?: ContextAtomIdentity
  consumer?: ContextConsumerIdentity
  requestedTarget?: ContextModelTarget
  fallbackLineage?: ContextFallbackTarget[]
}

export interface AssistantCheckpointBoundary {
  requestId: string
                                                                         
                                                                           
                                                                                  
                                                                                  
                                           
  status: TerminalDisposition
  text: string
  openLoops?: string[]
  provider?: string
  model?: string
  identity?: ContextAtomIdentity
  support?: ContextSupportEdge[]
  scope?: string
}

export interface CursorBoundary {
  requestId: string
  kind: 'provider' | 'worker' | 'todo' | 'file'
  text: string
  provider?: string
  model?: string
  identity?: ContextAtomIdentity
}

export interface TerminalErrorBoundary {
  requestId: string
  code: string
  message: string
  retryable: boolean
  provider?: string
  model?: string
  identity?: ContextAtomIdentity
}

export interface ContinuitySemanticState {
  goal?: string
  status?: string
  filesTouched?: string[]
  todos?: Array<{ content: string; status: string }>
  workers?: Array<{
    id: string
    status: string
    title?: string
    provider?: string
    model?: string
  }>
  provider?: string
  model?: string
}

interface ReceiptEnvelope {
  schemaVersion: 1
  identityHash: string
  resultHash: string
                                                                                     
  status?: 'completed' | 'failed'
  result: unknown
  verifier?: VerifierReceiptBinding
}

interface EffectEnvelope {
  schemaVersion: 2
  identityHash: string
  state: 'intent' | 'dispatched' | 'success' | 'failed' | 'unknown'
  resultHash?: string
  result?: unknown
  verifier?: VerifierReceiptBinding
  updatedAt: string
}

export function normalizeContextFabricReceiptResult(
  value: unknown,
  mask: (text: string) => string | { masked: string },
  budget: (maskedText: string) => string,
): string {
  const raw = typeof value === 'string' ? value : String(value ?? '')
  const maskResult = (text: string): string => {
    const firstPass = mask(text)
    const masked = typeof firstPass === 'string' ? firstPass : String(firstPass?.masked ?? '')
    return masked.replace(
      /(\b(?:password|passwd|pwd|secret|token|api[_-]?key|authorization)\b\s*[:=]\s*)(["'])([^"'\\\r\n]{8,4096})\2/gi,
      (_match, prefix: string, quote: string) => `${prefix}${quote}[masked]${quote}`,
    )
  }
  return transformToolResultText(raw, (text) => budget(maskResult(text)))
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function stableValue(value: unknown, seen = new Set<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'bigint') return value.toString()
  if (value === undefined) return null
  if (Array.isArray(value)) return value.map((item) => stableValue(item, seen))
  if (typeof value === 'object') {
    if (seen.has(value as object)) throw new Error('Context Fabric identity contains a cycle')
    seen.add(value as object)
    const output: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      output[key] = stableValue((value as Record<string, unknown>)[key], seen)
    }
    seen.delete(value as object)
    return output
  }
  return String(value)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value))
}

function boundedText(value: unknown, max = MAX_BOUNDARY_TEXT): string {
  const text = typeof value === 'string' ? value : String(value ?? '')
  if (text.length <= max) return text
  const marker = `\n[... ${text.length - max} chars omitted ...]`
  return text.slice(0, Math.max(0, max - marker.length)) + marker
}

function identityHash(identity: ContextFabricToolIdentity): string {
  return sha256(stableStringify({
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
}

function receiptFileName(identity: ContextFabricToolIdentity): string {
  return sha256(stableStringify({ requestId: identity.requestId, toolCallId: identity.toolCallId, workerId: identity.workerId ?? null, workerAttemptId: identity.workerAttemptId ?? null })) + '.json'
}

function terminalReceiptReference(identityHashValue: string, key: string): string {
  if (!/^[a-f0-9]{64}$/.test(identityHashValue) || !isReceiptSidecarKey(key)) throw receiptMismatch()
  return `context-receipt://sha256/${identityHashValue}/${key.slice(0, -5)}`
}

function sourceEventId(kind: string, parts: unknown[]): string {
  return `runtime:${kind}:${sha256(stableStringify(parts))}`
}

function profileForProvider(value: unknown): ProviderProfile {
  const provider = String(value || '').toLowerCase()
  if (provider === 'openai' || provider === 'anthropic' || provider === 'xai' || provider === 'moonshot') {
    return provider
  }
  if (provider === 'claude') return 'anthropic'
  if (provider === 'kimi') return 'moonshot'
                                                                             
                                                                             
                                                                  



  if (provider === 'local') return 'moonshot'
  throw new Error(`Unsupported Context Fabric provider profile: ${provider || '(empty)'}`)
}

export function buildContextFabricProviderProfile(provider: unknown, model: unknown): ContextFabricProviderProfile {
  return { provider: profileForProvider(provider), model: boundedText(model, 256) }
}

function isCurrentUserIntent(
  event: ProviderView['deltaEvents'][number],
  currentRequestId: string | undefined,
): boolean {
  return Boolean(
    currentRequestId
    && event.kind === 'user_intent' && event.requestId === currentRequestId
  )
}

function compactDeltaEvent(event: ProviderView['deltaEvents'][number]): unknown {
  return {
    id: event.id,
    seq: event.seq,
    kind: event.kind,
    requestId: event.requestId,
    toolCallId: event.toolCallId,
    summary: event.summary,
    contentHash: event.contentHash,
    spillRef: event.spillRef,
  }
}

function compactProviderView(view: ProviderView, hiddenCurrentRequestId?: string): unknown {
  const truth = view.stableTruth
  const deltaEvents = view.deltaEvents.filter((event) => !isCurrentUserIntent(event, hiddenCurrentRequestId))
  return {
    schemaVersion: view.schemaVersion,
    profile: view.profile,
    truthHash: view.truthHash,
    semanticFloor: view.semanticFloor,
    stableTruth: {
      goal: truth.goal,
      constraints: truth.constraints.map((item) => item.text),
      claims: truth.activeClaims.map((item) => ({ key: item.key, value: item.value, confidence: item.confidence })),
      decisions: truth.decisions.map((item) => ({ key: item.key, value: item.value })),
      openLoops: truth.openLoops.map((item) => item.text),
      todos: truth.todos.map((item) => ({ id: item.todoId, text: item.text, status: item.status })),
      workers: truth.liveWorkers.map((item) => ({ id: item.workerId, status: item.status, task: item.task })),
      files: truth.touchedFiles.map((item) => ({ path: item.path, action: item.action })),
      receipts: truth.executedReceipts.map((item) => ({
        requestId: item.requestId,
        toolCallId: item.toolCallId,
        tool: item.toolName,
        summary: item.summary,
        resultHash: item.resultHash,
        spillRef: item.spillRef,
      })),
      conflicts: truth.unresolvedConflicts,
      ...(truth.proofObligations?.length ? {
        proofObligations: truth.proofObligations.map((item) => ({
          obligationId: item.obligationId,
          scope: item.scope,
          required: item.required,
          status: item.status,
          blockerCodes: item.blockerCodes,
        })),
        completionAssessment: truth.completionAssessment,
      } : {}),
    },
    deltaCursor: view.deltaCursor,
    deltaEvents: deltaEvents.map(compactDeltaEvent),
    evidence: view.evidence.map((item) => ({
      eventId: item.eventId,
      seq: item.seq,
      kind: item.kind,
      excerpt: item.excerpt,
      contentHash: item.contentHash,
      spillRef: item.spillRef,
    })),
    recentDialogue: view.recentDialogue.map((item) => ({ role: item.role, text: item.text })),
    omitted: {
      ...view.omitted,
      deltaEvents: view.omitted.deltaEvents + view.deltaEvents.length - deltaEvents.length,
    },
    provenance: { eventIds: view.provenance.eventIds, policy: view.provenance.policy },
    conservationReceipt: {
      frontier: view.conservationReceipt.frontier,
      partitionRoot: view.conservationReceipt.partitionRoot,
      semanticFloor: view.conservationReceipt.semanticFloor,
      partition: Object.fromEntries(Object.entries(view.conservationReceipt.partition).map(([key, value]) => [key, {
        count: value.count,
        root: value.root,
        byReason: value.byReason,
      }])),
    },
  }
}

function compactOpenAiDeltaPage(
  view: ProviderView,
  currentRequestId: string,
  maxChars: number,
): { block: string; throughInclusive: number; hasMore: boolean } {
  const visible: unknown[] = []
  const visibleEventIds: string[] = []
  let throughInclusive = view.deltaCursor.fromExclusive
  let consumed = 0

  const body = (hasMore: boolean) => ({
    schemaVersion: view.schemaVersion,
    profile: view.profile,
    semanticFloor: {
      ...(view.semanticFloor.proofObligations?.length ? { proofObligations: view.semanticFloor.proofObligations } : {}),
      ...(view.semanticFloor.completionBlockers?.length ? { completionBlockers: view.semanticFloor.completionBlockers } : {}),
    },
    deltaCursor: {
      fromExclusive: view.deltaCursor.fromExclusive,
      throughInclusive,
      hasMore,
    },
    deltaEvents: visible,
    provenance: {
      eventIds: visibleEventIds,
      policy: 'provider-native-thread; undelivered-semantic-delta-only',
    },
  })

  for (const event of view.deltaEvents) {
    if (event.kind === 'user_intent' && event.requestId === currentRequestId) {
      throughInclusive = event.seq
      consumed += 1
      continue
    }
    const candidate = compactDeltaEvent(event)
    visible.push(candidate)
    visibleEventIds.push(event.id)
    throughInclusive = event.seq
    const candidateHasMore = view.deltaCursor.hasMore || consumed + 1 < view.deltaEvents.length
    const candidateBlock = `<context_fabric>\n${stableStringify(body(candidateHasMore))}\n</context_fabric>`
    if (candidateBlock.length > maxChars) {
      visible.pop()
      visibleEventIds.pop()
      throughInclusive = consumed > 0
        ? view.deltaEvents[consumed - 1].seq
        : view.deltaCursor.fromExclusive
      break
    }
    consumed += 1
  }

  const hasMore = view.deltaCursor.hasMore || consumed < view.deltaEvents.length
  if (visible.length === 0) return { block: '', throughInclusive, hasMore }
  return {
    block: `<context_fabric>\n${stableStringify(body(hasMore))}\n</context_fabric>`,
    throughInclusive,
    hasMore,
  }
}

type ContextRetentionMode = 'persistent_thread' | 'stateless_request'

interface ContextDebtEntry {
  atomIdHash: string
  seq: number
  acceptedBytes: number
}

interface ContextDebtStateV2 {
  schemaVersion: 2 | 3
  retentionMode: ContextRetentionMode
  generationHash: string
  scanSeq: number
  semanticSettledSeq: number
  debtRoot: string
  localDeliveredSeq?: number
  localDebtRoot?: string
  localCreditBaseSeq?: number
  localCreditBaseAtomHash?: string
  localCreditWindowCount?: number
  localCreditWindowRoot?: string
  localCreditWindowKind?: 'canonical_v1'
  localCompletedBitmap?: string
  localCoverageRoot?: string
  acceptedLedgerCompacted?: true
  legacyAcceptedThroughSeq?: number
  legacyEvidenceReconciled?: true
  pageSequence: number
  rebuildAll?: true
  atoms: ContextDebtEntry[]
  offerOffsets?: Array<{ atomIdHash: string; acceptedBytes: number }>
}

interface ContextPreparedPageV2 {
  schemaVersion: 2
  kind: 'context-fabric-prepared-page'
  delivery: ContextFabricDelivery
  block: string
  nextState: ContextDebtStateV2
  partition: Record<'included' | 'referenced' | 'debt' | 'inactive' | 'erased', { count: number; root: string }>
}

function retentionModeFor(profile: ProviderProfile): ContextRetentionMode {
  return profile === 'openai' ? 'persistent_thread' : 'stateless_request'
}

function contextDebtRoot(atoms: readonly ContextDebtEntry[]): string {
  return sha256(stableStringify(atoms.map((atom) => ({ id: atom.atomIdHash, acceptedBytes: atom.acceptedBytes }))))
}

function contextProgressSeq(state: ContextDebtStateV2): number {
  return state.schemaVersion === 3 && state.retentionMode === 'stateless_request'
    ? Math.max(0, Math.floor(state.localDeliveredSeq ?? 0))
    : state.semanticSettledSeq
}

function contextLocalDebtRoot(state: ContextDebtStateV2): string {
  return state.schemaVersion === 3 && state.retentionMode === 'stateless_request'
    ? String(state.localDebtRoot || '')
    : state.debtRoot
}

function statelessProviderDebtRoot(atoms: readonly ContextDeliveryAtom[]): string {
  return contextDebtRoot(atoms
    .filter((atom) => atom.state === 'active')
    .map((atom) => ({ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes: 0 })))
}

function orderedCanonicalAtoms(atoms: readonly ContextDeliveryAtom[]): ContextDeliveryAtom[] {
  return [...atoms].sort((left, right) => left.seq - right.seq || left.atomIdHash.localeCompare(right.atomIdHash))
}

function canonicalAtomsAtScan(
  canonicalAtoms: readonly ContextDeliveryAtom[],
  inactiveAtoms: ContextFabricProjection['inactiveAtoms'],
  scanSeq: number,
): ContextDeliveryAtom[] {
  const eventSeq = new Map<string, number>()
  for (const atom of canonicalAtoms) {
    const prior = eventSeq.get(atom.eventId)
    if (prior === undefined || atom.seq < prior) eventSeq.set(atom.eventId, atom.seq)
  }
  const inactiveByEvent = new Map(inactiveAtoms.map((item) => [item.eventId, item]))
  return canonicalAtoms.filter((atom) => atom.seq <= scanSeq).map((atom) => {
    if (atom.state === 'active') return atom
    const causedBy = inactiveByEvent.get(atom.eventId)?.causedByEventId
    const causeSeq = causedBy ? eventSeq.get(causedBy) : undefined
    if (causeSeq === undefined || causeSeq <= scanSeq) return atom
    const restored = { ...atom, state: 'active' as const }
    delete restored.reasonCode
    return restored
  })
}

   
                                                                           
                                                                         
                                                                          
                                                                              
                                                     
   
function canonicalStatelessCreditWindow(
  canonicalAtoms: readonly ContextDeliveryAtom[],
  frontier: number,
): ContextDeliveryAtom[] {
  const ordered = orderedCanonicalAtoms(canonicalAtoms)
  const first = ordered.findIndex((atom) => atom.state === 'active' && atom.seq > frontier)
  return first < 0 ? [] : ordered.slice(first, first + MAX_STATELESS_LOCAL_CREDIT_POSITIONS)
}

function persistedStatelessCreditWindow(
  state: ContextDebtStateV2,
  canonicalAtoms: readonly ContextDeliveryAtom[],
): ContextDeliveryAtom[] | undefined {
  const count = state.localCreditWindowCount
  if (typeof count !== 'number' || !Number.isInteger(count)
    || count < 1 || count > MAX_STATELESS_LOCAL_CREDIT_POSITIONS
    || typeof state.localCreditBaseSeq !== 'number' || !Number.isInteger(state.localCreditBaseSeq)
    || typeof state.localCreditBaseAtomHash !== 'string'
    || typeof state.localCreditWindowRoot !== 'string') return undefined
  const frontier = Math.max(0, Math.floor(state.localDeliveredSeq ?? 0))
  let candidates: ContextDeliveryAtom[][]
  if (state.localCreditWindowKind === 'canonical_v1') {
    const ordered = orderedCanonicalAtoms(canonicalAtoms)
    const first = ordered.findIndex((atom) => atom.seq === state.localCreditBaseSeq
      && atom.atomIdHash === state.localCreditBaseAtomHash)
    if (first < 0) return undefined
    candidates = [ordered.slice(first, first + count)]
  } else if (state.localCreditWindowKind === undefined) {
                                                                            
                                                                                
                                                                               
                                                                               
                                                           
    const ordered = orderedCanonicalAtoms(canonicalAtoms)
    const canonicalFirst = ordered.findIndex((atom) => atom.seq === state.localCreditBaseSeq
      && atom.atomIdHash === state.localCreditBaseAtomHash)
    const activeWindow = [...canonicalAtoms]
      .filter((atom) => atom.state === 'active' && atom.seq > frontier)
      .sort((left, right) => left.seq - right.seq || left.atomIdHash.localeCompare(right.atomIdHash))
      .slice(0, count)
    candidates = [
      ...(canonicalFirst >= 0 ? [ordered.slice(canonicalFirst, canonicalFirst + count)] : []),
      activeWindow,
    ]
  } else {
    return undefined
  }
  return candidates.find((window) => (
    window[0]?.seq === state.localCreditBaseSeq
    && window[0]?.atomIdHash === state.localCreditBaseAtomHash
    && window.length === count
    && sha256(stableStringify(window.map((atom) => atom.atomIdHash))) === state.localCreditWindowRoot
  ))
}

function statelessCoverageRoot(state: ContextDebtStateV2): string {
  return sha256(stableStringify({
    schemaVersion: state.schemaVersion,
    retentionMode: state.retentionMode,
    generationHash: state.generationHash,
    scanSeq: state.scanSeq,
    semanticSettledSeq: state.semanticSettledSeq,
    debtRoot: state.debtRoot,
    localDeliveredSeq: state.localDeliveredSeq ?? null,
    localDebtRoot: state.localDebtRoot ?? null,
    localCreditBaseSeq: state.localCreditBaseSeq ?? null,
    localCreditBaseAtomHash: state.localCreditBaseAtomHash ?? null,
    localCreditWindowCount: state.localCreditWindowCount ?? null,
    localCreditWindowRoot: state.localCreditWindowRoot ?? null,
    localCreditWindowKind: state.localCreditWindowKind ?? null,
    localCompletedBitmap: state.localCompletedBitmap ?? null,
    pageSequence: state.pageSequence,
    rebuildAll: state.rebuildAll ?? false,
    atoms: state.atoms,
  }))
}

function sealStatelessCoverage(state: ContextDebtStateV2): ContextDebtStateV2 {
  const base = { ...state }
  delete base.localCoverageRoot
  return { ...base, localCoverageRoot: statelessCoverageRoot(base) }
}

function contextAtomSetRoot(atoms: readonly ContextDeliveryAtom[]): string {
  return sha256(stableStringify(atoms.map((atom) => atom.atomIdHash).sort()))
}

function wireRoot(hex: string): string {
  return Buffer.from(hex, 'hex').toString('base64url')
}

function partitionRoot(partition: readonly (readonly string[])[]): string {
  return sha256(stableStringify(partition.map((ids) => [...ids].sort())))
}

function contextGenerationHash(
  consumer: ContextConsumerIdentity,
  retentionMode: ContextRetentionMode,
  compactionEpoch: number,
): string {
  return sha256(stableStringify({
    retentionMode,
    workspaceId: consumer.workspaceId,
    sessionLineageId: consumer.sessionLineageId,
    branchId: consumer.branchId,
    actorKind: consumer.actorKind,
    actorId: consumer.actorId,
    workerId: consumer.workerId,
    workerAttemptId: consumer.workerAttemptId,
    provider: consumer.provider,
    accountHash: consumer.accountHash,
    threadHash: consumer.threadHash,
    generation: consumer.generation,
    model: consumer.model,
    schemaEpoch: consumer.schemaEpoch,
    policyEpoch: consumer.policyEpoch,
    consumerId: consumer.consumerId,
    projectionEpoch: consumer.projectionEpoch,
    compactionEpoch,
  }))
}

function contextV2ConsumerKey(consumer: ContextConsumerIdentity): string {
  return sha256(stableStringify({
    workspaceId: consumer.workspaceId,
    sessionLineageId: consumer.sessionLineageId,
    branchId: consumer.branchId,
    actorKind: consumer.actorKind,
    actorId: consumer.actorId,
    workerId: consumer.workerId,
    provider: consumer.provider,
    accountHash: consumer.accountHash,
    threadHash: consumer.threadHash,
    consumerId: consumer.consumerId,
  }))
}

function contextV2StatePath(fabric: ContextFabric, consumer: ContextConsumerIdentity): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'v2', `${contextV2ConsumerKey(consumer)}.state.json`)
}

function contextV2PreparedPath(fabric: ContextFabric, consumer: ContextConsumerIdentity): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'v2', `${contextV2ConsumerKey(consumer)}.prepared.json`)
}

function contextV2AcceptedPath(fabric: ContextFabric, consumer: ContextConsumerIdentity): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'v2', `${contextV2ConsumerKey(consumer)}.accepted.json`)
}

function contextV3AcceptedPath(fabric: ContextFabric, consumer: ContextConsumerIdentity): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'v2', `${contextV2ConsumerKey(consumer)}.v3-acks.json`)
}

function acceptedPathForDelivery(fabric: ContextFabric, delivery: ContextFabricDelivery): string {
  return delivery.retentionMode === 'stateless_request' && delivery.baseLocalDebtRoot !== undefined
    ? contextV3AcceptedPath(fabric, delivery.consumer)
    : contextV2AcceptedPath(fabric, delivery.consumer)
}

interface ContextAcceptedPageV2 {
  schemaVersion: 2
  kind: 'context-fabric-accepted-page'
  delivery: ContextFabricDelivery
  partitionRoot: string
}

interface ContextAcceptedLedgerV2 {
  schemaVersion: 2
  kind: 'context-fabric-accepted-ledger'
  receipts: ContextAcceptedPageV2[]
}

const MAX_CONTEXT_ACCEPTED_RECEIPTS = 64
const MAX_CONTEXT_LEGACY_ACCEPTED_RECEIPTS = 16_384
const MAX_CONTEXT_LEGACY_ACCEPTED_LEDGER_BYTES = 32 * 1_024 * 1_024

function acceptedPageFor(prepared: ContextPreparedPageV2): ContextAcceptedPageV2 {
  return {
    schemaVersion: 2,
    kind: 'context-fabric-accepted-page',
    delivery: prepared.delivery,
    partitionRoot: prepared.delivery.partitionRoot ?? '',
  }
}

function partitionCommitment(ids: readonly string[]): { count: number; root: string } {
  return { count: ids.length, root: sha256(stableStringify([...ids].sort())) }
}

function decodeWireRoot(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return undefined
  const decoded = Buffer.from(value, 'base64url')
  return decoded.length === 32 ? decoded.toString('hex') : undefined
}

function sameCommitment(
  actual: { count: number; root: string } | undefined,
  ids: readonly string[],
): boolean {
  const expected = partitionCommitment(ids)
  return actual?.count === expected.count && actual.root === expected.root
}

function boundedDebtState(input: Omit<ContextDebtStateV2, 'atoms' | 'debtRoot' | 'rebuildAll'>, atoms: ContextDebtEntry[]): ContextDebtStateV2 {
  const debtRoot = contextDebtRoot(atoms)
  if (atoms.length > MAX_CONTEXT_DEBT_STATE_ATOMS) {
    return { ...input, debtRoot, rebuildAll: true, atoms: [] }
  }
  const base = { ...input } as Omit<ContextDebtStateV2, 'atoms' | 'debtRoot'>
  delete base.rebuildAll
  return { ...base, debtRoot, atoms }
}

function unresolvedRebuildDebt(
  atoms: readonly ContextDeliveryAtom[],
  credits: readonly ContextDebtEntry[],
): ContextDebtEntry[] {
  const creditById = new Map(credits.map((credit) => [credit.atomIdHash, credit.acceptedBytes]))
  return atoms.filter((atom) => atom.state === 'active').flatMap((atom) => {
    const acceptedBytes = Math.max(0, creditById.get(atom.atomIdHash) ?? 0)
    return acceptedBytes >= Buffer.byteLength(atom.contentJson, 'utf8')
      ? []
      : [{ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes }]
  })
}

function rebuildDebtState(
  input: Omit<ContextDebtStateV2, 'atoms' | 'debtRoot' | 'rebuildAll'>,
  canonicalAtoms: readonly ContextDeliveryAtom[],
  credits: readonly ContextDebtEntry[],
): ContextDebtStateV2 {
  const unresolved = unresolvedRebuildDebt(canonicalAtoms, credits)
  if (unresolved.length <= MAX_CONTEXT_DEBT_STATE_ATOMS) {
    const base = { ...input } as Omit<ContextDebtStateV2, 'atoms' | 'debtRoot'>
    delete base.rebuildAll
    return { ...base, debtRoot: contextDebtRoot(unresolved), atoms: unresolved }
  }
  const boundedCredits = [...credits]
    .sort((left, right) => left.seq - right.seq || left.atomIdHash.localeCompare(right.atomIdHash))
    .slice(0, MAX_CONTEXT_DEBT_STATE_ATOMS)
  return { ...input, debtRoot: contextDebtRoot(unresolved), rebuildAll: true, atoms: boundedCredits }
}

function buildV2PageBody(input: {
  retentionMode: ContextRetentionMode
  scanSeq: number
  semanticSettledSeq: number
  baseDebtRoot: string
  nextDebtRoot: string
  canonicalAtomRoot: string
  canonicalAtomCount: number
  nextDebtCount: number
  pageAtoms: unknown[]
  partition: readonly (readonly string[])[]
}): Record<string, unknown> {
  const roots = input.partition.map((ids) => [ids.length, wireRoot(sha256(stableStringify([...ids].sort())))])
  return {
    v: 2,
    r: input.retentionMode === 'persistent_thread' ? 'p' : 's',
    q: [input.scanSeq, input.semanticSettledSeq, input.nextDebtCount > 0],
    m: [
      wireRoot(partitionRoot(input.partition)),
      input.canonicalAtomCount,
      wireRoot(input.canonicalAtomRoot),
      roots,
    ],
    d: [wireRoot(input.baseDebtRoot), wireRoot(input.nextDebtRoot), input.nextDebtCount],
    p: input.pageAtoms,
    x: [
      'p=[atom,offset,total,contentHash,fragmentHash,base64]; decode+join bytes by atom+offset; fragment may be partial JSON',
      input.retentionMode === 'stateless_request' ? STATELESS_FRONTIER_NOTE : 'ACK advances offset',
    ],
  }
}

async function durableWriteJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(temporary, 'wx', 0o600)
    await handle.writeFile(stableStringify(value) + '\n', 'utf8')
    await handle.sync()
    await handle.close()
    handle = undefined
    await fs.rename(temporary, filePath)
    let directory: fs.FileHandle | undefined
    try {
      directory = await fs.open(path.dirname(filePath), 'r')
      await directory.sync()
    } catch {
    } finally {
      if (directory) await directory.close().catch(() => undefined)
    }
  } finally {
    if (handle) await handle.close().catch(() => undefined)
    await fs.unlink(temporary).catch(() => undefined)
  }
}

const TERMINAL_RECEIPT_PACK_FILE = 'terminal-v1.pack'
const TERMINAL_RECEIPT_INDEX_FILE = 'terminal-v1.index.json'
const TERMINAL_RECEIPT_SHARD_PREFIX = 'terminal-v2-'
const TERMINAL_RECEIPT_SHARD_COUNT = 512
const TERMINAL_RECEIPT_FRAME_HEADER_BYTES = 74
const MAX_TERMINAL_RECEIPT_FRAME_BYTES = 1_048_576
const MAX_TERMINAL_RECEIPT_PACK_BYTES = 16 * 1_024 * 1_024
const MAX_TERMINAL_RECEIPT_SHARD_BYTES = 4 * 1_024 * 1_024
const MAX_TERMINAL_RECEIPT_INDEX_BYTES = 64 * 1_024
const MAX_TERMINAL_RECEIPT_SHARD_ENTRIES = 256
const MAX_TERMINAL_RECEIPT_BLOB_BYTES = 16 * 1_024 * 1_024
const MAX_TERMINAL_RECEIPT_BLOB_STORE_BYTES = 512 * 1_024 * 1_024
const MAX_TERMINAL_RECEIPT_BLOBS = 4_096
const TERMINAL_RECEIPT_REBUILD_CHUNK_BYTES = 4 * 1_048_576
const MAX_LOOSE_TERMINAL_SIDECARS = 1_024
const MAX_TERMINAL_COMPACTION_RECORDS = 512
const MAX_TERMINAL_PACK_WRITE_BATCH_BYTES = 4 * 1_048_576
const MAX_UNRESOLVED_EFFECTS = 128

interface TerminalReceiptBlobRef {
  file: string
  bytes: number
  envelopeHash: string
  identityHash: string
  resultHash: string
}

interface TerminalReceiptPackRecord {
  schemaVersion: 1
  key: string
  envelope?: ReceiptEnvelope
  envelopeBlob?: TerminalReceiptBlobRef
}

interface TerminalReceiptPackEntry {
  offset: number
  payloadBytes: number
  frameBytes: number
  recordHash: string
  identityHash: string
}

interface TerminalReceiptPackIndexBody {
  schemaVersion: 1
  kind: 'context-fabric-terminal-receipt-index'
  packBytes: number
  entries: Record<string, TerminalReceiptPackEntry>
}

interface TerminalReceiptPackIndex extends TerminalReceiptPackIndexBody {
  indexHash: string
}

interface TerminalSidecarScan {
  terminalLoose: number
  unresolved: number
  records: Map<string, ReceiptEnvelope>
  paths: Map<string, string[]>
}

function isReceiptSidecarKey(value: string): boolean {
  return /^[a-f0-9]{64}\.json$/.test(value)
}

function verifiedReceiptEnvelope(value: unknown, expectedIdentityHash?: string): ReceiptEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw receiptMismatch()
  const envelope = value as ReceiptEnvelope
  if (
    envelope.schemaVersion !== 1
    || !/^[a-f0-9]{64}$/.test(envelope.identityHash)
    || (expectedIdentityHash !== undefined && envelope.identityHash !== expectedIdentityHash)
    || !/^[a-f0-9]{64}$/.test(envelope.resultHash)
    || (envelope.status != null && envelope.status !== 'completed' && envelope.status !== 'failed')
    || sha256(stableStringify(envelope.result)) !== envelope.resultHash
  ) throw receiptMismatch()
  return envelope.status === undefined ? { ...envelope, status: 'completed' } : envelope
}

function packIndexEnvelope(body: TerminalReceiptPackIndexBody): TerminalReceiptPackIndex {
  return { ...body, indexHash: sha256(stableStringify(body)) }
}

function verifiedPackIndex(value: unknown, packBytes: number): TerminalReceiptPackIndex | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const index = value as TerminalReceiptPackIndex
  if (
    index.schemaVersion !== 1
    || index.kind !== 'context-fabric-terminal-receipt-index'
    || index.packBytes !== packBytes
    || !index.entries || typeof index.entries !== 'object' || Array.isArray(index.entries)
    || Object.keys(index.entries).length > MAX_TERMINAL_RECEIPT_SHARD_ENTRIES
  ) return undefined
  const { indexHash, ...body } = index
  if (!/^[a-f0-9]{64}$/.test(indexHash) || sha256(stableStringify(body)) !== indexHash) return undefined
  for (const [key, entry] of Object.entries(index.entries)) {
    if (!isReceiptSidecarKey(key)
      || !entry || typeof entry !== 'object'
      || !Number.isSafeInteger(entry.offset) || entry.offset < 0
      || !Number.isSafeInteger(entry.payloadBytes) || entry.payloadBytes < 1 || entry.payloadBytes > MAX_TERMINAL_RECEIPT_FRAME_BYTES
      || entry.frameBytes !== TERMINAL_RECEIPT_FRAME_HEADER_BYTES + entry.payloadBytes + 1
      || entry.offset + entry.frameBytes > packBytes
      || !/^[a-f0-9]{64}$/.test(entry.recordHash)
      || !/^[a-f0-9]{64}$/.test(entry.identityHash)) return undefined
  }
  return index
}

function verifiedTerminalReceiptBlobRef(value: unknown): TerminalReceiptBlobRef | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const ref = value as TerminalReceiptBlobRef
  return /^[a-f0-9]{64}\.json$/.test(ref.file)
    && Number.isSafeInteger(ref.bytes) && ref.bytes > 0 && ref.bytes <= MAX_TERMINAL_RECEIPT_BLOB_BYTES
    && /^[a-f0-9]{64}$/.test(ref.envelopeHash)
    && /^[a-f0-9]{64}$/.test(ref.identityHash)
    && /^[a-f0-9]{64}$/.test(ref.resultHash)
    ? ref
    : undefined
}

function encodeTerminalReceiptFrame(
  key: string,
  envelope: ReceiptEnvelope,
  envelopeBlob?: TerminalReceiptBlobRef,
): { buffer: Buffer; recordHash: string; payloadBytes: number } {
  if (!isReceiptSidecarKey(key)) throw receiptMismatch()
  const verified = verifiedReceiptEnvelope(envelope)
  const record: TerminalReceiptPackRecord = envelopeBlob
    ? { schemaVersion: 1, key, envelopeBlob }
    : { schemaVersion: 1, key, envelope: verified }
  const payload = Buffer.from(stableStringify(record), 'utf8')
  if (payload.byteLength < 1 || payload.byteLength > MAX_TERMINAL_RECEIPT_FRAME_BYTES) {
    throw new Error('Context Fabric terminal receipt pack frame exceeds the durable bound')
  }
  const recordHash = sha256(payload)
  const header = Buffer.from(`${payload.byteLength.toString(16).padStart(8, '0')}:${recordHash}\n`, 'ascii')
  if (header.byteLength !== TERMINAL_RECEIPT_FRAME_HEADER_BYTES) throw new Error('Context Fabric terminal receipt frame header is invalid')
  return { buffer: Buffer.concat([header, payload, Buffer.from('\n')]), recordHash, payloadBytes: payload.byteLength }
}

function decodeTerminalReceiptFrame(
  bytes: Buffer,
  offset: number,
): { record: TerminalReceiptPackRecord; entry: TerminalReceiptPackEntry; nextOffset: number } | { partial: true } {
  if (bytes.byteLength - offset < TERMINAL_RECEIPT_FRAME_HEADER_BYTES) return { partial: true }
  const header = bytes.subarray(offset, offset + TERMINAL_RECEIPT_FRAME_HEADER_BYTES).toString('ascii')
  const match = /^([0-9a-f]{8}):([a-f0-9]{64})\n$/.exec(header)
  if (!match) throw new Error('Context Fabric terminal receipt pack frame header is corrupt')
  const payloadBytes = Number.parseInt(match[1], 16)
  if (payloadBytes < 1 || payloadBytes > MAX_TERMINAL_RECEIPT_FRAME_BYTES) {
    throw new Error('Context Fabric terminal receipt pack frame length is invalid')
  }
  const payloadOffset = offset + TERMINAL_RECEIPT_FRAME_HEADER_BYTES
  const nextOffset = payloadOffset + payloadBytes + 1
  if (nextOffset > bytes.byteLength) return { partial: true }
  if (bytes[nextOffset - 1] !== 0x0a) {
    if (nextOffset === bytes.byteLength) return { partial: true }
    throw new Error('Context Fabric terminal receipt pack frame delimiter is corrupt')
  }
  const payloadBytesBuffer = bytes.subarray(payloadOffset, payloadOffset + payloadBytes)
  if (sha256(payloadBytesBuffer) !== match[2]) throw new Error('Context Fabric terminal receipt pack frame hash mismatch')
  const payload = payloadBytesBuffer.toString('utf8')
  let parsed: TerminalReceiptPackRecord
  try { parsed = JSON.parse(payload) as TerminalReceiptPackRecord } catch { throw new Error('Context Fabric terminal receipt pack frame JSON is corrupt') }
  if (parsed.schemaVersion !== 1 || !isReceiptSidecarKey(parsed.key)
    || (parsed.envelope === undefined) === (parsed.envelopeBlob === undefined)) throw receiptMismatch()
  const envelope = parsed.envelope === undefined ? undefined : verifiedReceiptEnvelope(parsed.envelope)
  const envelopeBlob = parsed.envelopeBlob === undefined ? undefined : verifiedTerminalReceiptBlobRef(parsed.envelopeBlob)
  if (!envelope && !envelopeBlob) throw receiptMismatch()
  return {
    record: { schemaVersion: 1, key: parsed.key, ...(envelope ? { envelope } : { envelopeBlob: envelopeBlob! }) },
    entry: {
      offset,
      payloadBytes,
      frameBytes: TERMINAL_RECEIPT_FRAME_HEADER_BYTES + payloadBytes + 1,
      recordHash: match[2],
      identityHash: envelope?.identityHash ?? envelopeBlob!.identityHash,
    },
    nextOffset,
  }
}

async function readFileRangeFully(
  handle: fs.FileHandle,
  buffer: Buffer,
  position: number,
): Promise<number> {
  let filled = 0
  while (filled < buffer.byteLength) {
    const read = await handle.read(buffer, filled, buffer.byteLength - filled, position + filled)
    if (read.bytesRead === 0) break
    filled += read.bytesRead
  }
  return filled
}

async function syncDirectory(directoryPath: string): Promise<void> {
  let directory: fs.FileHandle | undefined
  try {
    directory = await fs.open(directoryPath, 'r')
    await directory.sync()
  } catch {
  } finally {
    if (directory) await directory.close().catch(() => undefined)
  }
}

   
                                                                                
                                                                             
   
class ContextTerminalReceiptPack {
  readonly sessionDirectory: string
  readonly receiptDirectory: string
  readonly packPath: string
  readonly indexPath: string

  private readonly indexes = new Map<string, TerminalReceiptPackIndex>()
  private readonly readHandles = new Map<string, fs.FileHandle>()
  private stats?: { terminalLoose: number; unresolved: number }
  private tail: Promise<unknown> = Promise.resolve()

  private constructor(sessionDirectory: string) {
    this.sessionDirectory = sessionDirectory
    this.receiptDirectory = path.join(sessionDirectory, 'receipts')
    this.packPath = path.join(this.receiptDirectory, TERMINAL_RECEIPT_PACK_FILE)
    this.indexPath = path.join(this.receiptDirectory, TERMINAL_RECEIPT_INDEX_FILE)
  }

  static async open(sessionDirectory: string): Promise<ContextTerminalReceiptPack> {
    const receiptDirectory = path.join(sessionDirectory, 'receipts')
    await fs.mkdir(receiptDirectory, { recursive: true })
    return new ContextTerminalReceiptPack(sessionDirectory)
  }

  private static async rebuildIndex(
    receiptDirectory: string,
    packPath: string,
    indexPath: string,
    observedBytes: number,
    maxPackBytes: number,
  ): Promise<TerminalReceiptPackIndex> {
    if (observedBytes > maxPackBytes) {
      throw new Error('Context Fabric terminal receipt pack exceeds its bounded shard limit')
    }
    const entries: Record<string, TerminalReceiptPackEntry> = {}
    const envelopeHashes = new Map<string, string>()
    let offset = 0
    let handle: fs.FileHandle | undefined
    try {
      if (observedBytes > 0) {
        handle = await fs.open(packPath, 'r+')
        let nextReadOffset = 0
        let window = Buffer.alloc(0)
        const fillWindow = async (): Promise<boolean> => {
          if (nextReadOffset >= observedBytes) return false
          const chunk = Buffer.alloc(Math.min(TERMINAL_RECEIPT_REBUILD_CHUNK_BYTES, observedBytes - nextReadOffset))
          const bytesRead = await readFileRangeFully(handle!, chunk, nextReadOffset)
          if (bytesRead === 0) return false
          window = Buffer.concat([window, chunk.subarray(0, bytesRead)])
          nextReadOffset += bytesRead
          return true
        }
        while (offset < observedBytes) {
          while (window.byteLength < TERMINAL_RECEIPT_FRAME_HEADER_BYTES && await fillWindow()) {}
          if (window.byteLength < TERMINAL_RECEIPT_FRAME_HEADER_BYTES) break
          const headerMatch = /^([0-9a-f]{8}):([a-f0-9]{64})\n$/.exec(
            window.subarray(0, TERMINAL_RECEIPT_FRAME_HEADER_BYTES).toString('ascii'),
          )
          if (!headerMatch) throw new Error('Context Fabric terminal receipt pack frame header is corrupt')
          const payloadBytes = Number.parseInt(headerMatch[1], 16)
          if (payloadBytes < 1 || payloadBytes > MAX_TERMINAL_RECEIPT_FRAME_BYTES) {
            throw new Error('Context Fabric terminal receipt pack frame length is invalid')
          }
          const frameBytes = TERMINAL_RECEIPT_FRAME_HEADER_BYTES + payloadBytes + 1
          while (window.byteLength < frameBytes && await fillWindow()) {}
          if (window.byteLength < frameBytes) break
          const decoded = decodeTerminalReceiptFrame(window.subarray(0, frameBytes), 0)
          if ('partial' in decoded) break
          const envelopeHash = sha256(stableStringify(decoded.record.envelope ?? decoded.record.envelopeBlob))
          const prior = envelopeHashes.get(decoded.record.key)
          if (prior && prior !== envelopeHash) throw receiptMismatch()
          entries[decoded.record.key] = { ...decoded.entry, offset }
          envelopeHashes.set(decoded.record.key, envelopeHash)
          offset += frameBytes
          window = window.subarray(frameBytes)
        }
      }
      if (offset < observedBytes) {
        if (!handle) handle = await fs.open(packPath, 'r+')
        await handle.truncate(offset)
        await handle.sync()
        await syncDirectory(receiptDirectory)
      }
    } finally {
      if (handle) await handle.close().catch(() => undefined)
    }
    const index = packIndexEnvelope({
      schemaVersion: 1,
      kind: 'context-fabric-terminal-receipt-index',
      packBytes: offset,
      entries,
    })
    const indexBytes = Buffer.byteLength(stableStringify(index), 'utf8')
    if (Object.keys(entries).length > MAX_TERMINAL_RECEIPT_SHARD_ENTRIES
      || indexBytes > MAX_TERMINAL_RECEIPT_INDEX_BYTES) {
      throw new Error('Context Fabric terminal receipt shard index exceeds its bounded memory limit')
    }
    if (offset > 0) await durableWriteJson(indexPath, index)
    return index
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.tail.then(operation)
    this.tail = run.then(() => undefined, () => undefined)
    return run
  }

  private storageForKey(key: string): { id: string; packPath: string; indexPath: string; maxPackBytes: number } {
    if (!isReceiptSidecarKey(key)) throw receiptMismatch()
    const shard = Number.parseInt(key.slice(0, 3), 16) & (TERMINAL_RECEIPT_SHARD_COUNT - 1)
    const id = shard.toString(16).padStart(3, '0')
    return {
      id,
      packPath: path.join(this.receiptDirectory, `${TERMINAL_RECEIPT_SHARD_PREFIX}${id}.pack`),
      indexPath: path.join(this.receiptDirectory, `${TERMINAL_RECEIPT_SHARD_PREFIX}${id}.index.json`),
      maxPackBytes: MAX_TERMINAL_RECEIPT_SHARD_BYTES,
    }
  }

  private legacyStorage(): { id: string; packPath: string; indexPath: string; maxPackBytes: number } {
    return { id: 'legacy', packPath: this.packPath, indexPath: this.indexPath, maxPackBytes: MAX_TERMINAL_RECEIPT_PACK_BYTES }
  }

  private async indexFor(storage: { id: string; packPath: string; indexPath: string; maxPackBytes: number }): Promise<TerminalReceiptPackIndex> {
    let packBytes = 0
    try { packBytes = (await fs.stat(storage.packPath)).size } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (packBytes > storage.maxPackBytes) throw new Error('Context Fabric terminal receipt pack exceeds its bounded shard limit')
    const cached = this.indexes.get(storage.id)
    if (cached?.packBytes === packBytes) return cached
    let index: TerminalReceiptPackIndex | undefined
    try {
      const stat = await fs.stat(storage.indexPath)
      if (stat.size > MAX_TERMINAL_RECEIPT_INDEX_BYTES + 1) {
        throw new Error('Context Fabric terminal receipt shard index exceeds its bounded memory limit')
      }
      index = verifiedPackIndex(JSON.parse(await fs.readFile(storage.indexPath, 'utf8')), packBytes)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT'
        && error instanceof Error && error.message.includes('bounded memory limit')) throw error
    }
    if (!index) index = await ContextTerminalReceiptPack.rebuildIndex(
      this.receiptDirectory, storage.packPath, storage.indexPath, packBytes, storage.maxPackBytes,
    )
    this.indexes.set(storage.id, index)
    return index
  }

  private async resolvePackedRecord(record: TerminalReceiptPackRecord): Promise<ReceiptEnvelope> {
    if (record.envelope) return verifiedReceiptEnvelope(record.envelope)
    const ref = verifiedTerminalReceiptBlobRef(record.envelopeBlob)
    if (!ref) throw receiptMismatch()
    const blobPath = path.join(this.receiptDirectory, 'terminal-blobs', ref.file)
    const stat = await fs.lstat(blobPath)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_TERMINAL_RECEIPT_BLOB_BYTES + 1) throw receiptMismatch()
    const envelope = verifiedReceiptEnvelope(JSON.parse(await fs.readFile(blobPath, 'utf8')), ref.identityHash)
    const body = stableStringify(envelope)
    if (Buffer.byteLength(body, 'utf8') !== ref.bytes
      || sha256(body) !== ref.envelopeHash
      || envelope.resultHash !== ref.resultHash) throw receiptMismatch()
    return envelope
  }

  private async lookupIn(
    storage: { id: string; packPath: string; indexPath: string; maxPackBytes: number },
    key: string,
    expectedIdentityHash?: string,
  ): Promise<ReceiptEnvelope | undefined> {
    const index = await this.indexFor(storage)
    const entry = index.entries[key]
    if (!entry) return undefined
    if (expectedIdentityHash !== undefined && entry.identityHash !== expectedIdentityHash) throw receiptMismatch()
    let handle = this.readHandles.get(storage.id)
    if (!handle) {
      handle = await fs.open(storage.packPath, 'r')
      this.readHandles.set(storage.id, handle)
    }
    const frame = Buffer.alloc(entry.frameBytes)
    const bytesRead = await readFileRangeFully(handle, frame, entry.offset)
    if (bytesRead !== entry.frameBytes) throw new Error('Context Fabric terminal receipt pack frame is truncated')
    const decoded = decodeTerminalReceiptFrame(frame, 0)
    if ('partial' in decoded || decoded.record.key !== key || decoded.entry.recordHash !== entry.recordHash) throw receiptMismatch()
    const envelope = await this.resolvePackedRecord(decoded.record)
    if (envelope.identityHash !== entry.identityHash) throw receiptMismatch()
    return envelope
  }

  async lookup(key: string, expectedIdentityHash: string): Promise<ReceiptEnvelope | undefined> {
    if (!isReceiptSidecarKey(key) || !/^[a-f0-9]{64}$/.test(expectedIdentityHash)) throw receiptMismatch()
    const current = await this.lookupIn(this.storageForKey(key), key, expectedIdentityHash)
    return current ?? this.lookupIn(this.legacyStorage(), key, expectedIdentityHash)
  }

  async lookupKey(key: string): Promise<ReceiptEnvelope | undefined> {
    if (!isReceiptSidecarKey(key)) throw receiptMismatch()
    const current = await this.lookupIn(this.storageForKey(key), key)
    return current ?? this.lookupIn(this.legacyStorage(), key)
  }

  private async writeEnvelopeBlob(key: string, envelope: ReceiptEnvelope): Promise<TerminalReceiptBlobRef> {
    const body = stableStringify(envelope)
    const bytes = Buffer.byteLength(body, 'utf8')
    if (bytes > MAX_TERMINAL_RECEIPT_BLOB_BYTES) {
      throw new Error('Context Fabric terminal receipt blob exceeds its exact-result bound')
    }
    const blobDirectory = path.join(this.receiptDirectory, 'terminal-blobs')
    const file = key
    const blobPath = path.join(blobDirectory, file)
    try {
      const existing = stableStringify(verifiedReceiptEnvelope(JSON.parse(await fs.readFile(blobPath, 'utf8')), envelope.identityHash))
      if (existing !== body) throw receiptMismatch()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      await fs.mkdir(blobDirectory, { recursive: true })
      let count = 0
      let totalBytes = 0
      for (const name of await fs.readdir(blobDirectory)) {
        if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
        const stat = await fs.lstat(path.join(blobDirectory, name))
        if (!stat.isFile() || stat.isSymbolicLink()) throw receiptMismatch()
        count += 1
        totalBytes += stat.size
      }
      if (count >= MAX_TERMINAL_RECEIPT_BLOBS || totalBytes + bytes + 1 > MAX_TERMINAL_RECEIPT_BLOB_STORE_BYTES) {
        throw new Error('Context Fabric terminal receipt blob store reached its bounded retention limit')
      }
      await durableWriteJson(blobPath, envelope)
    }
    return { file, bytes, envelopeHash: sha256(body), identityHash: envelope.identityHash, resultHash: envelope.resultHash }
  }

  private async appendShard(
    storage: { id: string; packPath: string; indexPath: string; maxPackBytes: number },
    records: readonly { key: string; envelope: ReceiptEnvelope }[],
  ): Promise<void> {
    const index = await this.indexFor(storage)
    const pending: Array<{ key: string; envelope: ReceiptEnvelope }> = []
    for (const item of records) {
      const envelope = verifiedReceiptEnvelope(item.envelope)
      if (index.entries[item.key]) {
        const packed = await this.lookupIn(storage, item.key, envelope.identityHash)
        if (!packed || stableStringify(packed) !== stableStringify(envelope)) throw receiptMismatch()
      } else {
        pending.push({ key: item.key, envelope })
      }
    }
    if (pending.length === 0) return
    let offset = index.packBytes
    const entries = { ...index.entries }
    const frames: Buffer[] = []
    for (const item of pending) {
      const directBytes = Buffer.byteLength(stableStringify({ schemaVersion: 1, key: item.key, envelope: item.envelope }), 'utf8')
      const blob = directBytes > MAX_TERMINAL_RECEIPT_FRAME_BYTES
        ? await this.writeEnvelopeBlob(item.key, item.envelope)
        : undefined
      const frame = encodeTerminalReceiptFrame(item.key, item.envelope, blob)
      if (offset + frame.buffer.byteLength > storage.maxPackBytes) {
        throw new Error('Context Fabric terminal receipt pack shard reached its bounded retention limit')
      }
      entries[item.key] = {
        offset, payloadBytes: frame.payloadBytes, frameBytes: frame.buffer.byteLength,
        recordHash: frame.recordHash, identityHash: item.envelope.identityHash,
      }
      frames.push(frame.buffer)
      offset += frame.buffer.byteLength
    }
    const nextIndex = packIndexEnvelope({
      schemaVersion: 1, kind: 'context-fabric-terminal-receipt-index', packBytes: offset, entries,
    })
    if (Object.keys(entries).length > MAX_TERMINAL_RECEIPT_SHARD_ENTRIES
      || Buffer.byteLength(stableStringify(nextIndex), 'utf8') > MAX_TERMINAL_RECEIPT_INDEX_BYTES) {
      throw new Error('Context Fabric terminal receipt shard index reached its bounded retention limit')
    }
    await fs.mkdir(this.receiptDirectory, { recursive: true })
    const handle = await fs.open(storage.packPath, 'a+', 0o600)
    try {
      let batch: Buffer[] = []
      let batchBytes = 0
      for (const frame of frames) {
        if (batchBytes > 0 && batchBytes + frame.byteLength > MAX_TERMINAL_PACK_WRITE_BATCH_BYTES) {
          await handle.writeFile(Buffer.concat(batch))
          batch = []
          batchBytes = 0
        }
        batch.push(frame)
        batchBytes += frame.byteLength
      }
      if (batch.length) await handle.writeFile(Buffer.concat(batch))
      await handle.sync()
    } finally {
      await handle.close().catch(() => undefined)
    }
    // Context sidecar crash cut: pack fsync complete.
    await durableWriteJson(storage.indexPath, nextIndex)
    const checkpoint = verifiedPackIndex(JSON.parse(await fs.readFile(storage.indexPath, 'utf8')), offset)
    if (!checkpoint) throw new Error('Context Fabric terminal receipt index checkpoint failed verification')
    this.indexes.set(storage.id, checkpoint)
  }

  private async appendRecords(records: readonly { key: string; envelope: ReceiptEnvelope }[]): Promise<void> {
    const grouped = new Map<string, { storage: ReturnType<ContextTerminalReceiptPack['storageForKey']>; records: Array<{ key: string; envelope: ReceiptEnvelope }> }>()
    for (const item of records) {
      if (!isReceiptSidecarKey(item.key)) throw receiptMismatch()
      const storage = this.storageForKey(item.key)
      const group = grouped.get(storage.id) ?? { storage, records: [] }
      group.records.push(item)
      grouped.set(storage.id, group)
    }
    for (const group of grouped.values()) await this.appendShard(group.storage, group.records)
  }

  private async scanLoose(): Promise<TerminalSidecarScan> {
    const records = new Map<string, ReceiptEnvelope>()
    const paths = new Map<string, string[]>()
    let terminalLoose = 0
    let unresolved = 0
    const remember = (key: string, envelope: ReceiptEnvelope, filePath: string): void => {
      const prior = records.get(key)
      if (prior && stableStringify(prior) !== stableStringify(envelope)) throw receiptMismatch()
      terminalLoose += 1
      if (prior || records.size < MAX_TERMINAL_COMPACTION_RECORDS) {
        records.set(key, envelope)
        paths.set(key, [...(paths.get(key) ?? []), filePath])
      }
    }
    try {
      for (const name of (await fs.readdir(this.receiptDirectory)).sort()) {
        if (!isReceiptSidecarKey(name)) continue
        const filePath = path.join(this.receiptDirectory, name)
        const envelope = verifiedReceiptEnvelope(JSON.parse(await fs.readFile(filePath, 'utf8')))
        remember(name, envelope, filePath)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    const effectDirectory = path.join(this.sessionDirectory, 'effects')
    try {
      for (const name of (await fs.readdir(effectDirectory)).sort()) {
        if (!isReceiptSidecarKey(name)) continue
        const filePath = path.join(effectDirectory, name)
        const effect = JSON.parse(await fs.readFile(filePath, 'utf8')) as EffectEnvelope
        if (!effect || effect.schemaVersion !== 2 || !/^[a-f0-9]{64}$/.test(effect.identityHash)) throw receiptMismatch()
        if (effect.state === 'intent' || effect.state === 'dispatched' || effect.state === 'unknown') {
          unresolved += 1
          continue
        }
        if (effect.state !== 'success' && effect.state !== 'failed') throw receiptMismatch()
        if (!effect.resultHash || sha256(stableStringify(effect.result)) !== effect.resultHash) throw receiptMismatch()
        remember(name, verifiedReceiptEnvelope({
          schemaVersion: 1,
          identityHash: effect.identityHash,
          resultHash: effect.resultHash,
          status: effect.state === 'success' ? 'completed' : 'failed',
          result: effect.result,
          ...(effect.verifier ? { verifier: effect.verifier } : {}),
        }), filePath)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    return { terminalLoose, unresolved, records, paths }
  }

  async compactLoose(force = false): Promise<{ terminalLoose: number; unresolved: number }> {
    return this.enqueue(async () => {
      let scan = await this.scanLoose()
      while ((force ? scan.terminalLoose > 0 : scan.terminalLoose > MAX_LOOSE_TERMINAL_SIDECARS)) {
        if (scan.records.size === 0) throw new Error('Context Fabric terminal sidecar compaction made no progress')
        await this.appendRecords([...scan.records].map(([key, envelope]) => ({ key, envelope })))
        for (const [key, envelope] of scan.records) {
          const verified = await this.lookup(key, envelope.identityHash)
          if (!verified || stableStringify(verified) !== stableStringify(envelope)) throw receiptMismatch()
        }
        // Context sidecar crash cut: index checkpoint complete.
        const deletions = [...scan.paths.values()].flat()
        for (let offset = 0; offset < deletions.length; offset += 128) {
          await Promise.all(deletions.slice(offset, offset + 128).map((filePath) => fs.unlink(filePath).catch((error) => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          })))
        }
        await syncDirectory(this.receiptDirectory)
        await syncDirectory(path.join(this.sessionDirectory, 'effects'))
        scan = await this.scanLoose()
      }
      this.stats = { terminalLoose: scan.terminalLoose, unresolved: scan.unresolved }
      return this.stats
    })
  }

  async reserveUnresolved(): Promise<void> {
    if (!this.stats) await this.compactLoose(false)
    if ((this.stats?.unresolved ?? 0) >= MAX_UNRESOLVED_EFFECTS) {
      throw new Error(`Context Fabric unresolved effect admission is blocked at ${MAX_UNRESOLVED_EFFECTS} pending reconciliation`)
    }
    this.stats!.unresolved += 1
  }

  releaseUnresolvedReservation(): void {
    if (this.stats && this.stats.unresolved > 0) this.stats.unresolved -= 1
  }

  async noteTerminal(newTerminalLoose: number, resolvedUnresolved: boolean): Promise<void> {
    if (!this.stats) await this.compactLoose(false)
    this.stats!.terminalLoose += newTerminalLoose
    if (resolvedUnresolved && this.stats!.unresolved > 0) this.stats!.unresolved -= 1
    if (this.stats!.terminalLoose >= MAX_LOOSE_TERMINAL_SIDECARS) await this.compactLoose(true)
  }

  async close(): Promise<void> {
    await this.tail.catch(() => undefined)
    await Promise.all([...this.readHandles.values()].map((handle) => handle.close().catch(() => undefined)))
    this.readHandles.clear()
    this.indexes.clear()
  }
}

export interface ColdContextMaintenanceInput {
  rootDir: string
  maxSessions?: number
  force?: boolean
}

export interface ColdContextMaintenanceResult {
  scannedSessions: number
  compactedTerminalReceipts: number
  touchedUnresolvedEffects: 0
  touchedDeliveries: 0
  failures: number
  incomplete: boolean
}

const MAX_COLD_CONTEXT_ROOT_ENTRIES = 4_096
const coldContextCursors = new Map<string, number>()

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.abs(Math.trunc(left))
  let b = Math.abs(Math.trunc(right))
  while (b !== 0) [a, b] = [b, a % b]
  return a
}

function boundedFairColdStride(entryCount: number): number {
  if (entryCount <= 1) return 1
  let stride = Math.min(MAX_COLD_CONTEXT_ROOT_ENTRIES, entryCount - 1)
  while (stride > 1 && greatestCommonDivisor(stride, entryCount) !== 1) stride -= 1
  return stride
}

function normalizedFilePath(value: string): string {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

async function safeColdSessionDirectories(
  rootDir: string,
  startOffset: number,
  maxDirectories: number,
): Promise<{ directories: string[]; incomplete: boolean; nextOffset: number }> {
  const root = path.resolve(rootDir)
  let rootStat: Awaited<ReturnType<typeof fs.lstat>>
  try { rootStat = await fs.lstat(root) } catch { return { directories: [], incomplete: false, nextOffset: 0 } }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()
    || normalizedFilePath(await fs.realpath(root)) !== normalizedFilePath(root)) {
    throw new Error('Context Fabric cold maintenance refused an unsafe root')
  }
  const entries = (await fs.readdir(root, { withFileTypes: true }))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (entries.length === 0) return { directories: [], incomplete: false, nextOffset: 0 }
  const incomplete = entries.length > MAX_COLD_CONTEXT_ROOT_ENTRIES
  const directories: string[] = []
  const start = ((Math.trunc(startOffset) % entries.length) + entries.length) % entries.length
  const examinationLimit = Math.min(entries.length, MAX_COLD_CONTEXT_ROOT_ENTRIES)
  for (let examined = 0; examined < examinationLimit && directories.length < maxDirectories; examined += 1) {
    const entry = entries[(start + examined) % entries.length]
    if (!entry.isDirectory() || entry.isSymbolicLink()
      || !entry.name || path.basename(entry.name) !== entry.name || entry.name === '.' || entry.name === '..') continue
    const candidate = path.join(root, entry.name)
    try {
      const stat = await fs.lstat(candidate)
      if (!stat.isDirectory() || stat.isSymbolicLink()) continue
      if (normalizedFilePath(await fs.realpath(candidate)) !== normalizedFilePath(candidate)) continue
      directories.push(candidate)
    } catch {}
  }
  return {
    directories,
    incomplete,
    nextOffset: (start + boundedFairColdStride(entries.length)) % entries.length,
  }
}

async function countLooseTerminalSidecars(sessionDirectory: string): Promise<number> {
  let count = 0
  try {
    count += (await fs.readdir(path.join(sessionDirectory, 'receipts')))
      .filter((name) => isReceiptSidecarKey(name)).length
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  try {
    const effectDirectory = path.join(sessionDirectory, 'effects')
    for (const name of await fs.readdir(effectDirectory)) {
      if (!isReceiptSidecarKey(name)) continue
      const effect = JSON.parse(await fs.readFile(path.join(effectDirectory, name), 'utf8')) as EffectEnvelope
      if (effect?.state === 'success' || effect?.state === 'failed') count += 1
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return count
}

                                                                             
                                                                                
                                                                                
export async function maintainColdContextLineages(
  input: ColdContextMaintenanceInput,
): Promise<ColdContextMaintenanceResult> {
  const rootDir = path.resolve(input.rootDir)
  const maxSessions = Math.min(64, Math.max(1, Math.trunc(Number(input.maxSessions) || 4)))
  const inventory = await safeColdSessionDirectories(rootDir, coldContextCursors.get(rootDir) ?? 0, maxSessions)
  const result: ColdContextMaintenanceResult = {
    scannedSessions: 0,
    compactedTerminalReceipts: 0,
    touchedUnresolvedEffects: 0,
    touchedDeliveries: 0,
    failures: 0,
    incomplete: inventory.incomplete,
  }
  if (inventory.directories.length === 0) {
    if (inventory.incomplete) coldContextCursors.set(rootDir, inventory.nextOffset)
    else coldContextCursors.delete(rootDir)
    return result
  }
  coldContextCursors.set(rootDir, inventory.nextOffset)
  for (const sessionDirectory of inventory.directories) {
    result.scannedSessions += 1
    let pack: ContextTerminalReceiptPack | undefined
    try {
      const before = await countLooseTerminalSidecars(sessionDirectory)
      if (before === 0) continue
      pack = await ContextTerminalReceiptPack.open(sessionDirectory)
      await pack.compactLoose(input.force === true)
      const after = await countLooseTerminalSidecars(sessionDirectory)
      result.compactedTerminalReceipts += Math.max(0, before - after)
    } catch {
      result.failures += 1
    } finally {
      await pack?.close().catch(() => undefined)
    }
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return result
}

async function readAcceptedLedger(filePath: string): Promise<ContextAcceptedLedgerV2> {
  try {
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_CONTEXT_LEGACY_ACCEPTED_LEDGER_BYTES) {
      return { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] }
    }
    const value = JSON.parse(await fs.readFile(filePath, 'utf8')) as ContextAcceptedLedgerV2
    if (value.schemaVersion === 2 && value.kind === 'context-fabric-accepted-ledger' && Array.isArray(value.receipts)) {
      if (value.receipts.length > MAX_CONTEXT_LEGACY_ACCEPTED_RECEIPTS) {
        return { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] }
      }
      return value
    }
  } catch {}
  return { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] }
}

async function compactAcceptedLedger(filePath: string): Promise<void> {
  let ledger: ContextAcceptedLedgerV2
  try {
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_CONTEXT_LEGACY_ACCEPTED_LEDGER_BYTES) {
      await durableWriteJson(filePath, { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] } satisfies ContextAcceptedLedgerV2)
      return
    }
    const value = JSON.parse(await fs.readFile(filePath, 'utf8')) as ContextAcceptedLedgerV2
    ledger = value.schemaVersion === 2 && value.kind === 'context-fabric-accepted-ledger' && Array.isArray(value.receipts)
      ? value
      : { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    ledger = { schemaVersion: 2, kind: 'context-fabric-accepted-ledger', receipts: [] }
  }
  if (ledger.receipts.length <= MAX_CONTEXT_ACCEPTED_RECEIPTS) return
  await durableWriteJson(filePath, { ...ledger, receipts: ledger.receipts.slice(-MAX_CONTEXT_ACCEPTED_RECEIPTS) } satisfies ContextAcceptedLedgerV2)
}

async function deliveryWasAccepted(filePath: string, delivery: ContextFabricDelivery): Promise<boolean> {
  const ledger = await readAcceptedLedger(filePath)
  return ledger.receipts.some((receipt) => stableStringify(receipt.delivery) === stableStringify(delivery))
}

async function recordAcceptedPage(filePath: string, prepared: ContextPreparedPageV2): Promise<void> {
  const ledger = await readAcceptedLedger(filePath)
  const receipt = acceptedPageFor(prepared)
  if (!ledger.receipts.some((item) => stableStringify(item.delivery) === stableStringify(receipt.delivery))) {
    ledger.receipts.push(receipt)
  }
  ledger.receipts = ledger.receipts.slice(-MAX_CONTEXT_ACCEPTED_RECEIPTS)
  await durableWriteJson(filePath, ledger)
}

function statelessCoverageState(
  input: ContextDebtStateV2,
  canonicalAtoms: readonly ContextDeliveryAtom[],
  credits: readonly ContextDebtEntry[],
): ContextDebtStateV2 {
  const active = canonicalAtoms.filter((atom) => atom.state === 'active')
  const activeById = new Map(active.map((atom) => [atom.atomIdHash, atom]))
  const priorFrontier = Math.max(0, Math.floor(input.localDeliveredSeq ?? 0))
  const validCredits = credits.flatMap((credit) => {
    const atom = activeById.get(credit.atomIdHash)
    if (!atom || atom.seq <= priorFrontier) return []
    const acceptedBytes = Math.max(0, Math.min(
      Buffer.byteLength(atom.contentJson, 'utf8'),
      Math.floor(credit.acceptedBytes),
    ))
    return acceptedBytes > 0 ? [{ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes }] : []
  })
  const fullUnresolved = unresolvedRebuildDebt(active.filter((atom) => atom.seq > priorFrontier), validCredits)
  const localDeliveredSeq = fullUnresolved.length === 0
    ? input.scanSeq
    : Math.max(priorFrontier, Math.min(...fullUnresolved.map((atom) => atom.seq)) - 1)
  const orderedWindow = canonicalStatelessCreditWindow(canonicalAtoms, localDeliveredSeq)
  const windowIds = new Set(orderedWindow.map((atom) => atom.atomIdHash))
  const normalizedCredits = validCredits.filter((credit) => credit.seq > localDeliveredSeq && windowIds.has(credit.atomIdHash))
  const completedIds = new Set(normalizedCredits.flatMap((credit) => {
    const atom = activeById.get(credit.atomIdHash)
    return atom && credit.acceptedBytes >= Buffer.byteLength(atom.contentJson, 'utf8') ? [credit.atomIdHash] : []
  }))
  const partialCredits = normalizedCredits
    .filter((credit) => !completedIds.has(credit.atomIdHash))
    .sort((left, right) => left.seq - right.seq || left.atomIdHash.localeCompare(right.atomIdHash))
    .slice(0, MAX_CONTEXT_DEBT_STATE_ATOMS)
  const persistedCredits = [
    ...partialCredits,
    ...orderedWindow.flatMap((atom) => completedIds.has(atom.atomIdHash)
      ? [{ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes: Buffer.byteLength(atom.contentJson, 'utf8') }]
      : []),
  ]
  const unresolved = unresolvedRebuildDebt(active.filter((atom) => atom.seq > localDeliveredSeq), persistedCredits)
  const base: ContextDebtStateV2 = {
    ...input,
    schemaVersion: 3,
    retentionMode: 'stateless_request',
    semanticSettledSeq: 0,
    localDeliveredSeq,
    debtRoot: statelessProviderDebtRoot(active),
    localDebtRoot: contextDebtRoot(unresolved),
    atoms: unresolved,
  }
  delete base.offerOffsets
  delete base.rebuildAll
  delete base.localCreditBaseSeq
  delete base.localCreditBaseAtomHash
  delete base.localCreditWindowCount
  delete base.localCreditWindowRoot
  delete base.localCreditWindowKind
  delete base.localCompletedBitmap
  delete base.localCoverageRoot
  if (unresolved.length <= MAX_CONTEXT_DEBT_STATE_ATOMS) return sealStatelessCoverage(base)
  const bitmap = Buffer.alloc(Math.ceil(orderedWindow.length / 8))
  let highestCompletedPosition = -1
  for (let position = 0; position < orderedWindow.length; position += 1) {
    if (!completedIds.has(orderedWindow[position].atomIdHash)) continue
    bitmap[position >> 3] |= 1 << (position & 7)
    highestCompletedPosition = position
  }
  const encodedBitmap = highestCompletedPosition >= 0
    ? bitmap.subarray(0, (highestCompletedPosition >> 3) + 1).toString('base64url')
    : undefined
  return sealStatelessCoverage({
    ...base,
    rebuildAll: true,
    atoms: partialCredits,
    ...(encodedBitmap && orderedWindow[0] ? {
      localCreditBaseSeq: orderedWindow[0].seq,
      localCreditBaseAtomHash: orderedWindow[0].atomIdHash,
      localCreditWindowCount: orderedWindow.length,
      localCreditWindowRoot: sha256(stableStringify(orderedWindow.map((atom) => atom.atomIdHash))),
      localCreditWindowKind: 'canonical_v1',
      localCompletedBitmap: encodedBitmap,
    } : {}),
  })
}

function finalizedLegacyEvidenceState(state: ContextDebtStateV2): ContextDebtStateV2 {
  if (state.schemaVersion !== 3 || state.retentionMode !== 'stateless_request') return state
  const through = state.legacyAcceptedThroughSeq
  if (through === undefined || Math.max(0, Math.floor(state.localDeliveredSeq ?? 0)) < through) return state
  return { ...state, legacyEvidenceReconciled: true }
}

function statelessCreditsForState(
  state: ContextDebtStateV2,
  canonicalAtoms: readonly ContextDeliveryAtom[],
): ContextDebtEntry[] | undefined {
  const active = canonicalAtoms.filter((atom) => atom.state === 'active')
  if (state.localCoverageRoot !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(state.localCoverageRoot)
      || statelessCoverageRoot(state) !== state.localCoverageRoot) return undefined
  } else if (state.localCreditWindowKind === 'canonical_v1') {
    return undefined
  }
  if (state.rebuildAll) {
    if (state.atoms.length > MAX_CONTEXT_DEBT_STATE_ATOMS) return undefined
    const activeById = new Map(active.map((atom) => [atom.atomIdHash, atom]))
    const canonicalById = new Map(canonicalAtoms.map((atom) => [atom.atomIdHash, atom]))
    const creditById = new Map<string, ContextDebtEntry>()
    for (const entry of state.atoms) {
      const canonical = canonicalById.get(entry.atomIdHash)
      if (!canonical || entry.seq !== canonical.seq) return undefined
      const atom = activeById.get(entry.atomIdHash)
                                                                             
                                                                            
      if (!atom) continue
      const totalBytes = atom ? Buffer.byteLength(atom.contentJson, 'utf8') : 0
      if (!Number.isInteger(entry.acceptedBytes)
        || entry.acceptedBytes <= 0
        || entry.acceptedBytes > totalBytes
        || creditById.has(entry.atomIdHash)) return undefined
      creditById.set(entry.atomIdHash, { ...entry })
    }
    const bitmap = state.localCompletedBitmap
    if (bitmap === undefined) {
      if (state.localCreditBaseSeq !== undefined
        || state.localCreditBaseAtomHash !== undefined
        || state.localCreditWindowCount !== undefined
        || state.localCreditWindowRoot !== undefined
        || state.localCreditWindowKind !== undefined) return undefined
      return [...creditById.values()]
    }
    if (typeof state.localCreditBaseSeq !== 'number'
      || !Number.isInteger(state.localCreditBaseSeq)
      || typeof state.localCreditBaseAtomHash !== 'string'
      || !/^[a-f0-9]{64}$/i.test(state.localCreditBaseAtomHash)
      || typeof state.localCreditWindowCount !== 'number'
      || !Number.isInteger(state.localCreditWindowCount)
      || state.localCreditWindowCount < 1
      || state.localCreditWindowCount > MAX_STATELESS_LOCAL_CREDIT_POSITIONS
      || typeof state.localCreditWindowRoot !== 'string'
      || !/^[a-f0-9]{64}$/i.test(state.localCreditWindowRoot)
      || (state.localCreditWindowKind !== undefined && state.localCreditWindowKind !== 'canonical_v1')
      || !/^[A-Za-z0-9_-]+$/.test(bitmap)) return undefined
    const orderedWindow = persistedStatelessCreditWindow(state, canonicalAtoms)
    if (!orderedWindow) return undefined
    const windowIds = new Set(orderedWindow.map((atom) => atom.atomIdHash))
    for (const entry of creditById.values()) {
      const atom = activeById.get(entry.atomIdHash)!
      if (!windowIds.has(entry.atomIdHash)
        || entry.acceptedBytes >= Buffer.byteLength(atom.contentJson, 'utf8')) return undefined
    }
    const bytes = Buffer.from(bitmap, 'base64url')
    if (bytes.length === 0
      || bytes.length > Math.ceil(orderedWindow.length / 8)
      || bytes.toString('base64url') !== bitmap) return undefined
    const excessBits = (bytes.length * 8) - orderedWindow.length
    if (excessBits > 0 && (bytes[bytes.length - 1] >> (8 - excessBits)) !== 0) return undefined
    for (let position = 0; position < bytes.length * 8; position += 1) {
      if ((bytes[position >> 3] & (1 << (position & 7))) === 0) continue
      const atom = orderedWindow[position]
      if (!atom || atom.state !== 'active') continue
      creditById.set(atom.atomIdHash, {
        atomIdHash: atom.atomIdHash,
        seq: atom.seq,
        acceptedBytes: Buffer.byteLength(atom.contentJson, 'utf8'),
      })
    }
    return [...creditById.values()]
  }
  const unresolved = new Map(state.atoms.map((entry) => [entry.atomIdHash, entry]))
  const frontier = Math.max(0, Math.floor(state.localDeliveredSeq ?? 0))
  return active.filter((atom) => atom.seq > frontier).flatMap((atom) => {
    const pending = unresolved.get(atom.atomIdHash)
    return [{
      atomIdHash: atom.atomIdHash,
      seq: atom.seq,
      acceptedBytes: pending?.acceptedBytes
        ?? (atom.seq > state.scanSeq ? 0 : Buffer.byteLength(atom.contentJson, 'utf8')),
    }]
  })
}

function acceptedReceiptMatchesLineage(
  receipt: ContextAcceptedPageV2,
  canonicalAtomCount: number,
  generationHash: string,
  expectedConsumerKey: string,
): boolean {
  const delivery = receipt.delivery
  if (delivery.protocolVersion !== 2
    || delivery.retentionMode !== 'stateless_request'
    || delivery.generationHash !== generationHash
    || contextV2ConsumerKey(delivery.consumer) !== expectedConsumerKey
    || !delivery.pageAtomRoot
    || !delivery.partitionRoot
    || receipt.partitionRoot !== delivery.partitionRoot
    || !Number.isInteger(delivery.canonicalAtomCount)
    || !delivery.canonicalAtomRoot
    || delivery.canonicalAtomCount! < 1
    || delivery.canonicalAtomCount! > canonicalAtomCount
    || !/^[a-f0-9]{64}$/i.test(delivery.pageAtomRoot)
    || !/^[a-f0-9]{64}$/i.test(delivery.partitionRoot)
    || !/^[a-f0-9]{64}$/i.test(delivery.canonicalAtomRoot)
    || !delivery.deliveryId
    || !/^[a-f0-9]{64}$/i.test(delivery.deliveryId)) return false
  const { deliveryId: _deliveryId, ...unsignedDelivery } = delivery
  return sha256(stableStringify(unsignedDelivery)) === delivery.deliveryId
}

async function retainedAcceptedPageWasProven(
  filePath: string,
  delivery: ContextFabricDelivery,
  canonicalAtomCount: number,
): Promise<boolean> {
  if (!delivery.pageAtomRoot || !delivery.generationHash) return false
  const expectedConsumerKey = contextV2ConsumerKey(delivery.consumer)
  const ledger = await readAcceptedLedger(filePath)
  return ledger.receipts.some((receipt) => (
    receipt.delivery.pageAtomRoot === delivery.pageAtomRoot
    && acceptedReceiptMatchesLineage(receipt, canonicalAtomCount, delivery.generationHash!, expectedConsumerKey)
  ))
}

export function recoverAcceptedStatelessCreditsForMigration(
  ledger: ContextAcceptedLedgerV2,
  canonicalAtoms: readonly ContextDeliveryAtom[],
  generationHash: string,
  expectedConsumerKey: string,
): ContextDebtEntry[] {
  const receiptByPageRoot = new Map<string, ContextAcceptedPageV2[]>()
  for (const receipt of ledger.receipts) {
    const delivery = receipt.delivery
    if (!acceptedReceiptMatchesLineage(receipt, canonicalAtoms.length, generationHash, expectedConsumerKey)) continue
    const rows = receiptByPageRoot.get(delivery.pageAtomRoot!) ?? []
    rows.push(receipt)
    receiptByPageRoot.set(delivery.pageAtomRoot!, rows)
  }

  const recovered: ContextDebtEntry[] = []
  for (let atomIndex = 0; atomIndex < canonicalAtoms.length; atomIndex += 1) {
    const atom = canonicalAtoms[atomIndex]
    if (atom.state !== 'active' || atom.contentHash !== sha256(atom.contentJson)) continue
    const bytes = Buffer.from(atom.contentJson, 'utf8')
    let acceptedBytes = 0
    while (acceptedBytes < bytes.length) {
      const remaining = bytes.length - acceptedBytes
      let chunkLength = Math.min(192, remaining)
      let matchedLength = 0
      while (chunkLength >= 1) {
        const chunk = bytes.subarray(acceptedBytes, acceptedBytes + chunkLength)
        const tuple = [
          wireRoot(atom.atomIdHash),
          acceptedBytes,
          bytes.length,
          wireRoot(atom.contentHash),
          wireRoot(createHash('sha256').update(chunk).digest('hex')),
          chunk.toString('base64'),
        ]
        const pageAtomRoot = sha256(stableStringify(tuple))
        const accepted = (receiptByPageRoot.get(pageAtomRoot) ?? []).some((receipt) => (
          receipt.delivery.canonicalAtomCount! > atomIndex
        ))
        if (accepted) {
          matchedLength = chunkLength
          break
        }
        chunkLength = Math.floor(chunkLength / 2)
      }
      if (matchedLength === 0) break
      acceptedBytes += matchedLength
    }
    if (acceptedBytes > 0) recovered.push({ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes })
  }
  return recovered
}

async function migrateStatelessV2State(
  state: ContextDebtStateV2,
  acceptedPath: string,
  canonicalAtoms: readonly ContextDeliveryAtom[],
): Promise<ContextDebtStateV2> {
  const creditById = new Map<string, ContextDebtEntry>()
  for (const credit of state.offerOffsets ?? []) {
    const atom = canonicalAtoms.find((candidate) => candidate.atomIdHash === credit.atomIdHash)
    if (atom) creditById.set(atom.atomIdHash, { atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes: credit.acceptedBytes })
  }
  const accepted = await readAcceptedLedger(acceptedPath)
  const expectedConsumerKey = path.basename(acceptedPath, '.accepted.json')
  const recoveredCredits = recoverAcceptedStatelessCreditsForMigration(accepted, canonicalAtoms, state.generationHash, expectedConsumerKey)
  for (const credit of recoveredCredits) {
    const prior = creditById.get(credit.atomIdHash)
    if (!prior || prior.acceptedBytes < credit.acceptedBytes) creditById.set(credit.atomIdHash, credit)
  }
  return finalizedLegacyEvidenceState(statelessCoverageState({
    ...state,
    legacyAcceptedThroughSeq: state.scanSeq,
  }, canonicalAtoms, [...creditById.values()]))
}

function receiptMismatch(): Error {
  const error = new Error('Context Fabric tool receipt identity/args digest mismatch')
  error.name = 'ContextFabricReceiptMismatchError'
  return error
}

function legacyConsumer(sessionId: string, profile: ContextFabricProviderProfile, requestId: string): ContextConsumerIdentity {
  const sessionHash = sha256(sessionId);
  return {
    workspaceId: `legacy-${sessionHash.slice(0, 16)}`, sessionLineageId: sessionId, branchId: 'main', turnId: requestId,
    attemptId: requestId, actorKind: 'assistant', actorId: 'main', workerId: null, workerAttemptId: null,
    provider: profile.provider, accountHash: 'legacy', threadHash: `legacy-${sessionHash.slice(0, 24)}`, generation: 0,
    model: profile.model, requestId, toolCallId: null, schemaEpoch: 1, policyEpoch: 1,
    consumerId: `${profile.provider}:legacy`, projectionEpoch: 1,
  };
}

function identityForBoundary(
  identity: ContextAtomIdentity | undefined,
  requestId: string,
  toolCallId: string | null = null,
): ContextAtomIdentity | undefined {
  return identity ? { ...identity, requestId, toolCallId } : undefined
}

function consumerDeliveryKey(consumer: ContextConsumerIdentity): string { return contextConsumerLineageKey(consumer); }
function deliveryTokenKey(delivery: ContextFabricDelivery): string {
  return delivery.deliveryId ? sha256(delivery.deliveryId) : sha256(stableStringify(delivery))
}
function consumerStatePath(fabric: ContextFabric, consumer: ContextConsumerIdentity): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'consumers', `${consumerDeliveryKey(consumer)}.json`);
}
function preparedDeliveryPath(fabric: ContextFabric, delivery: ContextFabricDelivery): string {
  return path.join(fabric.sessionDirectory, 'deliveries', 'prepared', `${deliveryTokenKey(delivery)}.json`);
}

export class ContextFabricRuntime {
  readonly rootDir: string
  readonly maxProviderViewChars: number
  readonly protocolVersion: typeof CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION
  readonly snapshotContextUsageRatio: number

  private readonly onError: NonNullable<ContextFabricRuntimeOptions['onError']>
  private readonly sanitizeToolResult: NonNullable<ContextFabricRuntimeOptions['sanitizeToolResult']>
  private readonly isSuccessfulToolResult: NonNullable<ContextFabricRuntimeOptions['isSuccessfulToolResult']>
  private readonly fabrics = new Map<string, Promise<ContextFabric>>()
  private readonly failedSessions = new Set<string>()
  private readonly reportedFailures = new Set<string>()
  private readonly pendingDeliveries = new Map<string, ContextFabricDelivery>()
  private readonly v2PrepareFlights = new Map<string, Promise<PreparedContextFabricView>>()
  private readonly toolTails = new Map<string, Promise<unknown>>()
  private readonly terminalPacks = new Map<string, Promise<ContextTerminalReceiptPack>>()
                                                                              
                                                                               
                                                                    
  private readonly dispatchedTailEffects = new Map<string, { sessionId: string; effectPath: string; digest: string; verifier?: VerifierReceiptBinding }>()
  private readonly snapshotEventCounts = new Map<string, number>()
  private readonly acceptedDeliveryGate: AcceptedUnsettledDeliveryGate
  private closing = false

  constructor(options: ContextFabricRuntimeOptions) {
    if (!options.rootDir) throw new Error('ContextFabricRuntime rootDir is required')
    this.rootDir = path.resolve(options.rootDir)
    this.maxProviderViewChars = Math.max(1_024, Math.floor(options.maxProviderViewChars ?? DEFAULT_MAX_PROVIDER_VIEW_CHARS))
    if (options.protocolVersion !== undefined && options.protocolVersion !== CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION) {
      throw new Error(`Unsupported Context Fabric delivery protocol version: ${String(options.protocolVersion)}`)
    }
    this.protocolVersion = CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION
    this.acceptedDeliveryGate = new AcceptedUnsettledDeliveryGate({
      stateFile: path.join(this.rootDir, 'accepted-unsettled-deliveries.json'),
      bootId: `fabric-${randomUUID()}`,
    })
    this.snapshotContextUsageRatio = Math.min(0.9, Math.max(0.1, options.snapshotContextUsageRatio ?? DEFAULT_SNAPSHOT_RATIO))
    this.onError = options.onError ?? ((error, context, sessionId) => {
      try { console.error(`[contextFabric] ${context}${sessionId ? ` session=${sessionId}` : ''}:`, error) } catch {}
    })
    this.sanitizeToolResult = options.sanitizeToolResult ?? ((result) => {
      const text = typeof result === 'string' ? result : stableStringify(result)
      return boundedText(text, MAX_RECEIPT_RESULT_CHARS)
    })
    this.isSuccessfulToolResult = options.isSuccessfulToolResult ?? ((result) =>
      !/^(?:error:|tool error:|permission denied:)/i.test(String(result ?? '')))
  }

  private reportOnce(error: unknown, context: string, sessionId: string): void {
    const key = `${sessionId}:${context}`
    if (this.reportedFailures.has(key)) return
    this.reportedFailures.add(key)
    this.onError(error, context, sessionId)
  }

  private async fabric(sessionId: string): Promise<ContextFabric | undefined> {
    if (!sessionId || this.closing || this.failedSessions.has(sessionId)) return undefined
    let opening = this.fabrics.get(sessionId)
    if (!opening) {
      opening = ContextFabric.open({ directory: this.rootDir, sessionId })
      this.fabrics.set(sessionId, opening)
    }
    try {
      return await opening
    } catch (error) {
      this.fabrics.delete(sessionId)
      this.failedSessions.add(sessionId)
      this.reportOnce(error, FABRIC_OPEN_ERROR_CODE, sessionId)
      return undefined
    }
  }

  private async terminalPack(fabric: ContextFabric): Promise<ContextTerminalReceiptPack> {
    let opening = this.terminalPacks.get(fabric.sessionDirectory)
    if (!opening) {
      opening = (async () => {
        const pack = await ContextTerminalReceiptPack.open(fabric.sessionDirectory)
        await pack.compactLoose(false)
        return pack
      })()
      this.terminalPacks.set(fabric.sessionDirectory, opening)
    }
    try {
      return await opening
    } catch (error) {
      this.terminalPacks.delete(fabric.sessionDirectory)
      throw error
    }
  }

  async hasTrustworthyState(sessionId: string): Promise<boolean> {
    const fabric = await this.fabric(sessionId)
    return fabric?.hasDurableContinuation === true
  }

  async inspectContext(sessionId: string, input: { consumer?: ContextConsumerIdentity; budget?: number } = {}): Promise<Record<string, unknown>> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for inspection')
    return fabric.inspectContext({ sessionId, ...input })
  }

  inspectAcceptedUnsettledDeliveries(): { active: QuarantineRow[]; archived: ArchivedQuarantineRow[] } {
    return this.acceptedDeliveryGate.inspect()
  }

  archiveAcceptedUnsettledDelivery(
    deliveryId: string,
    options: { reason: string; at?: number },
  ): { ok: boolean; archived: boolean } {
    return this.acceptedDeliveryGate.archive(deliveryId, options)
  }

  async appendProofObligation(sessionId: string, boundary: ProofObligationBoundary): Promise<string> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for proof obligation')
    const event = await fabric.append({
      kind: 'proof_obligation',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      trust: 'trusted',
      scope: boundary.scope,
      support: boundary.support,
      provenance: {
        actor: 'system',
        source: boundary.verifierReceiptIds?.length || boundary.waiverApprovalReceiptId
          ? 'proof-resolution'
          : 'proof-obligation',
        sourceEventId: sourceEventId('proof-obligation', [
          boundary.obligationId, boundary.scope, boundary.support,
          boundary.verifierReceiptIds ?? [], boundary.waiverApprovalReceiptId ?? null,
        ]),
      },
      data: {
        obligationId: boundary.obligationId,
        statement: boundary.statement,
        required: boundary.required,
        scope: boundary.scope,
        verifierReceiptIds: boundary.verifierReceiptIds ?? [],
        waiverApprovalReceiptId: boundary.waiverApprovalReceiptId,
      },
    })
    return event.id
  }

  async invalidateSupport(sessionId: string, boundary: SupportInvalidationBoundary): Promise<string> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for support invalidation')
    const event = await fabric.append({
      kind: 'support_invalidation',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      trust: 'trusted',
      scope: boundary.scope,
      provenance: {
        actor: boundary.operatorInitiated ? 'user' : 'system',
        source: boundary.operatorInitiated ? 'operator-support-invalidation' : 'host-support-invalidation',
        sourceEventId: sourceEventId('support-invalidation', [boundary.targetEventIds, boundary.reason, boundary.detail]),
      },
      data: { targetEventIds: boundary.targetEventIds, reason: boundary.reason, detail: boundary.detail },
    })
    return event.id
  }

  async appendOperatorApproval(sessionId: string, boundary: OperatorApprovalBoundary): Promise<string> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for operator approval')
    const binding: ContextProofBinding = fabric.createProofBinding(boundary.obligationId, boundary.scope)
    const event = await fabric.append({
      kind: 'operator_approval_receipt',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      trust: 'trusted',
      scope: boundary.scope,
      provenance: {
        actor: 'user',
        source: 'durable-operator-approval',
        sourceEventId: sourceEventId('operator-approval', [boundary.approvalId, binding]),
      },
      data: { ...binding, approvalId: boundary.approvalId, decision: 'waive', approvedBy: boundary.approvedBy },
    })
    return event.id
  }

  async assessCompletion(
    sessionId: string,
    input: { dependentEventIds?: readonly string[]; scope?: string } = {},
  ): Promise<CompletionAssessment> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for completion assessment')
    return fabric.assessCompletion(input)
  }

  async commitSessionDeletion(
    sessionId: string,
    input: Omit<ContextDeletionRequest, 'sessionId'>,
  ): Promise<{ deletionReceipt: ContextDeletionReceipt }> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for deletion')
    const terminalPack = this.terminalPacks.get(fabric.sessionDirectory)
    if (terminalPack) await (await terminalPack).close()
    this.terminalPacks.delete(fabric.sessionDirectory)
    const result = await fabric.commitDeletion({ ...input, sessionId })
    await fabric.close()
    this.fabrics.delete(sessionId)
    this.failedSessions.delete(sessionId)
    this.snapshotEventCounts.delete(sessionId)
    for (const [key, delivery] of this.pendingDeliveries) {
      if (delivery.sessionId === sessionId) this.pendingDeliveries.delete(key)
    }
    return result
  }

  private async append(sessionId: string, input: ContextFabricEventInput): Promise<boolean> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) return false
    try {
      await fabric.append(input)
      return true
    } catch (error) {
      this.reportOnce(error, `append-${input.kind}`, sessionId)
      return false
    }
  }

  async appendUserIntent(sessionId: string, boundary: UserIntentBoundary): Promise<boolean> {
    const text = boundedText(boundary.text)
    if (!text.trim()) return false
    return this.append(sessionId, {
      kind: 'user_intent',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      provenance: {
        actor: 'user',
        source: 'chat-turn',
        provider: boundary.provider,
        model: boundary.model,
                                                                                    
                                                                                     
                                                                                     
                                                                                     
                                                                                 
        sourceEventId: sourceEventId('user-intent', [
          boundary.requestId, text, boundary.provider ?? null, boundary.model ?? null,
          boundary.requestedTarget ?? null, boundary.fallbackLineage ?? null,
        ]),
      },
      data: {
        goal: text,
        constraints: boundary.constraints ?? [],
        claims: [
          ...(boundary.requestedTarget ? [{
            key: `requested-target:${boundary.requestId}`, value: boundary.requestedTarget,
            scope: 'delivery-lineage', confidence: 1,
          }] : []),
          ...(boundary.fallbackLineage ? [{
            key: `fallback-lineage:${boundary.requestId}`, value: boundary.fallbackLineage,
            scope: 'delivery-lineage', confidence: 1,
          }] : []),
        ],
      },
    })
  }

  async appendAssistantCheckpoint(sessionId: string, boundary: AssistantCheckpointBoundary): Promise<boolean> {
    const text = boundedText(boundary.text)
    if (!text.trim()) return false
    return this.append(sessionId, {
      kind: 'assistant_checkpoint',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      ...(boundary.support?.length ? { support: boundary.support, trust: 'trusted' as const } : {}),
      ...(boundary.scope ? { scope: boundary.scope } : {}),
      provenance: {
        actor: 'assistant',
        source: `terminal-${boundary.status}`,
        provider: boundary.provider,
        model: boundary.model,
        sourceEventId: sourceEventId('assistant-checkpoint', [
          boundary.requestId, boundary.status, text,
          boundary.provider ?? null, boundary.model ?? null,
          boundary.openLoops ?? null, boundary.scope ?? null, boundary.support ?? null,
        ]),
      },
      data: {
                                                                                
                                                                                
                                                                            
                                                                              
                                             
        summary: text,
        claims: [],
        openLoops: checkpointStatusFor(boundary.status).keepsOpenLoop
          ? (boundary.openLoops?.length ? boundary.openLoops : [text])
          : (boundary.openLoops ?? []),
        resolvedLoops: checkpointStatusFor(boundary.status).resolvesRequest ? [boundary.requestId] : [],
        evidenceRefs: [],
      },
    })
  }

  async appendCursorEvent(sessionId: string, boundary: CursorBoundary): Promise<boolean> {
    const text = boundedText(boundary.text, 1_024)
    if (!text.trim()) return false
    const common = {
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      provenance: {
        actor: boundary.kind === 'worker' ? 'worker' as const : 'system' as const,
        source: `continuity-${boundary.kind}`,
        provider: boundary.provider,
        model: boundary.model,
        sourceEventId: sourceEventId(`cursor-${boundary.kind}`, [
          boundary.requestId, text, boundary.provider ?? null, boundary.model ?? null,
        ]),
      },
    }
    if (boundary.kind === 'todo') {
      return this.append(sessionId, {
        ...common,
        kind: 'todo',
        data: { todoId: sha256(text).slice(0, 24), text, status: 'in_progress' },
      })
    }
    if (boundary.kind === 'worker') {
      return this.append(sessionId, {
        ...common,
        kind: 'worker_state',
        data: { workerId: sha256(text).slice(0, 24), status: 'running', task: text, provider: boundary.provider, model: boundary.model },
      })
    }
    if (boundary.kind === 'file') {
      return this.append(sessionId, {
        ...common,
        kind: 'file_touch',
        data: { path: text, action: 'modified' },
      })
    }
    return this.append(sessionId, {
      ...common,
      kind: 'decision',
      data: { key: 'provider-cursor', value: text, rationale: 'runtime provider/model cursor' },
    })
  }

  async appendContinuityState(
    sessionId: string,
    previous: ContinuitySemanticState,
    next: ContinuitySemanticState,
  ): Promise<void> {
    const requestId = `continuity:${Date.now()}`
    const work: Promise<boolean>[] = []
    if (next.provider && (next.provider !== previous.provider || next.model !== previous.model)) {
      work.push(this.appendCursorEvent(sessionId, {
        requestId,
        kind: 'provider',
        text: `${next.provider}:${next.model || ''}`,
        provider: next.provider,
        model: next.model,
      }))
    }
    if (next.filesTouched) {
      const prior = new Set(previous.filesTouched ?? [])
      for (const file of next.filesTouched) {
        if (!prior.has(file)) work.push(this.appendCursorEvent(sessionId, { requestId, kind: 'file', text: file }))
      }
    }
    if (next.todos) {
      const prior = new Set((previous.todos ?? []).map((todo) => `${todo.status}:${todo.content}`))
      for (const todo of next.todos) {
        if (!prior.has(`${todo.status}:${todo.content}`)) {
          work.push(this.append(sessionId, {
            kind: 'todo',
            requestId,
            provenance: {
              actor: 'system',
              source: 'continuity-todo',
              sourceEventId: sourceEventId('continuity-todo', [todo.status, todo.content]),
            },
            data: {
              todoId: sha256(todo.content).slice(0, 24),
              text: todo.content,
              status: todo.status,
            },
          }))
        }
      }
    }
    if (next.workers) {
      const prior = new Set((previous.workers ?? []).map((worker) => `${worker.id}:${worker.status}`))
      for (const worker of next.workers) {
        if (!prior.has(`${worker.id}:${worker.status}`)) {
          work.push(this.append(sessionId, {
            kind: 'worker_state',
            requestId,
            provenance: {
              actor: 'worker',
              source: 'continuity-worker',
              provider: worker.provider,
              model: worker.model,
              sourceEventId: sourceEventId('continuity-worker', [
                worker.id, worker.status, worker.title, worker.provider ?? null, worker.model ?? null,
              ]),
            },
            data: {
              workerId: worker.id,
              status: worker.status,
              task: worker.title,
              provider: worker.provider,
              model: worker.model,
            },
          }))
        }
      }
    }
    await Promise.all(work)
  }

  async appendTerminalError(sessionId: string, boundary: TerminalErrorBoundary): Promise<boolean> {
    return this.append(sessionId, {
      kind: 'terminal_error',
      requestId: boundary.requestId,
      identity: identityForBoundary(boundary.identity, boundary.requestId),
      provenance: {
        actor: 'system',
        source: 'chat-terminal-error',
        provider: boundary.provider,
        model: boundary.model,
        sourceEventId: sourceEventId('terminal-error', [
          boundary.requestId, boundary.code, boundary.message,
          boundary.retryable, boundary.provider ?? null, boundary.model ?? null,
        ]),
      },
      data: {
        code: boundary.code,
        message: boundedText(boundary.message, 1_024),
        retryable: boundary.retryable,
        provider: boundary.provider,
        model: boundary.model,
      },
    })
  }

  private async prepareProviderViewV2(
    sessionId: string,
    fabric: ContextFabric,
    profile: ContextFabricProviderProfile,
    input: {
      requestId: string; query?: string; recentDialogue?: readonly RecentDialogueItem[];
      consumer: ContextConsumerIdentity; compactionEpoch?: number;
      requestedTarget?: ContextModelTarget; fallbackLineage?: ContextFallbackTarget[];
    },
  ): Promise<PreparedContextFabricView> {
    const flightKey = `${sessionId}:${contextV2ConsumerKey(input.consumer)}`
    const existing = this.v2PrepareFlights.get(flightKey)
    if (existing) return existing
    const flight = this.prepareProviderViewV2Core(sessionId, fabric, profile, input)
    this.v2PrepareFlights.set(flightKey, flight)
    try {
      return await flight
    } finally {
      if (this.v2PrepareFlights.get(flightKey) === flight) this.v2PrepareFlights.delete(flightKey)
    }
  }

  private async prepareProviderViewV2Core(
    sessionId: string,
    fabric: ContextFabric,
    profile: ContextFabricProviderProfile,
    input: {
      requestId: string; query?: string; recentDialogue?: readonly RecentDialogueItem[];
      consumer: ContextConsumerIdentity; compactionEpoch?: number;
      requestedTarget?: ContextModelTarget; fallbackLineage?: ContextFallbackTarget[];
    },
  ): Promise<PreparedContextFabricView> {
    const retentionMode = retentionModeFor(profile.provider)
    const compactionEpoch = Math.max(0, Math.floor(input.compactionEpoch ?? input.consumer.projectionEpoch ?? 0))
    const generationHash = contextGenerationHash(input.consumer, retentionMode, compactionEpoch)
    const statePath = contextV2StatePath(fabric, input.consumer)
    const preparedPath = contextV2PreparedPath(fabric, input.consumer)
    const acceptedPath = contextV2AcceptedPath(fabric, input.consumer)

    if (input.recentDialogue?.length) {
      const existingUserAtoms = new Set(fabric.listDeliveryAtoms()
        .filter((atom) => atom.kind === 'user_intent')
        .map((atom) => atom.contentJson))
      const bootstrap = input.recentDialogue.slice(-64).filter((item) => (
        item.role !== 'user' || !existingUserAtoms.has(stableStringify(boundedText(item.text, MAX_BOUNDARY_TEXT)))
      )).map((item) => {
        const text = boundedText(item.text, MAX_BOUNDARY_TEXT)
        const scope = `session:${input.consumer.sessionLineageId}`
        const sourceEventId = `recent-dialogue:${sha256(stableStringify({
          role: item.role,
          text,
          sourceTime: item.sourceTime ?? null,
          provider: profile.provider,
          model: profile.model,
          scope,
        }))}`
        const provenance = {
          actor: item.role === 'assistant' ? 'assistant' as const : 'user' as const,
          source: 'provider-history-bootstrap',
          provider: profile.provider,
          model: profile.model,
          sourceEventId,
        }
        if (item.role === 'assistant') {
          return {
            kind: 'assistant_checkpoint' as const,
            ...(item.sourceTime ? { sourceTime: item.sourceTime } : {}),
            provenance,
            scope,
            data: { summary: text, claims: [], openLoops: [], resolvedLoops: [] },
          }
        }
        return {
          kind: 'user_intent' as const,
          ...(item.sourceTime ? { sourceTime: item.sourceTime } : {}),
          provenance,
          scope,
          data: { goal: text, claims: [], constraints: [] },
        }
      })
      await fabric.appendMany(bootstrap)
    }

    try {
      const prepared = JSON.parse(await fs.readFile(preparedPath, 'utf8')) as ContextPreparedPageV2
      if (prepared.schemaVersion === 2
        && prepared.kind === 'context-fabric-prepared-page'
        && prepared.delivery.generationHash === generationHash
        && prepared.delivery.viewHash === sha256(prepared.block)
        && prepared.delivery.byteLength === Buffer.byteLength(prepared.block, 'utf8')) {
        const preparedAcceptedPath = acceptedPathForDelivery(fabric, prepared.delivery)
        const alreadyAccepted = await deliveryWasAccepted(preparedAcceptedPath, prepared.delivery)
        let current: ContextDebtStateV2 | undefined
        try {
          current = JSON.parse(await fs.readFile(statePath, 'utf8')) as ContextDebtStateV2
        } catch {}
        const applied = current?.schemaVersion === prepared.nextState.schemaVersion
          && current.generationHash === generationHash
          && current.retentionMode === retentionMode
          && contextLocalDebtRoot(current) === contextLocalDebtRoot(prepared.nextState)
          && current.pageSequence === prepared.nextState.pageSequence
        const replayable = current?.schemaVersion === prepared.nextState.schemaVersion
          && current.generationHash === generationHash
          && current.retentionMode === retentionMode
          && contextLocalDebtRoot(current) === (prepared.delivery.baseLocalDebtRoot ?? prepared.delivery.baseDebtRoot)
          && current.pageSequence + 1 === prepared.nextState.pageSequence
        if (alreadyAccepted || applied) {
          if (!alreadyAccepted) await recordAcceptedPage(preparedAcceptedPath, prepared)
          await fs.unlink(preparedPath).catch(() => undefined)
        } else if (replayable) {
          this.pendingDeliveries.set(deliveryTokenKey(prepared.delivery), prepared.delivery)
          return {
            block: prepared.block,
            delivery: prepared.delivery,
            available: true,
            firstDelivery: contextProgressSeq(current!) === 0,
            hasMore: (prepared.delivery.nextDebtCount ?? 0) > 0,
          }
        } else {
          await fs.unlink(preparedPath).catch(() => undefined)
        }
      }
    } catch {}

    const canonicalAtoms = fabric.listDeliveryAtoms()
    const active = canonicalAtoms.filter((atom) => atom.state === 'active')
    const inactive = canonicalAtoms.filter((atom) => atom.state === 'inactive')
    const scanSeq = canonicalAtoms.reduce((maximum, atom) => Math.max(maximum, atom.seq), 0)
    let state: ContextDebtStateV2 | undefined
    try {
      const candidate = JSON.parse(await fs.readFile(statePath, 'utf8')) as ContextDebtStateV2
      const candidateFrontier = contextProgressSeq(candidate)
      const candidateCanonical = canonicalAtomsAtScan(
        canonicalAtoms, fabric.project().inactiveAtoms, candidate.scanSeq,
      )
      const candidateActive = candidateCanonical.filter((atom) => atom.state === 'active')
      const candidateAtoms = candidateActive.filter((atom) => atom.seq > candidateFrontier)
      const candidateCredits = candidate.schemaVersion === 3 && candidate.retentionMode === 'stateless_request'
        ? statelessCreditsForState(candidate, candidateCanonical)
        : candidate.atoms
      const candidateDebt = candidate.rebuildAll
        ? unresolvedRebuildDebt(candidateAtoms, candidateCredits ?? [])
        : candidate.atoms
      const schemaValid = candidate.schemaVersion === 2
        || (STATELESS_LOCAL_DELIVERY_COVERAGE && retentionMode === 'stateless_request' && candidate.schemaVersion === 3)
      const debtValid = candidate.schemaVersion === 3 && retentionMode === 'stateless_request'
        ? candidateCredits !== undefined
          && candidate.localDebtRoot === contextDebtRoot(candidateDebt)
          && candidate.debtRoot === statelessProviderDebtRoot(candidateActive)
          && candidate.semanticSettledSeq === 0
        : candidate.debtRoot === contextDebtRoot(candidateDebt)
      if (schemaValid
        && candidate.retentionMode === retentionMode
        && candidate.generationHash === generationHash
        && debtValid) {
        state = STATELESS_LOCAL_DELIVERY_COVERAGE
          && retentionMode === 'stateless_request'
          && candidate.schemaVersion === 2
          ? await migrateStatelessV2State(candidate, acceptedPath, canonicalAtoms.filter((atom) => atom.seq <= candidate.scanSeq))
          : candidate
      }
    } catch {}

    if (!state) {
      const initial = rebuildDebtState({
        schemaVersion: 2,
        retentionMode,
        generationHash,
        scanSeq,
        semanticSettledSeq: 0,
        pageSequence: 0,
      }, active, [])
      state = STATELESS_LOCAL_DELIVERY_COVERAGE && retentionMode === 'stateless_request'
        ? statelessCoverageState({ ...initial, schemaVersion: 3, legacyEvidenceReconciled: true }, canonicalAtoms, [])
        : initial
    } else if (retentionMode === 'stateless_request') {
      state = STATELESS_LOCAL_DELIVERY_COVERAGE && state.schemaVersion === 3
        ? statelessCoverageState({ ...state, scanSeq }, canonicalAtoms, statelessCreditsForState(state, canonicalAtoms) ?? [])
        : rebuildDebtState({ ...state, scanSeq }, active, [])
    } else if (state.rebuildAll) {
      const priorState = state
      state = rebuildDebtState({
        ...priorState,
        scanSeq,
      }, active.filter((atom) => atom.seq > priorState.semanticSettledSeq), priorState.atoms)
    } else {
      const priorState = state
      const activeById = new Map(active.map((atom) => [atom.atomIdHash, atom]))
      const debt = priorState.atoms
        .filter((atom) => activeById.has(atom.atomIdHash))
        .map((atom) => ({ atomIdHash: atom.atomIdHash, seq: activeById.get(atom.atomIdHash)!.seq, acceptedBytes: atom.acceptedBytes }))
      const known = new Set(debt.map((atom) => atom.atomIdHash))
      for (const atom of active) {
        if (atom.seq > priorState.scanSeq && !known.has(atom.atomIdHash)) debt.push({ atomIdHash: atom.atomIdHash, seq: atom.seq, acceptedBytes: 0 })
      }
      debt.sort((left, right) => left.seq - right.seq || left.atomIdHash.localeCompare(right.atomIdHash))
      state = debt.length > MAX_CONTEXT_DEBT_STATE_ATOMS
        ? rebuildDebtState({ ...priorState, scanSeq }, active.filter((atom) => atom.seq > priorState.semanticSettledSeq), [])
        : boundedDebtState({ ...priorState, scanSeq }, debt)
    }
    const compactAcceptedAfterState = STATELESS_LOCAL_DELIVERY_COVERAGE
      && retentionMode === 'stateless_request'
      && state.schemaVersion === 3
      && state.acceptedLedgerCompacted !== true
    await durableWriteJson(statePath, state)
    if (compactAcceptedAfterState) {
      await compactAcceptedLedger(acceptedPath)
      state = { ...state, acceptedLedgerCompacted: true }
      await durableWriteJson(statePath, state)
    }

    const activeById = new Map(active.map((atom) => [atom.atomIdHash, atom]))
    const stateFrontier = contextProgressSeq(state)
    const debtEntries = state.rebuildAll
      ? unresolvedRebuildDebt(
        active.filter((atom) => atom.seq > stateFrontier),
        state.schemaVersion === 3 && retentionMode === 'stateless_request'
          ? (statelessCreditsForState(state, canonicalAtoms) ?? [])
          : state.atoms,
      )
      : state.atoms
    const debtAtoms = debtEntries.flatMap((entry) => {
      const atom = activeById.get(entry.atomIdHash)
      return atom ? [{ ...atom, acceptedBytes: entry.acceptedBytes }] : []
    })

    if (debtAtoms.length === 0) {
      const emptyBody = {
        protocolVersion: 2,
        retentionMode,
        deltaCursor: { scanSeq: state.scanSeq, semanticSettledSeq: state.semanticSettledSeq, throughInclusive: state.semanticSettledSeq, hasMore: false },
        page: { atoms: [] },
        debt: { root: state.debtRoot, count: 0 },
        conservationReceipt: {
          canonicalAtomRoot: contextAtomSetRoot(canonicalAtoms),
          partition: {
            included: { count: 0 }, omittedRecoverable: { count: 0 },
            inactive: { count: inactive.length }, erased: { count: 0 },
          },
        },
      }
      const block = `<context_fabric>\n${stableStringify(emptyBody)}\n</context_fabric>`
      if (Buffer.byteLength(block, 'utf8') > CONTEXT_FABRIC_V2_MAX_WIRE_BYTES) throw new Error('Context Fabric v2 empty envelope exceeds byte bound')
      return { block, available: true, firstDelivery: contextProgressSeq(state) === 0, hasMore: false }
    }

    let selectableDebtAtoms = debtAtoms
    if (retentionMode === 'stateless_request' && state.schemaVersion === 3 && state.rebuildAll) {
      const frontier = Math.max(0, Math.floor(state.localDeliveredSeq ?? 0))
      const window = state.localCompletedBitmap
        ? persistedStatelessCreditWindow(state, canonicalAtoms)
        : canonicalStatelessCreditWindow(canonicalAtoms, frontier)
      const creditWindowIds = new Set((window ?? [])
        .filter((atom) => atom.state === 'active')
        .map((atom) => atom.atomIdHash))
      selectableDebtAtoms = debtAtoms.filter((atom) => creditWindowIds.has(atom.atomIdHash))
      if (state.atoms.length >= MAX_CONTEXT_DEBT_STATE_ATOMS) {
        const partialIds = new Set(state.atoms.map((entry) => entry.atomIdHash))
        const continuing = selectableDebtAtoms.filter((atom) => partialIds.has(atom.atomIdHash))
        if (continuing.length > 0) selectableDebtAtoms = continuing
      }
    }
    if (selectableDebtAtoms.length === 0) throw new Error('Context Fabric stateless credit window has no representable debt atom')
    const query = String(input.query ?? '').trim().toLowerCase()
    const oldest = selectableDebtAtoms[0]
    const newest = selectableDebtAtoms[selectableDebtAtoms.length - 1]
    const relevant = query
      ? selectableDebtAtoms.find((atom) => atom.atomIdHash !== oldest.atomIdHash && atom.contentJson.toLowerCase().includes(query))
      : undefined
    const fairnessSlot = (state.pageSequence ?? 0) % 4
    let candidate = fairnessSlot === 0
      ? newest
      : fairnessSlot === 3
        ? oldest
        : (relevant ?? selectableDebtAtoms[(state.pageSequence ?? 0) % selectableDebtAtoms.length] ?? oldest)
    if (retentionMode === 'stateless_request' && state.schemaVersion === 2) {
      const offered = state.offerOffsets?.find((item) => item.atomIdHash === candidate.atomIdHash)?.acceptedBytes ?? 0
      candidate = { ...candidate, acceptedBytes: offered }
    }
    const bytes = Buffer.from(candidate.contentJson, 'utf8')
    const remaining = bytes.subarray(Math.min(candidate.acceptedBytes, bytes.length))
    let chunkLength = Math.min(192, remaining.length)
    let selected: {
      item: unknown[]
      block: string
      nextState: ContextDebtStateV2
      partition: [string[], string[], string[], string[], string[]]
      nextDebtCount: number
    } | undefined
    while (chunkLength >= 1) {
      const chunk = remaining.subarray(0, chunkLength)
      const fragmentHash = createHash('sha256').update(chunk).digest('hex')
      const item = [
        wireRoot(candidate.atomIdHash),
        candidate.acceptedBytes,
        bytes.length,
        wireRoot(candidate.contentHash),
        wireRoot(fragmentHash),
        chunk.toString('base64'),
      ]
      let nextAtoms = debtEntries.map((atom) => ({ ...atom }))
      const nextIndex = nextAtoms.findIndex((atom) => atom.atomIdHash === candidate.atomIdHash)
      const completed = candidate.acceptedBytes + chunkLength >= bytes.length
      const localCoverage = retentionMode === 'stateless_request' && state.schemaVersion === 3
      if ((retentionMode === 'persistent_thread' || localCoverage) && !state.rebuildAll) {
        if (completed) nextAtoms.splice(nextIndex, 1)
        else nextAtoms[nextIndex].acceptedBytes = candidate.acceptedBytes + chunkLength
      }
      let nextDebtRoot = retentionMode === 'persistent_thread' && !state.rebuildAll ? contextDebtRoot(nextAtoms) : state.debtRoot
      let nextSemanticSettledSeq = retentionMode === 'persistent_thread' && !state.rebuildAll
        ? (nextAtoms.length === 0 ? state.scanSeq : Math.max(state.semanticSettledSeq, Math.min(...nextAtoms.map((atom) => atom.seq)) - 1))
        : state.semanticSettledSeq
      let nextState: ContextDebtStateV2 = {
        ...state,
        semanticSettledSeq: nextSemanticSettledSeq,
        debtRoot: nextDebtRoot,
        pageSequence: (state.pageSequence ?? 0) + 1,
        atoms: state.rebuildAll ? [] : nextAtoms,
      }
      if (retentionMode === 'persistent_thread' && state.rebuildAll) {
        const credits = state.atoms.filter((atom) => atom.atomIdHash !== candidate.atomIdHash)
        credits.push({
          atomIdHash: candidate.atomIdHash,
          seq: candidate.seq,
          acceptedBytes: Math.min(bytes.length, candidate.acceptedBytes + chunkLength),
        })
        nextState = rebuildDebtState({
          ...state,
          pageSequence: (state.pageSequence ?? 0) + 1,
        }, active.filter((atom) => atom.seq > state.semanticSettledSeq), credits)
        const unresolved = nextState.rebuildAll
          ? unresolvedRebuildDebt(active.filter((atom) => atom.seq > state.semanticSettledSeq), nextState.atoms)
          : nextState.atoms
        nextSemanticSettledSeq = unresolved.length === 0
          ? state.scanSeq
          : Math.max(state.semanticSettledSeq, Math.min(...unresolved.map((atom) => atom.seq)) - 1)
        nextState.semanticSettledSeq = nextSemanticSettledSeq
        nextDebtRoot = nextState.debtRoot
      } else if (localCoverage) {
        const frontier = Math.max(0, Math.floor(state.localDeliveredSeq ?? 0))
        let credits: ContextDebtEntry[]
        if (state.rebuildAll) {
          credits = (statelessCreditsForState(state, canonicalAtoms) ?? [])
            .filter((atom) => atom.atomIdHash !== candidate.atomIdHash)
          credits.push({
            atomIdHash: candidate.atomIdHash,
            seq: candidate.seq,
            acceptedBytes: Math.min(bytes.length, candidate.acceptedBytes + chunkLength),
          })
        } else {
          const nextById = new Map(nextAtoms.map((entry) => [entry.atomIdHash, entry]))
          credits = active.filter((atom) => atom.seq > frontier).map((atom) => {
            const pending = nextById.get(atom.atomIdHash)
            return {
              atomIdHash: atom.atomIdHash,
              seq: atom.seq,
              acceptedBytes: pending?.acceptedBytes ?? Buffer.byteLength(atom.contentJson, 'utf8'),
            }
          })
        }
        nextState = finalizedLegacyEvidenceState(statelessCoverageState({
          ...state,
          scanSeq: state.scanSeq,
          pageSequence: (state.pageSequence ?? 0) + 1,
        }, canonicalAtoms, credits))
        nextDebtRoot = state.debtRoot
        nextSemanticSettledSeq = 0
      } else if (retentionMode === 'stateless_request') {
        const offers = (state.offerOffsets ?? []).filter((item) => item.atomIdHash !== candidate.atomIdHash)
        if (!completed) offers.push({ atomIdHash: candidate.atomIdHash, acceptedBytes: candidate.acceptedBytes + chunkLength })
        nextState.offerOffsets = offers.slice(-MAX_CONTEXT_DEBT_STATE_ATOMS)
      }
      const nextFrontier = contextProgressSeq(nextState)
      const nextDebtEntries = nextState.rebuildAll
        ? unresolvedRebuildDebt(
          active.filter((atom) => atom.seq > nextFrontier),
          nextState.schemaVersion === 3 && retentionMode === 'stateless_request'
            ? (statelessCreditsForState(nextState, canonicalAtoms) ?? [])
            : nextState.atoms,
        )
        : nextState.atoms
      const nextDebtCount = retentionMode === 'stateless_request' && nextState.schemaVersion === 2
        ? debtEntries.length
        : nextDebtEntries.length
      const fullyInline = completed && candidate.acceptedBytes === 0
      const partition: [string[], string[], string[], string[], string[]] = [
        fullyInline ? [candidate.atomIdHash] : [],
        fullyInline ? [] : [candidate.atomIdHash],
        active.filter((atom) => atom.atomIdHash !== candidate.atomIdHash).map((atom) => atom.atomIdHash),
        inactive.map((atom) => atom.atomIdHash),
        [],
      ]
      const body = buildV2PageBody({
        retentionMode,
        scanSeq: state.scanSeq,
        semanticSettledSeq: nextSemanticSettledSeq,
        baseDebtRoot: state.debtRoot,
        nextDebtRoot,
        canonicalAtomRoot: contextAtomSetRoot(canonicalAtoms),
        canonicalAtomCount: canonicalAtoms.length,
        nextDebtCount,
        pageAtoms: [item],
        partition,
      })
      const block = `<context_fabric>\n${stableStringify(body)}\n</context_fabric>`
      if (Buffer.byteLength(block, 'utf8') <= CONTEXT_FABRIC_V2_MAX_WIRE_BYTES) {
        selected = { item, block, nextState, partition, nextDebtCount }
        break
      }
      chunkLength = Math.floor(chunkLength / 2)
    }
    if (!selected) throw new Error('Context Fabric v2 metadata exceeds byte bound')

    const pageAtomRoot = sha256(stableStringify(selected.item))
    const exactPartitionRoot = partitionRoot(selected.partition)
    const delivery: ContextFabricDelivery = {
      protocolVersion: 2,
      retentionMode,
      generationHash,
      sessionId,
      provider: profile.provider,
      requestId: input.requestId,
      consumer: input.consumer,
      ...(input.requestedTarget ? { requestedTarget: input.requestedTarget } : {}),
      ...(input.fallbackLineage ? { fallbackLineage: input.fallbackLineage.map((item) => ({ ...item })) } : {}),
      fromExclusive: state.semanticSettledSeq,
      throughInclusive: selected.nextState.semanticSettledSeq,
      baseDebtRoot: state.debtRoot,
      nextDebtRoot: selected.nextState.debtRoot,
      ...(state.schemaVersion === 3 && retentionMode === 'stateless_request' ? {
        baseLocalDebtRoot: contextLocalDebtRoot(state),
        nextLocalDebtRoot: contextLocalDebtRoot(selected.nextState),
        localFromExclusive: Math.max(0, Math.floor(state.localDeliveredSeq ?? 0)),
        localThroughInclusive: Math.max(0, Math.floor(selected.nextState.localDeliveredSeq ?? 0)),
      } : {}),
      pageAtomRoot,
      partitionRoot: exactPartitionRoot,
      canonicalAtomRoot: contextAtomSetRoot(canonicalAtoms),
      canonicalAtomCount: canonicalAtoms.length,
      nextDebtCount: selected.nextDebtCount,
      byteLength: Buffer.byteLength(selected.block, 'utf8'),
      viewHash: sha256(selected.block),
    }
    delivery.deliveryId = sha256(stableStringify(delivery))
    const prepared: ContextPreparedPageV2 = {
      schemaVersion: 2,
      kind: 'context-fabric-prepared-page',
      delivery,
      block: selected.block,
      nextState: selected.nextState,
      partition: {
        included: partitionCommitment(selected.partition[0]),
        referenced: partitionCommitment(selected.partition[1]),
        debt: partitionCommitment(selected.partition[2]),
        inactive: partitionCommitment(selected.partition[3]),
        erased: partitionCommitment(selected.partition[4]),
      },
    }
    await durableWriteJson(preparedPath, prepared)
    if (state.schemaVersion === 3
      && retentionMode === 'stateless_request'
      && state.legacyEvidenceReconciled !== true
      && await retainedAcceptedPageWasProven(acceptedPath, delivery, canonicalAtoms.length)) {
      await durableWriteJson(statePath, finalizedLegacyEvidenceState(selected.nextState))
      await fs.unlink(preparedPath).catch(() => undefined)
      return this.prepareProviderViewV2Core(sessionId, fabric, profile, input)
    }
    this.pendingDeliveries.set(deliveryTokenKey(delivery), delivery)
    return {
      block: selected.block,
      delivery,
      available: true,
      firstDelivery: contextProgressSeq(state) === 0,
      hasMore: selected.nextDebtCount > 0,
    }
  }

  async prepareProviderView(
    sessionId: string,
    profile: ContextFabricProviderProfile,
    input: {
      requestId: string; query?: string; recentDialogue?: readonly RecentDialogueItem[]; forceReplay?: boolean;
      consumer?: ContextConsumerIdentity; mode?: 'fresh' | 'resumed' | 'compaction'; compactionEpoch?: number;
      requestedTarget?: ContextModelTarget; fallbackLineage?: ContextFallbackTarget[];
    },
  ): Promise<PreparedContextFabricView> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) return { block: '', available: false, firstDelivery: false, hasMore: false }
    try {
      const consumer = input.consumer ?? profile.consumer ?? legacyConsumer(sessionId, profile, input.requestId)
      if (this.protocolVersion === CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION) {
        const prepared = await this.prepareProviderViewV2(sessionId, fabric, profile, { ...input, consumer })
        if (!prepared.delivery?.deliveryId || !this.acceptedDeliveryGate.isQuarantined(prepared.delivery.deliveryId)) return prepared
        const reconciled = await this.reconcileProviderViewReceipt(prepared.delivery)
        if (reconciled.status !== 'acked') {
          return { block: '', available: false, firstDelivery: prepared.firstDelivery, hasMore: prepared.hasMore, settlement: reconciled }
        }
        return this.prepareProviderViewV2(sessionId, fabric, profile, { ...input, consumer })
      }
      let deliveredCursor = 0
      try {
        const state = JSON.parse(await fs.readFile(consumerStatePath(fabric, consumer), 'utf8')) as { throughInclusive?: unknown }
        deliveredCursor = Math.max(0, Math.floor(Number(state.throughInclusive) || 0))
      } catch {}
      const fullReplay = profile.provider !== 'openai' || deliveredCursor === 0 || input.forceReplay === true
      let view: ProviderView | undefined
      let block = ''
      let throughInclusive = deliveredCursor
      let hasMore = false

      if (fullReplay) {
        let budget = Math.max(512, Math.floor((this.maxProviderViewChars - 64) / 2))
        for (let pass = 0; pass < 6; pass += 1) {
          view = fabric.compileProviderView({
            profile: profile.provider,
            budget,
            query: boundedText(input.query ?? '', 4_096),
            cursor: deliveredCursor,
            recentDialogue: input.recentDialogue ?? [],
            consumer,
            compactionEpoch: input.compactionEpoch,
          })
          const body = stableStringify(compactProviderView(
            view,
            profile.provider === 'openai' ? input.requestId : undefined,
          ))
          block = `<context_fabric>\n${body}\n</context_fabric>`
          if (block.length <= this.maxProviderViewChars) break
          budget = Math.max(256, Math.floor(budget * 0.72))
        }
        if (!view || block.length > this.maxProviderViewChars) {
          throw new Error('Context Fabric provider view exceeded its hard character bound')
        }
        throughInclusive = view.deltaCursor.throughInclusive
        hasMore = view.deltaCursor.hasMore
      } else {
        view = fabric.compileProviderView({
          profile: profile.provider,
          budget: 1_000_000,
          query: boundedText(input.query ?? '', 4_096),
          cursor: deliveredCursor,
          recentDialogue: [],
          consumer,
          compactionEpoch: input.compactionEpoch,
        })
        const page = compactOpenAiDeltaPage(view, input.requestId, this.maxProviderViewChars)
        block = page.block
        throughInclusive = page.throughInclusive
        hasMore = page.hasMore
      }

      let delivery: ContextFabricDelivery | undefined
      if (throughInclusive > deliveredCursor) {
        delivery = {
          sessionId,
          provider: profile.provider,
          requestId: input.requestId,
          consumer,
          ...(input.requestedTarget ? { requestedTarget: input.requestedTarget } : {}),
          ...(input.fallbackLineage ? { fallbackLineage: input.fallbackLineage.map((item) => ({ ...item })) } : {}),
          fromExclusive: deliveredCursor,
          throughInclusive,
          viewHash: sha256(block),
        }
        delivery.deliveryId = sha256(stableStringify(delivery))
        const tokenKey = deliveryTokenKey(delivery)
        await durableWriteJson(preparedDeliveryPath(fabric, delivery), delivery)
        this.pendingDeliveries.set(tokenKey, delivery)
      }
      const prepared: PreparedContextFabricView = {
        block,
        delivery,
        available: true,
        firstDelivery: deliveredCursor === 0,
        hasMore,
      }
      if (!delivery?.deliveryId || !this.acceptedDeliveryGate.isQuarantined(delivery.deliveryId)) return prepared
      const reconciled = await this.reconcileProviderViewReceipt(delivery)
      if (reconciled.status !== 'acked') {
        return { block: '', available: false, firstDelivery: prepared.firstDelivery, hasMore: prepared.hasMore, settlement: reconciled }
      }
      return this.prepareProviderView(sessionId, profile, input)
    } catch (error) {
      this.reportOnce(error, 'compile-provider-view', sessionId)
      return { block: '', available: false, firstDelivery: false, hasMore: false }
    }
  }

  async retargetPreparedDelivery(
    delivery: ContextFabricDelivery,
    input: { consumer: ContextConsumerIdentity; fallback: ContextFallbackTarget },
  ): Promise<ContextFabricDelivery> {
    if (!delivery.deliveryId) throw new Error('Context Fabric legacy delivery token cannot be retargeted safely')
    if (input.consumer.provider !== input.fallback.provider || input.consumer.model !== input.fallback.model) {
      throw new Error('Context Fabric fallback consumer does not match the actual fallback target')
    }
    const key = deliveryTokenKey(delivery)
    const fabric = await this.fabric(delivery.sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for delivery retarget')
    if (delivery.protocolVersion === 2) {
      const targetRetentionMode = retentionModeFor(input.consumer.provider)
      if (targetRetentionMode !== delivery.retentionMode) {
        throw new Error('Context Fabric fallback retention mode differs; provider view must be recompiled')
      }
      const generationHash = contextGenerationHash(
        input.consumer,
        targetRetentionMode,
        Math.max(0, Math.floor(input.consumer.projectionEpoch ?? 0)),
      )
      const sameConsumerLineage = stableStringify(delivery.consumer) === stableStringify(input.consumer)
        && delivery.generationHash === generationHash
      if (!sameConsumerLineage) {
        throw new Error('Context Fabric fallback consumer lineage frontier differs; provider view must be recompiled')
      }
      const sourcePreparedPath = contextV2PreparedPath(fabric, delivery.consumer)
      const sourceStatePath = contextV2StatePath(fabric, delivery.consumer)
      const targetPreparedPath = contextV2PreparedPath(fabric, input.consumer)
      const targetStatePath = contextV2StatePath(fabric, input.consumer)
      const prepared = JSON.parse(await fs.readFile(sourcePreparedPath, 'utf8')) as ContextPreparedPageV2
      const state = JSON.parse(await fs.readFile(sourceStatePath, 'utf8')) as ContextDebtStateV2
      if (stableStringify(prepared.delivery) !== stableStringify(delivery)
        || state.generationHash !== delivery.generationHash
        || state.debtRoot !== delivery.baseDebtRoot) {
        throw new Error('Context Fabric delivery token is unknown, stale, or already settled')
      }
      const { deliveryId: _priorDeliveryId, ...deliveryBody } = delivery
      const retargetedBody: Omit<ContextFabricDelivery, 'deliveryId'> = {
        ...deliveryBody,
        provider: input.consumer.provider,
        consumer: input.consumer,
        generationHash,
        fallbackLineage: [...(delivery.fallbackLineage ?? []), { ...input.fallback }],
      }
      const retargeted: ContextFabricDelivery = {
        ...retargetedBody,
        deliveryId: sha256(stableStringify(retargetedBody)),
      }
      const retargetedPrepared: ContextPreparedPageV2 = {
        ...prepared,
        delivery: retargeted,
        nextState: { ...prepared.nextState, generationHash },
      }
      await durableWriteJson(targetStatePath, { ...state, generationHash })
      await durableWriteJson(targetPreparedPath, retargetedPrepared)
      if (sourcePreparedPath !== targetPreparedPath) await fs.unlink(sourcePreparedPath).catch(() => undefined)
      if (sourceStatePath !== targetStatePath) await fs.unlink(sourceStatePath).catch(() => undefined)
      this.pendingDeliveries.delete(key)
      this.pendingDeliveries.set(deliveryTokenKey(retargeted), retargeted)
      return retargeted
    }
    let prepared = this.pendingDeliveries.get(key)
    if (prepared && stableStringify(prepared) !== stableStringify(delivery)) {
      throw new Error('Context Fabric delivery token was already retargeted or replaced')
    }
    if (!prepared) {
      try {
        const durable = JSON.parse(await fs.readFile(preparedDeliveryPath(fabric, delivery), 'utf8')) as ContextFabricDelivery
        if (stableStringify(durable) === stableStringify(delivery)) prepared = durable
      } catch {}
    }
    if (!prepared) throw new Error('Context Fabric delivery token is unknown, stale, or already settled')

    let targetCursor = 0
    try {
      const state = JSON.parse(await fs.readFile(consumerStatePath(fabric, input.consumer), 'utf8')) as { throughInclusive?: unknown }
      targetCursor = Math.max(0, Math.floor(Number(state.throughInclusive) || 0))
    } catch {}
    if (targetCursor !== delivery.fromExclusive) {
      throw new Error('Context Fabric fallback consumer frontier differs; provider view must be recompiled')
    }
    const retargeted: ContextFabricDelivery = {
      ...delivery,
      provider: input.consumer.provider,
      consumer: input.consumer,
      fallbackLineage: [...(delivery.fallbackLineage ?? []), { ...input.fallback }],
    }
    await durableWriteJson(preparedDeliveryPath(fabric, retargeted), retargeted)
    this.pendingDeliveries.set(key, retargeted)
    return retargeted
  }

  async abandonProviderView(delivery: ContextFabricDelivery | undefined): Promise<boolean> {
    if (!delivery) return false
    if (delivery.protocolVersion === 2) {
      const fabric = await this.fabric(delivery.sessionId)
      if (!fabric) return false
      const preparedPath = contextV2PreparedPath(fabric, delivery.consumer)
      try {
        const prepared = JSON.parse(await fs.readFile(preparedPath, 'utf8')) as ContextPreparedPageV2
        if (stableStringify(prepared.delivery) !== stableStringify(delivery)) return false
        await fs.unlink(preparedPath)
        this.pendingDeliveries.delete(deliveryTokenKey(delivery))
        return true
      } catch {
        return false
      }
    }
    const key = deliveryTokenKey(delivery)
    const fabric = await this.fabric(delivery.sessionId)
    if (!fabric) return false
    let prepared = this.pendingDeliveries.get(key)
    if (prepared && stableStringify(prepared) !== stableStringify(delivery)) return false
    if (!prepared) {
      try {
        const durable = JSON.parse(await fs.readFile(preparedDeliveryPath(fabric, delivery), 'utf8')) as ContextFabricDelivery
        if (stableStringify(durable) === stableStringify(delivery)) prepared = durable
      } catch {}
    }
    if (!prepared) return false
    await fs.unlink(preparedDeliveryPath(fabric, delivery)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    this.pendingDeliveries.delete(key)
    return true
  }

  private async acknowledgeProviderViewBoolean(delivery: ContextFabricDelivery | undefined): Promise<boolean> {
    if (!delivery) return false
    if (delivery.protocolVersion === 2) {
      const fabric = await this.fabric(delivery.sessionId)
      if (!fabric) return false
      const preparedPath = contextV2PreparedPath(fabric, delivery.consumer)
      const statePath = contextV2StatePath(fabric, delivery.consumer)
      const acceptedPath = acceptedPathForDelivery(fabric, delivery)
      try {
        if (await deliveryWasAccepted(acceptedPath, delivery)) return true
        const prepared = JSON.parse(await fs.readFile(preparedPath, 'utf8')) as ContextPreparedPageV2
        const parsed = JSON.parse(prepared.block.slice('<context_fabric>\n'.length, -'\n</context_fabric>'.length)) as {
          v?: unknown; r?: unknown; q?: unknown[]; m?: unknown[]; d?: unknown[]; p?: unknown[];
        }
        const tuple = Array.isArray(parsed.p) && parsed.p.length === 1 && Array.isArray(parsed.p[0]) ? parsed.p[0] : undefined
        if (!tuple || tuple.length < 6) return false
        const atomIdHash = decodeWireRoot(tuple[0])
        const contentHash = decodeWireRoot(tuple[3])
        const fragmentHash = decodeWireRoot(tuple[4])
        const offset = Number(tuple[1])
        const total = Number(tuple[2])
        const fragment = typeof tuple[5] === 'string' ? Buffer.from(tuple[5], 'base64') : undefined
        if (!atomIdHash || !contentHash || !fragmentHash || !fragment
          || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(total) || total < 0
          || offset + fragment.length > total
          || createHash('sha256').update(fragment).digest('hex') !== fragmentHash) return false
        const canonical = fabric.listDeliveryAtoms().filter((atom) => atom.seq <= prepared.nextState.scanSeq)
        const wireAtom = canonical.find((atom) => atom.atomIdHash === atomIdHash)
        if (!wireAtom || wireAtom.contentHash !== contentHash) return false
        const active = canonical.filter((atom) => atom.state === 'active')
        const inactive = canonical.filter((atom) => atom.state === 'inactive')
        const fullyInline = offset === 0 && fragment.length === total
        const exactPartition: [string[], string[], string[], string[], string[]] = [
          fullyInline ? [atomIdHash] : [],
          fullyInline ? [] : [atomIdHash],
          active.filter((atom) => atom.atomIdHash !== atomIdHash).map((atom) => atom.atomIdHash),
          inactive.map((atom) => atom.atomIdHash),
          [],
        ]
        const preparedPartitionMatches = sameCommitment(prepared.partition.included, exactPartition[0])
          && sameCommitment(prepared.partition.referenced, exactPartition[1])
          && sameCommitment(prepared.partition.debt, exactPartition[2])
          && sameCommitment(prepared.partition.inactive, exactPartition[3])
          && sameCommitment(prepared.partition.erased, exactPartition[4])
        const wirePartitionMatches = Array.isArray(parsed.m)
          && decodeWireRoot(parsed.m[0]) === partitionRoot(exactPartition)
          && parsed.m[1] === delivery.canonicalAtomCount
          && decodeWireRoot(parsed.m[2]) === delivery.canonicalAtomRoot
          && Array.isArray(parsed.m[3])
          && exactPartition.every((ids, index) => {
            const wire = (parsed.m![3] as unknown[])[index]
            const expected = partitionCommitment(ids)
            return Array.isArray(wire) && wire[0] === expected.count && decodeWireRoot(wire[1]) === expected.root
          })
        const wireDebtMatches = Array.isArray(parsed.d)
          && decodeWireRoot(parsed.d[0]) === delivery.baseDebtRoot
          && decodeWireRoot(parsed.d[1]) === delivery.nextDebtRoot
          && parsed.d[2] === delivery.nextDebtCount
        const wireFrontierMatches = Array.isArray(parsed.q)
          && parsed.q[0] === prepared.nextState.scanSeq
          && parsed.q[1] === prepared.nextState.semanticSettledSeq
          && parsed.q[2] === ((delivery.nextDebtCount ?? 0) > 0)
        const preparedPartitionRoot = partitionRoot(exactPartition)
        if (prepared.schemaVersion !== 2
          || prepared.kind !== 'context-fabric-prepared-page'
          || stableStringify(prepared.delivery) !== stableStringify(delivery)
          || delivery.viewHash !== sha256(prepared.block)
          || delivery.byteLength !== Buffer.byteLength(prepared.block, 'utf8')
          || delivery.pageAtomRoot !== sha256(stableStringify(tuple))
          || !preparedPartitionMatches
          || !wirePartitionMatches
          || !wireDebtMatches
          || !wireFrontierMatches
          || delivery.partitionRoot !== preparedPartitionRoot) return false
        const current = JSON.parse(await fs.readFile(statePath, 'utf8')) as ContextDebtStateV2
                                                                                  
                                                                                
                                                  
        const canonicalAtCurrent = fabric.listDeliveryAtoms()
          .filter((atom) => atom.seq <= current.scanSeq)
        const activeCanonicalAtCurrent = fabric.listDeliveryAtoms()
          .filter((atom) => atom.state === 'active' && atom.seq <= current.scanSeq)
        const currentFrontier = contextProgressSeq(current)
        const currentCredits = current.schemaVersion === 3 && delivery.retentionMode === 'stateless_request'
          ? statelessCreditsForState(current, canonicalAtCurrent)
          : current.atoms
        const currentComputedRoot = contextDebtRoot(current.rebuildAll
          ? unresolvedRebuildDebt(activeCanonicalAtCurrent.filter((atom) => atom.seq > currentFrontier), currentCredits ?? [])
          : current.atoms)
        const currentSchemaValid = current.schemaVersion === 2
          || (STATELESS_LOCAL_DELIVERY_COVERAGE && delivery.retentionMode === 'stateless_request' && current.schemaVersion === 3)
        const currentRootValid = current.schemaVersion === 3 && delivery.retentionMode === 'stateless_request'
          ? currentCredits !== undefined
            && current.localDebtRoot === currentComputedRoot
            && current.debtRoot === statelessProviderDebtRoot(activeCanonicalAtCurrent)
            && current.semanticSettledSeq === 0
          : current.debtRoot === currentComputedRoot
        if (!currentSchemaValid
          || current.generationHash !== delivery.generationHash
          || current.retentionMode !== delivery.retentionMode
          || !currentRootValid) return false
        const applied = contextLocalDebtRoot(current) === contextLocalDebtRoot(prepared.nextState)
          && current.pageSequence === prepared.nextState.pageSequence
        if (applied) {
          await recordAcceptedPage(acceptedPath, prepared)
          await fs.unlink(preparedPath).catch(() => undefined)
          this.pendingDeliveries.delete(deliveryTokenKey(delivery))
          return true
        }
        if (contextLocalDebtRoot(current) !== (delivery.baseLocalDebtRoot ?? delivery.baseDebtRoot)
          || current.pageSequence + 1 !== prepared.nextState.pageSequence) return false
        if (delivery.retentionMode === 'persistent_thread') {
          const activeCanonicalAtNext = fabric.listDeliveryAtoms()
            .filter((atom) => atom.state === 'active' && atom.seq <= prepared.nextState.scanSeq)
          const nextComputedRoot = contextDebtRoot(prepared.nextState.rebuildAll
            ? unresolvedRebuildDebt(activeCanonicalAtNext.filter((atom) => atom.seq > prepared.nextState.semanticSettledSeq), prepared.nextState.atoms)
            : prepared.nextState.atoms)
          if (prepared.nextState.generationHash !== current.generationHash
            || prepared.nextState.debtRoot !== nextComputedRoot
            || prepared.nextState.debtRoot !== delivery.nextDebtRoot) return false
          await durableWriteJson(statePath, prepared.nextState)
        } else if (current.schemaVersion === 3 && delivery.retentionMode === 'stateless_request') {
          const canonicalAtNext = fabric.listDeliveryAtoms()
            .filter((atom) => atom.seq <= prepared.nextState.scanSeq)
          const activeCanonicalAtNext = canonicalAtNext.filter((atom) => atom.state === 'active')
          const nextFrontier = contextProgressSeq(prepared.nextState)
          const nextCredits = statelessCreditsForState(prepared.nextState, canonicalAtNext)
          const nextComputedLocalRoot = contextDebtRoot(prepared.nextState.rebuildAll
            ? unresolvedRebuildDebt(activeCanonicalAtNext.filter((atom) => atom.seq > nextFrontier), nextCredits ?? [])
            : prepared.nextState.atoms)
          if (prepared.nextState.schemaVersion !== 3
            || prepared.nextState.generationHash !== current.generationHash
            || nextCredits === undefined
            || prepared.nextState.semanticSettledSeq !== 0
            || (prepared.nextState.localDeliveredSeq ?? 0) < (current.localDeliveredSeq ?? 0)
            || prepared.nextState.localDebtRoot !== nextComputedLocalRoot
            || prepared.nextState.localDebtRoot !== delivery.nextLocalDebtRoot
            || current.localDebtRoot !== delivery.baseLocalDebtRoot
            || prepared.nextState.debtRoot !== statelessProviderDebtRoot(activeCanonicalAtNext)
            || prepared.nextState.debtRoot !== current.debtRoot
            || delivery.nextDebtRoot !== current.debtRoot) return false
          await durableWriteJson(statePath, prepared.nextState)
        } else {
          if (prepared.nextState.debtRoot !== current.debtRoot || delivery.nextDebtRoot !== current.debtRoot) return false
          await durableWriteJson(statePath, prepared.nextState)
        }
        await recordAcceptedPage(acceptedPath, prepared)
        await fs.unlink(preparedPath).catch(() => undefined)
        this.pendingDeliveries.delete(deliveryTokenKey(delivery))
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
        this.reportOnce(error, 'ack-provider-view-v2', delivery.sessionId)
        return false
      }
    }
    const key = deliveryTokenKey(delivery)
    const fabric = await this.fabric(delivery.sessionId)
    if (!fabric) return false
    let pending = this.pendingDeliveries.get(key)
    if (pending && stableStringify(pending) !== stableStringify(delivery)) {
      throw new Error('Context Fabric delivery token was retargeted; the old consumer cannot acknowledge it')
    }
    if (!pending) {
      try {
        const durable = JSON.parse(await fs.readFile(preparedDeliveryPath(fabric, delivery), 'utf8')) as ContextFabricDelivery
        if (stableStringify(durable) === stableStringify(delivery)) pending = durable
      } catch {}
    }
    if (!pending) throw new Error('Context Fabric delivery token is unknown, stale, or already acknowledged for another consumer')
    if (delivery.throughInclusive <= delivery.fromExclusive) {
      await fs.unlink(preparedDeliveryPath(fabric, delivery)).catch(() => undefined)
      this.pendingDeliveries.delete(key)
      return true
    }
    let current = 0
    try {
      const state = JSON.parse(await fs.readFile(consumerStatePath(fabric, delivery.consumer), 'utf8')) as { throughInclusive?: unknown }
      current = Math.max(0, Math.floor(Number(state.throughInclusive) || 0))
    } catch {}
    if (current > delivery.fromExclusive) {
      if (current >= delivery.throughInclusive) {
        await fs.unlink(preparedDeliveryPath(fabric, delivery)).catch(() => undefined)
        this.pendingDeliveries.delete(key)
        return true
      }
      throw new Error('Context Fabric provider cursor advanced out of order')
    }
    try {
      await fabric.append({
        kind: 'provider_cursor',
        requestId: `delivery:${delivery.viewHash.slice(0, 24)}`,
        provenance: {
          actor: 'system',
          source: 'provider-accepted',
          provider: delivery.provider,
          sourceEventId: sourceEventId('provider-delivery', [consumerDeliveryKey(delivery.consumer), delivery.throughInclusive, delivery.viewHash]),
        },
        data: {
          provider: delivery.provider,
          seq: delivery.throughInclusive,
          opaqueCursorHash: delivery.viewHash,
        },
      })
      await durableWriteJson(consumerStatePath(fabric, delivery.consumer), {
        consumer: delivery.consumer, throughInclusive: delivery.throughInclusive, viewHash: delivery.viewHash,
        requestIdHash: sha256(delivery.requestId), acceptedAt: new Date().toISOString(),
      })
      await fs.unlink(preparedDeliveryPath(fabric, delivery)).catch(() => undefined)
      this.pendingDeliveries.delete(key)
      return true
    } catch (error) {
                                                                              
      this.reportOnce(error, 'ack-provider-view', delivery.sessionId)
      return false
    }
  }

  async acknowledgeProviderViewReceipt(delivery: ContextFabricDelivery | undefined): Promise<ContextFabricAckReceipt> {
    const deliveryId = String(delivery?.deliveryId || '')
    const settle = async (): Promise<ContextFabricAckReceipt> => {
      try {
        const acknowledged = await this.acknowledgeProviderViewBoolean(delivery)
        return acknowledged
          ? { status: 'acked', retrySafe: false, deliveryId }
          : { status: 'accepted_unsettled', retrySafe: false, deliveryId, cause: 'Context Fabric settlement returned false', expected: 'acked', actual: 'unsettled' }
      } catch (error) {
        return { status: 'accepted_unsettled', retrySafe: false, deliveryId, cause: boundedText(error instanceof Error ? error.message : String(error), 600), expected: 'acked', actual: 'exception' }
      }
    }
    return deliveryId ? this.acceptedDeliveryGate.settleAccepted(delivery ?? {}, settle) : settle()
  }

                                                                              
                                                             
  async reconcileProviderViewReceipt(delivery: ContextFabricDelivery | undefined): Promise<ContextFabricAckReceipt> {
    const deliveryId = String(delivery?.deliveryId || '')
    const settle = async (): Promise<ContextFabricAckReceipt> => {
      try {
        const acknowledged = await this.acknowledgeProviderViewBoolean(delivery)
        return acknowledged
          ? { status: 'acked', retrySafe: false, deliveryId }
          : { status: 'accepted_unsettled', retrySafe: false, deliveryId, cause: 'Context Fabric reconciliation returned false', expected: 'acked', actual: 'unsettled' }
      } catch (error) {
        return { status: 'accepted_unsettled', retrySafe: false, deliveryId, cause: boundedText(error instanceof Error ? error.message : String(error), 600), expected: 'acked', actual: 'exception' }
      }
    }
    return deliveryId ? this.acceptedDeliveryGate.reconcile(delivery ?? {}, settle) : settle()
  }

                                                                              
                                                                           
  async acknowledgeProviderView(
    delivery: ContextFabricDelivery | undefined,
    options?: { providerAccepted?: boolean },
  ): Promise<boolean> {
    if (options?.providerAccepted) return (await this.acknowledgeProviderViewReceipt(delivery)).status === 'acked'
    return this.acknowledgeProviderViewBoolean(delivery)
  }

  private async readReceipt(
    fabric: ContextFabric,
    terminalPack: ContextTerminalReceiptPack,
    identity: ContextFabricToolIdentity,
    expectedIdentityHash: string,
  ): Promise<ReceiptEnvelope | undefined> {
    const receipt = fabric.lookupCompletedToolReceipt(identity.requestId, identity.toolCallId, expectedIdentityHash)
    const key = receiptFileName(identity)
    const receiptPath = path.join(fabric.sessionDirectory, 'receipts', key)
    let envelope: ReceiptEnvelope | undefined
    try {
      envelope = JSON.parse(await fs.readFile(receiptPath, 'utf8')) as ReceiptEnvelope
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      envelope = await terminalPack.lookup(key, expectedIdentityHash)
      if (!envelope) {
        if (receipt) throw new Error('Context Fabric canonical receipt result is missing from loose and packed storage')
        return undefined
      }
    }
    envelope = verifiedReceiptEnvelope(envelope, expectedIdentityHash)
    if (receipt) {
      if (receipt.data.toolName !== identity.toolName || receipt.data.toolIdentityHash !== expectedIdentityHash) {
        throw receiptMismatch()
      }
      if (receipt.data.resultHash !== envelope.resultHash) throw receiptMismatch()
      if (receipt.data.status !== (envelope.status ?? 'completed')) throw receiptMismatch()
      if (stableStringify(receipt.data.verifier ?? null) !== stableStringify(envelope.verifier ?? null)) throw receiptMismatch()
      return envelope
    }
    await fabric.append({
      kind: 'completed_tool_receipt',
      requestId: identity.requestId,
      toolCallId: identity.toolCallId,
      ...(envelope.verifier ? {
        identity: identityForBoundary(identity.atomIdentity, identity.requestId, identity.toolCallId),
        trust: 'trusted' as const,
      } : {}),
      provenance: {
        actor: 'tool',
        source: 'receipt-sidecar-recovery',
        sourceEventId: sourceEventId('tool-receipt', [identity.requestId, identity.toolCallId, expectedIdentityHash]),
      },
      data: {
        toolName: identity.toolName,
        status: envelope.status ?? 'completed',
        summary: boundedText(envelope.result, 1_024),
        resultHash: envelope.resultHash,
        toolIdentityHash: expectedIdentityHash,
        spillRef: terminalReceiptReference(expectedIdentityHash, key),
        verifier: envelope.verifier,
      },
    })
    return envelope
  }

  async compactTerminalSidecars(
    sessionId: string,
    force = false,
  ): Promise<{ terminalLoose: number; unresolved: number }> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for terminal sidecar compaction')
    return (await this.terminalPack(fabric)).compactLoose(force)
  }

                                                                              
                                                                               
                                                                                
  async resolveTerminalReceipt(sessionId: string, spillRef: string): Promise<unknown> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable for terminal receipt resolution')
    const terminalPack = await this.terminalPack(fabric)
    const logical = /^context-receipt:\/\/sha256\/([a-f0-9]{64})\/([a-f0-9]{64})$/.exec(spillRef)
    const legacyLoose = /^receipts\/([a-f0-9]{64}\.json)$/.exec(spillRef)
    const legacyPacked = /^receipts\/terminal-v1\.pack#([a-f0-9]{64}\.json)$/.exec(spillRef)
    if (!logical && !legacyLoose && !legacyPacked) throw receiptMismatch()

    let resolved: ReceiptEnvelope | undefined
    const merge = (candidate: ReceiptEnvelope | undefined): void => {
      if (!candidate) return
      if (resolved && stableStringify(resolved) !== stableStringify(candidate)) throw receiptMismatch()
      resolved = candidate
    }
    if (logical) {
      const expectedIdentityHash = logical[1]
      const key = `${logical[2]}.json`
      try {
        merge(verifiedReceiptEnvelope(JSON.parse(await fs.readFile(
          path.join(terminalPack.receiptDirectory, key), 'utf8',
        )), expectedIdentityHash))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      merge(await terminalPack.lookup(key, expectedIdentityHash))
    } else {
      const key = (legacyLoose ?? legacyPacked)![1]
      try {
        merge(verifiedReceiptEnvelope(JSON.parse(await fs.readFile(
          path.join(terminalPack.receiptDirectory, key), 'utf8',
        ))))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      merge(await terminalPack.lookupKey(key))
    }
    if (!resolved) throw new Error('Context Fabric terminal receipt reference is missing from loose and packed storage')
    const canonical = fabric.project().executedReceipts.find((receipt) => (
      receipt.toolIdentityHash === resolved!.identityHash
      && receipt.resultHash === resolved!.resultHash
      && (!logical || receipt.spillRef === spillRef)
    ))
    if (!canonical) throw new Error('Context Fabric terminal receipt reference is not advertised by this session')
    return resolved.result
  }

  async executeToolExactlyOnce<T>(
    sessionId: string,
    identity: ContextFabricToolIdentity,
    execute: () => Promise<T>,
  ): Promise<T> {
    const fabric = await this.fabric(sessionId)
    if (!fabric) {
      if (identity.effectClass === 'read_only') return execute()
      throw new Error('Context Fabric canonical ledger unavailable; mutator failed closed before dispatch')
    }
    const terminalPack = await this.terminalPack(fabric)
    const digest = identityHash(identity)
    const sidecarKey = receiptFileName(identity)
    const key = `${sessionId}:${sidecarKey}`
    const previous = this.toolTails.get(key) ?? Promise.resolve()
    const run = previous.then(async () => {
      const existing = await this.readReceipt(fabric, terminalPack, identity, digest)
      if (existing) return existing.result as T
      const effectPath = path.join(fabric.sessionDirectory, 'effects', receiptFileName(identity))
      let effect: EffectEnvelope | undefined
      try { effect = JSON.parse(await fs.readFile(effectPath, 'utf8')) as EffectEnvelope } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      if (effect && effect.identityHash !== digest) throw receiptMismatch()
      if (effect?.state === 'success' || effect?.state === 'failed') {
        if (!effect.resultHash || sha256(stableStringify(effect.result)) !== effect.resultHash) throw receiptMismatch()
        const status = effect.state === 'success' ? 'completed' : 'failed'
        const envelope: ReceiptEnvelope = {
          schemaVersion: 1, identityHash: digest, resultHash: effect.resultHash, status, result: effect.result,
          ...(effect.verifier ? { verifier: effect.verifier } : {}),
        }
        const receiptPath = path.join(fabric.sessionDirectory, 'receipts', receiptFileName(identity))
        await durableWriteJson(receiptPath, envelope)
        await terminalPack.noteTerminal(1, false)
        await fabric.append({
          kind: 'completed_tool_receipt', requestId: identity.requestId, toolCallId: identity.toolCallId,
          ...(effect.verifier ? {
            identity: identityForBoundary(identity.atomIdentity, identity.requestId, identity.toolCallId),
            trust: 'trusted' as const,
          } : {}),
          provenance: {
            actor: 'tool', source: 'effect-terminal-recovery',
            sourceEventId: sourceEventId('tool-receipt', [identity.requestId, identity.toolCallId, digest]),
          },
          data: {
            toolName: identity.toolName, status, summary: boundedText(effect.result, 1_024),
            resultHash: effect.resultHash, toolIdentityHash: digest,
            spillRef: terminalReceiptReference(digest, receiptFileName(identity)),
            verifier: effect.verifier,
          },
        })
        return effect.result as T
      }
      if (effect?.state === 'dispatched' || effect?.state === 'unknown') {
        const unknown: EffectEnvelope = {
          schemaVersion: 2, identityHash: digest, state: 'unknown', updatedAt: new Date().toISOString(),
          ...(effect.verifier ? { verifier: effect.verifier } : {}),
        }
        await durableWriteJson(effectPath, unknown)
        throw new Error('Context Fabric effect is unknown after dispatch; blind replay blocked pending reconciliation')
      }
      if (!effect) {
        if (identity.dependencyEventIds?.length) {
          fabric.assertDependenciesReady({ dependentEventIds: identity.dependencyEventIds, scope: identity.dependencyScope })
        }
        let verifier: VerifierReceiptBinding | undefined
        if (identity.verifier) {
          if (!identity.atomIdentity) throw new Error('Context Fabric verifier execution requires explicit atom identity')
          verifier = { ...fabric.createProofBinding(identity.verifier.obligationId, identity.verifier.scope), verifierId: identity.verifier.verifierId }
        }
        effect = {
          schemaVersion: 2, identityHash: digest, state: 'intent', updatedAt: new Date().toISOString(),
          ...(verifier ? { verifier } : {}),
        }
        await terminalPack.reserveUnresolved()
        try {
          await durableWriteJson(effectPath, effect)
        } catch (error) {
          terminalPack.releaseUnresolvedReservation()
          throw error
        }
      }
                                                                                          
      const invokeExternal = execute
      execute = (async () => {
        await durableWriteJson(effectPath, {
          schemaVersion: 2, identityHash: digest, state: 'dispatched', updatedAt: new Date().toISOString(),
          ...(effect?.verifier ? { verifier: effect.verifier } : {}),
        } satisfies EffectEnvelope)
                                                                               
                                                                                
                                                       
        this.dispatchedTailEffects.set(key, {
          sessionId, effectPath, digest, ...(effect?.verifier ? { verifier: effect.verifier } : {}),
        })
        return invokeExternal()
      }) as () => Promise<T>
      const result = await execute()
                                                                                 
                                                                                
                                                                              
      const status = this.isSuccessfulToolResult(result) ? 'completed' : 'failed'
      const sanitized = this.sanitizeToolResult(result)
      const resultHash = sha256(stableStringify(sanitized))
      const envelope: ReceiptEnvelope = {
        schemaVersion: 1, identityHash: digest, resultHash, status, result: sanitized,
        ...(effect.verifier ? { verifier: effect.verifier } : {}),
      }
      await durableWriteJson(effectPath, {
        schemaVersion: 2, identityHash: digest, state: status === 'completed' ? 'success' : 'failed',
        resultHash, result: sanitized, updatedAt: new Date().toISOString(),
        ...(effect.verifier ? { verifier: effect.verifier } : {}),
      } satisfies EffectEnvelope)
      const receiptPath = path.join(fabric.sessionDirectory, 'receipts', receiptFileName(identity))
      await durableWriteJson(receiptPath, envelope)
      await terminalPack.noteTerminal(2, true)
      await fabric.append({
        kind: 'completed_tool_receipt',
        requestId: identity.requestId,
        toolCallId: identity.toolCallId,
        ...(effect.verifier ? {
          identity: identityForBoundary(identity.atomIdentity, identity.requestId, identity.toolCallId),
          trust: 'trusted' as const,
        } : {}),
        provenance: {
          actor: 'tool',
          source: 'tool-completed',
          sourceEventId: sourceEventId('tool-receipt', [identity.requestId, identity.toolCallId, digest]),
        },
        data: {
          toolName: identity.toolName,
          status,
          summary: boundedText(sanitized, 1_024),
          resultHash,
          toolIdentityHash: digest,
          spillRef: terminalReceiptReference(digest, receiptFileName(identity)),
          verifier: effect.verifier,
        },
      })
      return sanitized as T
    })
    this.toolTails.set(key, run)
    try {
      return await run
    } finally {
      if (this.toolTails.get(key) === run) {
        this.toolTails.delete(key)
        this.dispatchedTailEffects.delete(key)
      }
    }
  }

     
                                                   
    
                                                                               
                                                                                
                                                                             
                                                                                
                                                  
    
                                                                           
                                                                           
                                                                            
                                             
     
  private async joinActiveToolTails(timeoutMs = TOOL_TAIL_JOIN_BARRIER_MS): Promise<void> {
    const open = [...this.toolTails.entries()]
    if (!open.length) return
    let timer: ReturnType<typeof setTimeout> | undefined
                                                                                 
                                                                                
                                                                            
    const expired = new Promise<'expired'>((resolve) => {
      timer = setTimeout(() => resolve('expired'), Math.max(0, timeoutMs))
    })
    const settled = Promise.allSettled(open.map(([, tail]) => tail)).then(() => 'settled' as const)
    try {
      if (await Promise.race([settled, expired]) === 'settled') return
    } finally {
      if (timer) clearTimeout(timer)
    }
    for (const [key] of open) {
      const pending = this.dispatchedTailEffects.get(key)
                                                                           
      if (!pending || !this.toolTails.has(key)) continue
      try {
        await durableWriteJson(pending.effectPath, {
          schemaVersion: 2, identityHash: pending.digest, state: 'unknown', updatedAt: new Date().toISOString(),
          ...(pending.verifier ? { verifier: pending.verifier } : {}),
        } satisfies EffectEnvelope)
      } catch (error) {
        this.reportOnce(error, 'tool-tail-join-barrier', pending.sessionId)
      }
    }
  }

  async executeVerifierExactlyOnce<T>(
    sessionId: string,
    identity: ContextFabricToolIdentity & { verifier: NonNullable<ContextFabricToolIdentity['verifier']> },
    execute: () => Promise<T>,
  ): Promise<{ result: T; receiptEventId: string }> {
    const result = await this.executeToolExactlyOnce(sessionId, identity, execute)
    const fabric = await this.fabric(sessionId)
    if (!fabric) throw new Error('Context Fabric canonical ledger unavailable after verifier execution')
    const receipt = fabric.lookupCompletedToolReceipt(identity.requestId, identity.toolCallId, identityHash(identity))
    if (!receipt || !receipt.data.verifier) throw new Error('Context Fabric verifier receipt was not conserved')
    return { result, receiptEventId: receipt.id }
  }

  async noteContextUsage(sessionId: string, ratio: number): Promise<void> {
    if (!Number.isFinite(ratio) || ratio < this.snapshotContextUsageRatio) return
    const fabric = await this.fabric(sessionId)
    if (!fabric) return
    const lastSnapshotCount = this.snapshotEventCounts.get(sessionId) ?? -1
    if (lastSnapshotCount === fabric.eventCount) return
    this.snapshotEventCounts.set(sessionId, fabric.eventCount)
    const schedule = typeof setImmediate === 'function'
      ? (task: () => void) => setImmediate(task)
      : (task: () => void) => setTimeout(task, 0)
    schedule(() => {
      void fabric.writeSnapshot().catch((error) => this.reportOnce(error, 'warm-snapshot', sessionId))
    })
  }

  async flushAndCloseAll(): Promise<void> {
    if (this.closing) {
      await Promise.allSettled([...this.fabrics.values()])
      return
    }
    this.closing = true
                                                                               
                                                                      
    await this.joinActiveToolTails()
    await Promise.allSettled([...this.terminalPacks.values()].map(async (opening) => (await opening).close()))
    const entries = [...this.fabrics.entries()]
    await Promise.allSettled(entries.map(async ([sessionId, opening]) => {
      try {
        const fabric = await opening
        await fabric.writeSnapshot()
        await fabric.close()
      } catch (error) {
        this.reportOnce(error, 'flush-close', sessionId)
      }
    }))
    this.fabrics.clear()
    this.terminalPacks.clear()
    this.pendingDeliveries.clear()
  }
}
