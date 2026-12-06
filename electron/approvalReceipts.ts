   
                                            
  
                                                                               
                                                                             
                                                                               
                                                                           
                                                                                
                                                                          
  
                                                                               
                                                                       
                                                                                   
                                                                          
                                                 
  
                                                 
                                                                         
                                                                                    
                                                                                   
                                                                                  
                                                                                   
                                                                            
                                                                               
                                                                         
                                                                           
                           
                                                           
  
                                                                                 
                                                                               
                                                                                 
                                           
   

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeAllSync } from './durableFs.js';
import {
  canonicalEffectIdFor,
  canonicalEffectIdentity,
  registerCanonicalizer,
  registerSinkCapability,
} from './effectGateway.js';

// ---------------------------------------------------------------------------
//     
// ---------------------------------------------------------------------------

                                                                                   
export const APPROVAL_EFFECT_BOUND_FLAG = 'approval.effectBoundV1';
                                 
export const APPROVAL_EFFECT_BOUND_ENV = 'APEX_APPROVAL_EFFECT_BOUND_V1';
                                                                                       
export const APPROVAL_EFFECT_BOUND_DEFAULT = false;

let flagOverride: boolean | null = null;

                                                                               
export function setApprovalEffectBoundEnabled(value: boolean | null): void {
  flagOverride = value;
}

                                                                                        
export function isApprovalEffectBoundEnabled(): boolean {
  if (flagOverride !== null) return flagOverride;
  if (process.env[APPROVAL_EFFECT_BOUND_ENV] === '1') return true;
  return APPROVAL_EFFECT_BOUND_DEFAULT;
}

// ---------------------------------------------------------------------------
//       
// ---------------------------------------------------------------------------

                                                              
export const APPROVAL_RECEIPT_LIMITS = {
                                                                         
  maxPendingReceipts: 512,
                                                
  maxProtectedFields: 64,
                                                                                 
  maxReceiptBytes: 8_192,
                                                                       
  maxIncidents: 128,
                                                           
  maxPreviewChars: 48,
                                                      
  maxConsumptions: 64,
                                         
  maxBudget: 1_024,
                                              
  maxNonces: 4_096,
                                                                                  
  maxSegmentBytes: 2 * 1024 * 1024,
                                                          
  maxIncidentFileBytes: 512 * 1024,
} as const;

// ---------------------------------------------------------------------------
//       
// ---------------------------------------------------------------------------

export type ApprovalDecision = 'allow' | 'deny';

export type ApprovalAuthoritySource =
  | 'operator'
  | 'policy-auto'
  | 'per-app-trust'
  | 'mode-bypass'
  | 'legacy_unbound';

export type ApprovalState = 'issued' | 'consumed' | 'exhausted' | 'revoked' | 'legacy_unbound';

                                                                               
export interface ApprovalEffectBinding {
  effectId: string;
  digest: string;
  canonicalizerVersion: number;
  sinkId: string;
}

export interface ApprovalPrincipal {
  kind: 'operator' | 'agent' | 'worker' | 'system';
  id: string;
  sessionId?: string | null;
}

export interface ProtectedFieldDigest {
  name: string;
  digest: string;
  preview: string;
}

export interface ApprovalConsumptionV1 {
  at: string;
  effectId: string;
  digest: string;
  attempt: number;
  remainingBudgetAfter: number;
}

export interface ApprovalReceiptV1 {
  schemaVersion: 'approval_receipt_v1';
  approvalId: string;
  principal: ApprovalPrincipal;
  effect: ApprovalEffectBinding | null;
  protectedFields: ProtectedFieldDigest[];
  authoritySource: ApprovalAuthoritySource;
  policyEpoch: number;
  nonce: string;
  issuedAtCdt: string;
  expiresAtCdt: string;
  remainingBudget: number;
  decision: ApprovalDecision;
  reason: string;
  state: ApprovalState;
  consumption: ApprovalConsumptionV1[];
}

