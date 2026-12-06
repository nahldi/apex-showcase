                                                                                  
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const CONTEXT_FABRIC_SCHEMA_VERSION = 1;

export const CONTEXT_SUPPORT_LIMITS = Object.freeze({
  maxFanIn: 8,
  maxFanOut: 32,
  maxDepth: 12,
});

const DEFAULT_MAX_SEGMENT_BYTES = 1024 * 1024;
const MIN_SEGMENT_BYTES = 4096;
const MAX_EVENT_TEXT = 4096;
const MAX_DETAIL_TEXT = 1024;
const MAX_ID_TEXT = 512;
const MAX_EVENT_LIST = 64;
const MAX_EVENT_CLAIMS = 256;
                                                                                
                                                                                 
                                                                                  
                                                                             
const MAX_FLOOR_CONSTRAINTS = 16;
const MAX_FLOOR_OPEN_LOOPS = 16;
const MAX_FLOOR_RECEIPTS = 16;
const MAX_FLOOR_TERMINAL_ERRORS = 8;
const MAX_FLOOR_CONFLICTS = 16;
const MAX_FLOOR_PROOF_OBLIGATIONS = 16;
const MAX_FLOOR_COMPLETION_BLOCKERS = 16;
const GENESIS_HASH = '0'.repeat(64);
const SEGMENT_PATTERN = /^events-(\d{6})\.jsonl$/;
const SNAPSHOT_FILE = 'snapshot-v1.json';

export type ContextFabricEventKind =
  | 'user_intent'
  | 'assistant_checkpoint'
  | 'decision'
  | 'correction'
  | 'support_invalidation'
  | 'proof_obligation'
  | 'operator_approval_receipt'
  | 'todo'
  | 'worker_state'
  | 'file_touch'
  | 'completed_tool_receipt'
  | 'provider_cursor'
  | 'terminal_error';

export type ProviderProfile = 'openai' | 'anthropic' | 'xai' | 'moonshot';
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ContextAtomIdentity {
  workspaceId: string; sessionLineageId: string; branchId: string; turnId: string; attemptId: string;
  actorKind: string; actorId: string; workerId: string | null; workerAttemptId: string | null;
  provider: ProviderProfile; accountHash: string; threadHash: string; generation: number; model: string;
  requestId: string; toolCallId: string | null; schemaEpoch: number; policyEpoch: number;
}
export type ContextProducerTrust = 'trusted' | 'untrusted' | 'quarantined';
export interface ContextConsumerIdentity extends ContextAtomIdentity { consumerId: string; projectionEpoch: number; }

export type ContextSupportRelation = 'derived_from' | 'verified_by' | 'requires';
export interface ContextSupportEdge {
  parentEventId: string;
  relation: ContextSupportRelation;
  parentContentHash: string;
}

export interface EventProvenance {
  actor: 'user' | 'assistant' | 'tool' | 'worker' | 'system';
  source?: string;
  provider?: string;
  model?: string;
  sourceEventId?: string;
}

export interface ClaimInput {
  key: string;
  value: unknown;
  scope?: string;
  expiresAt?: string;
  confidence?: number;
}

export interface StoredClaim {
  key: string;
  value: JsonValue;
  scope?: string;
  expiresAt?: string;
  confidence: number;
}

export interface UserIntentData {
  goal: string;
  constraints: string[];
  claims: StoredClaim[];
}

export interface AssistantCheckpointData {
  summary: string;
  claims: StoredClaim[];
  openLoops: string[];
  resolvedLoops: string[];
  evidenceRefs: EvidenceReference[];
}

export interface EvidenceReference {
  eventId?: string;
  contentHash?: string;
  spillRef?: string;
  summary?: string;
}

export interface DecisionData {
  key: string;
  value: JsonValue;
  rationale?: string;
}

export interface CorrectionData {
  targetEventIds: string[];
  reason: string;
  claim?: StoredClaim;
}

export type SupportInvalidationReason = 'poison' | 'revocation' | 'explicit';
export interface SupportInvalidationData {
  targetEventIds: string[];
  reason: SupportInvalidationReason;
  detail?: string;
}

export interface ContextProofFrontier {
  seq: number;
  chainHash: string;
  truthRoot: string;
  canonical: true;
}

export interface ContextProofBinding {
  obligationId: string;
  scope: string;
  governanceRoot: string;
  supportRoot: string;
  frontier: ContextProofFrontier;
  policyEpoch: number;
}

export interface VerifierReceiptBinding extends ContextProofBinding {
  verifierId: string;
}

export interface ProofObligationData {
  obligationId: string;
  statement: string;
  required: boolean;
  scope: string;
  verifierReceiptIds: string[];
  waiverApprovalReceiptId?: string;
}

export interface OperatorApprovalReceiptData extends ContextProofBinding {
  approvalId: string;
  decision: 'waive';
  approvedBy: string;
}

export type TodoStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface TodoData {
  todoId: string;
  text: string;
  status: TodoStatus;
}

export type WorkerStatus =
  | 'queued'
  | 'running'
  | 'waiting'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface WorkerStateData {
  workerId: string;
  status: WorkerStatus;
  task?: string;
  provider?: string;
  model?: string;
  handoffRef?: string;
}

export interface FileTouchData {
  path: string;
  action: 'read' | 'created' | 'modified' | 'deleted' | 'renamed';
  contentHash?: string;
}

export interface CompletedToolReceiptData {
  toolName: string;
                                                                            
  status: 'completed' | 'failed';
  summary: string;
  resultHash: string;
                                                                              
  toolIdentityHash?: string;
  spillRef?: string;
  verifier?: VerifierReceiptBinding;
}

export interface ProviderCursorData {
  provider: ProviderProfile;
  seq: number;
  opaqueCursorHash?: string;
}

export interface TerminalErrorData {
  code: string;
  message: string;
  retryable: boolean;
  provider?: string;
  model?: string;
}

export interface ContextFabricEventDataMap {
  user_intent: UserIntentData;
  assistant_checkpoint: AssistantCheckpointData;
  decision: DecisionData;
  correction: CorrectionData;
  support_invalidation: SupportInvalidationData;
  proof_obligation: ProofObligationData;
  operator_approval_receipt: OperatorApprovalReceiptData;
  todo: TodoData;
  worker_state: WorkerStateData;
  file_touch: FileTouchData;
  completed_tool_receipt: CompletedToolReceiptData;
  provider_cursor: ProviderCursorData;
  terminal_error: TerminalErrorData;
}

interface ContextFabricEventBase {
  schemaVersion: typeof CONTEXT_FABRIC_SCHEMA_VERSION;
  id: string;
  seq: number;
  sessionId: string;
  sourceTime: string;
  requestId?: string;
  toolCallId?: string;
  identity?: ContextAtomIdentity;
  trust?: ContextProducerTrust;
  provenance: EventProvenance;
  supersedes: string[];
                                                                                               
  support?: ContextSupportEdge[];
  scope?: string;
  expiresAt?: string;
  confidence: number;
  contentHash: string;
  previousHash: string;
  chainHash: string;
}

export type ContextFabricEventOf<K extends ContextFabricEventKind> =
  ContextFabricEventBase & { kind: K; data: ContextFabricEventDataMap[K] };

export type ContextFabricEvent = {
  [K in ContextFabricEventKind]: ContextFabricEventOf<K>
}[ContextFabricEventKind];

export interface ContextFabricInputDataMap {
  user_intent: {
    goal?: unknown;
    constraints?: unknown;
    claims?: unknown;
  };
  assistant_checkpoint: {
    summary?: unknown;
    claims?: unknown;
    openLoops?: unknown;
    resolvedLoops?: unknown;
    evidenceRefs?: unknown;
  };
  decision: {
    key?: unknown;
    value?: unknown;
    rationale?: unknown;
  };
  correction: {
    targetEventIds?: unknown;
    reason?: unknown;
    claim?: unknown;
  };
  support_invalidation: {
    targetEventIds?: unknown;
    reason?: unknown;
    detail?: unknown;
  };
  proof_obligation: {
    obligationId?: unknown;
    statement?: unknown;
    required?: unknown;
    scope?: unknown;
    verifierReceiptIds?: unknown;
    waiverApprovalReceiptId?: unknown;
                                                                        
    status?: unknown;
    waiver?: unknown;
  };
  operator_approval_receipt: {
    approvalId?: unknown;
    obligationId?: unknown;
    scope?: unknown;
    governanceRoot?: unknown;
    supportRoot?: unknown;
    frontier?: unknown;
    policyEpoch?: unknown;
    decision?: unknown;
    approvedBy?: unknown;
  };
  todo: {
    todoId?: unknown;
    text?: unknown;
    status?: unknown;
  };
  worker_state: {
    workerId?: unknown;
    status?: unknown;
    task?: unknown;
    provider?: unknown;
    model?: unknown;
    handoffRef?: unknown;
  };
  file_touch: {
    path?: unknown;
    action?: unknown;
    contentHash?: unknown;
  };
  completed_tool_receipt: {
    toolName?: unknown;
    status?: unknown;
    summary?: unknown;
    resultHash?: unknown;
    toolIdentityHash?: unknown;
    spillRef?: unknown;
    result?: unknown;
    verifier?: unknown;
  };
  provider_cursor: {
    provider?: unknown;
    seq?: unknown;
    opaqueCursor?: unknown;
    opaqueCursorHash?: unknown;
  };
  terminal_error: {
    code?: unknown;
    message?: unknown;
    retryable?: unknown;
    provider?: unknown;
    model?: unknown;
  };
}

export type ContextFabricEventInput<K extends ContextFabricEventKind = ContextFabricEventKind> = {
  kind: K;
  sourceTime?: string;
  requestId?: string;
  toolCallId?: string;
  identity?: unknown;
  trust?: ContextProducerTrust;
  producerTrust?: ContextProducerTrust;
  provenance: EventProvenance;
  supersedes?: string[];
  support?: unknown;
  scope?: string;
  expiresAt?: string;
  confidence?: number;
  data: ContextFabricInputDataMap[K];
};

export interface ProvenancePointer {
  eventId: string;
  seq: number;
  sourceTime: string;
  requestId?: string;
  provenance: EventProvenance;
}

export interface ProjectedClaim extends ProvenancePointer {
  claimId: string;
  key: string;
  value: JsonValue;
  scope?: string;
  expiresAt?: string;
  confidence: number;
}

export interface ProjectedDecision extends ProvenancePointer {
  key: string;
  value: JsonValue;
  scope?: string;
  rationale?: string;
}

export interface ProjectedText extends ProvenancePointer {
  text: string;
  scope?: string;
}

export interface ProjectedTodo extends ProvenancePointer, TodoData { scope?: string; }
export interface ProjectedWorker extends ProvenancePointer, WorkerStateData { scope?: string; }
export interface ProjectedFileTouch extends ProvenancePointer, FileTouchData { scope?: string; }

export interface ProjectedToolReceipt extends ProvenancePointer, CompletedToolReceiptData {
  requestId: string;
  toolCallId: string;
}

export interface ProjectedProviderCursor extends ProvenancePointer, ProviderCursorData {}

export interface ProjectedTerminalError extends ProvenancePointer, TerminalErrorData {}

export interface ProjectedProofObligation extends ProvenancePointer, ProofObligationData {
  status: 'open' | 'closed' | 'waived';
  support: ContextSupportEdge[];
  supportRoot: string;
  governanceRoot: string;
  policyEpoch: number;
  blockerCodes: string[];
}

export interface CompletionAssessment {
  sessionId: string;
  governanceRoot: string;
  policyEpoch: number;
  ready: boolean;
  blockers: Array<{ kind: string; atomHash: string; retrievalHandle?: string }>;
  verifierReceiptRoot: string;
  assessmentHash: string;
}

export interface ProjectionConflict {
  type: 'claim' | 'decision';
  key: string;
  scope?: string;
  eventIds: string[];
  values: JsonValue[];
  latestEventId: string;
}

export interface ContextFabricProjection {
  schemaVersion: typeof CONTEXT_FABRIC_SCHEMA_VERSION;
  sessionId: string;
  eventCount: number;
  lastSeq: number;
  chainHash: string;
  truthRoot: string;
  frontier: { seq: number; chainHash: string; truthRoot: string; canonical: true };
  asOf: string;
  goal: string;
  goalProvenance?: ProvenancePointer;
  constraints: ProjectedText[];
  activeClaims: ProjectedClaim[];
  decisions: ProjectedDecision[];
  openLoops: ProjectedText[];
  todos: ProjectedTodo[];
  liveWorkers: ProjectedWorker[];
  touchedFiles: ProjectedFileTouch[];
  executedReceipts: ProjectedToolReceipt[];
  providerCursors: Partial<Record<ProviderProfile, ProjectedProviderCursor>>;
  terminalErrors: ProjectedTerminalError[];
  proofObligations: ProjectedProofObligation[];
  completionAssessment: CompletionAssessment;
  governanceRoot: string;
  unresolvedConflicts: ProjectionConflict[];
  inactiveAtoms: Array<{ eventId: string; reason: 'superseded' | 'expired' | 'poisoned' | 'revoked' | 'unsupported'; sourceHash: string; causedByEventId?: string }>;
  poisonedAtoms: Array<{ eventId: string; reason: string; producerHash: string }>;
  supersession: { edges: Array<{ targetEventId: string; supersedingEventId: string }> };
  supportGraph: {
    edges: Array<ContextSupportEdge & { childEventId: string }>;
    invalidations: Array<{ targetEventId: string; reason: string; causedByEventId: string }>;
    limits: typeof CONTEXT_SUPPORT_LIMITS;
  };
  truthHash: string;
}

export interface RecentDialogueItem {
  role: 'user' | 'assistant' | 'system' | 'tool' | string;
  text: string;
  sourceTime?: string;
  eventId?: string;
}

export interface ProviderViewInput {
  profile: ProviderProfile;
  budget: number;
  query?: string;
  cursor?: number;
  recentDialogue?: readonly RecentDialogueItem[];
  consumer?: ContextConsumerIdentity;
  compactionEpoch?: number;
}

export type ConservationDisposition = 'inline' | 'referenced' | 'deferred_budget' | 'redacted' | 'expired' | 'tombstoned' | 'unsupported';
export interface ConservationAtomReceipt {
  atomIdHash: string; kind: string; disposition: ConservationDisposition; contentHash: string; sourceHash: string;
  retrievalHandle?: string; reasonCode?: string; poisonState?: 'clean' | 'untrusted' | 'quarantined';
}
export interface ConservationPartition {
  count: number; root: string; estimatedTokens?: number; byReason?: Record<string, number>; atoms: ConservationAtomReceipt[];
}
export interface ConservationReceipt {
  frontier: { seq: number; chainHash: string; truthRoot: string; canonical: true };
  consumer?: ContextConsumerIdentity;
  partitionRoot: string;
  partition: { included: ConservationPartition; omittedRecoverable: ConservationPartition; inactive: ConservationPartition; erased: ConservationPartition };
  semanticFloor: { state: 'satisfied'; required: string[]; missing: [] };
  transform: { id: string; version: string; inputRoot: string; outputHash: string };
}

export interface ContextDeliveryAtom {
  atomIdHash: string;
  eventId: string;
  seq: number;
  kind: ContextFabricEventKind;
  contentHash: string;
  sourceHash: string;
  contentJson: string;
  retrievalHandle: string;
  state: 'active' | 'inactive';
  reasonCode?: string;
}

export interface CompactEventView {
  id: string;
  seq: number;
  kind: ContextFabricEventKind;
  sourceTime: string;
  requestId?: string;
  toolCallId?: string;
  contentHash: string;
  summary: string;
  spillRef?: string;
  provenance: EventProvenance;
}

export interface ProviderEvidenceView {
  eventId: string;
  seq: number;
  kind: ContextFabricEventKind;
  sourceTime: string;
  excerpt: string;
  contentHash: string;
  spillRef?: string;
  provenance: EventProvenance;
}

export interface ProviderView {
  schemaVersion: typeof CONTEXT_FABRIC_SCHEMA_VERSION;
  profile: ProviderProfile;
  sessionId: string;
  budget: number;
  estimatedTokens: number;
  truthHash: string;
  semanticFloor: {
    currentIntent: string; constraints: string[]; lifecycle: string[]; openLoops: string[];
    receipts: string[]; terminalErrors: string[]; conflicts: ProjectionConflict[];
    proofObligations?: Array<{ obligationId: string; scope: string; required: boolean; status: 'open' | 'closed' | 'waived'; blockerCodes: string[] }>;
    completionBlockers?: CompletionAssessment['blockers'];
  };
  stableTruth: {
    goal: string;
    goalProvenance?: ProvenancePointer;
    constraints: ProjectedText[];
    activeClaims: ProjectedClaim[];
    decisions: ProjectedDecision[];
    openLoops: ProjectedText[];
    todos: ProjectedTodo[];
    liveWorkers: ProjectedWorker[];
    touchedFiles: ProjectedFileTouch[];
    executedReceipts: ProjectedToolReceipt[];
    providerCursors: Partial<Record<ProviderProfile, ProjectedProviderCursor>>;
    unresolvedConflicts: ProjectionConflict[];
    proofObligations?: ProjectedProofObligation[];
    completionAssessment?: CompletionAssessment;
    counts: Record<string, number>;
  };
  deltaCursor: {
    fromExclusive: number;
    throughInclusive: number;
    hasMore: boolean;
  };
  deltaEvents: CompactEventView[];
  evidence: ProviderEvidenceView[];
  recentDialogue: RecentDialogueItem[];
  omitted: {
    deltaEvents: number;
    evidence: number;
    recentDialogue: number;
    stableItems: number;
                                                                                    
                                                                                     
                                                                    
    semanticFloor?: number;
                                                                                
                                                            
    budgetOverflowTokens?: number;
  };
  provenance: {
    eventIds: string[];
    policy: string;
  };
  conservationReceipt: ConservationReceipt;
}

