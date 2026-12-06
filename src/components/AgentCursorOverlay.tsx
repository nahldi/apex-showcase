import { useEffect, useRef, useState } from 'react';
import { MousePointer2, Keyboard } from 'lucide-react';
import { useSafeTimeout } from '../lib/useSafeTimeout';

interface CursorState {
  x: number;
  y: number;
  visible: boolean;
  label: string;
  showRipple: boolean;
  rippleKey: number;
  showKeyChip: boolean;
  keyChipText: string;
  keyChipKey: number;
}

const INIT: CursorState = {
  x: 0,
  y: 0,
  visible: false,
  label: '',
  showRipple: false,
  rippleKey: 0,
  showKeyChip: false,
  keyChipText: '',
  keyChipKey: 0,
};

export function AgentCursorOverlay({
  containerRef,
  sessionId,
}: {
  containerRef: React.RefObject<HTMLElement>;
                                                                              
                                                                            
                                                                         
  sessionId?: string;
}) {
  const [state, setState] = useState<CursorState>(INIT);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyChipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safeTimeout = useSafeTimeout();
                                                                            
                                                                
  const pendingMoveRef = useRef<{ x: number; y: number } | null>(null);
  const rafScheduledRef = useRef(false);

  useEffect(() => {
    const off = window.api.agentCursor.onEvent((info) => {
                                                                              
                                                                        
                                                                               
                                                          
      if (sessionId && info.sessionId && info.sessionId !== sessionId) return;
      const rect = containerRef.current?.getBoundingClientRect();
      const offsetX = rect ? rect.left : 0;
      const offsetY = rect ? rect.top : 0;
      const absX = (info.x ?? 0) + offsetX;
      const absY = (info.y ?? 0) + offsetY;

      if (info.type === 'move') {
        pendingMoveRef.current = { x: absX, y: absY };
        if (!rafScheduledRef.current) {
          rafScheduledRef.current = true;
          requestAnimationFrame(() => {
            rafScheduledRef.current = false;
            const m = pendingMoveRef.current;
            pendingMoveRef.current = null;
            if (m) {
              setState((s) => ({ ...s, x: m.x, y: m.y, visible: true, label: 'moving' }));
            }
          });
        }
      } else if (info.type === 'click') {
        const k = Date.now();
        setState((s) => ({
          ...s,
          x: absX,
          y: absY,
          visible: true,
          label: info.double ? 'double-click' : `${info.button || 'left'} click`,
          showRipple: true,
          rippleKey: k,
        }));
        safeTimeout(() => {
          setState((s) => (s.rippleKey === k ? { ...s, showRipple: false } : s));
        }, 700);
      } else if (info.type === 'scroll') {
        setState((s) => ({
          ...s,
          x: absX,
          y: absY,
          visible: true,
          label: `scroll ${(info.dy ?? 0) > 0 ? '↓' : '↑'} ${Math.abs(info.dy ?? 0)}px`,
        }));
      } else if (info.type === 'type') {
        const k = Date.now();
        setState((s) => ({
          ...s,
          visible: true,
          label: 'typing',
          showKeyChip: true,
          keyChipText: (info.text || '').slice(0, 24) + ((info.text || '').length > 24 ? '…' : ''),
          keyChipKey: k,
        }));
        if (keyChipTimerRef.current) clearTimeout(keyChipTimerRef.current);
        keyChipTimerRef.current = setTimeout(() => {
          setState((s) => (s.keyChipKey === k ? { ...s, showKeyChip: false } : s));
        }, 1400);
      } else if (info.type === 'key') {
        const k = Date.now();
        setState((s) => ({
          ...s,
          visible: true,
          label: `key ${info.key}`,
          showKeyChip: true,
          keyChipText: info.key || '',
          keyChipKey: k,
        }));
        if (keyChipTimerRef.current) clearTimeout(keyChipTimerRef.current);
        keyChipTimerRef.current = setTimeout(() => {
          setState((s) => (s.keyChipKey === k ? { ...s, showKeyChip: false } : s));
        }, 1200);
      }

      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setState((s) => ({ ...s, visible: false, label: '' }));
      }, 3500);
    });

    return () => {
      off();
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (keyChipTimerRef.current) clearTimeout(keyChipTimerRef.current);
    };
  }, [containerRef, sessionId]);

  if (!state.visible) return null;

  return (
    <div className="fixed inset-0 pointer-events-none z-[60]">
      {state.showRipple && (
        <div
          key={state.rippleKey}
          className="absolute rounded-full border-2 border-accent animate-ping"
          style={{
            left: state.x - 18,
            top: state.y - 18,
            width: 36,
            height: 36,
            opacity: 0.9,
          }}
        />
      )}
      <div
        className="absolute transition-all duration-200 ease-out"
        style={{ left: state.x, top: state.y }}
      >
        <MousePointer2
          size={24}
          className="drop-shadow-lg"
          style={{
                                                                          
                                                                                   
                                                           
            fill: 'var(--agent-cursor)',
            color: 'var(--agent-cursor-ink)',
            transform: 'translate(-2px, -2px)',
            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))',
          }}
        />
        <div className="absolute left-5 top-5 flex items-center gap-1 px-1.5 py-0.5 rounded bg-accent text-accent-foreground text-[10px] font-semibold shadow-lg whitespace-nowrap">
          {state.label}
        </div>
      </div>
      {state.showKeyChip && (
        <div
          className="absolute flex items-center gap-1 px-2 py-1 rounded-md bg-bg-overlay border border-accent shadow-e3 animate-fade-in"
          style={{ left: state.x + 28, top: state.y + 28 }}
        >
          <Keyboard size={11} className="text-accent" />
          <span className="text-[11px] font-mono text-text-primary">{state.keyChipText}</span>
        </div>
      )}
    </div>
  );
}