export interface ApprovalAuditIncidentV1 {
  schemaVersion: 'approval_audit_incident_v1';
  incidentId: string;
  at: string;
  approvalId: string | null;
  phase: 'issue' | 'consume' | 'import';
  detail: string;
}

export type ApprovalRefusalCode =
  | 'unknown-approval'
  | 'effect-unbound'
  | 'effect-mismatch'
  | 'stale-policy-epoch'
  | 'expired'
  | 'nonce-mismatch'
  | 'nonce-replay'
  | 'already-consumed'
  | 'budget-exhausted'
  | 'not-allowed'
  | 'legacy-unbound'
  | 'revoked'
  | 'invalid-request'
  | 'audit-write-failed';

export interface ApprovalRefusal {
  ok: false;
  code: ApprovalRefusalCode;
  detail: string;
  receipt: ApprovalReceiptV1 | null;
}

export type IssueApprovalResult = { ok: true; receipt: ApprovalReceiptV1 } | ApprovalRefusal;
export type ConsumeApprovalResult = { ok: true; receipt: ApprovalReceiptV1 } | ApprovalRefusal;

export interface IssueApprovalInput {
  principal: ApprovalPrincipal;
  effect: ApprovalEffectBinding | null;
  protectedFields?: Record<string, unknown>;
  authoritySource: ApprovalAuthoritySource;
  policyEpoch: number;
  nonce?: string;
  ttlMs?: number;
  budget?: number;
  decision: ApprovalDecision;
  reason: string;
  now?: number;
}

export interface ConsumeApprovalInput {
  approvalId: string;
  nonce: string;
  effect: { effectId: string; digest: string };
  policyEpoch: number;
  attempt?: number;
  now?: number;
}

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

const RECEIPT_FILE = 'approval-receipts.jsonl';
const INCIDENT_FILE = 'approval-incidents.jsonl';
const DEFAULT_TTL_MS = 5 * 60_000;

let receiptDir = path.join(os.tmpdir(), 'apex-approval-receipts');
let loaded = false;
const receipts = new Map<string, ApprovalReceiptV1>();
const usedNonces = new Set<string>();
const incidents: ApprovalAuditIncidentV1[] = [];
const durability = { appends: 0 };

                                                                                        
let auditFaultInjector: ((phase: 'issue' | 'consume' | 'import') => void) | null = null;

                                                                                      
export function setApprovalAuditFaultInjector(
  injector: ((phase: 'issue' | 'consume' | 'import') => void) | null,
): void {
  auditFaultInjector = injector;
}

                                                                                     
export function setApprovalReceiptDir(dir: string): void {
  receiptDir = dir;
  loaded = false;
  receipts.clear();
  usedNonces.clear();
}

export function approvalReceiptDir(): string {
  return receiptDir;
}

                                                                              
                          
export function resetApprovalReceiptRuntimeState(): void {
  flagOverride = null;
  auditFaultInjector = null;
  loaded = false;
  receipts.clear();
  usedNonces.clear();
  incidents.length = 0;
  durability.appends = 0;
}