export interface ContextFabricOptions {
  directory: string;
  sessionId: string;
  maxSegmentBytes?: number;
  now?: () => number;
}

interface SnapshotBody {
  schemaVersion: typeof CONTEXT_FABRIC_SCHEMA_VERSION;
  sessionId: string;
  eventCount: number;
  lastSeq: number;
  chainHash: string;
  truthHash: string;
  projection: ContextFabricProjection;
}

interface SnapshotEnvelope extends SnapshotBody {
  snapshotHash: string;
}

interface ProfileRules {
  charsPerToken: number;
  maxDeltaEvents: number;
  maxEvidence: number;
  maxRecentDialogue: number;
}

const PROFILE_RULES: Record<ProviderProfile, ProfileRules> = {
  openai: { charsPerToken: 4, maxDeltaEvents: 48, maxEvidence: 14, maxRecentDialogue: 12 },
  anthropic: { charsPerToken: 3.6, maxDeltaEvents: 44, maxEvidence: 16, maxRecentDialogue: 12 },
  xai: { charsPerToken: 4, maxDeltaEvents: 48, maxEvidence: 12, maxRecentDialogue: 10 },
  moonshot: { charsPerToken: 3.8, maxDeltaEvents: 46, maxEvidence: 16, maxRecentDialogue: 14 },
};

const SESSION_WRITE_TAILS = new Map<string, Promise<void>>();

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function stableValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (
    value === null
    || typeof value === 'string'
    || typeof value === 'boolean'
    || typeof value === 'number'
  ) {
    if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
    return value;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') {
    return null;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const output = value.map((item) => stableValue(item, seen));
    seen.delete(value);
    return output;
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const record = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      output[key] = stableValue(record[key], seen);
    }
    seen.delete(value);
    return output;
  }
  return String(value);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

export function contextConsumerLineageKey(consumer: ContextConsumerIdentity): string {
  return sha256(stableStringify({
    workspaceId: consumer.workspaceId, sessionLineageId: consumer.sessionLineageId, branchId: consumer.branchId,
    actorKind: consumer.actorKind, actorId: consumer.actorId, workerId: consumer.workerId,
    workerAttemptId: consumer.workerAttemptId, provider: consumer.provider, accountHash: consumer.accountHash,
    threadHash: consumer.threadHash, generation: consumer.generation, model: consumer.model,
    schemaEpoch: consumer.schemaEpoch, policyEpoch: consumer.policyEpoch,
    consumerId: consumer.consumerId, projectionEpoch: consumer.projectionEpoch,
  }));
}

function sourceIndexKey(
  kind: ContextFabricEventKind,
  provenance: EventProvenance,
  identity?: ContextAtomIdentity,
  scope?: string,
): string {
  if (!provenance.sourceEventId) return '';
  const authority = identity ?? { scope: scope ?? 'legacy-unscoped' };
  return `${kind}\0${provenance.sourceEventId}\0${sha256(stableStringify(authority))}`;
}

function hashUnknown(value: unknown): string {
  if (typeof value === 'string') return sha256(value);
  if (value instanceof Uint8Array) return sha256(value);
  return sha256(stableStringify(value));
}

function redactSecrets(value: string): string {
  const labeledSecret = /(["']?)\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|cookie|credential)\b\1(\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gi;
  const unquotedSecret = /(["']?)\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|cookie|credential)\b\1(\s*[:=]\s*)([^,;\r\n}\]]+)/gi;
  return value
    .replace(
      labeledSecret,
      (_match, quote: string, label: string, separator: string) => (
        quote + label + quote + separator + '[REDACTED]'
      ),
    )
    .replace(
      unquotedSecret,
      (_match, quote: string, label: string, separator: string) => (
        quote + label + quote + separator + '[REDACTED]'
      ),
    )
    .replace(
      /\bBearer\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^,;\r\n]+)/gi,
      'Bearer [REDACTED]',
    )
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_SECRET]');
}

function boundedText(value: unknown, maxChars = MAX_DETAIL_TEXT): string {
  const raw = redactSecrets(typeof value === 'string' ? value : String(value ?? ''));
  if (raw.length <= maxChars) return raw;
  return raw.slice(0, Math.max(0, maxChars - 31)) + '…[truncated:' + sha256(raw).slice(0, 16) + ']';
}

function boundedOptionalText(value: unknown, maxChars = MAX_DETAIL_TEXT): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return boundedText(value, maxChars);
}

function safeJson(
  value: unknown,
  key = '',
  depth = 0,
  seen = new WeakSet<object>(),
): JsonValue {
  if (/api[_-]?key|token|secret|password|passwd|authorization|cookie|credential/i.test(key)) {
    return '[REDACTED]';
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'string') return boundedText(value, MAX_EVENT_TEXT);
  if (typeof value === 'bigint') return value.toString();
  if (depth >= 8) return '[Depth bounded]';
  if (Array.isArray(value)) {
    const output = value.slice(0, 128).map((item) => safeJson(item, '', depth + 1, seen));
    if (value.length > 128) output.push('[Array bounded:' + value.length + ']');
    return output;
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const output: Record<string, JsonValue> = {};
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    for (const [entryKey, entryValue] of entries.slice(0, 128)) {
      output[boundedText(entryKey, 256)] = safeJson(entryValue, entryKey, depth + 1, seen);
    }
    if (entries.length > 128) output._boundedKeys = entries.length;
    seen.delete(value);
    return output;
  }
  return boundedText(value, MAX_DETAIL_TEXT);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asStringList(value: unknown, maxItems = MAX_EVENT_LIST, maxChars = MAX_DETAIL_TEXT): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maxItems)
    .map((item) => boundedText(item, maxChars))
    .filter(Boolean);
}

function optionalIso(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function requiredIso(value: unknown, fallback: number): string {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) throw new Error('Context Fabric sourceTime must be an ISO timestamp');
    return new Date(parsed).toISOString();
  }
  return new Date(fallback).toISOString();
}

function confidence(value: unknown, fallback = 1): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(1, number));
}

function requiredIdentifier(value: unknown, label: string): string {
  const text = boundedText(value, MAX_ID_TEXT).trim();
  if (!text) throw new Error('Context Fabric ' + label + ' is required');
  return text;
}

function normalizeClaims(value: unknown): StoredClaim[] {
  if (!Array.isArray(value)) return [];
  const claims: StoredClaim[] = [];
  for (const item of value.slice(0, MAX_EVENT_CLAIMS)) {
    const record = asRecord(item);
    const key = boundedText(record.key, 256).trim();
    if (!key) continue;
    const scope = boundedOptionalText(record.scope, 256);
    const expiresAt = optionalIso(record.expiresAt);
    claims.push({
      key,
      value: safeJson(record.value),
      ...(scope ? { scope } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      confidence: confidence(record.confidence),
    });
  }
  return claims;
}

function normalizeEvidence(value: unknown): EvidenceReference[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_EVENT_LIST).flatMap((item) => {
    const record = asRecord(item);
    const eventId = boundedOptionalText(record.eventId, MAX_ID_TEXT);
    const contentHash = typeof record.contentHash === 'string' && /^[a-f0-9]{64}$/i.test(record.contentHash)
      ? record.contentHash.toLowerCase()
      : undefined;
    const spillRef = boundedOptionalText(record.spillRef, MAX_DETAIL_TEXT);
    const summary = boundedOptionalText(record.summary, MAX_DETAIL_TEXT);
    if (!eventId && !contentHash && !spillRef && !summary) return [];
    return [{ ...(eventId ? { eventId } : {}), ...(contentHash ? { contentHash } : {}), ...(spillRef ? { spillRef } : {}), ...(summary ? { summary } : {}) }];
  });
}

function requiredHash(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error(`Context Fabric ${label} must be a sha256 hash`);
  }
  return value.toLowerCase();
}

function nonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Context Fabric ${label} must be a non-negative safe integer`);
  }
  return value;
}

function normalizeSupport(value: unknown): ContextSupportEdge[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error('Context Fabric support must be an array');
  if (value.length > CONTEXT_SUPPORT_LIMITS.maxFanIn) {
    throw new Error(`Context Fabric support fan-in exceeds ${CONTEXT_SUPPORT_LIMITS.maxFanIn}`);
  }
  const relations = new Set<ContextSupportRelation>(['derived_from', 'verified_by', 'requires']);
  const seen = new Set<string>();
  return value.map((item) => {
    const record = asRecord(item);
    const parentEventId = requiredIdentifier(record.parentEventId, 'support.parentEventId');
    const relation = record.relation as ContextSupportRelation;
    if (!relations.has(relation)) throw new Error('Context Fabric support.relation is invalid');
    const parentContentHash = requiredHash(record.parentContentHash, 'support.parentContentHash');
    if (seen.has(parentEventId)) throw new Error('Context Fabric support contains a duplicate parent');
    seen.add(parentEventId);
    return { parentEventId, relation, parentContentHash };
  });
}

function normalizeProofFrontier(value: unknown): ContextProofFrontier {
  const record = asRecord(value);
  if (record.canonical !== true) throw new Error('Context Fabric proof frontier must be canonical');
  return {
    seq: nonNegativeInteger(record.seq, 'proof frontier seq'),
    chainHash: requiredHash(record.chainHash, 'proof frontier chainHash'),
    truthRoot: requiredHash(record.truthRoot, 'proof frontier truthRoot'),
    canonical: true,
  };
}

function normalizeProofBinding(value: unknown): ContextProofBinding {
  const record = asRecord(value);
  return {
    obligationId: requiredIdentifier(record.obligationId, 'proof obligationId'),
    scope: requiredIdentifier(record.scope, 'proof scope'),
    governanceRoot: requiredHash(record.governanceRoot, 'proof governanceRoot'),
    supportRoot: requiredHash(record.supportRoot, 'proof supportRoot'),
    frontier: normalizeProofFrontier(record.frontier),
    policyEpoch: nonNegativeInteger(record.policyEpoch, 'proof policyEpoch'),
  };
}

function normalizeVerifierBinding(value: unknown): VerifierReceiptBinding {
  const record = asRecord(value);
  return {
    ...normalizeProofBinding(record),
    verifierId: requiredIdentifier(record.verifierId, 'verifierId'),
  };
}

function normalizeProvenance(value: unknown): EventProvenance {
  const record = asRecord(value);
  const actors = new Set<EventProvenance['actor']>(['user', 'assistant', 'tool', 'worker', 'system']);
  const actor = actors.has(record.actor as EventProvenance['actor'])
    ? record.actor as EventProvenance['actor']
    : 'system';
  const source = boundedOptionalText(record.source, 256);
  const provider = boundedOptionalText(record.provider, 128);
  const model = boundedOptionalText(record.model, 256);
  const sourceEventId = boundedOptionalText(record.sourceEventId, MAX_ID_TEXT);
  return {
    actor,
    ...(source ? { source } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(sourceEventId ? { sourceEventId } : {}),
  };
}

function normalizeProvider(value: unknown): ProviderProfile {
  if (value === 'openai' || value === 'anthropic' || value === 'xai' || value === 'moonshot') {
    return value;
  }
  throw new Error('Context Fabric provider must be openai, anthropic, xai, or moonshot');
}

function normalizeIdentity(value: unknown): ContextAtomIdentity | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Context Fabric identity must be an object when supplied');
  }
  const record = value as Record<string, unknown>;
  const requiredFields: Array<keyof ContextAtomIdentity> = [
    'workspaceId', 'sessionLineageId', 'branchId', 'turnId', 'attemptId', 'actorKind', 'actorId',
    'workerId', 'workerAttemptId', 'provider', 'accountHash', 'threadHash', 'generation', 'model',
    'requestId', 'toolCallId', 'schemaEpoch', 'policyEpoch',
  ];
  for (const field of requiredFields) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) {
      throw new Error(`Context Fabric identity.${field} must be explicit`);
    }
  }
  const nullableId = (field: 'workerId' | 'workerAttemptId' | 'toolCallId'): string | null => {
    const item = record[field];
    return item === null ? null : requiredIdentifier(item, `identity.${field}`);
  };
  const epoch = (field: 'generation' | 'schemaEpoch' | 'policyEpoch'): number => {
    const item = record[field];
    if (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 0) {
      throw new Error(`Context Fabric identity.${field} must be an explicit non-negative safe integer`);
    }
    return item;
  };
  return {
    workspaceId: requiredIdentifier(record.workspaceId, 'identity.workspaceId'),
    sessionLineageId: requiredIdentifier(record.sessionLineageId, 'identity.sessionLineageId'),
    branchId: requiredIdentifier(record.branchId, 'identity.branchId'),
    turnId: requiredIdentifier(record.turnId, 'identity.turnId'),
    attemptId: requiredIdentifier(record.attemptId, 'identity.attemptId'),
    actorKind: requiredIdentifier(record.actorKind, 'identity.actorKind'),
    actorId: requiredIdentifier(record.actorId, 'identity.actorId'),
    workerId: nullableId('workerId'),
    workerAttemptId: nullableId('workerAttemptId'),
    provider: normalizeProvider(record.provider),
    accountHash: requiredIdentifier(record.accountHash, 'identity.accountHash'),
    threadHash: requiredIdentifier(record.threadHash, 'identity.threadHash'),
    generation: epoch('generation'),
    model: requiredIdentifier(record.model, 'identity.model'),
    requestId: requiredIdentifier(record.requestId, 'identity.requestId'),
    toolCallId: nullableId('toolCallId'),
    schemaEpoch: epoch('schemaEpoch'),
    policyEpoch: epoch('policyEpoch'),
  };
}

function normalizeData<K extends ContextFabricEventKind>(
  kind: K,
  value: ContextFabricInputDataMap[K],
): ContextFabricEventDataMap[K] {
  const record = asRecord(value);
  let normalized: ContextFabricEventDataMap[ContextFabricEventKind];
  switch (kind) {
    case 'user_intent':
      normalized = {
        goal: boundedText(record.goal, MAX_EVENT_TEXT),
        constraints: asStringList(record.constraints),
        claims: normalizeClaims(record.claims),
      };
      break;
    case 'assistant_checkpoint':
      normalized = {
        summary: boundedText(record.summary, MAX_EVENT_TEXT),
        claims: normalizeClaims(record.claims),
        openLoops: asStringList(record.openLoops),
        resolvedLoops: asStringList(record.resolvedLoops),
        evidenceRefs: normalizeEvidence(record.evidenceRefs),
      };
      break;
    case 'decision':
      normalized = {
        key: requiredIdentifier(record.key, 'decision key'),
        value: safeJson(record.value),
        ...(boundedOptionalText(record.rationale, MAX_DETAIL_TEXT)
          ? { rationale: boundedText(record.rationale, MAX_DETAIL_TEXT) }
          : {}),
      };
      break;
    case 'correction': {
      const claimRecord = asRecord(record.claim);
      const claimKey = boundedText(claimRecord.key, 256).trim();
      const normalizedClaim = claimKey
        ? normalizeClaims([claimRecord])[0]
        : undefined;
      normalized = {
        targetEventIds: asStringList(record.targetEventIds, MAX_EVENT_LIST, MAX_ID_TEXT),
        reason: boundedText(record.reason, MAX_DETAIL_TEXT),
        ...(normalizedClaim ? { claim: normalizedClaim } : {}),
      };
      break;
    }
    case 'support_invalidation': {
      const reasons = new Set<SupportInvalidationReason>(['poison', 'revocation', 'explicit']);
      if (!reasons.has(record.reason as SupportInvalidationReason)) {
        throw new Error('Context Fabric support invalidation reason is invalid');
      }
      const detail = boundedOptionalText(record.detail, MAX_DETAIL_TEXT);
      normalized = {
        targetEventIds: asStringList(record.targetEventIds, MAX_EVENT_LIST, MAX_ID_TEXT),
        reason: record.reason as SupportInvalidationReason,
        ...(detail ? { detail } : {}),
      };
      if (normalized.targetEventIds.length === 0) {
        throw new Error('Context Fabric support invalidation requires at least one target');
      }
      break;
    }
    case 'proof_obligation': {
      const waiverApprovalReceiptId = boundedOptionalText(record.waiverApprovalReceiptId, MAX_ID_TEXT);
      normalized = {
        obligationId: requiredIdentifier(record.obligationId, 'proof obligationId'),
        statement: boundedText(record.statement, MAX_EVENT_TEXT),
        required: record.required === true,
        scope: requiredIdentifier(record.scope, 'proof obligation scope'),
        verifierReceiptIds: asStringList(record.verifierReceiptIds, MAX_EVENT_LIST, MAX_ID_TEXT),
        ...(waiverApprovalReceiptId ? { waiverApprovalReceiptId } : {}),
      };
      if (!normalized.statement.trim()) throw new Error('Context Fabric proof obligation statement is required');
      if (normalized.verifierReceiptIds.length > 0 && normalized.waiverApprovalReceiptId) {
        throw new Error('Context Fabric proof obligation cannot be both verified and waived');
      }
      break;
    }
    case 'operator_approval_receipt': {
      if (record.decision !== 'waive') throw new Error('Context Fabric operator approval decision must be waive');
      normalized = {
        ...normalizeProofBinding(record),
        approvalId: requiredIdentifier(record.approvalId, 'operator approvalId'),
        decision: 'waive',
        approvedBy: requiredIdentifier(record.approvedBy, 'operator approval approvedBy'),
      };
      break;
    }
    case 'todo': {
      const statuses = new Set<TodoStatus>(['pending', 'in_progress', 'completed', 'cancelled']);
      const status = statuses.has(record.status as TodoStatus) ? record.status as TodoStatus : 'pending';
      normalized = {
        todoId: requiredIdentifier(record.todoId, 'todoId'),
        text: boundedText(record.text, MAX_DETAIL_TEXT),
        status,
      };
      break;
    }
    case 'worker_state': {
      const statuses = new Set<WorkerStatus>(['queued', 'running', 'waiting', 'completed', 'failed', 'cancelled']);
      const status = statuses.has(record.status as WorkerStatus) ? record.status as WorkerStatus : 'queued';
      const task = boundedOptionalText(record.task, MAX_DETAIL_TEXT);
      const provider = boundedOptionalText(record.provider, 128);
      const model = boundedOptionalText(record.model, 256);
      const handoffRef = boundedOptionalText(record.handoffRef, MAX_DETAIL_TEXT);
      normalized = {
        workerId: requiredIdentifier(record.workerId, 'workerId'),
        status,
        ...(task ? { task } : {}),
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        ...(handoffRef ? { handoffRef } : {}),
      };
      break;
    }
    case 'file_touch': {
      const actions = new Set<FileTouchData['action']>(['read', 'created', 'modified', 'deleted', 'renamed']);
      const action = actions.has(record.action as FileTouchData['action'])
        ? record.action as FileTouchData['action']
        : 'modified';
      const contentHash = typeof record.contentHash === 'string' && /^[a-f0-9]{64}$/i.test(record.contentHash)
        ? record.contentHash.toLowerCase()
        : undefined;
      normalized = {
        path: requiredIdentifier(record.path, 'file path'),
        action,
        ...(contentHash ? { contentHash } : {}),
      };
      break;
    }
    case 'completed_tool_receipt': {
      const suppliedHash = typeof record.resultHash === 'string' && /^[a-f0-9]{64}$/i.test(record.resultHash)
        ? record.resultHash.toLowerCase()
        : undefined;
      const resultHash = suppliedHash
        ?? (Object.prototype.hasOwnProperty.call(record, 'result')
          ? hashUnknown(record.result)
          : hashUnknown(record.summary ?? ''));
      const spillRef = boundedOptionalText(record.spillRef, MAX_DETAIL_TEXT);
      const toolIdentityHash = typeof record.toolIdentityHash === 'string' && /^[a-f0-9]{64}$/i.test(record.toolIdentityHash)
        ? record.toolIdentityHash.toLowerCase()
        : undefined;
      const status = record.status === 'failed' ? 'failed' : 'completed';
      normalized = {
        toolName: requiredIdentifier(record.toolName, 'toolName'),
        status,
        summary: boundedText(record.summary, MAX_DETAIL_TEXT),
        resultHash,
        ...(toolIdentityHash ? { toolIdentityHash } : {}),
        ...(spillRef ? { spillRef } : {}),
        ...(record.verifier != null ? { verifier: normalizeVerifierBinding(record.verifier) } : {}),
      };
      break;
    }
    case 'provider_cursor': {
      const opaqueCursorHash = typeof record.opaqueCursorHash === 'string' && /^[a-f0-9]{64}$/i.test(record.opaqueCursorHash)
        ? record.opaqueCursorHash.toLowerCase()
        : Object.prototype.hasOwnProperty.call(record, 'opaqueCursor')
          ? hashUnknown(record.opaqueCursor)
          : undefined;
      normalized = {
        provider: normalizeProvider(record.provider),
        seq: Math.max(0, Math.floor(typeof record.seq === 'number' ? record.seq : 0)),
        ...(opaqueCursorHash ? { opaqueCursorHash } : {}),
      };
      break;
    }
    case 'terminal_error': {
      const provider = boundedOptionalText(record.provider, 128);
      const model = boundedOptionalText(record.model, 256);
      normalized = {
        code: boundedText(record.code, 256) || 'unknown',
        message: boundedText(record.message, MAX_DETAIL_TEXT),
        retryable: record.retryable === true,
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
      };
      break;
    }
    default:
      throw new Error('Unsupported Context Fabric event kind: ' + String(kind));
  }
  return normalized as ContextFabricEventDataMap[K];
}

function eventContentPayload(event: {
  kind: ContextFabricEventKind;
  sourceTime: string;
  requestId?: string;
  toolCallId?: string;
  identity?: ContextAtomIdentity;
  trust?: ContextProducerTrust;
  provenance: EventProvenance;
  supersedes: string[];
  support?: ContextSupportEdge[];
  scope?: string;
  expiresAt?: string;
  confidence: number;
  data: ContextFabricEventDataMap[ContextFabricEventKind];
}): unknown {
  return {
    kind: event.kind,
    sourceTime: event.sourceTime,
    ...(event.requestId ? { requestId: event.requestId } : {}),
    ...(event.toolCallId ? { toolCallId: event.toolCallId } : {}),
    ...(event.identity ? { identity: event.identity } : {}),
    ...(event.trust ? { trust: event.trust } : {}),
    provenance: event.provenance,
    supersedes: event.supersedes,
    ...(event.support?.length ? { support: event.support } : {}),
    ...(event.scope ? { scope: event.scope } : {}),
    ...(event.expiresAt ? { expiresAt: event.expiresAt } : {}),
    confidence: event.confidence,
    data: event.data,
  };
}

function eventId(sessionId: string, seq: number, contentHash: string, previousHash: string): string {
  const digest = sha256(stableStringify({ sessionId, seq, contentHash, previousHash })).slice(0, 20);
  return 'cf_' + String(seq).padStart(12, '0') + '_' + digest;
}

function receiptKey(requestId: string, toolCallId: string, toolIdentityHash = ''): string {
  return requestId.length + ':' + requestId + ':' + toolCallId.length + ':' + toolCallId + ':' + toolIdentityHash;
}

function eventPointer(event: ContextFabricEvent): ProvenancePointer {
  return {
    eventId: event.id,
    seq: event.seq,
    sourceTime: event.sourceTime,
    ...(event.requestId ? { requestId: event.requestId } : {}),
    provenance: event.provenance,
  };
}

function projectionScopeOf(event: ContextFabricEvent): string | undefined {
  const identityScope = event.identity
    ? `workspace:${event.identity.workspaceId}/lineage:${event.identity.sessionLineageId}/branch:${event.identity.branchId}`
    : undefined;
  if (identityScope && event.scope) return `${identityScope}/scope:${event.scope}`;
  return identityScope ?? event.scope;
}

function scopedProjectionKey(scope: string | undefined, logicalKey: string): string {
  return `${scope ?? ''}\0${logicalKey}`;
}

function isExpired(expiresAt: string | undefined, asOfMs: number): boolean {
  return Boolean(expiresAt && Date.parse(expiresAt) <= asOfMs);
}

function nextProjectionExpiryMs(events: readonly ContextFabricEvent[], asOfMs: number): number {
  let next = Number.POSITIVE_INFINITY;
  const consider = (value: unknown): void => {
    if (typeof value !== 'string') return;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > asOfMs && parsed < next) next = parsed;
  };
  for (const event of events) {
    consider(event.expiresAt);
    const claims = (event.data as { claims?: Array<{ expiresAt?: unknown }> }).claims;
    if (Array.isArray(claims)) {
      for (const claim of claims) consider(claim?.expiresAt);
    }
  }
  return next;
}

function freshnessCompare(
  a: Pick<ProvenancePointer, 'sourceTime' | 'seq'> & { confidence?: number },
  b: Pick<ProvenancePointer, 'sourceTime' | 'seq'> & { confidence?: number },
): number {
  return Date.parse(a.sourceTime) - Date.parse(b.sourceTime)
    || a.seq - b.seq
    || (a.confidence ?? 1) - (b.confidence ?? 1);
}

function distinctValues(values: readonly JsonValue[]): JsonValue[] {
  const seen = new Set<string>();
  const output: JsonValue[] = [];
  for (const value of values) {
    const key = stableStringify(value);
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(value);
  }
  return output;
}

function supportEdgesOf(event: ContextFabricEvent): ContextSupportEdge[] {
  return Array.isArray(event.support) ? event.support : [];
}

function eventIdentityScope(event: Pick<ContextFabricEventBase, 'identity' | 'scope'>): string | undefined {
  return projectionScopeOf(event as ContextFabricEvent);
}

function compatibleSupportIdentity(child: ContextFabricEvent, parent: ContextFabricEvent): boolean {
  if (!child.identity || !parent.identity) return false;
  return child.identity.workspaceId === parent.identity.workspaceId
    && child.identity.sessionLineageId === parent.identity.sessionLineageId
    && child.identity.branchId === parent.identity.branchId
    && child.identity.policyEpoch === parent.identity.policyEpoch;
}

function compatibleSupportScope(child: ContextFabricEvent, parent: ContextFabricEvent): boolean {
  return eventIdentityScope(child) === eventIdentityScope(parent);
}

interface DerivedCausalState {
  inactive: Map<string, { reason: ContextFabricProjection['inactiveAtoms'][number]['reason']; causedByEventId?: string }>;
  poisoned: Set<string>;
  supersessionEdges: Array<{ targetEventId: string; supersedingEventId: string }>;
  supportEdges: Array<ContextSupportEdge & { childEventId: string }>;
  invalidations: Array<{ targetEventId: string; reason: string; causedByEventId: string }>;
}

function deriveCausalState(events: readonly ContextFabricEvent[], asOfMs: number): DerivedCausalState {
  const byId = new Map(events.map((event) => [event.id, event]));
  const inactive: DerivedCausalState['inactive'] = new Map();
  const poisoned = new Set<string>();
  const supersessionEdges: DerivedCausalState['supersessionEdges'] = [];
  const supportEdges: DerivedCausalState['supportEdges'] = [];
  const invalidations: DerivedCausalState['invalidations'] = [];
  const setInactive = (
    eventId: string,
    reason: ContextFabricProjection['inactiveAtoms'][number]['reason'],
    causedByEventId?: string,
  ): void => {
    if (!inactive.has(eventId)) inactive.set(eventId, { reason, ...(causedByEventId ? { causedByEventId } : {}) });
  };

  for (const event of events) {
    for (const edge of supportEdgesOf(event)) supportEdges.push({ ...edge, childEventId: event.id });
    for (const target of event.supersedes) {
      setInactive(target, 'superseded', event.id);
      supersessionEdges.push({ targetEventId: target, supersedingEventId: event.id });
    }
    if (event.kind === 'correction') {
      for (const target of event.data.targetEventIds) {
        setInactive(target, 'superseded', event.id);
        if (!supersessionEdges.some((edge) => edge.targetEventId === target && edge.supersedingEventId === event.id)) {
          supersessionEdges.push({ targetEventId: target, supersedingEventId: event.id });
        }
      }
    }
    if (event.kind === 'support_invalidation' && event.trust !== 'untrusted' && event.trust !== 'quarantined') {
      const reason = event.data.reason === 'revocation'
        ? 'revoked'
        : event.data.reason === 'poison' ? 'poisoned' : 'unsupported';
      for (const target of event.data.targetEventIds) {
        setInactive(target, reason, event.id);
        invalidations.push({ targetEventId: target, reason: event.data.reason, causedByEventId: event.id });
      }
    }
    if (event.trust === 'untrusted' || event.trust === 'quarantined') {
      poisoned.add(event.id);
      setInactive(event.id, 'poisoned', event.id);
    } else if (isExpired(event.expiresAt, asOfMs)) {
      setInactive(event.id, 'expired', event.id);
    }
  }

                                                                                     
  for (let pass = 0; pass <= events.length; pass += 1) {
    let changed = false;
    for (const event of events) {
      if (inactive.has(event.id)) continue;
                                                                             
                                                                        
      if (event.kind === 'proof_obligation') continue;
      for (const edge of supportEdgesOf(event)) {
        const parent = byId.get(edge.parentEventId);
        if (!parent || parent.contentHash !== edge.parentContentHash || inactive.has(parent.id)) {
          const cause = parent ? (inactive.get(parent.id)?.causedByEventId ?? parent.id) : edge.parentEventId;
          setInactive(event.id, 'unsupported', cause);
          invalidations.push({ targetEventId: event.id, reason: 'transitive', causedByEventId: cause });
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }
  return { inactive, poisoned, supersessionEdges, supportEdges, invalidations };
}

function dependencyClosure(events: readonly ContextFabricEvent[], roots: readonly string[]): Set<string> {
  const byId = new Map(events.map((event) => [event.id, event]));
  const closure = new Set<string>();
  const stack = [...roots];
  while (stack.length) {
    const id = stack.pop()!;
    if (closure.has(id)) continue;
    closure.add(id);
    const event = byId.get(id);
    if (event) for (const edge of supportEdgesOf(event)) stack.push(edge.parentEventId);
  }
  return closure;
}

function proofRoots(
  events: readonly ContextFabricEvent[],
  obligation: ContextFabricEventOf<'proof_obligation'>,
  causal: DerivedCausalState,
  conflicts: readonly ProjectionConflict[],
): { supportRoot: string; governanceRoot: string } {
  const closure = dependencyClosure(events, supportEdgesOf(obligation).map((edge) => edge.parentEventId));
  const byId = new Map(events.map((event) => [event.id, event]));
  const supportState = [...closure].sort().map((id) => {
    const event = byId.get(id);
    return event
      ? { id, contentHash: event.contentHash, inactive: causal.inactive.get(id)?.reason ?? 'operative' }
      : { id, contentHash: 'missing', inactive: 'unsupported' };
  });
  const definition = {
    obligationId: obligation.data.obligationId,
    statement: obligation.data.statement,
    required: obligation.data.required,
    scope: obligation.data.scope,
    policyEpoch: obligation.identity?.policyEpoch ?? -1,
    support: supportEdgesOf(obligation),
    supportState,
  };
  const supportRoot = sha256(stableStringify(definition));
  const relevantConflicts = conflicts.filter((conflict) => conflict.eventIds.some((id) => closure.has(id)));
  const governanceRoot = sha256(stableStringify({ definition, relevantConflicts }));
  return { supportRoot, governanceRoot };
}

function frontierExistsBeforeReceipt(
  events: readonly ContextFabricEvent[],
  frontier: ContextProofFrontier,
  receiptSeq: number,
): boolean {
  if (frontier.seq >= receiptSeq) return false;
  if (frontier.seq === 0) return frontier.chainHash === GENESIS_HASH;
  const event = events[frontier.seq - 1];
  return Boolean(event && event.seq === frontier.seq && event.chainHash === frontier.chainHash);
}

function proofBindingMatches(
  binding: ContextProofBinding,
  obligation: ProjectedProofObligation,
  events: readonly ContextFabricEvent[],
  receiptSeq: number,
): boolean {
  return binding.obligationId === obligation.obligationId
    && binding.scope === obligation.scope
    && binding.governanceRoot === obligation.governanceRoot
    && binding.supportRoot === obligation.supportRoot
    && binding.policyEpoch === obligation.policyEpoch
    && frontierExistsBeforeReceipt(events, binding.frontier, receiptSeq);
}

function supportDepth(events: readonly ContextFabricEvent[], event: ContextFabricEvent): number {
  const byId = new Map(events.map((item) => [item.id, item]));
  const visiting = new Set<string>();
  const memo = new Map<string, number>();
  const visit = (item: ContextFabricEvent): number => {
    const known = memo.get(item.id);
    if (known != null) return known;
    if (visiting.has(item.id)) throw new Error('Context Fabric support graph contains a cycle');
    visiting.add(item.id);
    let depth = 0;
    for (const edge of supportEdgesOf(item)) {
      const parent = byId.get(edge.parentEventId);
      if (!parent) continue;
      depth = Math.max(depth, 1 + visit(parent));
    }
    visiting.delete(item.id);
    memo.set(item.id, depth);
    return depth;
  };
  return visit(event);
}

function projectEvents(
  sessionId: string,
  events: readonly ContextFabricEvent[],
  asOfInput?: string,
): ContextFabricProjection {
  const lastEvent = events.at(-1);
  const derivedAsOf = events.reduce(
    (latest, event) => Math.max(latest, Date.parse(event.sourceTime)),
    0,
  );
  const asOf = optionalIso(asOfInput)
    ?? (derivedAsOf > 0 ? new Date(derivedAsOf).toISOString() : new Date(0).toISOString());
  const asOfMs = Date.parse(asOf);
  const causal = deriveCausalState(events, asOfMs);
  const inactiveAtoms: ContextFabricProjection['inactiveAtoms'] = events.flatMap((event) => {
    const state = causal.inactive.get(event.id);
    return state ? [{ eventId: event.id, reason: state.reason, sourceHash: event.contentHash, ...(state.causedByEventId ? { causedByEventId: state.causedByEventId } : {}) }] : [];
  });
  const poisonedAtoms = events.flatMap((event) => causal.poisoned.has(event.id)
    ? [{ eventId: event.id, reason: `${event.trust} producer quarantined`, producerHash: sha256(stableStringify(event.provenance)) }]
    : []);

  const claims: ProjectedClaim[] = [];
  const decisions: ProjectedDecision[] = [];
  const loopMap = new Map<string, ProjectedText>();
  const todoMap = new Map<string, ProjectedTodo>();
  const workerMap = new Map<string, ProjectedWorker>();
  const fileMap = new Map<string, ProjectedFileTouch>();
  const receiptMap = new Map<string, ProjectedToolReceipt>();
  const cursorMap = new Map<ProviderProfile, ProjectedProviderCursor>();
  const terminalErrors: ProjectedTerminalError[] = [];

  const addClaim = (event: ContextFabricEvent, claim: StoredClaim, index: number): void => {
    const scope = claim.scope ?? projectionScopeOf(event);
    const expiresAt = claim.expiresAt ?? event.expiresAt;
    claims.push({
      ...eventPointer(event),
      claimId: event.id + '#' + index,
      key: claim.key,
      value: claim.value,
      ...(scope ? { scope } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      confidence: confidence(claim.confidence, event.confidence),
    });
  };

  for (const event of events) {
    const inactive = causal.inactive.has(event.id);
    const projectionScope = projectionScopeOf(event);
    if (event.trust === 'untrusted' || event.trust === 'quarantined') continue;
    if (event.kind === 'user_intent' && !inactive) {
      if (event.data.goal) {
        addClaim(event, { key: 'goal', value: event.data.goal, scope: 'goal', confidence: event.confidence }, 0);
      }
      event.data.constraints.forEach((constraint, index) => {
        addClaim(event, {
          key: 'constraint:' + sha256(constraint).slice(0, 16),
          value: constraint,
          scope: 'constraint',
          confidence: event.confidence,
        }, index + 1);
      });
      event.data.claims.forEach((claim, index) => addClaim(event, claim, index + 1 + event.data.constraints.length));
    } else if (event.kind === 'assistant_checkpoint' && !inactive) {
      event.data.claims.forEach((claim, index) => addClaim(event, claim, index));
      for (const loop of event.data.resolvedLoops) loopMap.delete(scopedProjectionKey(projectionScope, loop));
      for (const loop of event.data.openLoops) {
        loopMap.set(scopedProjectionKey(projectionScope, loop), {
          ...eventPointer(event),
          text: loop,
          ...(projectionScope ? { scope: projectionScope } : {}),
        });
      }
    } else if (event.kind === 'correction' && !inactive && event.data.claim) {
      addClaim(event, event.data.claim, 0);
    } else if (event.kind === 'decision' && !inactive) {
      decisions.push({
        ...eventPointer(event),
        key: event.data.key,
        value: event.data.value,
        ...(projectionScope ? { scope: projectionScope } : {}),
        ...(event.data.rationale ? { rationale: event.data.rationale } : {}),
      });
    } else if (event.kind === 'todo' && !inactive) {
      todoMap.set(scopedProjectionKey(projectionScope, event.data.todoId), {
        ...eventPointer(event), ...event.data, ...(projectionScope ? { scope: projectionScope } : {}),
      });
    } else if (event.kind === 'worker_state' && !inactive) {
      workerMap.set(scopedProjectionKey(projectionScope, event.data.workerId), {
        ...eventPointer(event), ...event.data, ...(projectionScope ? { scope: projectionScope } : {}),
      });
    } else if (event.kind === 'file_touch' && !inactive) {
      fileMap.set(scopedProjectionKey(projectionScope, event.data.path), {
        ...eventPointer(event), ...event.data, ...(projectionScope ? { scope: projectionScope } : {}),
      });
    } else if (event.kind === 'completed_tool_receipt' && !inactive && event.requestId && event.toolCallId) {
      const key = receiptKey(event.requestId, event.toolCallId);
      if (!receiptMap.has(key)) {
        receiptMap.set(key, {
          ...eventPointer(event),
          ...event.data,
          requestId: event.requestId,
          toolCallId: event.toolCallId,
        });
      }
    } else if (event.kind === 'provider_cursor' && !inactive) {
      const projected = { ...eventPointer(event), ...event.data };
      const current = cursorMap.get(event.data.provider);
      if (!current || freshnessCompare(current, projected) < 0) cursorMap.set(event.data.provider, projected);
    } else if (event.kind === 'terminal_error' && !inactive) {
      terminalErrors.push({ ...eventPointer(event), ...event.data });
    }
  }

  const activeClaims: ProjectedClaim[] = [];
  const activeDecisions: ProjectedDecision[] = [];
  const unresolvedConflicts: ProjectionConflict[] = [];
  const claimGroups = new Map<string, ProjectedClaim[]>();
  for (const claim of claims) {
    if (isExpired(claim.expiresAt, asOfMs)) continue;
    const groupKey = `${claim.scope ?? ''}\0${claim.key}`;
    const group = claimGroups.get(groupKey) ?? [];
    group.push(claim);
    claimGroups.set(groupKey, group);
  }
  for (const [, group] of [...claimGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ordered = [...group].sort(freshnessCompare);
    const winner = ordered.at(-1);
    if (!winner) continue;
    activeClaims.push(winner);
    const values = distinctValues(ordered.map((claim) => claim.value));
    if (values.length > 1) {
      unresolvedConflicts.push({
        type: 'claim',
        key: winner.key,
        ...(winner.scope ? { scope: winner.scope } : {}),
        eventIds: ordered.map((claim) => claim.eventId),
        values,
        latestEventId: winner.eventId,
      });
    }
  }

  const decisionGroups = new Map<string, ProjectedDecision[]>();
  for (const decision of decisions) {
    const groupKey = scopedProjectionKey(decision.scope, decision.key);
    const group = decisionGroups.get(groupKey) ?? [];
    group.push(decision);
    decisionGroups.set(groupKey, group);
  }
  for (const [, group] of [...decisionGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ordered = [...group].sort(freshnessCompare);
    const winner = ordered.at(-1);
    if (!winner) continue;
    activeDecisions.push(winner);
    const values = distinctValues(ordered.map((decision) => decision.value));
    if (values.length > 1) {
      unresolvedConflicts.push({
        type: 'decision',
        key: winner.key,
        ...(winner.scope ? { scope: winner.scope } : {}),
        eventIds: ordered.map((decision) => decision.eventId),
        values,
        latestEventId: winner.eventId,
      });
    }
  }

  const goalClaim = activeClaims.find((claim) => claim.key === 'goal');
  const constraints = activeClaims
    .filter((claim) => claim.scope === 'constraint')
    .map((claim) => ({ ...eventPointerFromProjected(claim), text: String(claim.value) }))
    .sort((a, b) => a.text.localeCompare(b.text) || a.seq - b.seq);
  const todos = [...todoMap.values()].sort((a, b) => a.todoId.localeCompare(b.todoId) || (a.scope ?? '').localeCompare(b.scope ?? ''));
  const liveWorkers = [...workerMap.values()]
    .filter((worker) => worker.status === 'queued' || worker.status === 'running' || worker.status === 'waiting')
    .sort((a, b) => a.workerId.localeCompare(b.workerId) || (a.scope ?? '').localeCompare(b.scope ?? ''));
  const touchedFiles = [...fileMap.values()].sort((a, b) => a.path.localeCompare(b.path) || (a.scope ?? '').localeCompare(b.scope ?? ''));
  const executedReceipts = [...receiptMap.values()].sort(
    (a, b) => a.requestId.localeCompare(b.requestId) || a.toolCallId.localeCompare(b.toolCallId),
  );
  const providerCursors = Object.fromEntries(
    [...cursorMap.entries()].sort(([a], [b]) => a.localeCompare(b)),
  ) as Partial<Record<ProviderProfile, ProjectedProviderCursor>>;
  const obligationGroups = new Map<string, ContextFabricEventOf<'proof_obligation'>[]>();
  for (const event of events) {
    if (event.kind !== 'proof_obligation' || causal.inactive.has(event.id)
      || event.trust === 'untrusted' || event.trust === 'quarantined') continue;
    const key = scopedProjectionKey(event.data.scope, event.data.obligationId);
    const group = obligationGroups.get(key) ?? [];
    group.push(event);
    obligationGroups.set(key, group);
  }
  const proofObligations: ProjectedProofObligation[] = [];
  for (const [, group] of [...obligationGroups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
                                                                            
                                                                           
    const event = [...group].sort((a, b) => a.seq - b.seq).at(-1)!;
    const roots = proofRoots(events, event, causal, unresolvedConflicts);
    const preliminary: ProjectedProofObligation = {
      ...eventPointer(event),
      ...event.data,
      status: 'open',
      support: supportEdgesOf(event),
      ...roots,
      policyEpoch: event.identity?.policyEpoch ?? -1,
      blockerCodes: [],
    };
    const blockers = new Set<string>();
    const closure = dependencyClosure(events, preliminary.support.map((edge) => edge.parentEventId));
    if (preliminary.support.length === 0) blockers.add('support_missing');
    if ([...closure].some((id) => causal.inactive.has(id))) blockers.add('support_inoperative');
    let status: ProjectedProofObligation['status'] = 'open';
    if (event.data.verifierReceiptIds.length > 0) {
      for (const receiptId of event.data.verifierReceiptIds) {
        const receipt = events.find((candidate) => candidate.id === receiptId);
        if (!receipt || receipt.kind !== 'completed_tool_receipt') {
          blockers.add('verifier_missing');
        } else if (receipt.data.status !== 'completed') {
          blockers.add('verifier_failed');
        } else if (!receipt.data.verifier) {
          blockers.add('verifier_unbound');
        } else if (!proofBindingMatches(receipt.data.verifier, preliminary, events, receipt.seq)) {
          blockers.add('verifier_foreign_or_stale');
        }
      }
      if (blockers.size === 0) status = 'closed';
    } else if (event.data.waiverApprovalReceiptId) {
      const approval = events.find((candidate) => candidate.id === event.data.waiverApprovalReceiptId);
      if (!approval || approval.kind !== 'operator_approval_receipt') {
        blockers.add('waiver_approval_missing');
      } else if (!proofBindingMatches(approval.data, preliminary, events, approval.seq)) {
        blockers.add('waiver_approval_foreign_or_stale');
      } else if (approval.trust !== 'trusted' || approval.provenance.actor !== 'user'
        || approval.identity?.actorKind !== 'operator') {
        blockers.add('waiver_approval_unauthorized');
      }
      if (blockers.size === 0) status = 'waived';
    } else {
      blockers.add('proof_open');
    }
    proofObligations.push({ ...preliminary, status, blockerCodes: [...blockers].sort() });
  }
  const requiredProofs = proofObligations.filter((obligation) => obligation.required);
  const completionBlockers: CompletionAssessment['blockers'] = [
    ...requiredProofs.filter((obligation) => obligation.status === 'open').map((obligation) => ({
      kind: 'proof_obligation',
      atomHash: sha256(`${obligation.scope}\0${obligation.obligationId}`),
      retrievalHandle: `context://sha256/${events.find((event) => event.id === obligation.eventId)?.contentHash ?? sha256(obligation.eventId)}`,
    })),
    ...unresolvedConflicts.map((conflict) => ({ kind: 'conflict', atomHash: sha256(stableStringify(conflict)) })),
  ].sort((a, b) => a.kind.localeCompare(b.kind) || a.atomHash.localeCompare(b.atomHash));
  const governanceRoot = sha256(stableStringify({
    obligations: proofObligations.map((item) => ({
      obligationId: item.obligationId, scope: item.scope, required: item.required,
      supportRoot: item.supportRoot, governanceRoot: item.governanceRoot,
    })),
    conflicts: unresolvedConflicts,
  }));
  const verifierReceiptRoot = sha256(stableStringify(proofObligations.flatMap((item) =>
    item.status === 'closed' ? item.verifierReceiptIds : []).sort()));
  const completionBody: Omit<CompletionAssessment, 'assessmentHash'> = {
    sessionId,
    governanceRoot,
    policyEpoch: proofObligations.reduce((epoch, item) => Math.max(epoch, item.policyEpoch), 0),
    ready: completionBlockers.length === 0,
    blockers: completionBlockers,
    verifierReceiptRoot,
  };
  const completionAssessment: CompletionAssessment = {
    ...completionBody,
    assessmentHash: sha256(stableStringify(completionBody)),
  };
  const semanticBody: Omit<ContextFabricProjection, 'truthHash' | 'truthRoot' | 'frontier'> = {
    schemaVersion: CONTEXT_FABRIC_SCHEMA_VERSION,
    sessionId,
    eventCount: events.length,
    lastSeq: lastEvent?.seq ?? 0,
    chainHash: lastEvent?.chainHash ?? GENESIS_HASH,
    asOf,
    goal: typeof goalClaim?.value === 'string' ? goalClaim.value : '',
    ...(goalClaim ? { goalProvenance: eventPointerFromProjected(goalClaim) } : {}),
    constraints,
    activeClaims,
    decisions: activeDecisions,
    openLoops: [...loopMap.values()].sort((a, b) => a.text.localeCompare(b.text) || (a.scope ?? '').localeCompare(b.scope ?? '') || a.seq - b.seq),
    todos,
    liveWorkers,
    touchedFiles,
    executedReceipts,
    providerCursors,
    terminalErrors: terminalErrors.sort((a, b) => a.seq - b.seq),
    proofObligations,
    completionAssessment,
    governanceRoot,
    unresolvedConflicts: unresolvedConflicts.sort(
      (a, b) => a.type.localeCompare(b.type) || a.key.localeCompare(b.key) || (a.scope ?? '').localeCompare(b.scope ?? ''),
    ),
    inactiveAtoms,
    poisonedAtoms,
    supersession: { edges: causal.supersessionEdges },
    supportGraph: {
      edges: causal.supportEdges,
      invalidations: causal.invalidations,
      limits: CONTEXT_SUPPORT_LIMITS,
    },
  };
  const truthHash = sha256(stableStringify({ ...semanticBody, asOf: '[evaluation-time]' }));
  const frontier = { seq: lastEvent?.seq ?? 0, chainHash: lastEvent?.chainHash ?? GENESIS_HASH, truthRoot: truthHash, canonical: true as const };
  return { ...semanticBody, truthHash, truthRoot: truthHash, frontier };
}

