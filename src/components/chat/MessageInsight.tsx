import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, Wrench, X } from 'lucide-react';
import type { Message } from '../../types';
import { formatMessageUsageCost, usageBreakdownFromUsage } from '../../lib/cost';
import { ToolCallBlock } from './ToolCallBlock';
import { GLASS_EDGE } from './glass';
import { MicroTag } from './ember';
import { focusRing } from '../ui/cn';

function fmtTok(n: number): string {
  if (!n) return '0';
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

                                                                             
                                                                             
                                                                             
                                                                       
                                                                          
                                                                          
export function MessageInsight({
  usage,
  model,
  toolCalls,
  thinkingMs,
  edited,
}: {
  usage: Message['usage'];
  model?: string;
  toolCalls?: Message['toolCalls'];
  thinkingMs?: number;
  edited?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: -9999 });

  const breakdown = usageBreakdownFromUsage(usage, model);
  const totalCtx = breakdown.contextUsed;
  const inputT = breakdown.input;
                                                                                 
                                                                                
                                                                                  
                                                                 
  const ownFootprint = breakdown.input + breakdown.output;
  const cacheRead = breakdown.cacheRead;
  const cacheCreate = breakdown.cacheCreate;
  const outputT = breakdown.output;
  const thinkingOutput = breakdown.thinkingOutput;
  const cost = formatMessageUsageCost({ usage, model }, model);
                                                                              
                                                                           
                                                         
  const costUsd = cost ? cost.split(' | ').pop() || null : null;
  const tools = toolCalls || [];
  const shareDenom = Math.max(1, inputT + cacheRead + cacheCreate + outputT + thinkingOutput);

                                                                                     
                                                                                  
                                                                               
                                                                                
                                                                       
  const hasData = totalCtx > 0 || tools.length > 0 || thinkingMs != null;

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = btnRef.current?.getBoundingClientRect();
      if (!b) return;
      const W = 320;
      const margin = 8;
      const left = Math.min(Math.max(margin, b.left), window.innerWidth - W - margin);
                                                                               
                                                                                  
                                                                                
                                                                                
                                                                            
      const popH = popRef.current?.offsetHeight || 280;
      const spaceBelow = window.innerHeight - b.bottom;
      const spaceAbove = b.top;
      let top: number;
      if (spaceBelow >= popH + margin + 6) top = b.bottom + 6;
      else if (spaceAbove >= popH + margin + 6) top = b.top - 6 - popH;
      else top = spaceAbove > spaceBelow ? margin : b.bottom + 6;
      top = Math.max(margin, Math.min(top, window.innerHeight - popH - margin));
      setPos({ left, top });
    };
    place();
                                                                              
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

                                                                                
                                                                              
                                                            
  const Row = ({ label, value, hint, rgbVar }: { label: string; value: number; hint?: string; rgbVar: string }) => (
    <div className="min-w-0 py-0.5" title={hint}>
      <div className="flex items-baseline justify-between gap-2">
        <MicroTag className="truncate">{label}</MicroTag>
        <span className="font-mono tabular-nums text-[10px] text-text-secondary shrink-0">{value.toLocaleString()}</span>
      </div>
      <span className="mt-0.5 block h-1 rounded-full overflow-hidden" style={{ background: 'rgb(var(--bg-base-rgb) / 0.8)' }}>
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.max(2, (value / shareDenom) * 100)}%`, background: `rgb(var(${rgbVar}) / 0.75)` }}
        />
      </span>
    </div>
  );

  if (!hasData) return null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Token usage + tool calls for this message"
        aria-expanded={open}
        className={`inline-flex items-center gap-1 h-5 px-2 rounded-full text-[10px] font-mono transition ${focusRing} ${
          open
            ? 'bg-bg-hover text-text-secondary shadow-[inset_0_0_0_1px_var(--cd-hairline)]'
            : 'text-text-muted hover:text-text-secondary hover:bg-bg-hover hover:shadow-[inset_0_0_0_1px_var(--cd-hairline)]'
        }`}
      >
        <BarChart3 size={10} aria-hidden="true" />
        <span>{fmtTok(ownFootprint)}</span>
        {tools.length > 0 && (
          <span className="flex items-center gap-0.5 text-accent/80">
            · <Wrench size={9} aria-hidden="true" /> {tools.length}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            style={{ position: 'fixed', left: pos.left, top: pos.top, width: 320, maxHeight: 'calc(100vh - 16px)', boxShadow: `var(--shadow-e4), ${GLASS_EDGE}` }}
            className="glass z-[120] flex flex-col rounded-xl overflow-hidden animate-scale-in"
            role="dialog"
            aria-label="Message details"
          >
            <div className="relative shrink-0 flex items-center justify-between pl-4 pr-2 py-2.5">
              <span className="text-[10px] uppercase tracking-[0.16em] font-semibold text-text-tertiary">This message</span>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                title="Close"
                className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-bg-hover text-text-muted hover:text-text-primary transition ${focusRing}`}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
            <div className="relative flex-1 min-h-0 overflow-y-auto scrollbar-thin">
              {totalCtx > 0 && (
                <div className="px-4 pb-3">
                  {                                                    }
                  <div className="flex items-end justify-between gap-3 mb-2">
                    <div>
                      <div className="text-[20px] leading-none font-mono font-semibold tabular-nums text-text-primary">
                        {fmtTok(ownFootprint)}
                      </div>
                      <div className="mt-1 text-[9px] uppercase tracking-[0.12em] text-text-muted">tokens this turn</div>
                    </div>
                    {costUsd && (
                      <div className="text-right" title={cost || undefined}>
                        <div className="text-[15px] font-mono font-semibold tabular-nums text-text-secondary">{costUsd}</div>
                        <div className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-text-muted">notional cost</div>
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg px-2.5 py-2 space-y-0.5" style={{ background: 'rgb(var(--bg-base-rgb) / 0.45)', boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
                    <Row label="Fresh input" value={inputT} hint="uncached prompt tokens" rgbVar="--accent-rgb" />
                    {cacheRead > 0 && <Row label="Cached input" value={cacheRead} hint="read from prompt cache (~10% cost)" rgbVar="--success-rgb" />}
                    {cacheCreate > 0 && <Row label="Cache write" value={cacheCreate} hint="written to prompt cache (~125% cost)" rgbVar="--warn-rgb" />}
                    <Row label="Output" value={outputT} hint="generated tokens" rgbVar="--text-secondary-rgb" />
                    {thinkingOutput > 0 && <Row label="Thinking output" value={thinkingOutput} hint="billed reasoning tokens included in output" rgbVar="--text-muted-rgb" />}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2 text-[11px]">
                    <span className="text-text-secondary font-medium">Context total</span>
                    <span className="font-mono tabular-nums text-text-primary">{totalCtx.toLocaleString()}</span>
                  </div>
                </div>
              )}
              {(thinkingMs != null || edited) && (
                <div className="px-4 py-2 border-t border-border-subtle text-[10px] text-text-muted font-mono flex gap-2">
                  {thinkingMs != null && <span className="text-accent/80">Thought {Math.round(thinkingMs / 100) / 10}s</span>}
                  {edited && <span>· edited</span>}
                </div>
              )}
              {tools.length > 0 && (
                <div className="px-2.5 py-2.5 border-t border-border-subtle">
                  <div className="px-1.5 pb-1.5 text-[9px] uppercase tracking-[0.14em] text-text-muted font-semibold">
                    {tools.length} tool {tools.length === 1 ? 'call' : 'calls'}
                  </div>
                  <div className="space-y-1">
                    {tools.map((tc) => (
                      <ToolCallBlock key={tc.id} tc={tc} initiallyExpanded={false} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