export function approvalReceiptStats(): { appends: number; incidents: number; receipts: number } {
  ensureLoaded();
  return { appends: durability.appends, incidents: incidents.length, receipts: receipts.size };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function nowIso(now: number): string {
  return new Date(now).toISOString();
}

function randomId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(12).toString('hex')}`;
}

                                                                                
                                                                             
function minimizedPreview(value: unknown): string {
  const raw = typeof value === 'string' ? value : JSON.stringify(value ?? null) ?? 'null';
  const kind = typeof value === 'string' ? 'string' : Array.isArray(value) ? 'array' : typeof value;
  const preview = `${kind}(${raw.length})`;
  return preview.slice(0, APPROVAL_RECEIPT_LIMITS.maxPreviewChars);
}

function digestProtectedFields(fields: Record<string, unknown> | undefined): ProtectedFieldDigest[] {
  if (!fields) return [];
  const names = Object.keys(fields).sort().slice(0, APPROVAL_RECEIPT_LIMITS.maxProtectedFields);
  return names.map((name) => {
    const value = fields[name];
    const raw = typeof value === 'string' ? value : JSON.stringify(value ?? null) ?? 'null';
    return { name, digest: sha256(`${name}\u0000${raw}`), preview: minimizedPreview(value) };
  });
}

function recordIncident(phase: 'issue' | 'consume' | 'import', approvalId: string | null, detail: string): void {
  const incident: ApprovalAuditIncidentV1 = {
    schemaVersion: 'approval_audit_incident_v1',
    incidentId: randomId('incident'),
    at: new Date().toISOString(),
    approvalId,
    phase,
    detail: detail.slice(0, 500),
  };
  incidents.push(incident);
  while (incidents.length > APPROVAL_RECEIPT_LIMITS.maxIncidents) incidents.shift();
                                                                               
                                                                              
  try {
    fs.mkdirSync(receiptDir, { recursive: true });
    const file = path.join(receiptDir, INCIDENT_FILE);
                                                                              
    try {
      if (fs.statSync(file).size >= APPROVAL_RECEIPT_LIMITS.maxIncidentFileBytes) fs.rmSync(file, { force: true });
    } catch {}
    fs.appendFileSync(file, `${JSON.stringify(incident)}\n`, 'utf8');
  } catch {}
}

                                                  
export function listApprovalIncidents(): ApprovalAuditIncidentV1[] {
  return incidents.slice();
}

                                                                                
                                                                                 
                                                                           
function rotateReceiptSegment(): void {
  try {
    const file = path.join(receiptDir, RECEIPT_FILE);
    if (!fs.existsSync(file)) return;
    if (fs.statSync(file).size < APPROVAL_RECEIPT_LIMITS.maxSegmentBytes) return;
    const rotated = `${file}.1`;
    fs.rmSync(rotated, { force: true });
    fs.renameSync(file, rotated);
  } catch {
                                                                  
  }
}

                                                                               
                                                                               
                           
function appendRowSynced(row: Record<string, unknown>, phase: 'issue' | 'consume' | 'import'): void {
  if (auditFaultInjector) auditFaultInjector(phase);
  let serialized = `${JSON.stringify(row)}\n`;
  if (serialized.length > APPROVAL_RECEIPT_LIMITS.maxReceiptBytes) {
    serialized = `${JSON.stringify({ ...row, truncated: true, protectedFields: [] })}\n`.slice(
      0,
      APPROVAL_RECEIPT_LIMITS.maxReceiptBytes,
    );
    if (!serialized.endsWith('\n')) serialized = `${serialized.slice(0, -1)}\n`;
  }
  fs.mkdirSync(receiptDir, { recursive: true });
  rotateReceiptSegment();
  const file = path.join(receiptDir, RECEIPT_FILE);
  const fd = fs.openSync(file, 'a');
  try {
    writeAllSync(fd, serialized, null);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  durability.appends += 1;
}

function rememberNonce(nonce: string): void {
  usedNonces.add(nonce);
  if (usedNonces.size > APPROVAL_RECEIPT_LIMITS.maxNonces) {
    const oldest = usedNonces.values().next();
    if (!oldest.done) usedNonces.delete(oldest.value);
  }
}

function retainReceipt(receipt: ApprovalReceiptV1): void {
  receipts.set(receipt.approvalId, receipt);
  while (receipts.size > APPROVAL_RECEIPT_LIMITS.maxPendingReceipts) {
                                                                                
                                                                                
    let victim: string | null = null;
    for (const [id, row] of receipts) {
      if (row.state === 'exhausted' || row.state === 'revoked' || row.decision === 'deny') { victim = id; break; }
    }
    if (!victim) victim = receipts.keys().next().value ?? null;
    if (!victim) break;
    receipts.delete(victim);
  }
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  const file = path.join(receiptDir, RECEIPT_FILE);
                                                                            
                                                                               
                                                                    
  let text = '';
  for (const segment of [`${file}.1`, file]) {
    try {
      text += fs.readFileSync(segment, 'utf8');
      if (!text.endsWith('\n')) text += '\n';
    } catch {
                                                   
    }
  }
  if (!text) return;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row: Record<string, unknown>;
    try {
      row = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const kind = String(row.rowKind ?? '');
    if (kind === 'issued' || kind === 'legacy_import') {
      const receipt = row.receipt as ApprovalReceiptV1 | undefined;
      if (receipt?.approvalId) {
        retainReceipt({ ...receipt, consumption: [...(receipt.consumption ?? [])] });
        rememberNonce(receipt.nonce);
      }
    } else if (kind === 'consumed') {
      const approvalId = String(row.approvalId ?? '');
      const transition = row.consumption as ApprovalConsumptionV1 | undefined;
      const receipt = receipts.get(approvalId);
      if (receipt && transition) {
        receipt.consumption = [...receipt.consumption, transition].slice(-APPROVAL_RECEIPT_LIMITS.maxConsumptions);
        receipt.remainingBudget = Math.max(0, transition.remainingBudgetAfter);
        receipt.state = receipt.remainingBudget <= 0 ? 'exhausted' : 'consumed';
      }
    } else if (kind === 'revoked') {
      const receipt = receipts.get(String(row.approvalId ?? ''));
      if (receipt) receipt.state = 'revoked';
    }
  }
}

// ---------------------------------------------------------------------------
//                                                                          
// ---------------------------------------------------------------------------

                                                                                
                                                                                 
                    
export const APPROVAL_EFFECT_SINK_ID = 'host_tool_dispatch';
export const APPROVAL_EFFECT_DOMAIN = 'tool_action';
export const APPROVAL_CANONICALIZER_VERSION = 1;

registerSinkCapability({
  sinkId: APPROVAL_EFFECT_SINK_ID,
  domain: APPROVAL_EFFECT_DOMAIN,
  acknowledgement: 'best_effort',
  idempotency: 'derived',
  compensation: 'unsupported',
  observation: 'unqueryable',
  maxInFlight: 32,
});

registerCanonicalizer({
  id: 'tool-action-approval-v1',
  domain: APPROVAL_EFFECT_DOMAIN,
  version: APPROVAL_CANONICALIZER_VERSION,
  canonicalize: (input: unknown) => {
    const call = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const args = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>;
                                                                               
                                                                               
                                                                         
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(args).sort()) sorted[key] = args[key];
    return {
      sink: APPROVAL_EFFECT_SINK_ID,
      tool: String(call.tool ?? 'unknown-tool'),
      argsDigest: sha256(JSON.stringify(sorted)),
    };
  },
});

                                                                               
                                                                               
                                                                         
export function bindToolEffect(input: {
  tool: string;
  args?: Record<string, unknown>;
  sessionId?: string | null;
  requestId?: string | null;
  toolCallId?: string | null;
  workerId?: string | null;
  attempt?: number;
}): ApprovalEffectBinding | null {
  const identity = canonicalEffectIdentity({
    sinkId: APPROVAL_EFFECT_SINK_ID,
    domain: APPROVAL_EFFECT_DOMAIN,
    canonicalizerVersion: APPROVAL_CANONICALIZER_VERSION,
    input: { tool: input.tool, args: input.args ?? {} },
    sessionId: input.sessionId ?? undefined,
    requestId: input.requestId ?? undefined,
    toolCallId: input.toolCallId ?? undefined,
    workerId: input.workerId ?? undefined,
  });
  if (!identity.ok) return null;
  return {
    effectId: canonicalEffectIdFor(identity.identity.intentId, Math.max(1, Math.trunc(input.attempt ?? 1))),
    digest: identity.identity.canonicalKey,
    canonicalizerVersion: APPROVAL_CANONICALIZER_VERSION,
    sinkId: APPROVAL_EFFECT_SINK_ID,
  };
}

// ---------------------------------------------------------------------------
//      
// ---------------------------------------------------------------------------

                                                                            
                                                                              
export function issueApprovalReceipt(input: IssueApprovalInput): IssueApprovalResult {
  ensureLoaded();
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const refuse = (code: ApprovalRefusalCode, detail: string): ApprovalRefusal =>
    ({ ok: false, code, detail, receipt: null });

  if (!input.principal?.id) return refuse('invalid-request', 'an approval must name its principal');
  if (input.decision === 'allow' && !input.effect) {
    return refuse('effect-unbound', 'an allow must bind the exact canonical effect it authorizes');
  }
  if (input.effect && (!input.effect.effectId || !input.effect.digest)) {
    return refuse('effect-unbound', 'the canonical effect must carry both an id and a digest');
  }
  const nonce = input.nonce || randomId('nonce');
  if (usedNonces.has(nonce)) {
    return refuse('nonce-replay', `nonce ${nonce} was already issued`);
  }
  const budget = input.decision === 'allow'
    ? Math.max(0, Math.min(APPROVAL_RECEIPT_LIMITS.maxBudget, Math.trunc(input.budget ?? 1)))
    : 0;
  const ttl = Math.max(0, Math.trunc(input.ttlMs ?? DEFAULT_TTL_MS));

  const receipt: ApprovalReceiptV1 = {
    schemaVersion: 'approval_receipt_v1',
    approvalId: randomId('approval'),
    principal: {
      kind: input.principal.kind,
      id: input.principal.id,
      sessionId: input.principal.sessionId ?? null,
    },
    effect: input.effect ? { ...input.effect } : null,
    protectedFields: digestProtectedFields(input.protectedFields),
    authoritySource: input.authoritySource,
    policyEpoch: Math.trunc(input.policyEpoch),
    nonce,
    issuedAtCdt: nowIso(now),
    expiresAtCdt: nowIso(now + ttl),
    remainingBudget: budget,
    decision: input.decision,
    reason: String(input.reason ?? '').slice(0, 500),
    state: 'issued',
    consumption: [],
  };

  try {
    appendRowSynced({ rowKind: 'issued', at: receipt.issuedAtCdt, receipt }, 'issue');
  } catch (error) {
    recordIncident('issue', receipt.approvalId, error instanceof Error ? error.message : String(error));
    return refuse('audit-write-failed', 'the approval could not be durably recorded, so it does not exist');
  }
  rememberNonce(nonce);
  retainReceipt(receipt);
  return { ok: true, receipt };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

function alreadyConsumed(receipt: ApprovalReceiptV1, effectId: string, attempt: number): boolean {
  return receipt.consumption.some((row) => row.effectId === effectId && row.attempt === attempt);
}

                                                                            
                                                          
export function consumeApprovalReceipt(input: ConsumeApprovalInput): ConsumeApprovalResult {
  ensureLoaded();
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  const attempt = Math.max(1, Math.trunc(input.attempt ?? 1));
  const receipt = receipts.get(input.approvalId) ?? null;
  const refuse = (code: ApprovalRefusalCode, detail: string): ApprovalRefusal =>
    ({ ok: false, code, detail, receipt });

  if (!receipt) return refuse('unknown-approval', `no approval receipt for ${input.approvalId}`);
  if (receipt.state === 'legacy_unbound') return refuse('legacy-unbound', 'a legacy unbound row can never authorize an effect');
  if (receipt.state === 'revoked') return refuse('revoked', 'this approval was revoked');
  if (receipt.decision !== 'allow') return refuse('not-allowed', 'this approval recorded a denial');
  if (!receipt.effect) return refuse('effect-unbound', 'this approval has no bound effect');
  if (!input.effect?.effectId || !input.effect.digest) return refuse('effect-unbound', 'the presented effect has no identity');
  if (receipt.policyEpoch !== input.policyEpoch) return refuse('stale-policy-epoch', `receipt epoch ${receipt.policyEpoch} != ${input.policyEpoch}`);
  if (now > Date.parse(receipt.expiresAtCdt)) return refuse('expired', `expired at ${receipt.expiresAtCdt}`);
  if (receipt.nonce !== input.nonce) return refuse('nonce-mismatch', 'the presented nonce is not this approval');
  if (receipt.effect.effectId !== input.effect.effectId) return refuse('effect-mismatch', 'a different canonical effect id');
  if (receipt.effect.digest !== input.effect.digest) return refuse('effect-mismatch', 'the effect bytes changed after approval');
  if (alreadyConsumed(receipt, input.effect.effectId, attempt)) {
    return refuse('already-consumed', 'this exact effect attempt was already authorized');
  }
  if (receipt.remainingBudget <= 0) return refuse('budget-exhausted', 'no remaining approval budget');

  const remainingBudgetAfter = Math.max(0, receipt.remainingBudget - 1);
  const transition: ApprovalConsumptionV1 = {
    at: nowIso(now),
    effectId: input.effect.effectId,
    digest: input.effect.digest,
    attempt,
    remainingBudgetAfter,
  };
  try {
    appendRowSynced({ rowKind: 'consumed', at: transition.at, approvalId: receipt.approvalId, consumption: transition }, 'consume');
  } catch (error) {
    recordIncident('consume', receipt.approvalId, error instanceof Error ? error.message : String(error));
    return refuse('audit-write-failed', 'the consumption could not be recorded, so the effect is not authorized');
  }
  receipt.consumption = [...receipt.consumption, transition].slice(-APPROVAL_RECEIPT_LIMITS.maxConsumptions);
  receipt.remainingBudget = remainingBudgetAfter;
  receipt.state = remainingBudgetAfter <= 0 ? 'exhausted' : 'consumed';
  return { ok: true, receipt };
}

                                                                            
export function revokeApprovalReceipt(approvalId: string, reason: string): boolean {
  ensureLoaded();
  const receipt = receipts.get(approvalId);
  if (!receipt) return false;
  try {
    appendRowSynced({ rowKind: 'revoked', at: new Date().toISOString(), approvalId, reason }, 'consume');
  } catch (error) {
    recordIncident('consume', approvalId, error instanceof Error ? error.message : String(error));
                                                                                 
                                                                          
  }
  receipt.state = 'revoked';
  return true;
}

// ---------------------------------------------------------------------------
//                 
// ---------------------------------------------------------------------------

export function readApprovalReceipt(approvalId: string): ApprovalReceiptV1 | null {
  ensureLoaded();
  const receipt = receipts.get(approvalId);
  return receipt ? { ...receipt, consumption: [...receipt.consumption] } : null;
}

export function listApprovalReceipts(): ApprovalReceiptV1[] {
  ensureLoaded();
  return [...receipts.values()].map((row) => ({ ...row, consumption: [...row.consumption] }));
}

                                                                              
                                                                           
                                  
export function importLegacyApprovalRow(row: {
  ts?: number;
  sessionId?: string | null;
  tool?: string;
  decision?: string;
  reason?: string;
}): ApprovalReceiptV1 {
  ensureLoaded();
  const at = Number.isFinite(row.ts) ? Number(row.ts) : Date.now();
  const receipt: ApprovalReceiptV1 = {
    schemaVersion: 'approval_receipt_v1',
    approvalId: randomId('legacy'),
    principal: { kind: 'operator', id: 'legacy:action-ledger', sessionId: row.sessionId ?? null },
    effect: null,
    protectedFields: [],
    authoritySource: 'legacy_unbound',
    policyEpoch: -1,
    nonce: randomId('legacy-nonce'),
    issuedAtCdt: nowIso(at),
    expiresAtCdt: nowIso(at),
    remainingBudget: 0,
    decision: row.decision === 'denied' || row.decision === 'deny' ? 'deny' : 'allow',
    reason: `${row.tool ?? 'unknown-tool'}: ${String(row.reason ?? '').slice(0, 300)}`,
    state: 'legacy_unbound',
    consumption: [],
  };
  try {
    appendRowSynced({ rowKind: 'legacy_import', at: receipt.issuedAtCdt, receipt }, 'import');
  } catch (error) {
    recordIncident('import', receipt.approvalId, error instanceof Error ? error.message : String(error));
  }
  rememberNonce(receipt.nonce);
  retainReceipt(receipt);
  return receipt;
}