function eventPointerFromProjected(value: ProvenancePointer): ProvenancePointer {
  return {
    eventId: value.eventId,
    seq: value.seq,
    sourceTime: value.sourceTime,
    ...(value.requestId ? { requestId: value.requestId } : {}),
    provenance: value.provenance,
  };
}

export function projectContextFabric(
  sessionId: string,
  events: readonly ContextFabricEvent[],
  asOf?: string,
): ContextFabricProjection {
  return projectEvents(sessionId, events, asOf);
}

function assessDependentCompletion(
  sessionId: string,
  events: readonly ContextFabricEvent[],
  projection: ContextFabricProjection,
  input: { dependentEventIds?: readonly string[]; scope?: string } = {},
): CompletionAssessment {
  const roots = [...new Set(input.dependentEventIds ?? [])];
  const closure = dependencyClosure(events, roots);
  const scoped = (value: { scope?: string }): boolean => !input.scope || value.scope === input.scope;
  const relevantProofs = projection.proofObligations.filter((obligation) => {
    if (!obligation.required || !scoped(obligation)) return false;
    if (roots.length === 0) return true;
    const proofClosure = dependencyClosure(events, obligation.support.map((edge) => edge.parentEventId));
    return [...proofClosure].some((id) => closure.has(id));
  });
  const relevantConflicts = projection.unresolvedConflicts.filter((conflict) =>
    scoped(conflict) && (roots.length === 0 || conflict.eventIds.some((id) => closure.has(id))));
  const inactive = new Map(projection.inactiveAtoms.map((item) => [item.eventId, item]));
  const blockers: CompletionAssessment['blockers'] = [
    ...relevantProofs.filter((item) => item.status === 'open').map((item) => ({
      kind: 'proof_obligation', atomHash: sha256(`${item.scope}\0${item.obligationId}`),
      retrievalHandle: `context://sha256/${events.find((event) => event.id === item.eventId)?.contentHash ?? sha256(item.eventId)}`,
    })),
    ...relevantConflicts.map((item) => ({ kind: 'conflict', atomHash: sha256(stableStringify(item)) })),
    ...[...closure].flatMap((id) => {
      const state = inactive.get(id);
      const event = events.find((candidate) => candidate.id === id);
      return state ? [{
        kind: `dependency_${state.reason}`,
        atomHash: sha256(id),
        ...(event ? { retrievalHandle: `context://sha256/${event.contentHash}` } : {}),
      }] : [];
    }),
  ].sort((a, b) => a.kind.localeCompare(b.kind) || a.atomHash.localeCompare(b.atomHash));
  const governanceRoot = sha256(stableStringify({
    roots: roots.sort(), scope: input.scope ?? null,
    dependencies: [...closure].sort().map((id) => ({ id, state: inactive.get(id)?.reason ?? 'operative' })),
    proofs: relevantProofs.map((item) => ({ id: item.obligationId, root: item.governanceRoot })),
    conflicts: relevantConflicts,
  }));
  const body: Omit<CompletionAssessment, 'assessmentHash'> = {
    sessionId,
    governanceRoot,
    policyEpoch: relevantProofs.reduce((epoch, item) => Math.max(epoch, item.policyEpoch), 0),
    ready: blockers.length === 0,
    blockers,
    verifierReceiptRoot: sha256(stableStringify(relevantProofs.flatMap((item) =>
      item.status === 'closed' ? item.verifierReceiptIds : []).sort())),
  };
  return { ...body, assessmentHash: sha256(stableStringify(body)) };
}

function eventSummary(event: ContextFabricEvent): string {
  switch (event.kind) {
    case 'user_intent':
      return 'intent: ' + event.data.goal;
    case 'assistant_checkpoint':
      return 'checkpoint: ' + event.data.summary;
    case 'decision':
      return 'decision ' + event.data.key + ': ' + stableStringify(event.data.value);
    case 'correction':
      return 'correction: ' + event.data.reason
        + (event.data.claim ? ' ' + event.data.claim.key + '=' + stableStringify(event.data.claim.value) : '');
    case 'support_invalidation':
      return `support ${event.data.reason}: ${event.data.targetEventIds.length} target(s)`;
    case 'proof_obligation':
      return `proof ${event.data.obligationId}: ${event.data.statement}`;
    case 'operator_approval_receipt':
      return `operator approval ${event.data.approvalId}: waive ${event.data.obligationId}`;
    case 'todo':
      return 'todo ' + event.data.todoId + ' [' + event.data.status + ']: ' + event.data.text;
    case 'worker_state':
      return 'worker ' + event.data.workerId + ' [' + event.data.status + ']: ' + (event.data.task ?? '');
    case 'file_touch':
      return 'file ' + event.data.action + ': ' + event.data.path;
    case 'completed_tool_receipt':
      return 'tool ' + event.data.toolName + ' completed: ' + event.data.summary;
    case 'provider_cursor':
      return 'cursor ' + event.data.provider + ': ' + event.data.seq;
    case 'terminal_error':
      return 'error ' + event.data.code + ': ' + event.data.message;
  }
}

