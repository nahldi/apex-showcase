import { useEffect, useRef, useState } from 'react';
import { Eye, ShieldAlert, Hand } from 'lucide-react';
import type { AgentControlStatus } from '../types';

                                                                             
                                                                
                                                                                    
                                                                 
                                                                             
                                                                          
                                                               
                                                                              
                                                                                  
                        

const IDLE: AgentControlStatus = { enabled: false, controlling: false, port: null, pid: 0, lastAction: null, lastActionAt: null };

const STYLE = `
@keyframes apex-agentctl-glow {
  0%, 100% { box-shadow: inset 0 0 0 2px rgba(var(--danger-rgb), 0.9), inset 0 0 34px rgba(var(--danger-rgb), 0.30), 0 0 0 1px rgba(var(--danger-rgb), 0.55); }
  50%      { box-shadow: inset 0 0 0 3px rgba(var(--danger-rgb), 1), inset 0 0 64px rgba(var(--danger-rgb), 0.52), 0 0 0 1px rgba(var(--danger-rgb), 0.85); }
}
@keyframes apex-agentctl-dot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50%      { opacity: 0.35; transform: scale(0.7); }
}
@keyframes apex-agentctl-slidein {
  from { transform: translate(-50%, -140%); opacity: 0; }
  to   { transform: translate(-50%, 0); opacity: 1; }
}
`;

export function AgentControlBanner() {
  const [status, setStatus] = useState<AgentControlStatus>(IDLE);
  const [disabling, setDisabling] = useState(false);
                                                                             
  const lastLabelRef = useRef<string | null>(null);
  if (status.lastAction) lastLabelRef.current = status.lastAction;

  useEffect(() => {
    const api = (window as any).api?.agentControl;
    if (!api) return;
    let alive = true;
    api.status?.().then((s: AgentControlStatus) => { if (alive && s) setStatus(s); }).catch(() => {});
    const off = api.onStatus?.((s: AgentControlStatus) => { if (alive) setStatus(s); });
    return () => { alive = false; try { off?.(); } catch {} };
  }, []);

  if (!status.enabled) return null;

  const controlling = status.controlling;
  const actionLabel = controlling ? (status.lastAction || lastLabelRef.current || 'Working') : null;

  const takeBack = async () => {
    setDisabling(true);
    try { await (window as any).api?.agentControl?.setEnabled?.(false); } catch {}
                                                               
    setStatus((s) => ({ ...s, enabled: false, controlling: false }));
    setDisabling(false);
  };

  return (
    <>
      <style>{STYLE}</style>

      {                                                                               }
      {controlling && (
        <div
          aria-hidden
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2147483000,
            pointerEvents: 'none',
            borderRadius: 10,
            animation: 'apex-agentctl-glow 1.15s ease-in-out infinite',
          }}
        />
      )}

      {                                                                      }
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'fixed',
          top: controlling ? 10 : 6,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 2147483001,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          maxWidth: 'min(680px, calc(100vw - 32px))',
          padding: controlling ? '8px 10px 8px 14px' : '5px 12px',
          borderRadius: 999,
          fontSize: 12.5,
          lineHeight: 1.2,
          userSelect: 'none',
          background: controlling
            ? 'linear-gradient(180deg, rgba(var(--danger-rgb),0.22), rgba(var(--danger-rgb),0.12))'
            : 'var(--bg-panel)',
          color: 'var(--text-primary)',
          border: controlling
            ? '1px solid rgba(var(--danger-rgb), 0.85)'
            : '1px solid var(--border)',
          boxShadow: controlling
            ? '0 6px 24px rgba(var(--danger-rgb), 0.35)'
            : '0 2px 10px rgba(0,0,0,0.25)',
          backdropFilter: 'blur(10px)',
          animation: controlling ? 'apex-agentctl-slidein 160ms ease-out' : undefined,
        }}
      >
        {controlling ? (
          <ShieldAlert size={15} strokeWidth={2.4} style={{ color: 'var(--danger)', flexShrink: 0 }} />
        ) : (
          <Eye size={14} strokeWidth={2.2} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontWeight: 650, whiteSpace: 'nowrap' }}>
            {controlling ? 'Agent is controlling this app' : 'Agent control is on'}
          </span>
          {controlling && actionLabel && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(var(--danger-rgb), 0.18)',
                color: 'var(--text-primary)',
                fontVariationSettings: '"wght" 500',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: 220,
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: 'var(--danger)',
                  animation: 'apex-agentctl-dot 0.9s ease-in-out infinite',
                  flexShrink: 0,
                }}
              />
              {actionLabel}
            </span>
          )}
          {!controlling && (
            <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
              viewing only · no input in progress
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={takeBack}
          disabled={disabling}
          title="Disable agent control immediately"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            marginLeft: 4,
            padding: controlling ? '5px 12px' : '3px 10px',
            borderRadius: 999,
            border: 'none',
            cursor: disabling ? 'default' : 'pointer',
            fontSize: 12,
            fontWeight: 650,
            whiteSpace: 'nowrap',
            background: controlling ? 'var(--danger)' : 'var(--bg-overlay)',
            color: controlling ? 'var(--accent-foreground)' : 'var(--text-primary)',
            outline: controlling ? 'none' : '1px solid var(--border)',
            opacity: disabling ? 0.6 : 1,
          }}
        >
          <Hand size={13} strokeWidth={2.4} />
          {controlling ? 'Take back control' : 'Turn off'}
        </button>
      </div>
    </>
  );
}

export default AgentControlBanner;
