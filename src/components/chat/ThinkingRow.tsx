import { memo, useEffect, useRef, useState } from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';
import { focusRing } from '../ui/cn';
import { usePersistedExpanded } from '../../lib/collapseState';
import { StateOrb } from './ember';

                                                                             
                                                                               
                                                                     
function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem ? `${m}m ${rem}s` : `${m}m`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

                                                                                  
                                                                              
                                                                            
                                                           
export const ThinkingRow = memo(function ThinkingRow({
  id,
  text,
  streaming,
  startedAt,
  thinkingMs,
}: {
  id?: string;
  text: string;
  streaming: boolean;
  startedAt?: number;
  thinkingMs?: number;
}) {
                                                                               
                                                                                
                                                                           
  const [open, toggle] = usePersistedExpanded(id ? `think:${id}` : '', false);
  const liveRef = useRef<HTMLDivElement>(null);
                                                                
  const [nowTick, setNowTick] = useState(() => (startedAt ? startedAt : 0));
                                                                              
                                                                                 
                                                                             
                                                                               
                                                                            
  useEffect(() => {
    if (!streaming) return;
    setNowTick(Date.now());
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [streaming]);
                                                                               
                                                                     
  const innerStickRef = useRef(true);
  useEffect(() => {
    if (open && streaming && innerStickRef.current && liveRef.current)
      liveRef.current.scrollTop = liveRef.current.scrollHeight;
  }, [text, open, streaming]);

                                                                                 
                                                                                     
  if (!text && !streaming) return null;

  const liveSec = streaming && startedAt ? (nowTick - startedAt) / 1000 : 0;
  const label = streaming
    ? `Thinking… ${fmtDuration(liveSec)}`
    : thinkingMs != null
    ? `Thought for ${fmtDuration(thinkingMs / 1000)}`
    : 'Thought';

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={label}
        data-live={streaming ? 'true' : 'false'}
        className={`group/think inline-flex items-center gap-1.5 rounded-full bg-bg-elevated/70 px-2.5 py-1 text-2xs text-text-tertiary shadow-[inset_0_1px_0_rgb(var(--text-primary-rgb)/0.04),inset_0_0_0_1px_var(--cd-hairline)] transition hover:bg-bg-hover hover:text-text-secondary ${focusRing}`}
      >
        {streaming ? (
                                                                           
                                                                            
                                                                              
          <StateOrb state="thinking" size={12} className="shrink-0" title="Reasoning" />
        ) : (
          <Sparkles size={11} className="text-text-muted shrink-0" aria-hidden="true" />
        )}
        <span className="font-medium">{label}</span>
        {text.length > 0 && (
          <span className="text-text-muted opacity-0 group-hover/think:opacity-100 transition">
            · {text.length.toLocaleString()} chars
          </span>
        )}
        <ChevronRight size={11} className={`text-text-muted transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        text.length > 0 ? (
          <div
            ref={liveRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              innerStickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
            }}
            className="relative mt-1.5 ml-1.5 pl-4 pr-3 py-2.5 max-h-64 overflow-y-auto scrollbar-thin rounded-lg bg-bg-input text-xs leading-relaxed text-text-tertiary whitespace-pre-wrap break-words font-mono"
            style={{ boxShadow: 'var(--cd-wellin)' }}
          >
            <span aria-hidden="true" className="absolute left-1.5 top-2.5 bottom-2.5 w-px rounded-full" style={{ background: 'rgb(var(--accent-rgb) / 0.35)' }} />
            {text}
          </div>
        ) : (
          <div
            data-empty-thinking-status
            className="mt-1.5 ml-1.5 rounded-lg bg-bg-input px-3 py-2.5 text-xs leading-relaxed text-text-tertiary"
            style={{ boxShadow: 'var(--cd-wellin)' }}
          >
            <div>Reasoning is happening provider-side. This model is not streaming a summary.</div>
            <div className="mt-1 font-mono text-text-muted">
              Elapsed {fmtDuration(streaming ? liveSec : (thinkingMs || 0) / 1000)}
            </div>
          </div>
        )
      )}
    </div>
  );
});