function compactEvent(event: ContextFabricEvent): CompactEventView {
  const spillRef = event.kind === 'completed_tool_receipt' ? event.data.spillRef : undefined;
  return {
    id: event.id,
    seq: event.seq,
    kind: event.kind,
    sourceTime: event.sourceTime,
    ...(event.requestId ? { requestId: event.requestId } : {}),
    ...(event.toolCallId ? { toolCallId: event.toolCallId } : {}),
    contentHash: event.contentHash,
    summary: boundedText(eventSummary(event), 320),
    ...(spillRef ? { spillRef } : {}),
    provenance: event.provenance,
  };
}

function queryTerms(query: string): Set<string> {
  return new Set(
    query.toLowerCase().split(/[^a-z0-9_.:/-]+/).filter((term) => term.length >= 3).slice(0, 64),
  );
}

function relevanceScore(text: string, terms: Set<string>): number {
  if (terms.size === 0) return 0;
  const lowered = text.toLowerCase();
  let score = 0;
  for (const term of terms) if (lowered.includes(term)) score += term.length;
  return score;
}

function selectRelevant<T>(
  items: readonly T[],
  maxItems: number,
  terms: Set<string>,
  text: (item: T) => string,
  seq: (item: T) => number,
): T[] {
  return items
    .map((item) => ({ item, score: relevanceScore(text(item), terms), seq: seq(item) }))
    .sort((a, b) => b.score - a.score || b.seq - a.seq || text(a.item).localeCompare(text(b.item)))
    .slice(0, maxItems)
    .map(({ item }) => item);
}

function projectionCounts(projection: ContextFabricProjection): Record<string, number> {
  return {
    constraints: projection.constraints.length,
    activeClaims: projection.activeClaims.length,
    decisions: projection.decisions.length,
    openLoops: projection.openLoops.length,
    todos: projection.todos.length,
    liveWorkers: projection.liveWorkers.length,
    touchedFiles: projection.touchedFiles.length,
    executedReceipts: projection.executedReceipts.length,
    unresolvedConflicts: projection.unresolvedConflicts.length,
    terminalErrors: projection.terminalErrors.length,
    proofObligations: projection.proofObligations.length,
    completionBlockers: projection.completionAssessment.blockers.length,
  };
}

function collectViewEventIds(view: ProviderView): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if ((key === 'eventId' || key === 'id') && typeof entry === 'string' && entry.startsWith('cf_')) {
        ids.add(entry);
      } else if (key === 'eventIds' && Array.isArray(entry)) {
        for (const id of entry) if (typeof id === 'string' && id.startsWith('cf_')) ids.add(id);
      } else {
        visit(entry);
      }
    }
  };
  visit(view.stableTruth);
  visit(view.deltaEvents);
  visit(view.evidence);
  visit(view.recentDialogue);
  return [...ids].sort();
}

function acceptedViewFrontier(
  events: readonly ContextFabricEvent[],
  projection: ContextFabricProjection,
  view: ProviderView,
  cursor: number,
): number {
  const represented = new Set(collectViewEventIds(view));
  const excluded = new Set([
    ...projection.inactiveAtoms.map((item) => item.eventId),
    ...projection.poisonedAtoms.map((item) => item.eventId),
  ]);
  let through = cursor;
  for (const event of events) {
    if (event.seq <= cursor) continue;
    if (event.kind === 'provider_cursor' || excluded.has(event.id)) {
      continue;
    }
    if (!represented.has(event.id)) break;
    through = event.seq;
  }
  return through;
}

interface SourceAtom {
  atomId: string; eventId: string; seq: number; kind: ContextFabricEventKind; contentHash: string; sourceHash: string; contentJson: string;
  inactiveReason?: ContextFabricProjection['inactiveAtoms'][number]['reason']; poisonState?: 'untrusted' | 'quarantined';
}

                                                                                                                         
type SourceAtomBase = Pick<SourceAtom, 'atomId' | 'eventId' | 'seq' | 'kind' | 'contentHash' | 'sourceHash' | 'contentJson'>;

                                                                                
                                                                             
                                                                                
                                                                     
const SOURCE_ATOM_BASE_CACHE = new WeakMap<ContextFabricEvent, readonly SourceAtomBase[]>();

function sourceAtomBases(event: ContextFabricEvent): readonly SourceAtomBase[] {
  const cached = SOURCE_ATOM_BASE_CACHE.get(event);
  if (cached) return cached;
  let parts: unknown[];
  if (event.kind === 'user_intent') parts = [event.data.goal, ...event.data.constraints, ...event.data.claims];
  else if (event.kind === 'assistant_checkpoint') parts = [event.data.summary, ...event.data.claims, ...event.data.openLoops, ...event.data.resolvedLoops];
  else if (event.kind === 'correction') parts = [event.data.reason, ...(event.data.claim ? [event.data.claim] : [])];
  else parts = [eventSummary(event)];
  if (parts.length === 0) parts = [eventSummary(event)];
  const bases = parts.map((part, index) => {
    const serialized = stableStringify(part);
    return {
      atomId: `${event.id}#${index}`,
      eventId: event.id,
      seq: event.seq,
      kind: event.kind,
      contentHash: sha256(serialized),
      sourceHash: event.contentHash,
      contentJson: serialized,
    } satisfies SourceAtomBase;
  });
  SOURCE_ATOM_BASE_CACHE.set(event, bases);
  return bases;
}

function sourceAtoms(events: readonly ContextFabricEvent[], projection: ContextFabricProjection): SourceAtom[] {
  const inactive = new Map(projection.inactiveAtoms.map((item) => [item.eventId, item.reason]));
  const output: SourceAtom[] = [];
  for (const event of events) {
    for (const base of sourceAtomBases(event)) {
      output.push({
        ...base,
        ...(inactive.has(event.id) ? { inactiveReason: inactive.get(event.id) } : {}),
        ...(event.trust === 'untrusted' || event.trust === 'quarantined' ? { poisonState: event.trust } : {}),
      });
    }
  }
  return output;
}

function buildConservationReceipt(
  projection: ContextFabricProjection,
  events: readonly ContextFabricEvent[],
  view: Omit<ProviderView, 'conservationReceipt'>,
  consumer?: ContextConsumerIdentity,
): ConservationReceipt {
  const explicitlyInline = new Set<string>();
  const markText = (eventId: unknown, value: unknown): void => {
    if (typeof eventId === 'string') explicitlyInline.add(`${eventId}:${sha256(stableStringify(value))}`);
  };
  markText(view.stableTruth.goalProvenance?.eventId, view.stableTruth.goal);
  for (const item of view.stableTruth.constraints) markText(item.eventId, item.text);
  for (const item of view.stableTruth.openLoops) markText(item.eventId, item.text);
  const markEventSummary = (eventId: string): void => {
    const event = events.find((candidate) => candidate.id === eventId);
    if (event) markText(eventId, eventSummary(event));
  };
  for (const item of view.stableTruth.decisions) markEventSummary(item.eventId);
  for (const item of view.stableTruth.todos) markEventSummary(item.eventId);
  for (const item of view.stableTruth.liveWorkers) markEventSummary(item.eventId);
  for (const item of view.stableTruth.touchedFiles) markEventSummary(item.eventId);
  for (const item of view.stableTruth.executedReceipts) markEventSummary(item.eventId);
  const visibleClaimIds = new Set(view.stableTruth.activeClaims.map((claim) => claim.claimId));
  for (const event of events) {
    if (event.kind === 'user_intent') {
      event.data.claims.forEach((claim, index) => {
        const claimId = `${event.id}#${index + 1 + event.data.constraints.length}`;
        if (visibleClaimIds.has(claimId)) markText(event.id, claim);
      });
    } else if (event.kind === 'assistant_checkpoint') {
      event.data.claims.forEach((claim, index) => {
        if (visibleClaimIds.has(`${event.id}#${index}`)) markText(event.id, claim);
      });
    } else if (event.kind === 'correction' && event.data.claim && visibleClaimIds.has(`${event.id}#0`)) {
      markText(event.id, event.data.claim);
    }
  }
  const buckets: Record<'included' | 'omittedRecoverable' | 'inactive' | 'erased', ConservationAtomReceipt[]> = {
    included: [], omittedRecoverable: [], inactive: [], erased: [],
  };
  for (const atom of sourceAtoms(events, projection)) {
    const base = { atomIdHash: sha256(atom.atomId), kind: atom.kind, contentHash: atom.contentHash, sourceHash: atom.sourceHash };
    if (atom.inactiveReason) {
      buckets.inactive.push({ ...base, disposition: atom.inactiveReason === 'expired' ? 'expired' : 'unsupported', reasonCode: atom.inactiveReason });
    } else if (atom.poisonState) {
      buckets.inactive.push({ ...base, disposition: 'unsupported', reasonCode: 'producer_quarantined', poisonState: atom.poisonState });
    } else if (explicitlyInline.has(`${atom.eventId}:${atom.contentHash}`)) {
      buckets.included.push({ ...base, disposition: 'inline', poisonState: 'clean' });
    } else {
      buckets.omittedRecoverable.push({
        ...base, disposition: 'deferred_budget', reasonCode: 'budget', poisonState: 'clean',
        retrievalHandle: `context://sha256/${atom.contentHash}`,
      });
    }
  }
  const partition = Object.fromEntries(Object.entries(buckets).map(([name, items]) => {
    const byReason: Record<string, number> = {};
    for (const item of items) byReason[item.reasonCode ?? item.disposition] = (byReason[item.reasonCode ?? item.disposition] ?? 0) + 1;
    return [name, { count: items.length, root: sha256(stableStringify(items)), byReason, atoms: items.slice(0, 8) }];
  })) as ConservationReceipt['partition'];
  const partitionRoot = sha256(stableStringify(Object.fromEntries(Object.entries(buckets).map(([name, items]) => [name, items]))));
  return {
    frontier: projection.frontier,
    ...(consumer ? { consumer } : {}),
    partitionRoot,
    partition,
    semanticFloor: {
      state: 'satisfied',
      required: [
        'intent', 'constraints', 'lifecycle', 'open_loops', 'effects', 'errors', 'conflicts',
        ...(projection.proofObligations.length > 0 ? ['proof_obligations', 'completion_blockers'] : []),
      ],
      missing: [],
    },
    transform: { id: 'context-broker', version: '2', inputRoot: projection.truthRoot, outputHash: sha256(stableStringify({ partitionRoot, consumer })) },
  };
}

function estimateViewTokens(view: ProviderView, charsPerToken: number): number {
  const { conservationReceipt: _receipt, ...promptView } = view;
  const clone = { ...promptView, estimatedTokens: 0 };
  return Math.ceil(Buffer.byteLength(JSON.stringify(clone), 'utf8') / charsPerToken);
}

function refreshViewMeasurement(view: ProviderView, rules: ProfileRules): void {
  view.provenance.eventIds = collectViewEventIds(view);
  view.estimatedTokens = estimateViewTokens(view, rules.charsPerToken);
}

function interruptedContinuationStart(items: readonly RecentDialogueItem[]): number {
  const interruptionMarker = /\[(?:interrupted|incomplete|continuation)\]|\b(?:interrupted[-_ ]turn|turn[-_ ]interrupted)\b/i;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.role.toLowerCase() === 'assistant' && interruptionMarker.test(item.text)) {
      return index;
    }
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (/\binterrupted_turn_recovery\b/i.test(items[index]?.text ?? '')) {
      return Math.max(0, index - 1);
    }
  }
  return items.length;
}

export function compileContextFabricView(
  projection: ContextFabricProjection,
  events: readonly ContextFabricEvent[],
  input: ProviderViewInput,
): ProviderView {
  const rules = PROFILE_RULES[input.profile];
  if (!rules) throw new Error('Unknown Context Fabric provider profile: ' + String(input.profile));
  const requestedBudget = Math.floor(Number.isFinite(input.budget) ? input.budget : 2048);
  if (requestedBudget < 256) throw new Error('Context Fabric budget is below the irreducible semantic floor');
  const budget = requestedBudget;
  const terms = queryTerms(boundedText(input.query ?? '', MAX_EVENT_TEXT));
  const cursor = Math.max(
    0,
    Math.floor(
      typeof input.cursor === 'number'
        ? input.cursor
        : projection.providerCursors[input.profile]?.seq ?? 0,
    ),
  );
                                                                                
                                                                                 
                                                                         
  const excludedDeliveryEvents = new Set([
    ...projection.inactiveAtoms.map((item) => item.eventId),
    ...projection.poisonedAtoms.map((item) => item.eventId),
  ]);
  const allDeltas = events.filter((event) => event.seq > cursor
    && event.kind !== 'provider_cursor'
    && !excludedDeliveryEvents.has(event.id));
  const deltaEvents = allDeltas.slice(0, rules.maxDeltaEvents).map(compactEvent);
  const evidenceCandidates = events
    .map((event) => ({ event, summary: eventSummary(event) }))
    .filter(({ summary }) => relevanceScore(summary, terms) > 0);
  const evidence = selectRelevant(
    evidenceCandidates,
    rules.maxEvidence,
    terms,
    (item) => item.summary,
    (item) => item.event.seq,
  ).map(({ event, summary }) => {
    const spillRef = event.kind === 'completed_tool_receipt' ? event.data.spillRef : undefined;
    return {
      eventId: event.id,
      seq: event.seq,
      kind: event.kind,
      sourceTime: event.sourceTime,
      excerpt: boundedText(summary, 320),
      contentHash: event.contentHash,
      ...(spillRef ? { spillRef } : {}),
      provenance: event.provenance,
    };
  });
  const rawDialogue = input.recentDialogue ?? [];
  const recentDialogue = rawDialogue.slice(-rules.maxRecentDialogue).map((item) => ({
    role: boundedText(item.role, 32),
    text: boundedText(item.text, 512),
    ...(optionalIso(item.sourceTime) ? { sourceTime: optionalIso(item.sourceTime) } : {}),
    ...(boundedOptionalText(item.eventId, MAX_ID_TEXT)
      ? { eventId: boundedText(item.eventId, MAX_ID_TEXT) }
      : {}),
  }));

  const stableTruth = {
    goal: boundedText(projection.goal, MAX_EVENT_TEXT),
    ...(projection.goalProvenance ? { goalProvenance: projection.goalProvenance } : {}),
    constraints: selectRelevant(projection.constraints, 16, terms, (item) => item.text, (item) => item.seq),
    activeClaims: selectRelevant(
      projection.activeClaims,
      20,
      terms,
      (item) => item.key + ' ' + stableStringify(item.value),
      (item) => item.seq,
    ),
    decisions: selectRelevant(
      projection.decisions,
      16,
      terms,
      (item) => item.key + ' ' + stableStringify(item.value) + ' ' + (item.rationale ?? ''),
      (item) => item.seq,
    ),
    openLoops: selectRelevant(projection.openLoops, 16, terms, (item) => item.text, (item) => item.seq),
    todos: selectRelevant(
      projection.todos.filter((todo) => todo.status === 'pending' || todo.status === 'in_progress'),
      20,
      terms,
      (item) => item.todoId + ' ' + item.text,
      (item) => item.seq,
    ),
    liveWorkers: selectRelevant(
      projection.liveWorkers,
      16,
      terms,
      (item) => item.workerId + ' ' + (item.task ?? '') + ' ' + (item.provider ?? ''),
      (item) => item.seq,
    ),
    touchedFiles: selectRelevant(projection.touchedFiles, 20, terms, (item) => item.path, (item) => item.seq),
    executedReceipts: selectRelevant(
      projection.executedReceipts,
      16,
      terms,
      (item) => item.toolName + ' ' + item.summary,
      (item) => item.seq,
    ),
    providerCursors: projection.providerCursors,
    unresolvedConflicts: projection.unresolvedConflicts.slice(0, 16),
    ...(projection.proofObligations.length > 0 ? {
      proofObligations: projection.proofObligations,
      completionAssessment: projection.completionAssessment,
    } : {}),
    counts: projectionCounts(projection),
  };

  const inactiveIds = new Set(projection.inactiveAtoms.map((item) => item.eventId));
  const checkpointEvents = events.filter((event): event is ContextFabricEventOf<'assistant_checkpoint'> =>
    event.kind === 'assistant_checkpoint' && !inactiveIds.has(event.id) && event.trust !== 'untrusted' && event.trust !== 'quarantined');
  const openLoopEventIds = new Set(projection.openLoops.map((item) => item.eventId));
  const causallyLiveCheckpoints = checkpointEvents.filter((event) => openLoopEventIds.has(event.id));
  const lifecycleFloor = (causallyLiveCheckpoints.length > 0 ? causallyLiveCheckpoints : checkpointEvents.slice(-1))
    .slice(-4)
    .map((event) => boundedText(event.data.summary, 256));
                                                                                   
                                                                                  
                                                                                     
                                                                                    
                                                                                       
  let floorOmitted = 0;
  const boundFloor = <T>(items: readonly T[], limit: number): T[] => {
    if (items.length <= limit) return [...items];
    floorOmitted += items.length - limit;
    return items.slice(-limit);
  };
  const semanticFloor = {
    currentIntent: boundedText(projection.goal, MAX_EVENT_TEXT),
    constraints: boundFloor(projection.constraints, MAX_FLOOR_CONSTRAINTS).map((item) => item.text),
    lifecycle: lifecycleFloor,
    openLoops: boundFloor(projection.openLoops, MAX_FLOOR_OPEN_LOOPS).map((item) => boundedText(item.text, 256)),
    receipts: boundFloor(projection.executedReceipts, MAX_FLOOR_RECEIPTS).map((item) => boundedText(item.summary, 256)),
    terminalErrors: boundFloor(projection.terminalErrors, MAX_FLOOR_TERMINAL_ERRORS)
      .map((item) => boundedText(`${item.code}: ${item.message}`, 256)),
    conflicts: boundFloor(projection.unresolvedConflicts, MAX_FLOOR_CONFLICTS),
    ...(projection.proofObligations.length > 0 ? {
      proofObligations: boundFloor(projection.proofObligations, MAX_FLOOR_PROOF_OBLIGATIONS).map((item) => ({
        obligationId: item.obligationId,
        scope: item.scope,
        required: item.required,
        status: item.status,
        blockerCodes: item.blockerCodes,
      })),
      completionBlockers: boundFloor(projection.completionAssessment.blockers, MAX_FLOOR_COMPLETION_BLOCKERS),
    } : {}),
  };

  const view: ProviderView = {
    schemaVersion: CONTEXT_FABRIC_SCHEMA_VERSION,
    profile: input.profile,
    sessionId: projection.sessionId,
    budget,
    estimatedTokens: 0,
    truthHash: projection.truthHash,
    semanticFloor,
    stableTruth,
    deltaCursor: {
      fromExclusive: cursor,
      throughInclusive: deltaEvents.at(-1)?.seq ?? cursor,
      hasMore: allDeltas.length > deltaEvents.length,
    },
    deltaEvents,
    evidence,
    recentDialogue,
    omitted: {
      deltaEvents: Math.max(0, allDeltas.length - deltaEvents.length),
      evidence: Math.max(0, evidenceCandidates.length - evidence.length),
      recentDialogue: Math.max(0, rawDialogue.length - recentDialogue.length),
      stableItems: Object.values(projectionCounts(projection)).reduce((sum, count) => sum + count, 0)
        - stableTruth.constraints.length
        - stableTruth.activeClaims.length
        - stableTruth.decisions.length
        - stableTruth.openLoops.length
        - stableTruth.todos.length
        - stableTruth.liveWorkers.length
        - stableTruth.touchedFiles.length
        - stableTruth.executedReceipts.length
        - stableTruth.unresolvedConflicts.length
        - (stableTruth.proofObligations?.length ?? 0),
      ...(floorOmitted > 0 ? { semanticFloor: floorOmitted } : {}),
    },
    provenance: {
      eventIds: [],
      policy: 'immutable-ledger; explicit-supersession; freshness-then-seq; expiry-enforced; conflicts-preserved',
    },
    conservationReceipt: undefined as unknown as ConservationReceipt,
  };

  const protectedRecentDialogue = new Set(
    view.recentDialogue.slice(interruptedContinuationStart(view.recentDialogue)),
  );
  type OmittedCounter = 'deltaEvents' | 'evidence' | 'recentDialogue' | 'stableItems';
  const removeOldest = <T>(items: T[], omitted: OmittedCounter): boolean => {
    if (items.length === 0) return false;
    items.shift();
    view.omitted[omitted] += 1;
    return true;
  };
  const removeOldestUnprotectedDialogue = (): boolean => {
    const index = view.recentDialogue.findIndex((item) => !protectedRecentDialogue.has(item));
    if (index < 0) return false;
    view.recentDialogue.splice(index, 1);
    view.omitted.recentDialogue += 1;
    return true;
  };
  const removeNewest = <T>(items: T[], omitted: OmittedCounter): boolean => {
    if (items.length === 0) return false;
    items.pop();
    view.omitted[omitted] += 1;
    return true;
  };

  refreshViewMeasurement(view, rules);
  let passes = 0;
  while (view.estimatedTokens > budget && passes < 512) {
    passes += 1;
    const removed =
      removeOldestUnprotectedDialogue()
      || removeNewest(view.evidence, 'evidence')
      || removeNewest(view.deltaEvents, 'deltaEvents')
      || removeNewest(view.stableTruth.touchedFiles, 'stableItems')
      || removeNewest(view.stableTruth.executedReceipts, 'stableItems')
      || removeNewest(view.stableTruth.todos, 'stableItems')
      || removeNewest(view.stableTruth.liveWorkers, 'stableItems')
      || removeNewest(view.stableTruth.activeClaims, 'stableItems')
      || removeNewest(view.stableTruth.decisions, 'stableItems')
      || removeNewest(view.stableTruth.openLoops, 'stableItems')
      || removeNewest(view.stableTruth.constraints, 'stableItems')
      || removeNewest(view.stableTruth.unresolvedConflicts, 'stableItems')
      || removeOldest(view.recentDialogue, 'recentDialogue');
    if (!removed) {
      if (view.stableTruth.goal.length > 128) {
        view.stableTruth.goal = boundedText(view.stableTruth.goal, Math.max(128, Math.floor(view.stableTruth.goal.length / 2)));
      } else if (view.provenance.policy.length > 48) {
        view.provenance.policy = 'ledger+projection+provenance';
      } else {
        break;
      }
    }
    refreshViewMeasurement(view, rules);
  }
  view.deltaCursor.throughInclusive = acceptedViewFrontier(events, projection, view, cursor);
  view.deltaCursor.hasMore = allDeltas.some((event) => event.seq > view.deltaCursor.throughInclusive);
  refreshViewMeasurement(view, rules);
                                                                                    
                                                                                   
                                                                                       
                                                                                
                                                                          
                                                                             
  for (let settle = 0; settle < 2; settle += 1) {
    const overflow = Math.max(0, view.estimatedTokens - budget);
    if (overflow === (view.omitted.budgetOverflowTokens ?? 0)) break;
    view.omitted.budgetOverflowTokens = overflow;
    refreshViewMeasurement(view, rules);
  }
  view.conservationReceipt = buildConservationReceipt(projection, events, view, input.consumer);
  return view;
}

