   
                                       
  
                                                                              
                                                                                
                                                                                
                                                                              
                                                                         
                                                                               
                                   
  
                                                                             
                                                                               
                                                                             
                                                                              
                                                                                
                                                                                  
  
                                                       
                                              
                                                                              
                                                                               
                                                                                
                                                              
                                                                              
                                                                 
                                                                            
                                                                              
                                                           
   

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { atomicReplaceFileSync } from './durableFs.js';

// ---------------------------------------------------------------------------
//                     
// ---------------------------------------------------------------------------

                                                                        
export const EFFECT_GATEWAY_CORE_SHADOW_FLAG = 'effectGateway.coreShadowV1';

                                                                          
export const EFFECT_GATEWAY_CORE_SHADOW_DEFAULT = false;

                                                                                     
export const EFFECT_GATEWAY_CORE_SHADOW_ENV = 'APEX_EFFECT_GATEWAY_CORE_SHADOW_V1';

                                                              
export const PILOT_SINK_ID = 'render_panel';

                                                                                        
export const EFFECT_GATEWAY_LIMITS = {
                                                                            
  maxOpenIntents: 512,
                                                                                  
  maxTransitionBytesPerIntent: 64 * 1024,
                                                                                      
  maxRetainedReceiptsPerIntent: 64,
                                                                    
  maxRetainedSettledIntents: 2_048,
                                                       
  maxProviderIdsPerIntent: 16,
                                                                     
  maxCanonicalFieldBytes: 4_096,
                                                             
  maxReasonBytes: 512,
} as const;

let flagOverride: boolean | null = null;

                                                                               
export function setEffectGatewayCoreShadowEnabled(value: boolean | null): void {
  flagOverride = value;
}

export function isEffectGatewayCoreShadowEnabled(): boolean {
  if (flagOverride !== null) return flagOverride;
  if (process.env[EFFECT_GATEWAY_CORE_SHADOW_ENV] === '1') return true;
  return EFFECT_GATEWAY_CORE_SHADOW_DEFAULT;
}

const disabledSinks = new Set<string>();

                                                                                 
export function setSinkShadowEnabled(sinkId: string, enabled: boolean): void {
  if (enabled) disabledSinks.delete(sinkId);
  else disabledSinks.add(sinkId);
}

export function isSinkShadowEnabled(sinkId: string): boolean {
  return isEffectGatewayCoreShadowEnabled() && !disabledSinks.has(sinkId);
}

// ---------------------------------------------------------------------------
//                  
// ---------------------------------------------------------------------------

export type EffectStateName =
  | 'proposed'
  | 'authorized'
  | 'intent_persisted'
  | 'dispatched'
  | 'committed'
  | 'failed_before_effect'
  | 'denied'
  | 'compensated'
  | 'unknown';

export interface EffectStateV1 {
  schemaVersion: 'effect_state_v1';
  name: EffectStateName;
                                                  
  terminal: boolean;
                                                              
  preDispatch: boolean;
}

                                                                               
export type SinkAcknowledgement = 'authoritative' | 'best_effort' | 'none';
export type SinkIdempotency = 'native' | 'derived' | 'none';
export type SinkCompensation = 'supported' | 'unsupported';
export type SinkObservation = 'queryable' | 'unqueryable';

export interface SinkCapabilityV1 {
  schemaVersion: 'sink_capability_v1';
  sinkId: string;
  domain: string;
  acknowledgement: SinkAcknowledgement;
  idempotency: SinkIdempotency;
  compensation: SinkCompensation;
  observation: SinkObservation;
  maxInFlight: number;
}

export interface LogicalIntentLineage {
  sessionId: string | null;
  requestId: string | null;
  toolCallId: string | null;
  workerId: string | null;
                                                                                      
  providerIds: string[];
                                                                    
  legacyIdentityHash: string | null;
                                                                          
  legacyApprovalRef: string | null;
}

export interface LogicalIntentV1 {
  schemaVersion: 'logical_intent_v1';
  intentId: string;
  sinkId: string;
  domain: string;
  canonicalizerId: string;
  canonicalizerVersion: number;
                                                                                 
  canonicalKey: string;
                                                                                    
  canonicalPayloadDigest: string;
  canonicalPayload: unknown;
  createdAt: string;
  lineage: LogicalIntentLineage;
}

export interface CanonicalEffectV1 {
  schemaVersion: 'canonical_effect_v1';
  effectId: string;
  intentId: string;
  sinkId: string;
  canonicalKey: string;
                                                                         
  idempotencyKey: string;
  attempt: number;
  createdAt: string;
}

