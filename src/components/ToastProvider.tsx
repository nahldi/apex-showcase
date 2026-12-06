import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import type { ToastMsg } from '../types';
import { useSafeTimeout } from '../lib/useSafeTimeout';

interface Ctx {
  toast: (m: Omit<ToastMsg, 'id'>) => void;
  dismiss: (id: string) => void;
}

const ToastCtx = createContext<Ctx | null>(null);

export function useToast() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error('useToast must be used inside ToastProvider');
  return c;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const safeTimeout = useSafeTimeout();

  const dismiss = useCallback((id: string) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (m: Omit<ToastMsg, 'id'>) => {
      const id = nanoid();
      const t: ToastMsg = { id, tone: 'info', ttl: 4000, ...m };
      setToasts((cur) => [...cur, t]);
      if (t.ttl && t.ttl > 0) safeTimeout(() => dismiss(id), t.ttl);
    },
    [dismiss, safeTimeout],
  );

  return (
    <ToastCtx.Provider value={{ toast, dismiss }}>
      {children}
      <div
        className="fixed top-12 right-4 z-[80] flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((t) => {
          const tone = t.tone || 'info';
          const Icon =
            tone === 'success' ? CheckCircle2 : tone === 'error' ? AlertCircle : tone === 'warn' ? AlertTriangle : Info;
          const tint =
            tone === 'success'
              ? 'border-success/40 text-success'
              : tone === 'error'
              ? 'border-danger/40 text-danger'
              : tone === 'warn'
              ? 'border-warn/40 text-warn'
              : 'border-accent/40 text-accent';
                                                                             
                                                                       
          const live = tone === 'error' || tone === 'warn' ? 'assertive' : 'polite';
          return (
            <div
              key={t.id}
              role={tone === 'error' || tone === 'warn' ? 'alert' : 'status'}
              aria-live={live}
              aria-atomic="true"
              className={`pointer-events-auto rounded-lg bg-bg-overlay border ${tint} shadow-e3 px-3 py-2.5 animate-slide-up`}
            >
              <div className="flex gap-2">
                <Icon size={14} className="mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0 text-xs text-text-primary">
                  {t.title && <div className="font-semibold mb-0.5">{t.title}</div>}
                  <div className="text-text-secondary break-words">{t.body}</div>
                </div>
                <button
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition shrink-0"
                >
                  <X size={11} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