function safeSessionDirectoryName(sessionId: string): string {
  const readable = sessionId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
    || 'session';
  return readable + '-' + sha256(sessionId).slice(0, 12);
}

function segmentName(index: number): string {
  return 'events-' + String(index).padStart(6, '0') + '.jsonl';
}

async function listSegments(directory: string): Promise<Array<{ name: string; index: number }>> {
  let names: string[];
  try {
    names = await fs.readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names.flatMap((name) => {
    const match = SEGMENT_PATTERN.exec(name);
    return match ? [{ name, index: Number(match[1]) }] : [];
  }).sort((a, b) => a.index - b.index);
}

function verifyStoredEvent(
  value: unknown,
  expectedSessionId: string,
  expectedSeq: number,
  expectedPreviousHash: string,
): ContextFabricEvent {
  const event = value as ContextFabricEvent;
  if (!event || typeof event !== 'object') throw new Error('Context Fabric ledger contains a non-object event');
  if (event.schemaVersion !== CONTEXT_FABRIC_SCHEMA_VERSION) throw new Error('Context Fabric ledger schema mismatch');
  if (event.sessionId !== expectedSessionId) throw new Error('Context Fabric ledger session mismatch');
  if (event.seq !== expectedSeq) throw new Error('Context Fabric ledger sequence gap at ' + expectedSeq);
  if (event.previousHash !== expectedPreviousHash) throw new Error('Context Fabric ledger hash-chain gap at ' + expectedSeq);
  if (!Array.isArray(event.supersedes)) throw new Error('Context Fabric ledger supersedes must be an array');
  if (event.support !== undefined
    && stableStringify(normalizeSupport(event.support)) !== stableStringify(event.support)) {
    throw new Error('Context Fabric ledger support edges are not canonical');
  }
  const calculatedContentHash = sha256(stableStringify(eventContentPayload(event)));
  if (event.contentHash !== calculatedContentHash) throw new Error('Context Fabric event content hash mismatch at ' + expectedSeq);
  const calculatedId = eventId(event.sessionId, event.seq, event.contentHash, event.previousHash);
  if (event.id !== calculatedId) throw new Error('Context Fabric event id mismatch at ' + expectedSeq);
  const calculatedChainHash = sha256(event.previousHash + ':' + event.id + ':' + event.contentHash);
  if (event.chainHash !== calculatedChainHash) throw new Error('Context Fabric chain hash mismatch at ' + expectedSeq);
  return event;
}

interface JsonlLine {
  text: string;
  endOffset: number;
  terminated: boolean;
}

async function* readJsonlLines(filePath: string): AsyncGenerator<JsonlLine> {
  const stream = createReadStream(filePath);
  let pending = Buffer.alloc(0);
  let pendingOffset = 0;

  for await (const chunk of stream) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const combined = pending.length > 0 ? Buffer.concat([pending, bytes]) : bytes;
    const combinedOffset = pendingOffset;
    let lineStart = 0;
    let newline = combined.indexOf(0x0a, lineStart);
    while (newline >= 0) {
      let rawLine = combined.subarray(lineStart, newline);
      if (rawLine.at(-1) === 0x0d) rawLine = rawLine.subarray(0, rawLine.length - 1);
      yield {
        text: rawLine.toString('utf8'),
        endOffset: combinedOffset + newline + 1,
        terminated: true,
      };
      lineStart = newline + 1;
      newline = combined.indexOf(0x0a, lineStart);
    }
    pending = Buffer.from(combined.subarray(lineStart));
    pendingOffset = combinedOffset + lineStart;
  }

  if (pending.length > 0) {
    yield {
      text: pending.toString('utf8'),
      endOffset: pendingOffset + pending.length,
      terminated: false,
    };
  }
}

async function durableTruncate(filePath: string, size: number): Promise<void> {
  const handle = await fs.open(filePath, 'r+');
  try {
    await handle.truncate(size);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function readLedger(directory: string, sessionId: string): Promise<ContextFabricEvent[]> {
  const segments = await listSegments(directory);
  const events: ContextFabricEvent[] = [];
  let previousHash = GENESIS_HASH;

  for (let segmentOffset = 0; segmentOffset < segments.length; segmentOffset += 1) {
    const segment = segments[segmentOffset];
    const filePath = path.join(directory, segment.name);
    const finalSegment = segmentOffset === segments.length - 1;
    let lastVerifiedOffset = 0;
    let tornFinalTail = false;

    for await (const line of readJsonlLines(filePath)) {
      if (!line.terminated) {
        if (!finalSegment) {
          throw new Error('Context Fabric ledger has an unterminated non-final record in ' + segment.name);
        }
        tornFinalTail = true;
        break;
      }
      if (!line.text.trim()) {
        lastVerifiedOffset = line.endOffset;
        continue;
      }
      let event: ContextFabricEvent;
      try {
        const parsed = JSON.parse(line.text) as unknown;
        event = verifyStoredEvent(parsed, sessionId, events.length + 1, previousHash);
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new Error('Context Fabric ledger has invalid JSON in ' + segment.name);
        }
        throw error;
      }
      events.push(event);
      previousHash = event.chainHash;
      lastVerifiedOffset = line.endOffset;
    }

    if (tornFinalTail) {
      await durableTruncate(filePath, lastVerifiedOffset);
    }
  }
  return events;
}

async function durableAppend(filePath: string, text: string): Promise<void> {
  const handle = await fs.open(filePath, 'a');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function atomicDurableWrite(filePath: string, text: string): Promise<void> {
  const temporary = filePath + '.' + process.pid + '.' + sha256(String(Date.now()) + Math.random()).slice(0, 12) + '.tmp';
  const handle = await fs.open(temporary, 'wx');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export interface ContextDeletionReplica { name: string; kind: 'local' | 'external'; path?: string; required?: boolean; }
export interface ContextDeletionRequest {
  deletionId: string; userDataDir: string; sessionId: string; scope: Record<string, unknown>;
  targetAtomIds?: string[]; allAtoms?: boolean; replicas: ContextDeletionReplica[]; policyVersion: string;
}
export interface ContextDeletionReceipt {
  deletionId: string; terminal: 'complete' | 'partial' | 'failed'; tombstoneRoot: string;
  replicas: Array<{ name: string; status: 'erased' | 'failed' | 'external_unverifiable'; proofHash?: string; completedAt?: string }>;
  receiptHash: string;
}
export interface ContextCutoverReceipt {
  state: 'shadow_verifying' | 'kernel_authoritative' | 'quarantined'; legacyRoot: string; importedRoot: string;
  rootsMatch: boolean; bypassWritersSealed: boolean; receiptHash: string;
}

function verifiedCutoverReceipt(value: unknown): ContextCutoverReceipt | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const receiptHash = typeof record.receiptHash === 'string' ? record.receiptHash : '';
  const { receiptHash: _ignored, ...body } = record;
  if (!/^[a-f0-9]{64}$/.test(receiptHash) || sha256(stableStringify(body)) !== receiptHash) return undefined;
  if (record.state !== 'shadow_verifying' && record.state !== 'kernel_authoritative' && record.state !== 'quarantined') return undefined;
  if (typeof record.legacyRoot !== 'string' || typeof record.importedRoot !== 'string'
    || typeof record.rootsMatch !== 'boolean' || typeof record.bypassWritersSealed !== 'boolean') return undefined;
  if (record.rootsMatch && record.legacyRoot !== record.importedRoot) return undefined;
  const expectedState: ContextCutoverReceipt['state'] = record.rootsMatch && record.bypassWritersSealed
    ? 'kernel_authoritative'
    : record.rootsMatch ? 'shadow_verifying' : 'quarantined';
  if (record.state !== expectedState) return undefined;
  return {
    state: record.state,
    legacyRoot: record.legacyRoot,
    importedRoot: record.importedRoot,
    rootsMatch: record.rootsMatch,
    bypassWritersSealed: record.bypassWritersSealed,
    receiptHash,
  };
}

function verifiedDeletionRecord(
  value: unknown,
  sessionId: string,
  fileName: string,
): { receipt: ContextDeletionReceipt; completedAtMs: number } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const stored = value as Record<string, unknown>;
  if (!stored.tombstone || typeof stored.tombstone !== 'object' || Array.isArray(stored.tombstone)
    || !stored.receipt || typeof stored.receipt !== 'object' || Array.isArray(stored.receipt)) return undefined;
  const tombstone = stored.tombstone as Record<string, unknown>;
  const receipt = stored.receipt as Record<string, unknown>;
  const deletionId = typeof tombstone.deletionId === 'string' ? tombstone.deletionId : '';
  const completedAt = optionalIso(tombstone.completedAt);
  const receiptHash = typeof receipt.receiptHash === 'string' ? receipt.receiptHash : '';
  const { receiptHash: _ignored, ...receiptBody } = receipt;
  if (!deletionId || !completedAt || tombstone.sessionHash !== sha256(sessionId)) return undefined;
  if (fileName !== `${sha256(deletionId)}.json`) return undefined;
  if (receipt.deletionId !== deletionId || receipt.tombstoneRoot !== sha256(stableStringify(tombstone))) return undefined;
  if (!/^[a-f0-9]{64}$/.test(receiptHash) || sha256(stableStringify(receiptBody)) !== receiptHash) return undefined;
  if (receipt.terminal !== 'complete' && receipt.terminal !== 'partial' && receipt.terminal !== 'failed') return undefined;
  if (!Array.isArray(receipt.replicas) || !receipt.replicas.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const replica = item as Record<string, unknown>;
    return typeof replica.name === 'string'
      && (replica.status === 'erased' || replica.status === 'failed' || replica.status === 'external_unverifiable')
      && (replica.proofHash === undefined || typeof replica.proofHash === 'string')
      && (replica.completedAt === undefined || Boolean(optionalIso(replica.completedAt)));
  })) return undefined;
  const replicas = receipt.replicas as ContextDeletionReceipt['replicas'];
  const expectedTerminal: ContextDeletionReceipt['terminal'] = replicas.some((item) => item.status === 'failed')
    ? 'failed'
    : replicas.some((item) => item.status === 'external_unverifiable') ? 'partial' : 'complete';
  if (receipt.terminal !== expectedTerminal) return undefined;
  return {
    receipt: {
      deletionId,
      terminal: expectedTerminal,
      tombstoneRoot: String(receipt.tombstoneRoot),
      replicas: replicas.map((item) => ({ ...item })),
      receiptHash,
    },
    completedAtMs: Date.parse(completedAt),
  };
}

export class ContextFabric {
  readonly directory: string;
  readonly sessionId: string;
  readonly sessionDirectory: string;
  readonly snapshotPath: string;
  readonly maxSegmentBytes: number;
  readonly now: () => number;
  snapshotAccepted = false;

  private events: ContextFabricEvent[];
  private receiptIndex = new Map<string, ContextFabricEventOf<'completed_tool_receipt'>>();
  private sourceEventIndex = new Map<string, ContextFabricEvent>();
  private segmentIndex = 1;
  private segmentBytes = 0;
  private projectionCache?: ContextFabricProjection;
  private projectionCacheAtMs = Number.NaN;
  private projectionCacheValidUntilMs = Number.NaN;
  private deliveryAtomsCache?: { projection: ContextFabricProjection; atoms: ContextDeliveryAtom[] };
  private lastDeletionReceipt?: ContextDeletionReceipt;
  private cutoverReceipt?: ContextCutoverReceipt;
  private closed = false;

  private constructor(options: ContextFabricOptions, events: ContextFabricEvent[]) {
    if (!options.directory) throw new Error('Context Fabric directory is required');
    if (!options.sessionId) throw new Error('Context Fabric sessionId is required');
    this.directory = path.resolve(options.directory);
    this.sessionId = options.sessionId;
    this.sessionDirectory = path.join(this.directory, safeSessionDirectoryName(options.sessionId));
    this.snapshotPath = path.join(this.sessionDirectory, SNAPSHOT_FILE);
    this.maxSegmentBytes = Math.max(
      MIN_SEGMENT_BYTES,
      Math.floor(options.maxSegmentBytes ?? DEFAULT_MAX_SEGMENT_BYTES),
    );
    this.now = options.now ?? Date.now;
    this.events = events;
    this.rebuildIndexes();
  }

  static async open(options: ContextFabricOptions): Promise<ContextFabric> {
    if (!options.directory) throw new Error('Context Fabric directory is required');
    if (!options.sessionId) throw new Error('Context Fabric sessionId is required');
    const sessionDirectory = path.join(
      path.resolve(options.directory),
      safeSessionDirectoryName(options.sessionId),
    );
    await fs.mkdir(sessionDirectory, { recursive: true });
    const events = await readLedger(sessionDirectory, options.sessionId);
    const fabric = new ContextFabric(options, events);
    const segments = await listSegments(sessionDirectory);
    const lastSegment = segments.at(-1);
    if (lastSegment) {
      fabric.segmentIndex = lastSegment.index;
      fabric.segmentBytes = (await fs.stat(path.join(sessionDirectory, lastSegment.name))).size;
    }
    await fabric.checkSnapshot();
    return fabric;
  }