export type EffectEvidenceKind =
  | 'sink_observation'
  | 'idempotency_result'
  | 'compensation_record'
  | 'operator_reconciliation';

export interface EffectEvidence {
  kind: EffectEvidenceKind;
                                                                                   
  reference: string;
  observedAt: string;
                                                                 
  operatorId?: string;
                                                                
  verdict?: 'landed' | 'not_landed';
}

export interface EffectReceiptV1 {
  schemaVersion: 'effect_receipt_v1';
  receiptId: string;
  intentId: string;
  effectId: string | null;
  sinkId: string;
  seq: number;
  from: EffectStateName | null;
  to: EffectStateName;
  at: string;
                                                                              
  priorDigest: string;
  digest: string;
  reason: string;
  evidence: EffectEvidence | null;
                                                                      
  legacy: {
    contextFabricState: string | null;
    actionLedgerDecision: string | null;
  };
}

export interface EffectIntentRecord {
  schemaVersion: 'effect_gateway_record_v1';
  intent: LogicalIntentV1;
  capability: SinkCapabilityV1;
  effect: CanonicalEffectV1 | null;
  state: EffectStateV1;
  head: EffectReceiptV1 | null;
  receipts: EffectReceiptV1[];
                                                                                   
  foldedCount: number;
  foldedThroughDigest: string | null;
  updatedAt: string;
}

const STATE_SHAPE: Record<EffectStateName, { terminal: boolean; preDispatch: boolean }> = {
  proposed: { terminal: false, preDispatch: true },
  authorized: { terminal: false, preDispatch: true },
  intent_persisted: { terminal: false, preDispatch: true },
  dispatched: { terminal: false, preDispatch: false },
  committed: { terminal: false, preDispatch: false },
  failed_before_effect: { terminal: true, preDispatch: true },
  denied: { terminal: true, preDispatch: true },
  compensated: { terminal: true, preDispatch: false },
  unknown: { terminal: false, preDispatch: false },
};

export function effectState(name: EffectStateName): EffectStateV1 {
  const shape = STATE_SHAPE[name];
  if (!shape) throw new Error(`effect gateway: unknown state ${String(name)}`);
  return { schemaVersion: 'effect_state_v1', name, terminal: shape.terminal, preDispatch: shape.preDispatch };
}

   
                                                                              
                                                                                
                                                                 
   
const LEGAL_TRANSITIONS: Record<EffectStateName, readonly EffectStateName[]> = {
  proposed: ['authorized', 'denied', 'failed_before_effect'],
  authorized: ['intent_persisted', 'denied', 'failed_before_effect'],
  intent_persisted: ['dispatched', 'failed_before_effect'],
  dispatched: ['committed', 'unknown'],
  committed: ['compensated'],
  unknown: ['committed', 'compensated', 'failed_before_effect'],
  failed_before_effect: [],
  denied: [],
  compensated: [],
};

                                                                         
const EVIDENCE_REQUIRED: ReadonlySet<string> = new Set([
  'unknown>committed',
  'unknown>compensated',
  'unknown>failed_before_effect',
  'committed>compensated',
]);

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

let gatewayRoot = path.join(os.tmpdir(), 'apex-effect-gateway');

                                                                               
export function setEffectGatewayDir(dir: string): void {
  if (!dir || typeof dir !== 'string') throw new Error('effect gateway: directory must be a non-empty path');
  gatewayRoot = path.join(dir, 'effect-gateway');
}

export function effectGatewayDir(): string {
  return gatewayRoot;
}

function intentsDir(): string {
  return path.join(gatewayRoot, 'intents');
}

