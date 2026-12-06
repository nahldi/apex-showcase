export interface TerminalSelectionItem {
  id: string;
}

export interface TerminalSelection {
  id: string;
  missingRequestedId: string | null;
}

   
                                                                               
                                                                             
                                                                            
   
export function resolveTerminalSelection(
  terminals: TerminalSelectionItem[],
  currentId: string,
  requestedId?: string | null,
): TerminalSelection {
  if (requestedId) {
    return terminals.some((terminal) => terminal.id === requestedId)
      ? { id: requestedId, missingRequestedId: null }
      : { id: '', missingRequestedId: requestedId };
  }
  if (currentId && terminals.some((terminal) => terminal.id === currentId)) {
    return { id: currentId, missingRequestedId: null };
  }
  return { id: terminals[0]?.id || '', missingRequestedId: null };
}
