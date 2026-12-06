import crypto from 'node:crypto';
import { maskSecrets } from '../src/lib/secretMask.js';

export type AgentFailureKind = 'provider' | 'host' | 'operator' | 'diagnostic';
export type AgentRecoveryAction = 'retry' | 'resume' | 'inspect_diagnostics' | 'none';

export interface AgentFailureReceipt {
  schemaVersion: 'agent_failure_v1'; incidentId: string; incidentFingerprint: string; kind: AgentFailureKind; code: string;
  message: string; cause?: string; retryable: boolean; recovery: AgentRecoveryAction;
  sessionId: string; requestId: string; phase: string; bootId: string; at: number;
}

export interface AgentFailureContext {
  sessionId?: string; requestId?: string; phase?: string; bootId?: string; kind?: AgentFailureKind;
  code?: string; retryable?: boolean; recovery?: AgentRecoveryAction; at?: number;
}

const MAX_MESSAGE_CHARS = 1_200;
const MAX_CAUSE_CHARS = 600;
const processBootId = `boot-${crypto.randomBytes(12).toString('hex')}`;
function bounded(value: unknown, max: number): string {
  const text = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, Math.max(0, max - 14))}...[truncated]` : text;
}

function redact(value: unknown, max: number): string {
  const raw = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return bounded(maskSecrets(raw, { scanCap: Math.max(max * 8, 64_000) }).masked, max);
}

function field(error: unknown, key: string): unknown {
  return error && typeof error === 'object' ? (error as Record<string, unknown>)[key] : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(field(error, 'message') ?? field(error, 'error') ?? error ?? 'Unknown agent failure.');
}

function describeCause(value: unknown, seen = new Set<object>(), depth = 0): string {
  if (value === undefined || value === null || depth >= 5) return '';
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[circular cause]';
  seen.add(value);
  const code = field(value, 'code');
  const message = value instanceof Error ? value.message : field(value, 'message') ?? field(value, 'error');
  const nested = value instanceof Error ? value.cause : field(value, 'cause');
  return [code, message, describeCause(nested, seen, depth + 1)].filter(Boolean).join(' <- ');
}

function errorCause(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : field(error, 'cause');
  if (cause === undefined || cause === null) return undefined;
  return redact(describeCause(cause), MAX_CAUSE_CHARS) || undefined;
}

function classify(message: string, context: AgentFailureContext, error: unknown) {
  const lower = message.toLowerCase();
  const explicitCode = redact(context.code ?? field(error, 'code') ?? field(error, 'type') ?? '', 80);
  const explicitRetryable = context.retryable ?? (typeof field(error, 'retryable') === 'boolean' ? field(error, 'retryable') as boolean : undefined);
  if (context.kind) return { kind: context.kind, code: explicitCode || `${context.kind}-error`, retryable: explicitRetryable ?? false };
  if (/cancel|abort|stopp(?:ed|ing)|operator/.test(lower)) return { kind: 'operator' as const, code: explicitCode || 'operator-stop', retryable: false };
  if (/diagnostic|app_doctor|health check/.test(lower)) return { kind: 'diagnostic' as const, code: explicitCode || 'diagnostic-unhealthy', retryable: false };
  if (/provider|api|rate limit|overload|model|stream|timeout|http\s*(?:4|5)\d\d/.test(lower)) {
    return { kind: 'provider' as const, code: explicitCode || 'provider-error', retryable: explicitRetryable ?? /timeout|rate|overload|disconnect|temporar|http\s*5\d\d/.test(lower) };
  }
  return { kind: 'host' as const, code: explicitCode || 'host-error', retryable: explicitRetryable ?? false };
}

export function agentFailureBootId(): string { return processBootId; }

export function normalizeAgentFailure(error: unknown, context: AgentFailureContext = {}): AgentFailureReceipt {
  const message = redact(errorMessage(error), MAX_MESSAGE_CHARS) || 'Unknown agent failure.';
  const classified = classify(message, context, error);
  const sessionId = redact(context.sessionId || 'sessionless', 180);
  const requestId = redact(context.requestId || 'requestless', 180);
  const phase = redact(context.phase || 'terminal', 80);
  const bootId = redact(context.bootId || processBootId, 180);
  const at = Number.isFinite(context.at) ? Number(context.at) : Date.now();
  const cause = errorCause(error);
  const recovery = context.recovery ?? (classified.retryable ? 'retry' : classified.kind === 'operator' ? 'resume' : 'inspect_diagnostics');
  const fingerprintDigest = crypto.createHash('sha256')
    .update(JSON.stringify([phase, classified, message, cause, recovery]))
    .digest('hex');
  const digest = crypto.createHash('sha256').update(JSON.stringify([bootId, sessionId, requestId, phase, classified, message, cause, at])).digest('hex');
  return {
    schemaVersion: 'agent_failure_v1',
    incidentId: `incident-${digest.slice(0, 24)}`,
    incidentFingerprint: `incident-fingerprint-${fingerprintDigest.slice(0, 24)}`,
    ...classified,
    message,
    ...(cause ? { cause } : {}),
    recovery,
    sessionId,
    requestId,
    phase,
    bootId,
    at,
  };
}