function intentPath(intentId: string): string {
  return path.join(intentsDir(), `${intentId}.json`);
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

                                                                 
function stableValue(value: unknown, seen = new Set<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map((item) => stableValue(item, seen));
  if (typeof value === 'object') {
    if (seen.has(value as object)) throw new Error('effect gateway: canonical payload contains a cycle');
    seen.add(value as object);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = stableValue((value as Record<string, unknown>)[key], seen);
    }
    seen.delete(value as object);
    return out;
  }
  return String(value);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function boundedText(value: unknown, max: number): string {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 3))}...`;
}

                                                                                   
function boundedPayload(value: unknown): unknown {
  const text = stableStringify(value);
  if (text.length <= EFFECT_GATEWAY_LIMITS.maxCanonicalFieldBytes) return JSON.parse(text) as unknown;
  return { truncated: true, bytes: text.length, digest: sha256(text) };
}

function nowIso(): string {
  return new Date().toISOString();
}

function readRecordFromDisk(intentId: string): EffectIntentRecord | null {
  let raw: string;
  try {
    raw = fs.readFileSync(intentPath(intentId), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  let parsed: EffectIntentRecord;
  try {
    parsed = JSON.parse(raw) as EffectIntentRecord;
  } catch {
                                                                                
                                                                          
    throw new Error(`effect gateway: intent record is unreadable: ${intentId}`);
  }
  if (!parsed || parsed.schemaVersion !== 'effect_gateway_record_v1' || parsed.intent?.intentId !== intentId) {
    throw new Error(`effect gateway: intent record failed schema/identity check: ${intentId}`);
  }
  return parsed;
}

function writeRecord(record: EffectIntentRecord): void {
  atomicReplaceFileSync(intentPath(record.intent.intentId), `${JSON.stringify(record, null, 2)}\n`);
}

function listIntentIds(): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(intentsDir());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
                                                                          
  return names.filter((n) => n.endsWith('.json') && !n.includes('.tmp')).map((n) => n.slice(0, -'.json'.length));
}

// ---------------------------------------------------------------------------
//           
// ---------------------------------------------------------------------------

export interface CanonicalizerEntry {
  id: string;
  domain: string;
  version: number;
                                                                            
  canonicalize: (input: unknown) => unknown;
}

const canonicalizers = new Map<string, CanonicalizerEntry>();
const sinkCapabilities = new Map<string, SinkCapabilityV1>();

function canonicalizerKey(domain: string, version: number): string {
  return `${domain}@${version}`;
}

   
                                                                                 
                                                                               
                                                                          
                                                                          
   
export function registerCanonicalizer(entry: CanonicalizerEntry): CanonicalizerEntry {
  if (!entry?.id || !entry.domain || !Number.isInteger(entry.version) || entry.version < 1) {
    throw new Error('effect gateway: canonicalizer needs id, domain and an integer version >= 1');
  }
  if (typeof entry.canonicalize !== 'function') {
    throw new Error('effect gateway: canonicalizer needs a canonicalize function');
  }
  const key = canonicalizerKey(entry.domain, entry.version);
  const existing = canonicalizers.get(key);
  if (existing && existing.id !== entry.id) {
    throw new Error(
      `effect gateway: canonicalizer collision for ${key}: ${existing.id} already owns this domain version`,
    );
  }
  canonicalizers.set(key, entry);
  return entry;
}

export function lookupCanonicalizer(domain: string, version: number): CanonicalizerEntry | undefined {
  return canonicalizers.get(canonicalizerKey(domain, version));
}

export function registerSinkCapability(capability: Omit<SinkCapabilityV1, 'schemaVersion'>): SinkCapabilityV1 {
  if (!capability?.sinkId || !capability.domain) throw new Error('effect gateway: sink capability needs sinkId and domain');
  if (!Number.isInteger(capability.maxInFlight) || capability.maxInFlight < 1) {
    throw new Error('effect gateway: sink capability needs maxInFlight >= 1');
  }
  const record: SinkCapabilityV1 = { schemaVersion: 'sink_capability_v1', ...capability };
  sinkCapabilities.set(record.sinkId, record);
  return record;
}

export function lookupSinkCapability(sinkId: string): SinkCapabilityV1 | undefined {
  return sinkCapabilities.get(sinkId);
}

// ---------------------------------------------------------------------------
//                                                            
// ---------------------------------------------------------------------------

   
                                                                                
                                                                              
                                                                          
                                                                                
   
export const PILOT_SINK_CAPABILITY = registerSinkCapability({
  sinkId: PILOT_SINK_ID,
  domain: 'ui_output',
  acknowledgement: 'best_effort',
  idempotency: 'derived',
  compensation: 'unsupported',
  observation: 'unqueryable',
  maxInFlight: 8,
});

export const PILOT_CANONICALIZER = registerCanonicalizer({
  id: 'ui-output-render-panel-v1',
  domain: 'ui_output',
  version: 1,
  canonicalize: (input: unknown) => {
    const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const html = args.html == null ? null : String(args.html);
    const chart = args.chart_config ?? args.chartConfig ?? null;
                                                                               
                                                                        
    return {
      sink: PILOT_SINK_ID,
      title: args.title == null ? null : boundedText(args.title, 200),
      bodyKind: html != null ? 'html' : chart != null ? 'chart' : 'empty',
      bodyDigest: sha256(stableStringify({ html, chart })),
      sessionScoped: true,
    };
  },
});

// ---------------------------------------------------------------------------
//                  
// ---------------------------------------------------------------------------

export interface ResolveIntentRequest {
  sinkId: string;
  domain: string;
  canonicalizerVersion: number;
                                                                       
  input: unknown;
  sessionId?: string | null;
  requestId?: string | null;
  toolCallId?: string | null;
  workerId?: string | null;
                                                                           
  providerId?: string | null;
  legacyIdentityHash?: string | null;
  legacyApprovalRef?: string | null;
}

export type ResolveIntentResult =
  | { ok: true; created: boolean; providerAdded: boolean; record: EffectIntentRecord }
  | { ok: false; reason: 'canonicalizer_missing' | 'canonical_collision' | 'open_intent_cap' | 'sink_unknown'; detail: string };

                                                                        
export interface CanonicalEffectIdentityV1 {
  intentId: string;
  canonicalKey: string;
  canonicalPayloadDigest: string;
  canonicalPayload: unknown;
  canonicalizerId: string;
  canonicalizerVersion: number;
}

export type CanonicalEffectIdentityResult =
  | { ok: true; identity: CanonicalEffectIdentityV1 }
  | { ok: false; reason: 'canonicalizer_missing'; detail: string };

   
                                                               
                                                                             
                                                                                
                                                                            
                                                                               
                                                                    
   
export function canonicalEffectIdentity(request: ResolveIntentRequest): CanonicalEffectIdentityResult {
  const canonicalizer = lookupCanonicalizer(request.domain, request.canonicalizerVersion);
  if (!canonicalizer) {
    return {
      ok: false,
      reason: 'canonicalizer_missing',
      detail: canonicalizerKey(request.domain, request.canonicalizerVersion),
    };
  }
  const canonicalPayload = boundedPayload(canonicalizer.canonicalize(request.input));
  const canonicalPayloadDigest = sha256(stableStringify(canonicalPayload));
                                                                                 
                                                     
  const canonicalKey = sha256(stableStringify({
    sinkId: request.sinkId,
    domain: request.domain,
    canonicalizerId: canonicalizer.id,
    canonicalizerVersion: canonicalizer.version,
    sessionId: request.sessionId ?? null,
    requestId: request.requestId ?? null,
    toolCallId: request.toolCallId ?? null,
    workerId: request.workerId ?? null,
    payload: canonicalPayload,
  }));
  return {
    ok: true,
    identity: {
      intentId: canonicalKey.slice(0, 32),
      canonicalKey,
      canonicalPayloadDigest,
      canonicalPayload,
      canonicalizerId: canonicalizer.id,
      canonicalizerVersion: canonicalizer.version,
    },
  };
}

                                                                                 
                                                                                
export function canonicalEffectIdFor(intentId: string, attempt = 1): string {
  return sha256(stableStringify({ intentId, attempt })).slice(0, 32);
}

   
                                                                              
                                                                                 
                                                                                 
                                                      
   
export function resolveLogicalIntent(request: ResolveIntentRequest): ResolveIntentResult {
  const capability = sinkCapabilities.get(request.sinkId);
  if (!capability) return { ok: false, reason: 'sink_unknown', detail: request.sinkId };
  const identity = canonicalEffectIdentity(request);
  if (!identity.ok) return identity;
  const canonicalizer = lookupCanonicalizer(request.domain, request.canonicalizerVersion)!;
  const { canonicalPayload, canonicalPayloadDigest, canonicalKey, intentId } = identity.identity;

  const existing = readRecordFromDisk(intentId);
  if (existing) {
                                                                             
                                                                              
    if (existing.intent.canonicalKey !== canonicalKey) {
      return {
        ok: false,
        reason: 'canonical_collision',
        detail: `${intentId}: id aliases two canonical keys (${existing.intent.canonicalKey.slice(0, 12)} vs ${canonicalKey.slice(0, 12)})`,
      };
    }
    if (existing.intent.canonicalPayloadDigest !== canonicalPayloadDigest) {
                                                                              
                                                                            
      return {
        ok: false,
        reason: 'canonical_collision',
        detail: `${intentId}: stored ${existing.intent.canonicalPayloadDigest.slice(0, 12)} vs ${canonicalPayloadDigest.slice(0, 12)}`,
      };
    }
    let providerAdded = false;
    const provider = request.providerId ? String(request.providerId) : null;
    if (provider && !existing.intent.lineage.providerIds.includes(provider)) {
      if (existing.intent.lineage.providerIds.length < EFFECT_GATEWAY_LIMITS.maxProviderIdsPerIntent) {
        existing.intent.lineage.providerIds.push(provider);
        providerAdded = true;
      }
      existing.updatedAt = nowIso();
      writeRecord(existing);
    }
    return { ok: true, created: false, providerAdded, record: existing };
  }

  const open = countOpenIntents();
  if (open >= EFFECT_GATEWAY_LIMITS.maxOpenIntents) {
    return { ok: false, reason: 'open_intent_cap', detail: `${open} open intents at cap ${EFFECT_GATEWAY_LIMITS.maxOpenIntents}` };
  }

  const createdAt = nowIso();
  const intent: LogicalIntentV1 = {
    schemaVersion: 'logical_intent_v1',
    intentId,
    sinkId: request.sinkId,
    domain: request.domain,
    canonicalizerId: canonicalizer.id,
    canonicalizerVersion: canonicalizer.version,
    canonicalKey,
    canonicalPayloadDigest,
    canonicalPayload,
    createdAt,
    lineage: {
      sessionId: request.sessionId ?? null,
      requestId: request.requestId ?? null,
      toolCallId: request.toolCallId ?? null,
      workerId: request.workerId ?? null,
      providerIds: request.providerId ? [String(request.providerId)] : [],
      legacyIdentityHash: request.legacyIdentityHash ?? null,
      legacyApprovalRef: request.legacyApprovalRef ?? null,
    },
  };
  const record: EffectIntentRecord = {
    schemaVersion: 'effect_gateway_record_v1',
    intent,
    capability,
    effect: null,
    state: effectState('proposed'),
    head: null,
    receipts: [],
    foldedCount: 0,
    foldedThroughDigest: null,
    updatedAt: createdAt,
  };
  pruneSettledIntents();
  writeRecord(record);
  return { ok: true, created: true, providerAdded: Boolean(request.providerId), record };
}

                                                               
function seedDigest(record: EffectIntentRecord): string {
  return sha256(stableStringify({
    intentId: record.intent.intentId,
    canonicalKey: record.intent.canonicalKey,
    canonicalPayloadDigest: record.intent.canonicalPayloadDigest,
    createdAt: record.intent.createdAt,
  }));
}

export function headDigest(record: EffectIntentRecord): string {
  return record.head ? record.head.digest : seedDigest(record);
}

// ---------------------------------------------------------------------------
//                                    
// ---------------------------------------------------------------------------

export interface AppendTransitionInput {
  to: EffectStateName;
                                                                
  expectedPriorDigest: string;
  reason?: string;
  evidence?: EffectEvidence | null;
  effect?: CanonicalEffectV1 | null;
  legacy?: { contextFabricState?: string | null; actionLedgerDecision?: string | null };
}

export type AppendRejection =
  | 'missing_intent'
  | 'stale_head'
  | 'illegal_transition'
  | 'terminal_state'
  | 'evidence_required'
  | 'evidence_unauthoritative';

export type AppendTransitionResult =
  | { ok: true; receipt: EffectReceiptV1; record: EffectIntentRecord }
  | { ok: false; reason: AppendRejection; detail: string; record: EffectIntentRecord | null };

function evidenceIsAuthoritative(
  capability: SinkCapabilityV1,
  to: EffectStateName,
  evidence: EffectEvidence | null | undefined,
): { ok: true } | { ok: false; detail: string } {
  if (!evidence) return { ok: false, detail: 'no evidence supplied' };
  switch (evidence.kind) {
    case 'sink_observation':
      if (capability.observation !== 'queryable') {
        return { ok: false, detail: `sink ${capability.sinkId} is not queryable; observation cannot be authoritative` };
      }
      if (capability.acknowledgement === 'none') {
        return { ok: false, detail: `sink ${capability.sinkId} never acknowledges` };
      }
      return evidence.reference ? { ok: true } : { ok: false, detail: 'sink observation needs a reference' };
    case 'idempotency_result':
      if (capability.idempotency === 'none') {
        return { ok: false, detail: `sink ${capability.sinkId} has no idempotency to verify` };
      }
      return evidence.reference ? { ok: true } : { ok: false, detail: 'idempotency result needs the echoed key' };
    case 'compensation_record':
      if (to !== 'compensated') return { ok: false, detail: 'compensation evidence only settles into compensated' };
      if (capability.compensation !== 'supported') {
        return { ok: false, detail: `sink ${capability.sinkId} cannot compensate` };
      }
      return evidence.reference ? { ok: true } : { ok: false, detail: 'compensation needs a reference' };
    case 'operator_reconciliation':
      if (!evidence.operatorId) return { ok: false, detail: 'operator reconciliation needs an operator id' };
      if (evidence.verdict !== 'landed' && evidence.verdict !== 'not_landed') {
        return { ok: false, detail: 'operator reconciliation needs an explicit verdict' };
      }
      if (evidence.verdict === 'landed' && to !== 'committed') {
        return { ok: false, detail: 'a landed verdict may only settle into committed' };
      }
      if (evidence.verdict === 'not_landed' && to === 'committed') {
        return { ok: false, detail: 'a not_landed verdict may not settle into committed' };
      }
      return { ok: true };
    default:
      return { ok: false, detail: `unrecognised evidence kind ${String((evidence as EffectEvidence).kind)}` };
  }
}

                                                                                  
function applyRetentionCaps(record: EffectIntentRecord): void {
  const overCount = () => record.receipts.length > EFFECT_GATEWAY_LIMITS.maxRetainedReceiptsPerIntent;
  const overBytes = () => Buffer.byteLength(JSON.stringify(record.receipts), 'utf8')
    > EFFECT_GATEWAY_LIMITS.maxTransitionBytesPerIntent;
  while (record.receipts.length > 1 && (overCount() || overBytes())) {
    const dropped = record.receipts.shift();
    if (!dropped) break;
    record.foldedCount += 1;
    record.foldedThroughDigest = dropped.digest;
  }
}

   
                                                                             
                                                                            
                                                                             
   
export function appendTransition(intentId: string, input: AppendTransitionInput): AppendTransitionResult {
  const record = readRecordFromDisk(intentId);
  if (!record) return { ok: false, reason: 'missing_intent', detail: intentId, record: null };

  const currentHead = headDigest(record);
  if (input.expectedPriorDigest !== currentHead) {
    return { ok: false, reason: 'stale_head', detail: `expected ${input.expectedPriorDigest.slice(0, 12)} but head is ${currentHead.slice(0, 12)}`, record };
  }

  const from = record.state.name;
  if (record.state.terminal) {
    return { ok: false, reason: 'terminal_state', detail: `${from} is terminal`, record };
  }
  const legal = LEGAL_TRANSITIONS[from] ?? [];
  if (!legal.includes(input.to)) {
    return { ok: false, reason: 'illegal_transition', detail: `${from} -> ${input.to}`, record };
  }

  const edge = `${from}>${input.to}`;
  if (EVIDENCE_REQUIRED.has(edge)) {
    const verdict = evidenceIsAuthoritative(record.capability, input.to, input.evidence);
    if (!verdict.ok) {
      const reason: AppendRejection = input.evidence ? 'evidence_unauthoritative' : 'evidence_required';
      return { ok: false, reason, detail: `${edge}: ${verdict.detail}`, record };
    }
  }

  const seq = (record.head?.seq ?? -1) + 1;
  const at = nowIso();
  const priorDigest = currentHead;
  const base = {
    schemaVersion: 'effect_receipt_v1' as const,
    intentId,
    effectId: (input.effect ?? record.effect)?.effectId ?? null,
    sinkId: record.intent.sinkId,
    seq,
    from,
    to: input.to,
    at,
    priorDigest,
    reason: boundedText(input.reason ?? '', EFFECT_GATEWAY_LIMITS.maxReasonBytes),
    evidence: input.evidence ?? null,
    legacy: {
      contextFabricState: input.legacy?.contextFabricState ?? null,
      actionLedgerDecision: input.legacy?.actionLedgerDecision ?? null,
    },
  };
  const digest = sha256(stableStringify(base));
  const receipt: EffectReceiptV1 = { ...base, receiptId: `${intentId}:${seq}`, digest };

  record.receipts.push(receipt);
  record.head = receipt;
  record.state = effectState(input.to);
  if (input.effect) record.effect = input.effect;
  record.updatedAt = at;
  applyRetentionCaps(record);
  writeRecord(record);
  return { ok: true, receipt, record };
}

                                                                                    
export function canonicalEffectFor(record: EffectIntentRecord, attempt = 1): CanonicalEffectV1 {
  const idempotencyKey = sha256(stableStringify({ canonicalKey: record.intent.canonicalKey, attempt: record.capability.idempotency === 'native' ? 1 : attempt }));
  return {
    schemaVersion: 'canonical_effect_v1',
    effectId: sha256(stableStringify({ intentId: record.intent.intentId, attempt })).slice(0, 32),
    intentId: record.intent.intentId,
    sinkId: record.intent.sinkId,
    canonicalKey: record.intent.canonicalKey,
    idempotencyKey,
    attempt,
    createdAt: nowIso(),
  };
}

export function readIntentRecord(intentId: string): EffectIntentRecord | null {
  return readRecordFromDisk(intentId);
}

function countOpenIntents(): number {
  const ids = listIntentIds();
                                                                                
                                                                                
  if (ids.length < EFFECT_GATEWAY_LIMITS.maxOpenIntents) return ids.length;
  let open = 0;
  for (const id of ids) {
    let record: EffectIntentRecord | null = null;
    try { record = readRecordFromDisk(id); } catch { continue; }
    if (record && !record.state.terminal) open += 1;
  }
  return open;
}

export function listOpenIntents(): EffectIntentRecord[] {
  const out: EffectIntentRecord[] = [];
  for (const id of listIntentIds()) {
    let record: EffectIntentRecord | null = null;
    try { record = readRecordFromDisk(id); } catch { continue; }
    if (record && !record.state.terminal) out.push(record);
  }
  return out;
}

                                                                                   
function pruneSettledIntents(): void {
  const ids = listIntentIds();
                                                                                 
  if (ids.length <= EFFECT_GATEWAY_LIMITS.maxRetainedSettledIntents) return;
  const settled: { id: string; updatedAt: string }[] = [];
  for (const id of ids) {
    let record: EffectIntentRecord | null = null;
    try { record = readRecordFromDisk(id); } catch { continue; }
    if (record?.state.terminal) settled.push({ id, updatedAt: record.updatedAt });
  }
  if (settled.length <= EFFECT_GATEWAY_LIMITS.maxRetainedSettledIntents) return;
  settled.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  for (const entry of settled.slice(0, settled.length - EFFECT_GATEWAY_LIMITS.maxRetainedSettledIntents)) {
    try { fs.rmSync(intentPath(entry.id), { force: true }); } catch {                              }
  }
}

// ---------------------------------------------------------------------------
//           
// ---------------------------------------------------------------------------

export type SettlementClassification = 'landed' | 'not_landed' | 'compensated' | 'still_unknown';

export interface Settlement {
  intentId: string;
  state: EffectStateName;
  classification: SettlementClassification;
                                                                 
  safeToRetry: boolean;
                                                                                  
  rationale: string;
                                                                    
  settleableBy: EffectEvidenceKind[];
}

function settleableKinds(capability: SinkCapabilityV1): EffectEvidenceKind[] {
  const kinds: EffectEvidenceKind[] = [];
  if (capability.observation === 'queryable' && capability.acknowledgement !== 'none') kinds.push('sink_observation');
  if (capability.idempotency !== 'none') kinds.push('idempotency_result');
  if (capability.compensation === 'supported') kinds.push('compensation_record');
  kinds.push('operator_reconciliation');
  return kinds;
}

   
                                                                        
                                                                                 
   
export function settlementFor(intentId: string): Settlement | null {
  const record = readRecordFromDisk(intentId);
  if (!record) return null;
  const state = record.state.name;
  const settleableBy = settleableKinds(record.capability);
  switch (state) {
    case 'committed':
      return { intentId, state, classification: 'landed', safeToRetry: false, rationale: 'the sink committed this effect', settleableBy: [] };
    case 'compensated':
      return { intentId, state, classification: 'compensated', safeToRetry: true, rationale: 'a recorded compensation reversed the effect', settleableBy: [] };
    case 'denied':
      return { intentId, state, classification: 'not_landed', safeToRetry: true, rationale: 'the effect was denied before dispatch', settleableBy: [] };
    case 'failed_before_effect':
      return { intentId, state, classification: 'not_landed', safeToRetry: true, rationale: 'the attempt failed before the sink was touched', settleableBy: [] };
    case 'proposed':
    case 'authorized':
    case 'intent_persisted':
      return { intentId, state, classification: 'not_landed', safeToRetry: true, rationale: `still pre-dispatch (${state})`, settleableBy: [] };
    case 'dispatched':
      return {
        intentId,
        state,
        classification: 'still_unknown',
        safeToRetry: record.capability.idempotency === 'native',
        rationale: 'dispatched and not yet acknowledged',
        settleableBy,
      };
    case 'unknown':
      return {
        intentId,
        state,
        classification: 'still_unknown',
                                                                                 
        safeToRetry: record.capability.idempotency === 'native',
        rationale: 'dispatch outcome is unknown and needs authoritative settlement',
        settleableBy,
      };
    default:
      return { intentId, state, classification: 'still_unknown', safeToRetry: false, rationale: 'unrecognised state', settleableBy };
  }
}

   
                                                                                 
                                                                      
   
export function settleUnknown(
  intentId: string,
  to: 'committed' | 'compensated' | 'failed_before_effect',
  evidence: EffectEvidence,
  reason = 'unknown settled by evidence',
): AppendTransitionResult {
  const record = readRecordFromDisk(intentId);
  if (!record) return { ok: false, reason: 'missing_intent', detail: intentId, record: null };
  if (record.state.name !== 'unknown') {
    return { ok: false, reason: 'illegal_transition', detail: `settleUnknown requires unknown, got ${record.state.name}`, record };
  }
  return appendTransition(intentId, { to, expectedPriorDigest: headDigest(record), reason, evidence });
}

   
                                                                             
                                                                                 
                                                                          
                                                    
   
export function sealOpenIntentsAsUnknown(reason = 'process close barrier expired'): number {
  let sealed = 0;
  for (const record of listOpenIntents()) {
    if (record.state.name !== 'dispatched') continue;
    const result = appendTransition(record.intent.intentId, {
      to: 'unknown',
      expectedPriorDigest: headDigest(record),
      reason,
    });
    if (result.ok) sealed += 1;
  }
  return sealed;
}

// ---------------------------------------------------------------------------
//                                              
// ---------------------------------------------------------------------------

export interface PilotDispatchObservation {
  sinkId: string;
  input: unknown;
  sessionId?: string | null;
  requestId?: string | null;
  toolCallId?: string | null;
  workerId?: string | null;
  providerId?: string | null;
  legacyIdentityHash?: string | null;
  legacyApprovalRef?: string | null;
}

let shadowFailureLogged = false;

function shadowSafe<T>(work: () => T, fallback: T): T {
  try {
    return work();
  } catch (error) {
                                                                           
    if (!shadowFailureLogged) {
      shadowFailureLogged = true;
      console.warn('[effect-gateway] shadow recording failed; legacy execution is unaffected:', error);
    }
    return fallback;
  }
}

   
                                                                            
                                                                                
                                                                              
                                                         
   
export async function observePilotDispatch<T>(
  observation: PilotDispatchObservation,
  execute: () => Promise<T>,
): Promise<T> {
  if (observation.sinkId !== PILOT_SINK_ID || !isSinkShadowEnabled(observation.sinkId)) return execute();

  const intentId = shadowSafe<string | null>(() => {
    const resolved = resolveLogicalIntent({
      sinkId: observation.sinkId,
      domain: 'ui_output',
      canonicalizerVersion: 1,
      input: observation.input,
      sessionId: observation.sessionId ?? null,
      requestId: observation.requestId ?? null,
      toolCallId: observation.toolCallId ?? null,
      workerId: observation.workerId ?? null,
      providerId: observation.providerId ?? null,
      legacyIdentityHash: observation.legacyIdentityHash ?? null,
      legacyApprovalRef: observation.legacyApprovalRef ?? null,
    });
    if (!resolved.ok) return null;
    let record = resolved.record;
                                                                                
                                                                         
    for (const step of ['authorized', 'intent_persisted', 'dispatched'] as const) {
      if (record.state.name === step) continue;
      const appended = appendTransition(record.intent.intentId, {
        to: step,
        expectedPriorDigest: headDigest(record),
        reason: `shadow ${step}`,
        ...(step === 'dispatched' ? { effect: canonicalEffectFor(record, (record.effect?.attempt ?? 0) + 1) } : {}),
      });
      if (!appended.ok) return null;
      record = appended.record;
    }
    return record.intent.intentId;
  }, null);

  try {
    const result = await execute();
    if (intentId) {
      shadowSafe(() => {
        const record = readRecordFromDisk(intentId);
        if (!record || record.state.name !== 'dispatched') return;
        appendTransition(intentId, {
          to: 'committed',
          expectedPriorDigest: headDigest(record),
          reason: 'shadow observed the legacy dispatch return',
        });
      }, undefined);
    }
    return result;
  } catch (error) {
    if (intentId) {
      shadowSafe(() => {
        const record = readRecordFromDisk(intentId);
        if (!record || record.state.name !== 'dispatched') return;
                                                                                
                                                                          
        appendTransition(intentId, {
          to: 'unknown',
          expectedPriorDigest: headDigest(record),
          reason: `legacy dispatch threw: ${boundedText(String(error), 200)}`,
        });
      }, undefined);
    }
    throw error;
  }
}

                                                                                  
export function resetEffectGatewayRuntimeState(): void {
  flagOverride = null;
  disabledSinks.clear();
  shadowFailureLogged = false;
}
