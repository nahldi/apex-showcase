import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Layers, Check, AlertTriangle } from 'lucide-react';

interface CompactionOverlayProps {
  activeSessionId?: string;
}

type Phase = 'start' | 'done' | 'error';
type Reason = 'auto' | 'manual';

interface CompactionDetail {
  phase: Phase;
  sessionId?: string;
  reason?: Reason;
  info?: string;
}

interface OverlayState {
  phase: Phase;
  reason: Reason;
  info: string;
}

const DONE_FADE_MS = 1600;
const ERROR_FADE_MS = 2500;
const EXIT_ANIM_MS = 360;
                                                                              
                                                                             
                                                                              
                                                                   
const STUCK_START_MS = 300_000;

const PARTICLES = [0, 1, 2, 3, 4, 5, 6, 7];

export function CompactionOverlay(props: CompactionOverlayProps) {
  const { activeSessionId } = props;
  const [state, setState] = useState<OverlayState | null>(null);
  const [exiting, setExiting] = useState(false);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stuckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSessionIdRef = useRef(activeSessionId);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  function clearTimers() {
    if (dismissTimer.current != null) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
    if (exitTimer.current != null) {
      clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
    if (stuckTimer.current != null) {
      clearTimeout(stuckTimer.current);
      stuckTimer.current = null;
    }
  }

                                                                         
                                                                             
                                                                     
  useEffect(() => {
    clearTimers();
    setExiting(false);
    setState(null);
  }, [activeSessionId]);

  useEffect(() => {
    function beginExit(delayMs: number) {
      if (dismissTimer.current != null) clearTimeout(dismissTimer.current);
      dismissTimer.current = setTimeout(() => {
        setExiting(true);
        if (exitTimer.current != null) clearTimeout(exitTimer.current);
        exitTimer.current = setTimeout(() => {
          setState(null);
          setExiting(false);
        }, EXIT_ANIM_MS);
      }, delayMs);
    }

    function handler(ev: Event) {
      const detail = (ev as CustomEvent<CompactionDetail>).detail;
      if (!detail || !detail.phase) return;
      const currentId = activeSessionIdRef.current;
                                                                            
      if (!currentId) return;                                                  
      if (detail.sessionId && currentId && detail.sessionId !== currentId) {
        return;
      }

      clearTimers();
      setExiting(false);

      const reason: Reason = detail.reason === 'manual' ? 'manual' : 'auto';
      const info = typeof detail.info === 'string' ? detail.info : '';

      if (detail.phase === 'start') {
        setState({ phase: 'start', reason, info });
        stuckTimer.current = setTimeout(() => {
          stuckTimer.current = null;
                                                                                
                                                                           
          setState((prev) => (prev && prev.phase === 'start' ? null : prev));
        }, STUCK_START_MS);
        return;
      }

      if (detail.phase === 'done') {
        setState((prev) => ({ phase: 'done', reason: prev ? prev.reason : reason, info }));
        beginExit(DONE_FADE_MS);
        return;
      }

      if (detail.phase === 'error') {
        setState((prev) => ({ phase: 'error', reason: prev ? prev.reason : reason, info }));
        beginExit(ERROR_FADE_MS);
      }
    }

    window.addEventListener('cab:compaction-state', handler);
    return () => {
      window.removeEventListener('cab:compaction-state', handler);
      clearTimers();
    };
  }, []);                                                                  

  if (!state) return null;

  const isStart = state.phase === 'start';
  const isDone = state.phase === 'done';
  const isError = state.phase === 'error';

  let title = 'Compacting conversation...';
  if (isDone) title = 'Compacted';
  else if (isError) title = 'Compaction failed';

  let subtitle = '';
  if (isStart) {
    subtitle =
      state.reason === 'auto'
        ? 'Context is full, summarizing earlier turns'
        : 'Summarizing earlier turns';
  } else if (isDone) {
    subtitle = state.info || 'Earlier turns folded into a summary';
  } else {
    subtitle = state.info || 'Could not summarize earlier turns';
  }

  const accentRing = isError
    ? 'text-warn'
    : isDone
      ? 'text-success'
      : 'text-accent';

  return (
    <div
      className="fixed left-1/2 top-[18%] z-[200] -translate-x-1/2 pointer-events-none select-none"
      role="status"
      aria-live="polite"
    >
      <style>{`
        @keyframes apexCompactEnter {
          from { opacity: 0; transform: translateY(-10px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes apexCompactExit {
          from { opacity: 1; transform: translateY(0) scale(1); }
          to { opacity: 0; transform: translateY(-8px) scale(0.97); }
        }
        @keyframes apexCompactPulse {
          0%, 100% { transform: scale(1); opacity: 0.9; }
          50% { transform: scale(1.12); opacity: 1; }
        }
        @keyframes apexCompactSpin {
          to { transform: rotate(360deg); }
        }
        @keyframes apexCompactShimmer {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(220%); }
        }
        @keyframes apexCompactOrbit {
          0% { transform: rotate(var(--apex-a)) translateX(22px) scale(0.7); opacity: 0.25; }
          50% { transform: rotate(calc(var(--apex-a) + 180deg)) translateX(7px) scale(1); opacity: 1; }
          100% { transform: rotate(calc(var(--apex-a) + 360deg)) translateX(22px) scale(0.7); opacity: 0.25; }
        }
        @keyframes apexCompactBurst {
          0% { transform: scale(0.4); opacity: 0.85; }
          70% { opacity: 0.35; }
          100% { transform: scale(2.1); opacity: 0; }
        }
        @keyframes apexCompactCheckPop {
          0% { transform: scale(0.3); opacity: 0; }
          60% { transform: scale(1.18); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        .apex-compact-card {
          animation: apexCompactEnter 0.36s cubic-bezier(0.2, 0.8, 0.2, 1) both;
        }
        .apex-compact-card[data-exiting='true'] {
          animation: apexCompactExit 0.36s ease-in both;
        }
        @media (prefers-reduced-motion: reduce) {
          .apex-compact-card,
          .apex-compact-card[data-exiting='true'],
          .apex-compact-anim {
            animation: none !important;
          }
          .apex-compact-shimmer-fill {
            transform: none !important;
          }
        }
      `}</style>

      <div
        data-exiting={exiting ? 'true' : 'false'}
        className="apex-compact-card flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-panel/90 px-4 py-3 shadow-xl backdrop-blur-md"
        style={{ minWidth: '288px', maxWidth: '380px' }}
      >
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
          {isStart && (
            <>
              <span
                className="apex-compact-anim absolute inset-0 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle, rgba(204,120,92,0.28) 0%, rgba(204,120,92,0) 70%)',
                  animation: 'apexCompactPulse 1.8s ease-in-out infinite',
                }}
                aria-hidden="true"
              />
              {PARTICLES.map((i) => (
                <span
                  key={i}
                  className="apex-compact-anim absolute left-1/2 top-1/2 h-1 w-1 rounded-full bg-accent"
                  style={
                    {
                      marginLeft: '-2px',
                      marginTop: '-2px',
                      '--apex-a': `${(360 / PARTICLES.length) * i}deg`,
                      animation: `apexCompactOrbit 2.4s linear ${i * 0.12}s infinite`,
                    } as CSSProperties
                  }
                  aria-hidden="true"
                />
              ))}
              <Layers
                className={`apex-compact-anim relative ${accentRing}`}
                size={18}
                aria-hidden="true"
                style={{ animation: 'apexCompactSpin 3.6s linear infinite' }}
              />
            </>
          )}

          {isDone && (
            <>
              <span
                className="apex-compact-anim absolute inset-0 rounded-full border border-success"
                style={{ animation: 'apexCompactBurst 0.7s ease-out forwards' }}
                aria-hidden="true"
              />
              <Check
                className="apex-compact-anim relative text-success"
                size={20}
                aria-hidden="true"
                style={{ animation: 'apexCompactCheckPop 0.45s cubic-bezier(0.2,0.8,0.2,1) both' }}
              />
            </>
          )}

          {isError && (
            <AlertTriangle className="relative text-warn" size={18} aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-text-primary">{title}</div>
          <div className="truncate text-xs text-text-secondary">{subtitle}</div>

          {isStart && (
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-bg-input">
              <div
                className="apex-compact-shimmer-fill h-full w-1/3 rounded-full"
                style={{
                                                                                   
                                                                            
                  background:
                    'linear-gradient(90deg, rgb(var(--accent-rgb) / 0) 0%, var(--accent) 50%, rgb(var(--accent-rgb) / 0) 100%)',
                  animation: 'apexCompactShimmer 1.4s ease-in-out infinite',
                }}
                aria-hidden="true"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