  get eventCount(): number {
    return this.events.length;
  }

  get lastSeq(): number {
    return this.events.at(-1)?.seq ?? 0;
  }

                                                                                 
  get hasDurableContinuation(): boolean {
                                                                            
                                                                              
                                                      
    return this.events.some((event) =>
      event.kind === 'assistant_checkpoint'
      || event.kind === 'completed_tool_receipt');
  }

  createProofBinding(obligationId: string, scope: string): ContextProofBinding {
    const projection = this.project();
    const obligation = projection.proofObligations.find((item) =>
      item.obligationId === obligationId && item.scope === scope);
    if (!obligation) throw new Error('Context Fabric proof obligation is missing or inactive');
    return {
      obligationId,
      scope,
      governanceRoot: obligation.governanceRoot,
      supportRoot: obligation.supportRoot,
      frontier: projection.frontier,
      policyEpoch: obligation.policyEpoch,
    };
  }

  assessCompletion(input: { dependentEventIds?: readonly string[]; scope?: string } = {}): CompletionAssessment {
    return assessDependentCompletion(this.sessionId, this.events, this.project(), input);
  }

  assertDependenciesReady(input: { dependentEventIds?: readonly string[]; scope?: string } = {}): CompletionAssessment {
    const assessment = this.assessCompletion(input);
    if (!assessment.ready) {
      throw new Error(`Context Fabric dependent completion/action blocked (${assessment.blockers.map((item) => item.kind).join(', ')})`);
    }
    return assessment;
  }

  private validateCandidate(event: ContextFabricEvent, preceding: readonly ContextFabricEvent[]): void {
    const all = [...preceding, event];
    const currentProjection = projectEvents(this.sessionId, preceding, new Date(this.now()).toISOString());
    const currentCausal = deriveCausalState(preceding, this.now());
    const support = supportEdgesOf(event);
    if (support.length > 0) {
      if (!event.identity || event.trust !== 'trusted') {
        throw new Error('Context Fabric supported atoms require explicit trusted identity');
      }
      for (const edge of support) {
        const parent = preceding.find((item) => item.id === edge.parentEventId);
        if (!parent) throw new Error('Context Fabric support parent does not exist');
        if (parent.contentHash !== edge.parentContentHash) throw new Error('Context Fabric support parent hash mismatch');
        if (parent.trust !== 'trusted') throw new Error('Context Fabric support parent is not explicitly trusted');
        if (!compatibleSupportIdentity(event, parent)) throw new Error('Context Fabric support identity is foreign or stale');
        if (!compatibleSupportScope(event, parent)) throw new Error('Context Fabric support scope is incompatible');
        if (currentCausal.inactive.has(parent.id)) throw new Error('Context Fabric support parent is inactive');
        const fanOut = preceding.filter((item) => supportEdgesOf(item).some((candidate) => candidate.parentEventId === parent.id)).length;
        if (fanOut >= CONTEXT_SUPPORT_LIMITS.maxFanOut) {
          throw new Error(`Context Fabric support fan-out exceeds ${CONTEXT_SUPPORT_LIMITS.maxFanOut}`);
        }
      }
      const depth = supportDepth(all, event);
      if (depth > CONTEXT_SUPPORT_LIMITS.maxDepth) {
        throw new Error(`Context Fabric support depth exceeds ${CONTEXT_SUPPORT_LIMITS.maxDepth}`);
      }
    }

    if (event.kind === 'support_invalidation') {
      if (!event.identity || event.trust !== 'trusted'
        || (event.provenance.actor !== 'system' && event.provenance.actor !== 'user')) {
        throw new Error('Context Fabric support invalidation requires trusted host/operator authority');
      }
      for (const targetId of event.data.targetEventIds) {
        const target = preceding.find((item) => item.id === targetId);
        if (!target) throw new Error('Context Fabric support invalidation target does not exist');
        if (!compatibleSupportIdentity(event, target) || !compatibleSupportScope(event, target)) {
          throw new Error('Context Fabric support invalidation target is outside its identity/scope');
        }
      }
    }

    if (event.kind === 'proof_obligation') {
      if (!event.identity || event.trust !== 'trusted' || event.scope !== event.data.scope || support.length === 0) {
        throw new Error('Context Fabric proof obligations require trusted identity, matching scope, and support');
      }
      const resolutionRequested = event.data.verifierReceiptIds.length > 0 || Boolean(event.data.waiverApprovalReceiptId);
      if (resolutionRequested && event.provenance.actor !== 'system') {
        throw new Error('Context Fabric proof resolution is host-derived, not model/free-text state');
      }
      const current = currentProjection.proofObligations.find((item) =>
        item.obligationId === event.data.obligationId && item.scope === event.data.scope);
      if (resolutionRequested && !current) throw new Error('Context Fabric proof resolution has no open obligation');
      if (current && resolutionRequested) {
        const sameDefinition = current.statement === event.data.statement
          && current.required === event.data.required
          && stableStringify(current.support) === stableStringify(support)
          && current.policyEpoch === event.identity.policyEpoch;
        if (!sameDefinition) throw new Error('Context Fabric proof resolution changed its bound definition');
      }
      for (const receiptId of event.data.verifierReceiptIds) {
        const receipt = preceding.find((item) => item.id === receiptId);
        if (!receipt || receipt.kind !== 'completed_tool_receipt' || receipt.data.status !== 'completed'
          || !receipt.data.verifier || !current
          || !proofBindingMatches(receipt.data.verifier, current, preceding, receipt.seq)) {
          throw new Error('Context Fabric verifier receipt is missing, failed, foreign, or stale');
        }
      }
      if (event.data.waiverApprovalReceiptId) {
        const approval = preceding.find((item) => item.id === event.data.waiverApprovalReceiptId);
        if (!approval || approval.kind !== 'operator_approval_receipt' || !current
          || !proofBindingMatches(approval.data, current, preceding, approval.seq)
          || approval.trust !== 'trusted' || approval.provenance.actor !== 'user'
          || approval.identity?.actorKind !== 'operator') {
          throw new Error('Context Fabric waiver requires a bound durable operator approval receipt');
        }
      }
    }

    if (event.kind === 'completed_tool_receipt' && event.data.verifier) {
      const binding = event.data.verifier;
      const obligation = currentProjection.proofObligations.find((item) =>
        item.obligationId === binding.obligationId && item.scope === binding.scope);
      if (!obligation || event.data.status !== 'completed' || event.provenance.actor !== 'tool'
        || !event.identity || event.trust !== 'trusted'
        || !proofBindingMatches(binding, obligation, preceding, event.seq)
        || stableStringify(binding.frontier) !== stableStringify(currentProjection.frontier)) {
        throw new Error('Context Fabric verifier receipt binding is invalid, foreign, failed, or stale');
      }
    }

    if (event.kind === 'operator_approval_receipt') {
      const obligation = currentProjection.proofObligations.find((item) =>
        item.obligationId === event.data.obligationId && item.scope === event.data.scope);
      if (!obligation || event.provenance.actor !== 'user' || event.trust !== 'trusted'
        || !event.identity || event.identity.actorKind !== 'operator'
        || event.identity.actorId !== event.data.approvedBy
        || !proofBindingMatches(event.data, obligation, preceding, event.seq)
        || stableStringify(event.data.frontier) !== stableStringify(currentProjection.frontier)) {
        throw new Error('Context Fabric operator approval receipt is invalid, foreign, or stale');
      }
    }

    if (event.kind === 'assistant_checkpoint' && event.provenance.source === 'terminal-completed' && support.length > 0) {
      const assessment = assessDependentCompletion(this.sessionId, preceding, currentProjection, {
        dependentEventIds: support.map((edge) => edge.parentEventId),
        scope: event.scope,
      });
      if (!assessment.ready) throw new Error('Context Fabric dependent completion is blocked by unresolved proof state');
    }
  }

  async append<K extends ContextFabricEventKind>(
    input: ContextFabricEventInput<K>,
  ): Promise<ContextFabricEventOf<K>> {
    const [event] = await this.appendMany([input]);
    return event as ContextFabricEventOf<K>;
  }

  async appendMany(
    inputs: readonly ContextFabricEventInput[],
  ): Promise<ContextFabricEvent[]> {
    if (this.closed) throw new Error('Context Fabric is closed');
    if (inputs.length === 0) return [];
    return this.enqueue(async () => {
      if (this.closed) throw new Error('Context Fabric is closed');
      await this.reloadLedgerState();
      const output: ContextFabricEvent[] = [];
      const fresh: ContextFabricEvent[] = [];
      const pendingReceipts = new Map(this.receiptIndex);
      const pendingSourceEvents = new Map(this.sourceEventIndex);
      let previousHash = this.events.at(-1)?.chainHash ?? GENESIS_HASH;

      for (const input of inputs) {
        const requestId = boundedOptionalText(input.requestId, MAX_ID_TEXT);
        const toolCallId = boundedOptionalText(input.toolCallId, MAX_ID_TEXT);
        if (input.kind === 'completed_tool_receipt') {
          if (!requestId || !toolCallId) {
            throw new Error('Completed tool receipts require requestId and toolCallId');
          }
          const rawIdentityHash = boundedOptionalText((input.data as { toolIdentityHash?: unknown }).toolIdentityHash, 128) ?? '';
          const existing = pendingReceipts.get(receiptKey(requestId, toolCallId, rawIdentityHash));
          if (existing) {
            const candidate = normalizeData(
              'completed_tool_receipt',
              input.data as ContextFabricInputDataMap['completed_tool_receipt'],
            );
            if (stableStringify(existing.data) !== stableStringify(candidate)) {
              throw new Error('Context Fabric completed receipt identity/content collision');
            }
            output.push(existing);
            continue;
          }
        }
        const provenance = normalizeProvenance(input.provenance);
        const identity = normalizeIdentity(input.identity);
        if (identity && requestId && identity.requestId !== requestId) {
          throw new Error('Context Fabric identity.requestId does not match event requestId');
        }
        if (identity && toolCallId && identity.toolCallId !== toolCallId) {
          throw new Error('Context Fabric identity.toolCallId does not match event toolCallId');
        }
        const scope = boundedOptionalText(input.scope, 256);
        const sourceKey = sourceIndexKey(input.kind, provenance, identity, scope);
        const existingSourceEvent = sourceKey ? pendingSourceEvents.get(sourceKey) : undefined;
        const sourceTime = input.sourceTime === undefined && existingSourceEvent
          ? existingSourceEvent.sourceTime
          : requiredIso(input.sourceTime, this.now());
        const expiresAt = optionalIso(input.expiresAt);
        const data = normalizeData(input.kind, input.data);
        const support = normalizeSupport(input.support);
        const correctionTargets = input.kind === 'correction'
          ? (data as CorrectionData).targetEventIds
          : [];
        const supersedes = [...new Set([
          ...(input.supersedes ?? []).map((target) => boundedText(target, MAX_ID_TEXT)).filter(Boolean),
          ...correctionTargets,
        ])].slice(0, MAX_EVENT_LIST);
        const trust = input.trust ?? input.producerTrust;
        if (trust !== undefined && trust !== 'trusted' && trust !== 'untrusted' && trust !== 'quarantined') {
          throw new Error('Context Fabric trust must be trusted, untrusted, or quarantined');
        }
        const normalized = {
          kind: input.kind,
          sourceTime,
          ...(requestId ? { requestId } : {}),
          ...(toolCallId ? { toolCallId } : {}),
          ...(identity ? { identity } : {}),
          ...(trust ? { trust } : {}),
          provenance,
          supersedes,
          ...(support.length ? { support } : {}),
          ...(scope ? { scope } : {}),
          ...(expiresAt ? { expiresAt } : {}),
          confidence: confidence(input.confidence),
          data,
        };
        const contentHash = sha256(stableStringify(eventContentPayload(normalized)));
        if (existingSourceEvent) {
          if (existingSourceEvent.contentHash !== contentHash) {
            throw new Error('Context Fabric atom identity/content collision for sourceEventId');
          }
          output.push(existingSourceEvent);
          continue;
        }
        const seq = this.events.length + fresh.length + 1;
        const id = eventId(this.sessionId, seq, contentHash, previousHash);
        const chainHash = sha256(previousHash + ':' + id + ':' + contentHash);
        const event = {
          schemaVersion: CONTEXT_FABRIC_SCHEMA_VERSION,
          id,
          seq,
          sessionId: this.sessionId,
          ...normalized,
          contentHash,
          previousHash,
          chainHash,
        } as ContextFabricEvent;
        this.validateCandidate(event, [...this.events, ...fresh]);
        output.push(event);
        fresh.push(event);
        previousHash = chainHash;
        if (event.kind === 'completed_tool_receipt' && event.requestId && event.toolCallId) {
          pendingReceipts.set(receiptKey(event.requestId, event.toolCallId, event.data.toolIdentityHash ?? ''), event);
        }
        if (sourceKey) pendingSourceEvents.set(sourceKey, event);
      }

      await this.persistFreshEvents(fresh);
      return output;
    });
  }

  project(asOf?: string): ContextFabricProjection {
    const explicitAsOf = optionalIso(asOf);
    const effectiveAsOf = explicitAsOf ?? new Date(this.now()).toISOString();
    const effectiveAsOfMs = Date.parse(effectiveAsOf);
    if (this.projectionCache?.asOf === effectiveAsOf) return this.projectionCache;
    if (!explicitAsOf && this.projectionCache
      && effectiveAsOfMs >= this.projectionCacheAtMs
      && effectiveAsOfMs < this.projectionCacheValidUntilMs) return this.projectionCache;
    const projection = projectEvents(this.sessionId, this.events, effectiveAsOf);
    this.projectionCache = projection;
    this.projectionCacheAtMs = effectiveAsOfMs;
    this.projectionCacheValidUntilMs = nextProjectionExpiryMs(this.events, effectiveAsOfMs);
    return projection;
  }

  compileProviderView(input: ProviderViewInput): ProviderView {
    return compileContextFabricView(this.project(), this.events, input);
  }

  listDeliveryAtoms(): ContextDeliveryAtom[] {
    const projection = this.project();
    if (this.deliveryAtomsCache?.projection === projection) return [...this.deliveryAtomsCache.atoms];
    const atoms: ContextDeliveryAtom[] = sourceAtoms(this.events.filter((event) => event.kind !== 'provider_cursor'), projection).map((atom) => ({
      atomIdHash: sha256(atom.atomId),
      eventId: atom.eventId,
      seq: atom.seq,
      kind: atom.kind,
      contentHash: atom.contentHash,
      sourceHash: atom.sourceHash,
      contentJson: atom.contentJson,
      retrievalHandle: `context://sha256/${atom.contentHash}`,
      state: atom.inactiveReason || atom.poisonState ? 'inactive' : 'active',
      ...(atom.inactiveReason ? { reasonCode: atom.inactiveReason } : {}),
      ...(atom.poisonState ? { reasonCode: 'producer_quarantined' } : {}),
    }));
    this.deliveryAtomsCache = { projection, atoms };
    return [...atoms];
  }

  retrieveAtom(handle: string | { atomId?: string; retrievalHandle?: string; scope?: unknown }): ContextFabricEvent {
    const atomId = typeof handle === 'object' ? handle.atomId : undefined;
    const retrievalHandle = typeof handle === 'string' ? handle : handle.retrievalHandle;
    let event = atomId ? this.events.find((item) => item.id === atomId) : undefined;
    if (!event && retrievalHandle) {
      const match = /^context:\/\/sha256\/([a-f0-9]{64})$/i.exec(retrievalHandle);
      if (!match) throw new Error('Context Fabric retrieval handle is invalid or unauthorized');
      const atom = sourceAtoms(this.events, this.project()).find((item) => item.contentHash === match[1].toLowerCase());
      event = atom ? this.events.find((item) => item.id === atom.eventId) : undefined;
    }
    if (!event) throw new Error('Context Fabric atom is deleted, tombstoned, erased, or not found');
    if (typeof handle === 'object' && handle.scope && event.identity) {
      const scope = handle.scope as Record<string, unknown>;
      for (const key of ['workspaceId', 'sessionLineageId', 'branchId', 'policyEpoch'] as const) {
        if (scope[key] !== undefined && scope[key] !== event.identity[key]) {
          throw new Error('Context Fabric retrieval scope is unauthorized or stale');
        }
      }
    }
    return event;
  }

