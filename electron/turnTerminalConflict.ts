export interface TurnTerminalConflictInput {
  requestId: string;
  existingDisposition: string;
  attemptedDisposition: string;
  existingOwners: readonly string[];
  attemptedOwner: string;
}

export type TurnTerminalConflictDecision =
  | { shouldLog: false; message: null }
  | { shouldLog: true; message: string };

                                                                                
                                                                                  
export function decideTurnTerminalConflictLog(
  input: TurnTerminalConflictInput,
): TurnTerminalConflictDecision {
  if (input.existingDisposition === input.attemptedDisposition) {
    return { shouldLog: false, message: null };
  }
  const winningOwners = input.existingOwners.length > 0
    ? input.existingOwners.join(', ')
    : 'unknown-owner';
  return {
    shouldLog: true,
    message: `terminal winner for ${input.requestId}: kept ${input.existingDisposition} from ${winningOwners}`
      + ` because it committed first; refused ${input.attemptedDisposition} from ${input.attemptedOwner}`,
  };
}
