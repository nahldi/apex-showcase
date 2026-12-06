import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { X } from 'lucide-react';
import { cn } from './cn';

export type ToastVariant = 'neutral' | 'success' | 'warn' | 'danger';

export interface ToastOptions {
  title?: string;
  description?: string;
  variant?: ToastVariant;
                                                                                        
  duration?: number;
}

interface ToastEntry extends ToastOptions {
  id: number;
}

interface ToastContextValue {
                                                                    
  toast: (opts: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

                                                                             
                                                                                   
                                                                                    
const EDGE: Record<ToastVariant, string> = {
  neutral: 'border-l-accent',
  success: 'border-l-success',
  warn: 'border-l-warn',
  danger: 'border-l-danger',
};

   
                                                             
  
                                           
  
                                  
                                                   
   
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const idRef = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    (opts: ToastOptions) => {
      const id = ++idRef.current;
      const duration = opts.duration ?? 4000;
      setToasts((prev) => [...prev, { ...opts, id }]);
      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-lg border border-border border-l-2 bg-bg-overlay p-3 shadow-e3',
              'animate-slide-up motion-reduce:animate-none',
              EDGE[t.variant ?? 'neutral'],
            )}
          >
            <div className="min-w-0 flex-1">
              {t.title && (
                <div className="text-[13px] font-semibold text-text-primary">{t.title}</div>
              )}
              {t.description && (
                <div className={cn('text-xs text-text-secondary', t.title && 'mt-0.5')}>
                  {t.description}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
              className={cn(
                'shrink-0 rounded-md p-0.5 text-text-tertiary',
                'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                'hover:bg-bg-hover hover:text-text-primary',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cd-acfocus)]',
              )}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

   
                                                               
  
                                  
                                                                                      
   
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a <ToastProvider>');
  }
  return ctx;
}
