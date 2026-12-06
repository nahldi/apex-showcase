export type MobileSideChatErrorCode =
  | 'SIDECHAT_INVALID_REQUEST'
  | 'SIDECHAT_INVALID_SESSION'
  | 'SIDECHAT_ARCHIVED_SESSION'
  | 'SIDECHAT_PRINCIPAL_REQUIRED'
  | 'SIDECHAT_BUSY'
  | 'SIDECHAT_TIMEOUT'
  | 'SIDECHAT_CANCELLED'
  | 'SIDECHAT_EMPTY_ANSWER'
  | 'SIDECHAT_PROVIDER_ERROR';

export type MobileSideChatResult =
  | { ok: true; answer: string }
  | { ok: false; code: MobileSideChatErrorCode; error: string };

export interface MobileSideChatContext {
  signal: AbortSignal;
                                                                                             
  principal: string;
                                                                                
  requestId: string;
}

export interface MobileSideChatSessionProof {
  found?: boolean;
                                                                       
  exists?: boolean;
  archived?: boolean;
}

export interface StoredMobileSideChatSession {
  isArchived?: boolean;
}

export type MobileSideChatSessionResolution =
  | { ok: true }
  | { ok: false; code: 'SIDECHAT_INVALID_SESSION' | 'SIDECHAT_ARCHIVED_SESSION'; error: string };

                                                                                 
                                                                                   
                                                        
export function resolveMobileSideChatSession(
  live: MobileSideChatSessionProof | null | undefined,
  stored: StoredMobileSideChatSession | null | undefined,
): MobileSideChatSessionResolution {
  if (live?.archived === true || stored?.isArchived === true) {
    return { ok: false, code: 'SIDECHAT_ARCHIVED_SESSION', error: 'session is archived' };
  }
  if (live?.found === true || live?.exists === true || !!stored) return { ok: true };
  return { ok: false, code: 'SIDECHAT_INVALID_SESSION', error: 'session not found' };
}

export type MobileSideChatGateResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: MobileSideChatErrorCode; error: string };

export interface MobileSideChatGate {
  run<T>(
    principal: string,
    callerSignal: AbortSignal,
    task: (controller: AbortController) => Promise<T>,
  ): Promise<MobileSideChatGateResult<T>>;
  activeFor(principal: string): number;
}

                                                                                   
                                                                                  
                                                                                  
export function createMobileSideChatGate(options: {
  maxActivePerPrincipal?: number;
  timeoutMs?: number;
} = {}): MobileSideChatGate {
  const maxActivePerPrincipal = Math.max(1, Math.min(4, Math.floor(options.maxActivePerPrincipal ?? 2)));
  const timeoutMs = Math.max(10, Math.min(120_000, Math.floor(options.timeoutMs ?? 30_000)));
  const activeByPrincipal = new Map<string, number>();

  const keyOf = (principal: string) => String(principal || '').trim().toLowerCase();
  const activeFor = (principal: string) => activeByPrincipal.get(keyOf(principal)) || 0;

  return {
    activeFor,
    async run<T>(
      principal: string,
      callerSignal: AbortSignal,
      task: (controller: AbortController) => Promise<T>,
    ): Promise<MobileSideChatGateResult<T>> {
      const key = keyOf(principal);
      if (!key) {
        return { ok: false, code: 'SIDECHAT_PRINCIPAL_REQUIRED', error: 'authenticated side-chat principal required' };
      }
      if (callerSignal.aborted) {
        return { ok: false, code: 'SIDECHAT_CANCELLED', error: 'side chat cancelled' };
      }
      const active = activeByPrincipal.get(key) || 0;
      if (active >= maxActivePerPrincipal) {
        return { ok: false, code: 'SIDECHAT_BUSY', error: 'too many active side chats' };
      }

      activeByPrincipal.set(key, active + 1);
      let released = false;
      const releaseSlot = () => {
        if (released) return;
        released = true;
        const remaining = (activeByPrincipal.get(key) || 1) - 1;
        if (remaining > 0) activeByPrincipal.set(key, remaining);
        else activeByPrincipal.delete(key);
      };
      const controller = new AbortController();
      let abortCode: 'SIDECHAT_TIMEOUT' | 'SIDECHAT_CANCELLED' | null = null;
      let rejectAbort: (reason: Error) => void = () => {};
      const abortPromise = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
      const abort = (code: 'SIDECHAT_TIMEOUT' | 'SIDECHAT_CANCELLED') => {
        if (abortCode) return;
        abortCode = code;
        const reason = new Error(code === 'SIDECHAT_TIMEOUT' ? 'side chat timed out' : 'side chat cancelled');
        controller.abort(reason);
        rejectAbort(reason);
      };
      const onCallerAbort = () => abort('SIDECHAT_CANCELLED');
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      const timer = setTimeout(() => abort('SIDECHAT_TIMEOUT'), timeoutMs);

      try {
                                                                                      
                                                                                 
                                                        
        let taskPromise: Promise<T>;
        try { taskPromise = Promise.resolve(task(controller)); }
        catch (error) { releaseSlot(); throw error; }
                                                                                    
                                                                                  
                                                                                   
        taskPromise = taskPromise.finally(releaseSlot);
        const value = await Promise.race([taskPromise, abortPromise]);
        return { ok: true, value };
      } catch {
        if (abortCode === 'SIDECHAT_TIMEOUT') {
          return { ok: false, code: 'SIDECHAT_TIMEOUT', error: 'side chat timed out' };
        }
        if (abortCode === 'SIDECHAT_CANCELLED' || callerSignal.aborted || controller.signal.aborted) {
          return { ok: false, code: 'SIDECHAT_CANCELLED', error: 'side chat cancelled' };
        }
        return { ok: false, code: 'SIDECHAT_PROVIDER_ERROR', error: 'side chat provider failed' };
      } finally {
        clearTimeout(timer);
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}
