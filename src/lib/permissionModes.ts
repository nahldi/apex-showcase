                                                                            
                                                                          
                                                  
  
                                                                     
                                                                              
                                                                        
                                                                              
                                                        
import type { PermissionMode } from '../types';

export interface PermissionModeOption {
  id: PermissionMode;
                                                                             
  label: string;
                                                                         
  description: string;
}

export const PERMISSION_MODES: PermissionModeOption[] = [
  {
    id: 'default',
    label: 'Ask when needed',
    description: 'Apex checks with you before anything risky. Safe steps go through.',
  },
  {
    id: 'plan',
    label: 'Plan only',
    description: 'Apex can look at things but change nothing. It writes a plan instead.',
  },
  {
    id: 'acceptEdits',
    label: 'Accept file edits',
    description: 'File edits in your folder go through. Commands and everything else still ask.',
  },
  {
    id: 'auto',
    label: 'Auto approve safe work',
    description: 'Reading files and a short list of safe commands go through. Everything else asks.',
  },
  {
    id: 'dontAsk',
    label: 'Do not ask',
    description: 'Apex stops asking and allows what it tries.',
  },
  {
    id: 'delegate',
    label: 'Delegate',
    description: 'For work handed to a helper. Approvals behave like Ask when needed.',
  },
  {
    id: 'bypassPermissions',
    label: 'Full access',
    description: 'Apex acts without asking. Only for work you trust it with.',
  },
];

const BY_ID = new Map<string, PermissionModeOption>(PERMISSION_MODES.map((m) => [m.id, m]));

                                                                        
export function permissionModeLabel(id: string | undefined | null): string {
  return (id && BY_ID.get(id)?.label) || PERMISSION_MODES[0].label;
}

                                                                           
export function permissionModeDescription(id: string | undefined | null): string {
  return (id && BY_ID.get(id)?.description) || '';
}
