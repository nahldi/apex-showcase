import { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Check, X, Wrench, AppWindow } from 'lucide-react';
import type { PermissionRequest } from '../types';
import { focusRing } from './ui/cn';
import { useOverlayGuard } from '../stores/embeds';

export function PermissionPrompt() {
  const [queue, setQueue] = useState<PermissionRequest[]>([]);
  const allowRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = window.api.permission.onRequest((req) => setQueue((q) => [...q, req]));
                                                                                
                                                                                
                         
    const offDismiss = window.api.permission.onDismiss(({ id }) => {
      setQueue((q) => q.filter((r) => r.id !== id));
    });
    return () => { off(); offDismiss(); };
  }, []);

  const cur = queue[0];

                                                                         
                                                                          
                                                                        
  useOverlayGuard(!!cur);

                                                                           
                                                                     
  useEffect(() => {
    if (!cur) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => allowRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        decide('deny');
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) || []).filter((node) => !node.hasAttribute('hidden'));
      if (!focusable.length) { e.preventDefault(); dialogRef.current?.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey, true);
      if (previous?.isConnected) previous.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id]);

  if (!cur) return null;

  function decide(d: 'allow' | 'deny', appDecision?: 'once' | 'always' | 'never') {
    const id = cur.id;
                                                                             
                                                                          
                                                                           
                                                                          
                                                                   
                                                                                
    void (async () => {
      try {
        await window.api.permission.respond(id, d, appDecision);
        setQueue((q) => q.filter((r) => r.id !== id));
      } catch {                                    }
    })();
  }

  const inputJson = (() => {
    try {
      return JSON.stringify(cur.input, null, 2);
    } catch {
      return String(cur.input);
    }
  })();

  return (
    <div className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-[10px] flex items-center justify-center animate-fade-in">
      {                                                                      
                                                     }
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="perm-prompt-title"
        className="w-[min(520px,calc(100vw-2rem))] rounded-lg bg-bg-overlay shadow-e4 animate-scale-in overflow-hidden"
      >
        <div className="px-5 h-14 border-b border-[var(--hairline)] flex items-center gap-2">
          <ShieldAlert size={14} className="text-warn" />
          <h2 id="perm-prompt-title" className="text-sm font-semibold text-text-secondary">Approve tool call</h2>
        </div>
        <div className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm">
            <Wrench size={14} className="text-accent" />
            <span className="font-mono font-semibold text-text-primary">{cur.toolName}</span>
            <span
              className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-md font-semibold ${
                cur.risk === 'high'
                  ? 'text-danger bg-danger/12 shadow-[inset_0_0_0_1px_rgb(var(--danger-rgb)/0.3)]'
                  : 'bg-bg-input text-text-tertiary'
              }`}
            >
              {cur.risk}
            </span>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-1">Input</div>
            <pre className="text-[11px] font-mono bg-bg-input rounded-md p-2.5 overflow-x-auto whitespace-pre-wrap max-h-64 shadow-[var(--cd-wellin)]">
              {inputJson}
            </pre>
          </div>
          {cur.appPolicy && (
            <div>
              <div className="text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-1">Application</div>
              <div className="flex items-center gap-2 text-sm">
                <AppWindow size={14} className="text-accent" />
                <span className="font-mono font-semibold text-text-primary">{cur.appPolicy.appId}</span>
                {cur.appPolicy.sensitive && (
                  <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-md font-semibold text-danger bg-danger/12 shadow-[inset_0_0_0_1px_rgb(var(--danger-rgb)/0.3)]">
                    sensitive
                  </span>
                )}
              </div>
              {cur.appPolicy.warning && (
                <p className="text-[11px] text-warn leading-relaxed mt-1">{cur.appPolicy.warning}</p>
              )}
            </div>
          )}
          <p className="text-[11px] text-text-tertiary leading-relaxed">
            {cur.appPolicy
              ? 'The agent wants to drive this application natively. Choose how much to trust it.'
              : 'The agent wants to run this tool on your machine. Allow once or deny.'}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-[var(--hairline)] flex-wrap">
          {cur.appPolicy && (
            <button
              onClick={() => decide('deny', 'never')}
              className={`h-8 px-3.5 rounded-[10px] flex items-center gap-1 text-xs font-medium text-danger bg-bg-overlay hover:bg-bg-hover hover:-translate-y-px transition mr-auto ${focusRing}`}
            >
              <X size={12} />
              Never for this app
            </button>
          )}
          <button
            onClick={() => decide('deny')}
            className={`h-8 px-3.5 rounded-[10px] flex items-center gap-1 text-xs font-medium text-text-secondary bg-bg-overlay hover:bg-bg-hover hover:-translate-y-px transition ${focusRing}`}
          >
            <X size={12} />
            Deny
          </button>
          {cur.appPolicy && !cur.appPolicy.sensitive && (
            <button
              onClick={() => decide('allow', 'always')}
              className={`h-8 px-3.5 rounded-[10px] flex items-center gap-1 text-xs font-medium text-text-secondary bg-bg-overlay hover:bg-bg-hover hover:-translate-y-px transition ${focusRing}`}
            >
              <Check size={12} />
              Always for this app
            </button>
          )}
          <button
            ref={allowRef}
            onClick={() => (cur.appPolicy && !cur.appPolicy.sensitive ? decide('allow', 'once') : decide('allow'))}
            className={`h-8 px-3.5 rounded-[10px] flex items-center gap-1 text-xs font-bold text-accent-foreground bg-accent [background-image:var(--cd-acgrad)] shadow-[var(--cd-acsh)] hover:-translate-y-px hover:shadow-[var(--cd-acshh)] transition ${focusRing}`}
          >
            <Check size={12} />
            {cur.appPolicy ? 'Allow once' : 'Allow'}
          </button>
        </div>
      </div>
    </div>
  );
}
