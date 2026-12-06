import { createContext, useContext } from 'react';

                                                                      
                                                                              
                                                                         
                                                                    
  
                                                                            
                                                       

export interface PromptOptions {
  title?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: 'text' | 'password';
  okLabel?: string;
  cancelLabel?: string;
}

export interface PromptApi {
  prompt: (message: string, opts?: PromptOptions) => Promise<string | null>;
  confirm: (message: string, opts?: { okLabel?: string; cancelLabel?: string; danger?: boolean }) => Promise<boolean>;
}

export const PromptContext = createContext<PromptApi | null>(null);

export function usePrompt(): PromptApi {
  const ctx = useContext(PromptContext);
  if (!ctx) {
                                                                              
    return {
      prompt: async (msg, opts) => {
        const r = window.prompt(msg, opts?.defaultValue);
        return r;
      },
      confirm: async (msg) => window.confirm(msg),
    };
  }
  return ctx;
}
