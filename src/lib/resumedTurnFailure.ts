import type { AgentFailureReceipt } from '../types';

export function formatResumedTurnFailure(receipt?: AgentFailureReceipt): string {
  if (!receipt) return 'Auto-wake continuation failed.';
  const action = receipt.recovery === 'retry' ? 'Retry is safe.'
    : receipt.recovery === 'resume' ? 'Resume from the durable checkpoint.'
      : receipt.recovery === 'inspect_diagnostics' ? `Inspect diagnostics with incident ${receipt.incidentId}.`
        : 'No automatic recovery is available.';
  return `${receipt.message} (${receipt.kind}:${receipt.code}) ${action}`;
}
