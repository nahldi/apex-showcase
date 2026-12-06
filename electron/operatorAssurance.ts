import {
  buildReturnSnapshot,
  type ReceiptInput,
  type ReturnSnapshot,
  type SnapshotInput,
} from './assuranceProjections.js';

export const OPERATOR_ASSURANCE_SCHEMA = 'operator_assurance_v1' as const;
const MAX_RECEIPTS = 100;
const MAX_TEXT = 240;

export interface OperatorReturnReceipt extends ReturnSnapshot {
  assuranceSchema: typeof OPERATOR_ASSURANCE_SCHEMA;
  generatedAtCdt: string;
}

export interface OperatorWorkflowTerminalEvent {
  agentId: string;
  agentType?: string;
  provider?: string;
  title?: string;
  phase: string;
  ok?: boolean;
  createdAtCdt: string;
  recovery?: { status?: string } | null;
}

   
                                                                           
                                                                             
                                                                           
   
export function operatorAssuranceReceiptFromWorkflowEvent(
  event: OperatorWorkflowTerminalEvent,
): ReceiptInput | null {
  if (event.phase !== 'done' || event.ok !== true || event.recovery) return null;
  const agentId = boundedText(event.agentId);
  if (!agentId) return null;
  const title = boundedText(event.title) || agentId;
  return {
    id: `${agentId}:${event.createdAtCdt}`,
    type: 'workflow-terminal',
    producer: boundedText(event.provider) || boundedText(event.agentType) || 'apex-agent',
    verified: true,
    summary: `${title} completed`,
    createdAtCdt: event.createdAtCdt,
  };
}

function boundedText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, MAX_TEXT) : null;
}

   
                                                                          
                                                                          
                                                                     
   
export function buildOperatorReturnReceipt(input: SnapshotInput): OperatorReturnReceipt {
  const receipts = input.receipts.slice(-MAX_RECEIPTS).map((receipt) => ({
    ...receipt,
    id: boundedText(receipt.id) || 'unknown-receipt',
    type: boundedText(receipt.type) || 'unknown',
    producer: boundedText(receipt.producer) || 'unknown',
    summary: boundedText(receipt.summary) ?? undefined,
    createdAtCdt: boundedText(receipt.createdAtCdt) || input.nowCdt,
  }));
  const snapshot = buildReturnSnapshot({
    ...input,
    goal: boundedText(input.goal),
    owner: boundedText(input.owner),
    receipts,
    openDecisions: input.openDecisions?.slice(0, 20).map((decision) => ({
      id: boundedText(decision.id) || 'unknown-decision',
      question: boundedText(decision.question) || 'Unspecified decision',
    })),
    plannedNext: input.plannedNext
      ? {
          id: boundedText(input.plannedNext.id) || 'next',
          action: boundedText(input.plannedNext.action) || 'No concrete next action recorded',
        }
      : null,
    activeEffects: input.activeEffects?.slice(0, 20).map((effect) => ({
      id: boundedText(effect.id) || 'unknown-effect',
      state: effect.state,
    })),
  });
  return {
    assuranceSchema: OPERATOR_ASSURANCE_SCHEMA,
    generatedAtCdt: input.nowCdt,
    ...snapshot,
  };
}