  async inspectContext(input: { sessionId?: string; consumer?: ContextConsumerIdentity; budget?: number } = {}): Promise<Record<string, unknown>> {
    if (input.sessionId && input.sessionId !== this.sessionId) throw new Error('Context Inspector session mismatch');
    const projection = this.project();
    const view = this.compileProviderView({
      profile: input.consumer?.provider ?? 'openai', budget: Math.max(256, input.budget ?? 1024), consumer: input.consumer,
    });
    const receipt = view.conservationReceipt;
    const partition = (name: keyof ConservationReceipt['partition']) => {
      const source = receipt.partition[name];
      return { count: source.count, root: source.root, byReason: source.byReason, atoms: source.atoms.map((atom) => ({
        atomIdHash: atom.atomIdHash, kind: atom.kind, disposition: atom.disposition,
        sourceHash: atom.sourceHash, retrievalHandle: atom.retrievalHandle, reasonCode: atom.reasonCode,
        poisonState: atom.poisonState,
      })) };
    };
    let deliveryState: 'not_prepared' | 'prepared' | 'acked' = 'not_prepared';
    let acceptedAt: string | undefined;
    let requestIdHash = input.consumer ? sha256(input.consumer.requestId) : undefined;
    if (input.consumer) {
      const consumerHash = contextConsumerLineageKey(input.consumer);
      try {
        const accepted = JSON.parse(await fs.readFile(path.join(this.sessionDirectory, 'deliveries', 'consumers', `${consumerHash}.json`), 'utf8')) as Record<string, unknown>;
        deliveryState = 'acked';
        acceptedAt = optionalIso(accepted.acceptedAt);
        if (typeof accepted.requestIdHash === 'string') requestIdHash = accepted.requestIdHash;
      } catch {
        try {
          const preparedDir = path.join(this.sessionDirectory, 'deliveries', 'prepared');
          for (const name of await fs.readdir(preparedDir)) {
            const prepared = JSON.parse(await fs.readFile(path.join(preparedDir, name), 'utf8')) as Record<string, unknown>;
            if (stableStringify(prepared.consumer) === stableStringify(input.consumer)) {
              deliveryState = 'prepared';
              if (typeof prepared.requestId === 'string') requestIdHash = sha256(prepared.requestId);
              break;
            }
          }
        } catch {}
      }
    }
    const effectCounts = { intent: 0, dispatched: 0, success: 0, failed: 0, unknown: 0 };
    const unknownHandles: string[] = [];
    try {
      for (const name of await fs.readdir(path.join(this.sessionDirectory, 'effects'))) {
        const effect = JSON.parse(await fs.readFile(path.join(this.sessionDirectory, 'effects', name), 'utf8')) as Record<string, unknown>;
        const state = String(effect.state ?? '');
        if (state in effectCounts) effectCounts[state as keyof typeof effectCounts] += 1;
        if (state === 'unknown' || state === 'dispatched') unknownHandles.push(`effect://sha256/${sha256(name)}`);
      }
    } catch {}
    if (!this.cutoverReceipt) {
      try {
        const stored = JSON.parse(await fs.readFile(path.join(this.sessionDirectory, 'cutover-v1.json'), 'utf8')) as unknown;
        this.cutoverReceipt = verifiedCutoverReceipt(stored);
      } catch {}
    }
    if (!this.lastDeletionReceipt) {
      try {
        let newest: { receipt: ContextDeletionReceipt; completedAtMs: number } | undefined;
        for (const name of (await fs.readdir(path.join(this.sessionDirectory, 'deletions'))).sort()) {
          const stored = JSON.parse(await fs.readFile(path.join(this.sessionDirectory, 'deletions', name), 'utf8')) as unknown;
          const candidate = verifiedDeletionRecord(stored, this.sessionId, name);
          if (candidate && (!newest || candidate.completedAtMs > newest.completedAtMs
            || (candidate.completedAtMs === newest.completedAtMs && candidate.receipt.deletionId > newest.receipt.deletionId))) {
            newest = candidate;
          }
        }
        this.lastDeletionReceipt = newest?.receipt;
      } catch {}
    }
    const consumer = input.consumer ? {
      workspaceId: input.consumer.workspaceId, sessionId: this.sessionId, branchId: input.consumer.branchId,
      agentId: input.consumer.actorId, consumerId: input.consumer.consumerId, provider: input.consumer.provider,
      accountHash: input.consumer.accountHash, threadHash: input.consumer.threadHash, generation: input.consumer.generation,
      model: input.consumer.model, workerId: input.consumer.workerId ?? undefined,
      workerAttemptId: input.consumer.workerAttemptId ?? undefined, policyEpoch: input.consumer.policyEpoch,
      deliveryState, ...(acceptedAt ? { acceptedAt } : {}), ...(requestIdHash ? { requestIdHash } : {}), providerInternalized: 'unknowable',
    } : undefined;
    return {
      schemaVersion: 2,
      status: projection.poisonedAtoms.length > 0 ? 'quarantined' : projection.eventCount > 0 ? 'ready' : 'empty',
      sessionId: this.sessionId, generatedAt: new Date(this.now()).toISOString(),
      frontier: { seq: projection.lastSeq, chainHash: projection.chainHash, truthRoot: projection.truthRoot, projectionEpoch: input.consumer?.projectionEpoch, canonical: true },
      ...(consumer ? { consumer } : {}),
      semanticFloor: { state: 'satisfied', required: receipt.semanticFloor.required, missing: [] },
      budget: { model: input.consumer?.model, tokenizer: 'provider-native', hardTokens: view.budget, usedTokens: view.estimatedTokens },
      partitions: { included: partition('included'), omittedRecoverable: partition('omittedRecoverable'), inactive: partition('inactive'), erased: partition('erased') },
      transformations: [{ id: receipt.transform.id, version: receipt.transform.version, inputRoot: receipt.transform.inputRoot, outputHash: receipt.transform.outputHash }],
      corrections: projection.supersession.edges.map((edge) => ({ correctionHash: sha256(edge.supersedingEventId), targetHash: sha256(edge.targetEventId), state: 'active' })),
      conflicts: projection.unresolvedConflicts.map((item) => ({ conflictHash: sha256(stableStringify(item)), memberHashes: item.eventIds.map(sha256), state: 'unresolved' })),
      effects: {
        intents: effectCounts.intent, dispatched: effectCounts.dispatched,
        succeeded: Math.max(effectCounts.success, projection.executedReceipts.filter((item) => item.status === 'completed').length),
        failed: Math.max(effectCounts.failed, projection.executedReceipts.filter((item) => item.status === 'failed').length),
        unknown: effectCounts.unknown + effectCounts.dispatched,
        ...(unknownHandles.length ? { unknownHandles } : {}),
        replayPolicy: unknownHandles.length ? 'blocked_pending_reconciliation' : 'receipt_guarded',
      },
      poison: { quarantinedCount: projection.poisonedAtoms.length, producerHashes: projection.poisonedAtoms.map((item) => item.producerHash) },
      proof: {
        obligations: projection.proofObligations.map((item) => ({
          obligationId: item.obligationId, scope: item.scope, required: item.required,
          status: item.status, blockerCodes: item.blockerCodes,
          supportRoot: item.supportRoot, governanceRoot: item.governanceRoot,
        })),
        completionAssessment: projection.completionAssessment,
      },
      deletion: this.lastDeletionReceipt ? { terminal: this.lastDeletionReceipt.terminal, tombstoneRoot: this.lastDeletionReceipt.tombstoneRoot, replicas: this.lastDeletionReceipt.replicas.map((item) => ({ store: item.name, status: item.status, proofHash: item.proofHash, completedAt: item.completedAt })) } : { terminal: 'none', replicas: [] },
      cutover: this.cutoverReceipt ?? { state: 'legacy_authoritative' },
    };
  }

  async compact(_input?: { reason?: string; epoch?: number }): Promise<string> { return this.writeSnapshot(); }

  async commitShadowCutover(input: { legacyRoot: string; importedRoot: string; bypassWritersSealed: boolean }): Promise<ContextCutoverReceipt> {
    const canonicalRoot = this.project().truthRoot;
    const rootsMatch = input.legacyRoot === input.importedRoot && input.importedRoot === canonicalRoot;
    const state = rootsMatch && input.bypassWritersSealed ? 'kernel_authoritative' : rootsMatch ? 'shadow_verifying' : 'quarantined';
    const body = { state, ...input, rootsMatch } as Omit<ContextCutoverReceipt, 'receiptHash'>;
    const receipt = { ...body, receiptHash: sha256(stableStringify(body)) };
    await atomicDurableWrite(path.join(this.sessionDirectory, 'cutover-v1.json'), stableStringify(receipt) + '\n');
    this.cutoverReceipt = receipt;
    return receipt;
  }

  async commitDeletion(input: ContextDeletionRequest): Promise<{ deletionReceipt: ContextDeletionReceipt }> {
    if (input.sessionId !== this.sessionId) throw new Error('Context Fabric deletion session mismatch');
    return this.enqueue(async () => {
      await this.reloadLedgerState();
      if (input.allAtoms !== true && (!input.targetAtomIds || input.targetAtomIds.length === 0)) {
        throw new Error('Context Fabric deletion requires targetAtomIds or explicit allAtoms');
      }
      const targetIds = new Set((input.allAtoms === true ? this.events.map((event) => event.id) : input.targetAtomIds ?? []).map(String));
                                                                                                   
      const retained = this.events.filter((event) => !targetIds.has(event.id));
      if (retained.length > 0) {
        throw new Error('Context Fabric partial deletion is unavailable until causal references and every derivative can be remapped atomically');
      }
      const rebuilt: ContextFabricEvent[] = [];
      let previousHash = GENESIS_HASH;
      for (const source of retained) {
        const seq = rebuilt.length + 1;
        const contentHash = sha256(stableStringify(eventContentPayload(source)));
        const id = eventId(this.sessionId, seq, contentHash, previousHash);
        const chainHash = sha256(previousHash + ':' + id + ':' + contentHash);
        rebuilt.push({ ...source, seq, id, contentHash, previousHash, chainHash } as ContextFabricEvent);
        previousHash = chainHash;
      }
      for (const segment of await listSegments(this.sessionDirectory)) {
        await fs.unlink(path.join(this.sessionDirectory, segment.name)).catch(() => undefined);
      }
      await fs.unlink(this.snapshotPath).catch(() => undefined);
      for (const sidecar of ['receipts', 'effects', 'deliveries']) {
        await fs.rm(path.join(this.sessionDirectory, sidecar), { recursive: true, force: true });
      }
      this.events = [];
      this.segmentIndex = 1;
      this.segmentBytes = 0;
      this.projectionCache = undefined;
      this.rebuildIndexes();
      await this.persistFreshEvents(rebuilt);

      const root = path.resolve(input.userDataDir);
      const completedAt = new Date(this.now()).toISOString();
      const replicas: ContextDeletionReceipt['replicas'] = [];
      for (const replica of input.replicas) {
        if (replica.kind === 'external') {
          replicas.push({ name: replica.name, status: 'external_unverifiable' });
          continue;
        }
        try {
          if (!replica.path) throw new Error('local replica path missing');
          const target = path.resolve(replica.path);
          const relative = path.relative(root, target);
          if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('replica path leaves deletion root');
          await fs.rm(target, { recursive: true, force: true });
          replicas.push({ name: replica.name, status: 'erased', proofHash: sha256(stableStringify({ deletionId: input.deletionId, name: replica.name, target })), completedAt });
        } catch {
          replicas.push({ name: replica.name, status: 'failed', completedAt });
        }
      }
      const terminal: ContextDeletionReceipt['terminal'] = replicas.some((item) => item.status === 'failed')
        ? 'failed'
        : replicas.some((item) => item.status === 'external_unverifiable') ? 'partial' : 'complete';
      const tombstone = {
        deletionId: boundedText(input.deletionId, MAX_ID_TEXT), sessionHash: sha256(this.sessionId),
        scopeHash: sha256(stableStringify(input.scope)), targetAtomHashes: [...targetIds].map(sha256),
        policyVersion: boundedText(input.policyVersion, 128), completedAt,
      };
      const receiptBody: Omit<ContextDeletionReceipt, 'receiptHash'> = {
        deletionId: tombstone.deletionId, terminal, tombstoneRoot: sha256(stableStringify(tombstone)), replicas,
      };
      const receipt: ContextDeletionReceipt = { ...receiptBody, receiptHash: sha256(stableStringify(receiptBody)) };
      const deletionDir = path.join(this.sessionDirectory, 'deletions');
      await fs.mkdir(deletionDir, { recursive: true });
      await atomicDurableWrite(path.join(deletionDir, `${sha256(input.deletionId)}.json`), stableStringify({ tombstone, receipt }) + '\n');
      this.lastDeletionReceipt = receipt;
      return { deletionReceipt: receipt };
    });
  }

  lookupCompletedToolReceipt(
    requestId: string,
    toolCallId: string,
    toolIdentityHash = '',
  ): ContextFabricEventOf<'completed_tool_receipt'> | undefined {
    return this.receiptIndex.get(receiptKey(requestId, toolCallId, toolIdentityHash))
      ?? this.receiptIndex.get(receiptKey(requestId, toolCallId));
  }

  async writeSnapshot(): Promise<string> {
    if (this.closed) throw new Error('Context Fabric is closed');
    return this.enqueue(async () => {
      await this.reloadLedgerState();
      const projection = this.project();
      const body: SnapshotBody = {
        schemaVersion: CONTEXT_FABRIC_SCHEMA_VERSION,
        sessionId: this.sessionId,
        eventCount: this.events.length,
        lastSeq: projection.lastSeq,
        chainHash: projection.chainHash,
        truthHash: projection.truthHash,
        projection,
      };
      const envelope: SnapshotEnvelope = {
        ...body,
        snapshotHash: sha256(stableStringify(body)),
      };
      await atomicDurableWrite(this.snapshotPath, stableStringify(envelope) + '\n');
      this.snapshotAccepted = true;
      return this.snapshotPath;
    });
  }

  async close(): Promise<void> {
    const tail = SESSION_WRITE_TAILS.get(this.sessionDirectory);
    if (tail) await tail;
    this.closed = true;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const previous = SESSION_WRITE_TAILS.get(this.sessionDirectory) ?? Promise.resolve();
    const run = previous.then(operation);
    const settled = run.then(() => undefined, () => undefined);
    SESSION_WRITE_TAILS.set(this.sessionDirectory, settled);
    void settled.then(() => {
      if (SESSION_WRITE_TAILS.get(this.sessionDirectory) === settled) {
        SESSION_WRITE_TAILS.delete(this.sessionDirectory);
      }
    });
    return run;
  }

  private async reloadLedgerState(): Promise<void> {
    const observedSegments = await listSegments(this.sessionDirectory);
    const observedLastSegment = observedSegments.at(-1);
    const observedIndex = observedLastSegment?.index ?? 1;
    const observedBytes = observedLastSegment
      ? (await fs.stat(path.join(this.sessionDirectory, observedLastSegment.name))).size
      : 0;
    if (observedIndex === this.segmentIndex && observedBytes === this.segmentBytes) return;

    const previousCount = this.events.length;
    const previousChainHash = this.events.at(-1)?.chainHash ?? GENESIS_HASH;
    const reloaded = await readLedger(this.sessionDirectory, this.sessionId);
    this.events = reloaded;
    this.rebuildIndexes();
    this.projectionCache = undefined;
    this.segmentIndex = 1;
    this.segmentBytes = 0;
    const reloadedSegments = await listSegments(this.sessionDirectory);
    const reloadedLastSegment = reloadedSegments.at(-1);
    if (reloadedLastSegment) {
      this.segmentIndex = reloadedLastSegment.index;
      this.segmentBytes = (await fs.stat(
        path.join(this.sessionDirectory, reloadedLastSegment.name),
      )).size;
    }
    const chainHash = reloaded.at(-1)?.chainHash ?? GENESIS_HASH;
    if (previousCount !== reloaded.length || previousChainHash !== chainHash) {
      this.snapshotAccepted = false;
    }
  }

  private async persistFreshEvents(events: readonly ContextFabricEvent[]): Promise<void> {
    if (events.length === 0) return;
    let index = this.segmentIndex;
    let bytes = this.segmentBytes;
    let batch = '';
    let batchEvents: ContextFabricEvent[] = [];

    const flush = async (): Promise<void> => {
      if (!batch) return;
      await durableAppend(path.join(this.sessionDirectory, segmentName(index)), batch);
      bytes += Buffer.byteLength(batch, 'utf8');
      this.events.push(...batchEvents);
      for (const event of batchEvents) {
        this.indexReceipt(event);
        this.indexSourceEvent(event);
      }
      this.projectionCache = undefined;
      this.segmentIndex = index;
      this.segmentBytes = bytes;
      batch = '';
      batchEvents = [];
    };

    for (const event of events) {
      const line = stableStringify(event) + '\n';
      const lineBytes = Buffer.byteLength(line, 'utf8');
      if (batch && bytes + Buffer.byteLength(batch, 'utf8') + lineBytes > this.maxSegmentBytes) {
        await flush();
      }
      if (!batch && bytes > 0 && bytes + lineBytes > this.maxSegmentBytes) {
        index += 1;
        bytes = 0;
      }
      batch += line;
      batchEvents.push(event);
    }
    await flush();
  }

  private rebuildIndexes(): void {
    this.receiptIndex.clear();
    this.sourceEventIndex.clear();
    for (const event of this.events) {
      this.indexReceipt(event);
      this.indexSourceEvent(event);
    }
  }

  private indexReceipt(event: ContextFabricEvent): void {
    if (event.kind !== 'completed_tool_receipt' || !event.requestId || !event.toolCallId) return;
    const key = receiptKey(event.requestId, event.toolCallId, event.data.toolIdentityHash ?? '');
    if (!this.receiptIndex.has(key)) this.receiptIndex.set(key, event);
  }

  private indexSourceEvent(event: ContextFabricEvent): void {
    const key = sourceIndexKey(event.kind, event.provenance, event.identity, event.scope);
    if (!key) return;
    if (!this.sourceEventIndex.has(key)) this.sourceEventIndex.set(key, event);
  }

  private async checkSnapshot(): Promise<void> {
    this.snapshotAccepted = false;
    let parsed: SnapshotEnvelope;
    try {
      parsed = JSON.parse(await fs.readFile(this.snapshotPath, 'utf8')) as SnapshotEnvelope;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== 'object' || typeof parsed.snapshotHash !== 'string') return;
    const { snapshotHash, ...body } = parsed;
    if (sha256(stableStringify(body)) !== snapshotHash) return;
    const projection = this.project();
    if (
      body.schemaVersion !== CONTEXT_FABRIC_SCHEMA_VERSION
      || body.sessionId !== this.sessionId
      || body.eventCount !== this.events.length
      || body.lastSeq !== projection.lastSeq
      || body.chainHash !== projection.chainHash
      || body.truthHash !== projection.truthHash
      || body.projection?.truthHash !== projection.truthHash
    ) {
      return;
    }
    this.snapshotAccepted = true;
  }
}
