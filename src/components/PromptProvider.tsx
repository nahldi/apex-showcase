import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { PromptContext, PromptOptions } from '../lib/useNativePrompt';

interface PendingPrompt {
  id: number;
  kind: 'prompt';
  message: string;
  opts: PromptOptions;
  resolve: (v: string | null) => void;
}
interface PendingConfirm {
  id: number;
  kind: 'confirm';
  message: string;
  okLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (v: boolean) => void;
}

type PendingItem = PendingPrompt | PendingConfirm;

export function PromptProvider({ children }: { children: ReactNode }) {
                                                                              
                                                                                
                                                                          
                                                                              
  const [queue, setQueue] = useState<PendingItem[]>([]);
  const pending = queue[0] ?? null;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const nextIdRef = useRef(0);
  const [value, setValue] = useState('');
  const [readyId, setReadyId] = useState<number | null>(null);
  const readyIdRef = useRef<number | null>(null);
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const settlingIdRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (pending?.kind === 'prompt') setValue(pending.opts.defaultValue || '');
    else setValue('');
    const id = pending?.id ?? null;
    readyIdRef.current = id;
    setReadyId(id);
    if (!pending) return;
    const frame = requestAnimationFrame(() => {
      if (queueRef.current[0]?.id !== id) return;
      if (pending.kind === 'prompt') inputRef.current?.focus();
      else actionRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);

  const promptFn = useCallback(
    (message: string, opts?: PromptOptions) =>
      new Promise<string | null>((resolve) => {
        const id = ++nextIdRef.current;
        setQueue((q) => [...q, { id, kind: 'prompt', message, opts: opts || {}, resolve }]);
      }),
    [],
  );

  const confirmFn = useCallback(
    (message: string, opts?: { okLabel?: string; cancelLabel?: string; danger?: boolean }) =>
      new Promise<boolean>((resolve) => {
        const id = ++nextIdRef.current;
        setQueue((q) => [
          ...q,
          {
            id,
            kind: 'confirm',
            message,
            okLabel: opts?.okLabel,
            cancelLabel: opts?.cancelLabel,
            danger: opts?.danger,
            resolve,
          },
        ]);
      }),
    [],
  );

                                                                            
                                                                              
                                                                              
                                                                           
  const close = useCallback((expectedId: number, result: string | boolean | null) => {
    if (readyIdRef.current !== expectedId) return;
    if (settlingIdRef.current === expectedId) return;
    const head = queueRef.current[0];
    if (!head || head.id !== expectedId) return;
    settlingIdRef.current = expectedId;
    setSettlingId(expectedId);
    if (head.kind === 'prompt') head.resolve(result as string | null);
    else head.resolve(result as boolean);
    setQueue((q) => (q[0]?.id === expectedId ? q.slice(1) : q));
  }, []);

  const pendingBusy = !!pending && (readyId !== pending.id || settlingId === pending.id);

  const dialogTitle =
    pending?.kind === 'prompt'
      ? pending.opts.title || 'Input required'
      : pending?.kind === 'confirm'
      ? 'Confirm'
      : '';

  return (
    <PromptContext.Provider value={{ prompt: promptFn, confirm: confirmFn }}>
      {children}
      <Modal
        open={!!pending}
        onClose={() => {
          if (pending) close(pending.id, pending.kind === 'prompt' ? null : false);
        }}
        title={dialogTitle}
        size="sm"
      >
        {pending && (
          <div className="space-y-3">
            <div className="text-sm text-text-secondary whitespace-pre-wrap">{pending.message}</div>
            {pending.kind === 'prompt' && (
              <input
                ref={inputRef}
                type={pending.opts.inputType || 'text'}
                value={value}
                disabled={pendingBusy}
                placeholder={pending.opts.placeholder}
                aria-label={dialogTitle}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') close(pending.id, value);
                  if (e.key === 'Escape') close(pending.id, null);
                }}
                className="w-full h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary"
              />
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                onClick={() => close(pending.id, pending.kind === 'prompt' ? null : false)}
                disabled={pendingBusy}
                aria-busy={pendingBusy || undefined}
                className="h-8 px-3 rounded-md text-xs text-text-secondary hover:bg-bg-hover transition disabled:opacity-50"
              >
                {pending.kind === 'confirm' && pending.cancelLabel ? pending.cancelLabel : 'Cancel'}
              </button>
              <button
                ref={actionRef}
                onClick={() => close(pending.id, pending.kind === 'prompt' ? value : true)}
                disabled={pendingBusy}
                aria-busy={pendingBusy || undefined}
                className={`h-8 px-3 rounded-md text-xs font-semibold transition disabled:opacity-50 ${
                  pending.kind === 'confirm' && pending.danger
                    ? 'bg-danger hover:bg-danger text-bg-base'
                    : 'bg-accent hover:bg-accent-hover text-accent-foreground'
                }`}
              >
                {pending.kind === 'prompt'
                  ? pending.opts.okLabel || 'OK'
                  : pending.okLabel || 'Confirm'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </PromptContext.Provider>
  );
}
