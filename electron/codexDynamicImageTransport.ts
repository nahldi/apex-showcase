import type { CodexDynamicToolTextItem, CodexTurnImageInput } from './payloadImage.js';

export type CodexImageSteerResult = {
  supported: boolean;
  accepted: boolean;
  error?: string;
};

type CodexRequest = (method: string, params: unknown, timeoutMs: number) => Promise<unknown>;
type Warn = (...args: unknown[]) => void;

function codexSteerUnsupported(error: string): boolean {
  return /-32601\b/.test(error)
    || /method\s+not\s+found/i.test(error)
    || /unknown\s+(method|request|variant)/i.test(error)
    || (/method/i.test(error) && /\b(not|unknown|unsupported)\b/i.test(error));
}

                                                                          
                                                                              
                                                                
export async function sendCodexTurnImageSteer(
  request: CodexRequest,
  threadId: string,
  turnId: string,
  images: CodexTurnImageInput[],
  warn: Warn = console.warn,
): Promise<CodexImageSteerResult> {
  if (!threadId || !turnId || images.length === 0) {
    const error = 'Codex image steer skipped because the active turn is no longer addressable';
    warn(`[codex] ${error}`);
    return { supported: true, accepted: false, error };
  }
  try {
    await request('turn/steer', { threadId, expectedTurnId: turnId, input: images }, 15_000);
    return { supported: true, accepted: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const unsupported = codexSteerUnsupported(error);
    warn('[codex] dynamic tool image steer failed; continuing with persisted text/path and sidecar:', error);
    return { supported: !unsupported, accepted: false, error };
  }
}

export type CodexDynamicToolDeliveryHooks = {
  persistSidecar: () => void;
  sendResponse: (responseItems: CodexDynamicToolTextItem[]) => void;
  injectImages: (images: CodexTurnImageInput[]) => Promise<CodexImageSteerResult>;
  stopAfterTool: () => void;
  warn?: Warn;
};

                                                                             
                                                                                          
                                                                             
                                                                  
export async function completeCodexDynamicToolDelivery(
  responseItems: CodexDynamicToolTextItem[],
  turnImages: CodexTurnImageInput[],
  quarantineImages: boolean,
  hooks: CodexDynamicToolDeliveryHooks,
): Promise<CodexImageSteerResult | null> {
  const warn = hooks.warn ?? console.warn;
  let stopInvoked = false;
  const stopOnce = () => {
    if (stopInvoked) return;
    stopInvoked = true;
    hooks.stopAfterTool();
  };
  try {
    try {
      hooks.persistSidecar();
    } catch (err) {
      warn('[codex] dynamic tool image sidecar persistence failed; continuing with text response:', err);
    }
    hooks.sendResponse(responseItems);
                                                                           
                                                                               
                                                          
    stopOnce();
    if (!quarantineImages && turnImages.length > 0) {
      try {
        return await hooks.injectImages(turnImages);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        warn('[codex] dynamic tool image injection rejected unexpectedly; continuing text-only:', error);
        return { supported: true, accepted: false, error };
      }
    }
    return null;
  } finally {
    stopOnce();
  }
}
