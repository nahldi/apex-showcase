import { agentFailureBootId, normalizeAgentFailure, type AgentFailureReceipt } from './agentFailureReceipt.js';

export type ResumedTurnPayloadPhase = 'start' | 'thinking' | 'tool_use' | 'tool_result' | 'done' | 'error' | 'reset';
export interface ResumedTurnPayload {
  sessionId: string; requestId: string; phase: ResumedTurnPayloadPhase; receiptId?: string;
  text?: string; error?: AgentFailureReceipt; data?: unknown; ts: number;
}

export function buildResumedTurnPayload(input: {
  sessionId: string; requestId: string; phase: ResumedTurnPayloadPhase; data?: unknown;
  receiptId?: string; text?: string; bootId?: string; at?: number;
}): ResumedTurnPayload {
  const at = Number.isFinite(input.at) ? Number(input.at) : Date.now();
  const rawError = input.phase === 'error'
    ? (input.data && typeof input.data === 'object' && 'error' in input.data ? (input.data as { error?: unknown }).error : input.data)
    : undefined;
  return {
    sessionId: String(input.sessionId || ''), requestId: String(input.requestId || ''), phase: input.phase,
    ...(input.receiptId ? { receiptId: input.receiptId } : {}), ...(input.text !== undefined ? { text: input.text } : {}),
    ...(input.phase === 'error' ? { error: normalizeAgentFailure(rawError, { sessionId: input.sessionId, requestId: input.requestId, phase: 'auto-resume', bootId: input.bootId || agentFailureBootId(), at }) } : input.data === undefined ? {} : { data: input.data }),
    ts: at,
  };
}
