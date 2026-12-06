import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import type { Effort } from '../../types';
import {
  effortLadderLabel,
  effortLevelsForModel,
  normalizeEffortForModel,
  thinkAccentFamily,
  type EffortLevel,
} from '../../lib/effort';

interface ThinkingSelectorProps {
  model: string;
  value: Effort;
  fast?: boolean;
  onChange: (e: Effort) => void;
                                                                           
                                                                           
  ultraEffort?: Effort;
  onUltraEffortChange?: (e: Effort) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

                                                                                  
                                                                                
                                                                     
const accentPill = (v: string): React.CSSProperties => ({
  color: `rgb(var(${v}))`,
  borderColor: `rgb(var(${v}) / 0.5)`,
  backgroundColor: `rgb(var(${v}) / 0.12)`,
});

                                                                            
                                                     
const FAST_OPUS_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;
const FAST_LEVEL: EffortLevel = {
  id: 'fast',
  name: 'Fast',
  short: 'Fast',
  desc: 'Quickest replies · keeps the selected reasoning level',
  tier: 'normal',
};

                                                                              
                                                         
function leadStopsFor(levels: EffortLevel[]): EffortLevel[] {
  return levels.filter((l) => l.tier === 'normal' || l.tier === 'max');
}

export function ThinkingSelector(props: ThinkingSelectorProps) {
  const { model, value, fast = false, onChange, ultraEffort, onUltraEffortChange, open, onOpenChange } = props;

  const fastEligible = useMemo(() => FAST_OPUS_RE.test(model || ''), [model]);
  const baseLevels = useMemo(() => effortLevelsForModel(model), [model]);
  const levels = useMemo(
    () => (fastEligible ? [FAST_LEVEL, ...baseLevels] : baseLevels),
    [baseLevels, fastEligible],
  );
  const normalized = useMemo(
    () => (fast && fastEligible ? 'fast' : normalizeEffortForModel(value, model)),
    [fast, fastEligible, value, model],
  );
  const activeIndex = useMemo(() => {
    const i = levels.findIndex((l) => l.id === normalized);
    return i < 0 ? 0 : i;
  }, [levels, normalized]);
  const active = levels[activeIndex] ?? levels[0];
  const isTeamTier = active?.tier === 'ultra' || active?.tier === 'ascend';

                                                                               
                                                                             
  const leadStops = useMemo(() => leadStopsFor(baseLevels), [baseLevels]);
  const leadCeiling = leadStops[leadStops.length - 1]?.id;
  const leadActive = useMemo(() => {
    const id = ultraEffort && leadStops.some((l) => l.id === ultraEffort) ? ultraEffort : leadCeiling;
    return id;
  }, [ultraEffort, leadStops, leadCeiling]);

                                                                               
  const family = useMemo(() => thinkAccentFamily(model), [model]);
  const accentVars = useMemo(
    () =>
      ({
        '--think-accent-rgb': family === 'codex' ? 'var(--tier-codex-rgb)' : 'var(--tier-claude-rgb)',
        '--think-accent-2-rgb': family === 'codex' ? 'var(--tier-codex-2-rgb)' : 'var(--tier-claude-2-rgb)',
      }) as React.CSSProperties,
    [family],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

                                                                                 
                                                                               
  const PANEL_W = 320;
  const [coords, setCoords] = useState<{ bottom: number; left: number } | null>(null);
  useEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const margin = 8;
      let left = r.right - PANEL_W;
      left = Math.max(margin, Math.min(left, window.innerWidth - PANEL_W - margin));
      setCoords({ bottom: window.innerHeight - r.top + 6, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

                                                                       
  const prevOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    const raf = requestAnimationFrame(() => {
      const engaged = listRef.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]');
      engaged?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

                                                
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  const commitIndex = useCallback(
    (idx: number) => {
      const next = levels[Math.min(levels.length - 1, Math.max(0, idx))];
      if (next && next.id !== normalized) onChange(next.id);
    },
    [levels, normalized, onChange],
  );

                                                                         
                                                                          
  const onListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (dir !== 0) {
        e.preventDefault();
        const next = Math.min(levels.length - 1, Math.max(0, activeIndex + dir));
        commitIndex(next);
        requestAnimationFrame(() => {
          const engaged = listRef.current?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[next];
          engaged?.focus({ preventScroll: true });
        });
        return;
      }
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        commitIndex(e.key === 'Home' ? 0 : levels.length - 1);
      }
    },
    [levels.length, activeIndex, commitIndex],
  );

  const isMax = active?.tier === 'max';
  const isFast = active?.id === 'fast';
  const triggerStyle: React.CSSProperties | undefined =
    isFast || isTeamTier ? accentPill('--think-accent-rgb') : isMax ? accentPill('--think-accent-2-rgb') : undefined;
  const triggerClass = triggerStyle ? '' : 'text-text-secondary border-border-subtle bg-bg-input';

  return (
    <div ref={containerRef} className="apex-think relative inline-flex" style={accentVars} data-think-family={family}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Thinking: ${active?.name ?? ''}`}
        className={`h-7 inline-flex items-center gap-1.5 px-2 rounded-md border text-[11px] font-medium transition hover:bg-bg-hover ${triggerClass}`}
        style={triggerStyle}
      >
        <Zap size={11} className={isFast || isTeamTier || isMax ? 'apex-trigger-glow' : ''} />
        <span className="truncate max-w-[90px]">{active?.name ?? 'Thinking'}</span>
      </button>

      {open && coords && (
        <div
          role="dialog"
          aria-label="Thinking level"
          style={{ position: 'fixed', bottom: coords.bottom, left: coords.left, width: PANEL_W }}
          className="z-[60] max-w-[calc(100vw-1rem)] rounded-xl border border-border-subtle bg-bg-panel shadow-xl px-3 py-3 animate-scale-in"
        >
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-[11px] font-semibold text-text-primary">Thinking</span>
            <span className="flex items-center gap-2">
              {fastEligible && (
                <span
                  className={`text-[8px] uppercase tracking-[0.14em] font-semibold px-1.5 py-px rounded-full border ${
                    fast ? '' : 'text-text-muted border-border-subtle'
                  }`}
                  style={fast ? accentPill('--think-accent-rgb') : undefined}
                  title="Fast priority service tier (Opus)"
                >
                  Fast {fast ? 'on' : 'off'}
                </span>
              )}
              <span className="text-[9px] uppercase tracking-[0.16em] text-text-muted font-semibold">
                {effortLadderLabel(model)}
              </span>
            </span>
          </div>

          {                                                                       
                                                                                
                                                                          }
          <div
            ref={listRef}
            role="radiogroup"
            aria-label="Thinking level"
            onKeyDown={onListKeyDown}
            className="flex flex-col gap-1"
          >
            {levels.map((lvl, i) => {
              const isActive = i === activeIndex;
              const isTeamRow = lvl.tier === 'ultra' || lvl.tier === 'ascend';
              const meterPct = levels.length <= 1 ? 100 : Math.round(((i + 1) / levels.length) * 100);
              const rowStyle: React.CSSProperties | undefined = isActive
                ? accentPill(lvl.tier === 'max' ? '--think-accent-2-rgb' : '--think-accent-rgb')
                : undefined;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => commitIndex(i)}
                  className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg border text-left transition ${
                    isActive ? 'border-transparent' : 'border-transparent text-text-secondary hover:bg-bg-hover'
                  } focus-visible:ring-2 focus-visible:ring-accent/40 outline-none`}
                  style={rowStyle}
                >
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 leading-tight">
                      <span className="text-[12px] font-semibold">{lvl.name}</span>
                      {isTeamRow && (
                        <span
                          className="text-[8px] uppercase tracking-[0.12em] font-semibold px-1 py-px rounded border"
                          style={accentPill('--think-accent-2-rgb')}
                        >
                          team
                        </span>
                      )}
                    </span>
                    <span className={`block text-[10px] leading-snug mt-0.5 ${isActive ? 'opacity-85' : 'text-text-muted'}`}>
                      {lvl.desc}
                    </span>
                    {                                                          
                                                                          }
                    <span className="mt-1.5 block h-[3px] rounded-full bg-bg-input overflow-hidden" aria-hidden="true">
                      <span
                        className="block h-full rounded-full transition-[width]"
                        style={{
                          width: `${meterPct}%`,
                          backgroundColor: isActive
                            ? `rgb(var(${lvl.tier === 'max' ? '--think-accent-2-rgb' : '--think-accent-rgb'}))`
                            : 'rgb(var(--think-accent-rgb) / 0.25)',
                        }}
                      />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {                                                                              
                                                                           
                                                                             
                                                                  }
          {isTeamTier && (
            <div className="mt-2 pt-2 border-t border-border-subtle px-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-text-secondary">Lead thinking</span>
                <span className="text-[9px] text-text-muted">the lead agent's own reasoning</span>
              </div>
              <div role="radiogroup" aria-label="Lead thinking level" className="mt-1.5 flex gap-1">
                {leadStops.map((stop) => {
                  const engaged = stop.id === leadActive;
                  return (
                    <button
                      key={stop.id}
                      type="button"
                      role="radio"
                      aria-checked={engaged}
                      tabIndex={engaged ? 0 : -1}
                      onClick={() => onUltraEffortChange?.(stop.id)}
                      onKeyDown={(e) => {
                        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                        if (!dir) return;
                        e.preventDefault();
                        const at = leadStops.findIndex((l) => l.id === leadActive);
                        const next = leadStops[Math.min(leadStops.length - 1, Math.max(0, at + dir))];
                        if (next) onUltraEffortChange?.(next.id);
                      }}
                      title={`${stop.name} — ${stop.desc}`}
                      className={`flex-1 h-6 rounded-md border text-[10px] font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        engaged ? 'border-transparent' : 'border-border-subtle text-text-muted hover:bg-bg-hover'
                      }`}
                      style={engaged ? accentPill('--think-accent-rgb') : undefined}
                    >
                      {stop.short || stop.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-2 px-1 text-[9px] leading-snug text-text-muted">
            ↑↓ change · Esc close
          </div>
        </div>
      )}
    </div>
  );
}
