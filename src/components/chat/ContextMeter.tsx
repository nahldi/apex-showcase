import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Layers3, X } from 'lucide-react';
import type { Message } from '../../types';
import { usageBreakdownFromUsage } from '../../lib/cost';
import { isPointerHeadingToRect, type Point } from '../../lib/useSafeHover';
import { Button } from '../ui';
import { ContextInspector } from './ContextInspector';
import { ArcMeter, MicroTag, TumblingDigits, toneVarForPct } from './ember';
import { GLASS_EDGE } from './glass';

                                                                            
                                                                             
                                                                             
                                                                          
                                                                         
                                                                          
                                                                       
  
                                                                             

                                                                           
                                                           
function modelDisplayNameForMeter(id: string): string {
  const bare = id.replace(/^claude-/, '').replace(/-/g, ' ');
  return bare.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return Math.round(n).toString();
}

export interface ContextMeterProps {
  sessionId: string;
                                                                            
  tokens: number;
                                                                                                          
  peakTokens?: number;
                                                                                                        
  streaming?: boolean;
                                                                                                                   
  liveTokens?: number;
  cap: number;
  model: string;
  messageCount: number;
                                                                   
  usage?: Message['usage'];
                                                                         
  autoCompactThreshold?: number;
  autoCompactDisabled?: boolean;
                                                                                   
  compactionCount?: number;
                                                                                   
  lastCompactionAt?: number;
                                                                                                  
  recalculating?: boolean;
                                                            
  compactionQueued?: boolean;
  onCompact: () => void;
}

export function ContextMeter({
  sessionId,
  tokens,
  peakTokens,
  streaming,
  liveTokens,
  cap,
  model,
  messageCount,
  usage,
  autoCompactThreshold = 0.85,
  autoCompactDisabled,
  compactionCount,
  lastCompactionAt,
  recalculating,
  compactionQueued,
  onCompact,
}: ContextMeterProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
                                                                                
                                                                                
                                                                                    
  const panelRef = useRef<HTMLDivElement>(null);
  const ptrPrev = useRef<Point>({ x: 0, y: 0 });
  const ptrCur = useRef<Point>({ x: 0, y: 0 });
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

                                                                                  
                                                                       
  const armClose = useCallback(() => {
    clearCloseTimer();
    closeTimer.current = setTimeout(function tick() {
      if (pinnedRef.current) {
        closeTimer.current = null;
        return;                                                                    
      }
      const panel = panelRef.current;
      if (panel && isPointerHeadingToRect(ptrPrev.current, ptrCur.current, panel.getBoundingClientRect())) {
        closeTimer.current = setTimeout(tick, 280);
        return;
      }
      closeTimer.current = null;
      setOpen(false);
    }, 280);
  }, [clearCloseTimer]);

                                                                                
                                                                   
  useEffect(() => {
    if (!open) return;
    function onMove(e: PointerEvent) {
      ptrPrev.current = ptrCur.current;
      ptrCur.current = { x: e.clientX, y: e.clientY };
    }
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [open]);

                                         
  useEffect(() => clearCloseTimer, [clearCloseTimer]);

                                                                             
                                                                                 
                                                                            
                                                                               
                                                                               
                                                                        
  const live = !recalculating && streaming && liveTokens && liveTokens > 0 ? liveTokens : 0;
  const base = streaming ? Math.max(tokens, peakTokens || 0) : tokens;
  const displayTokens = recalculating ? 0 : base + live;
  const pct = cap > 0 ? Math.min(100, (displayTokens / cap) * 100) : 0;
  const toneVar = toneVarForPct(pct);
  const tone = `rgb(var(${toneVar}))`;
  const headroom = Math.max(0, cap - displayTokens);
  const nearCompaction = cap > 0 && pct >= Math.min(100, Math.max(0, autoCompactThreshold * 100));
  const headline = recalculating
    ? 'Recalculating context'
    : compactionQueued
      ? 'Compaction queued - turn running'
      : nearCompaction
        ? `Near compaction · ${fmt(headroom)} left`
        : `${Math.round(pct)}% full · ${fmt(headroom)} left`;

                                                      
  useEffect(() => {
    if (!pinned) return;
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPinned(false);
        setOpen(false);
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [pinned]);

  const showPanel = open || pinned;

                                                                           
                                                                         
                                                                           
                                                                           
  const [panelMaxH, setPanelMaxH] = useState<number | null>(null);
  useEffect(() => {
    if (!showPanel) return;
    const measure = () => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (!r) return;
      setPanelMaxH(Math.max(220, window.innerHeight - r.bottom - 18));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [showPanel]);

                                                                            
  const breakdown = usageBreakdownFromUsage(usage, model);
  const inputT = breakdown.input;
  const cacheRead = breakdown.cacheRead;
  const cacheCreate = breakdown.cacheCreate;
  const outputT = breakdown.output;
  const thinkingOutput = breakdown.thinkingOutput;
  const hasBreakdown = inputT + cacheRead + cacheCreate + outputT + thinkingOutput > 0;
  const breakdownTotal = Math.max(1, inputT + cacheRead + cacheCreate + outputT + thinkingOutput);
  const rows: Array<{ label: string; value: number; hint: string; rgbVar: string }> = [
    { label: 'Fresh input', value: inputT, hint: 'uncached prompt tokens this turn', rgbVar: '--accent-rgb' },
    { label: 'Cached input', value: cacheRead, hint: 'read from prompt cache (~10% cost)', rgbVar: '--success-rgb' },
    { label: 'Cache write', value: cacheCreate, hint: 'written to cache this turn', rgbVar: '--warn-rgb' },
    { label: 'Output', value: outputT, hint: 'tokens the model generated', rgbVar: '--text-secondary-rgb' },
    { label: 'Thinking output', value: thinkingOutput, hint: 'billed reasoning tokens included in output', rgbVar: '--text-muted-rgb' },
  ];

  const thresholdPct = Math.min(100, Math.max(0, autoCompactThreshold * 100));

  return (
    <div
      ref={wrapRef}
      className="relative ml-2 normal-case tracking-normal"
      onMouseEnter={() => {
        clearCloseTimer();
        setOpen(true);
      }}
      onMouseLeave={() => {
        if (!pinned) armClose();
      }}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          setPinned((v) => !v);
          setOpen(true);
        }}
        className="!h-auto !min-h-0 !px-1 !py-0.5 gap-1.5 rounded-full"
        aria-label="Context window usage. Click for details"
        aria-expanded={showPanel}
      >
        {                                                                       
                                                                            
                                              }
        <ArcMeter
          value={pct / 100}
          size={40}
          stroke={3}
          live={!recalculating && !!streaming}
          ariaLabel="Context window fill"
          ariaValueNow={recalculating ? undefined : Math.round(pct)}
        >
          <span className="font-mono tabular-nums text-[8.5px] leading-none text-text-secondary">
            {recalculating ? '···' : <TumblingDigits value={fmt(displayTokens)} />}
          </span>
        </ArcMeter>
        <span
          className={`text-[10px] font-mono tabular-nums ${live > 0 ? 'text-accent' : 'text-text-tertiary'}`}
          title={live > 0 ? 'live: tokens counting up as the agent works' : undefined}
        >
          <span className="sr-only">{recalculating ? 'Context usage recalculating. ' : `Context ${fmt(displayTokens)} tokens · `}</span>
          {headline}
        </span>
      </Button>

      {                                                              }
      {pct > 85 && (
        <Button
          variant={pct > 95 ? 'danger' : 'secondary'}
          size="sm"
          onClick={onCompact}
          disabled={compactionQueued}
          title={compactionQueued ? 'Compaction will run when this turn finishes' : 'Summarize older messages to free up context'}
          leftIcon={<Archive size={9} />}
          className={`ml-1.5 !h-auto !min-h-0 !px-1.5 !py-0.5 text-[9px] uppercase tracking-wider align-middle ${
            pct > 95 ? '' : 'bg-warn/15 text-warn hover:bg-warn/20'
          }`}
        >
          Compact
        </Button>
      )}

      {showPanel && (
        <div
          ref={panelRef}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={() => {
            if (!pinned) armClose();
          }}
          className="glass absolute left-0 top-full mt-2 z-50 w-80 rounded-xl overflow-hidden animate-scale-in text-left flex flex-col"
          style={{ boxShadow: `var(--shadow-e4), ${GLASS_EDGE}`, maxHeight: panelMaxH ?? undefined }}
          role="dialog"
          aria-label="Context window details"
        >
          <div className="relative p-4 min-h-0 overflow-y-auto scrollbar-thin">
            <div className="flex items-center justify-between mb-3">
              <MicroTag className="tracking-[0.16em] text-text-tertiary">Context window</MicroTag>
              {pinned && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPinned(false);
                    setOpen(false);
                  }}
                  className="!h-6 !w-6 !p-0 rounded-full text-text-tertiary"
                  aria-label="Close"
                >
                  <X size={12} aria-hidden="true" />
                </Button>
              )}
            </div>

            {                                                                
                                                                                 }
            <div className="flex flex-col items-center mb-2">
              <ArcMeter
                value={pct / 100}
                size={96}
                stroke={3}
                live={!recalculating && !!streaming}
                startLabel="0"
                endLabel={fmt(cap)}
                ariaLabel="Context window fill"
                ariaValueNow={recalculating ? undefined : Math.round(pct)}
              >
                <span className="font-mono tabular-nums text-[21px] leading-none text-text-primary">
                  {recalculating ? '···' : <TumblingDigits value={fmt(displayTokens)} />}
                </span>
                <MicroTag className="mt-1">{recalculating ? 'Waiting for fresh provider usage' : `of ${fmt(cap)}`}</MicroTag>
              </ArcMeter>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono tabular-nums text-[13px]" style={{ color: tone }}>
                  {recalculating ? '--' : `${pct.toFixed(1)}%`}
                </span>
                <MicroTag>used</MicroTag>
                {!recalculating && (
                  <span className="font-mono tabular-nums text-[10px] text-text-muted">
                    {displayTokens.toLocaleString()} tokens
                  </span>
                )}
              </div>
            </div>

            {live > 0 && (
              <div className="flex items-center gap-1.5 text-[10px] text-accent mb-1.5" aria-live="polite">
                <span className="w-1 h-1 rounded-full bg-accent shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums">+{fmt(live)} live this turn</span>
                <span className="text-text-muted">(reconciles when the round reports)</span>
              </div>
            )}
            <p className="text-[9px] leading-snug text-text-muted mb-3">
              Apex keeps your whole conversation. The AI only sees the most recent part, so long chats get summarised automatically.
            </p>

            {hasBreakdown && (
                                                                                
                                                                           
                                                       
              <div className="space-y-2 mb-3 rounded-lg px-2.5 py-2.5" style={{ background: 'rgb(var(--bg-base-rgb) / 0.45)', boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
                {rows
                  .filter((r) => r.value > 0)
                  .map((r) => (
                    <div key={r.label} className="min-w-0" title={r.hint}>
                      <div className="flex items-baseline justify-between gap-2">
                        <MicroTag className="truncate">{r.label}</MicroTag>
                        <span className="font-mono text-[10px] text-text-secondary tabular-nums shrink-0">{fmt(r.value)}</span>
                      </div>
                      <span className="mt-1 block h-1 rounded-full overflow-hidden" style={{ background: 'rgb(var(--bg-base-rgb) / 0.8)' }}>
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(2, (r.value / breakdownTotal) * 100)}%`,
                            background: `rgb(var(${r.rgbVar}) / 0.75)`,
                          }}
                        />
                      </span>
                    </div>
                  ))}
              </div>
            )}

            {typeof peakTokens === 'number' && peakTokens > tokens && (
              <div
                className="flex items-center justify-between gap-2 text-[10px] border-t border-border-subtle pt-2 mb-1"
                title="this turn's max occupancy incl. transient thinking + tool results (not re-sent next turn)"
              >
                <span className="text-text-tertiary">Peak this turn</span>
                <span className="font-mono text-text-secondary tabular-nums">{fmt(peakTokens)}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] border-t border-border-subtle pt-2">
              <Stat label="Space left" value={recalculating ? 'Unknown' : `${fmt(headroom)} tok`} />
              <Stat label="Messages" value={String(messageCount)} />
              <Stat label="Model" value={modelDisplayNameForMeter(model)} mono />
              <Stat
                label="Auto-summarise at"
                value={autoCompactDisabled ? 'off' : `${Math.round(thresholdPct)}%`}
              />
              <Stat
                label="Times summarised"
                value={String(compactionCount ?? 0)}
                title={lastCompactionAt ? `Last compaction ${relTime(lastCompactionAt)}` : undefined}
              />
            </div>

            <Button
              onClick={onCompact}
              disabled={compactionQueued}
              loading={compactionQueued}
              variant="secondary"
              size="sm"
              fullWidth
              className="mt-3 rounded-full"
              leftIcon={<Archive size={11} />}
            >
              {compactionQueued ? 'Queued until this turn ends' : 'Summarise older messages now'}
            </Button>
            <p className="mt-1.5 text-[9px] leading-snug text-text-muted">
              {recalculating
                ? 'Fresh provider usage will replace the old count after the next response.'
                : compactionQueued
                  ? 'The active response continues uninterrupted; compaction starts at idle.'
                  : <>Older messages get summarised for the AI; your full conversation stays saved.{' '}{autoCompactDisabled ? 'Automatic summarising is off.' : `Runs on its own at ${Math.round(thresholdPct)}% full.`}</>}
            </p>
            <Button
              variant="ghost"
              size="sm"
              fullWidth
              className="mt-1 rounded-full"
              leftIcon={<Layers3 size={12} />}
              onClick={() => {
                setPinned(false);
                setOpen(false);
                setInspectorOpen(true);
              }}
            >
              Inspect canonical context
            </Button>
          </div>
        </div>
      )}
      <ContextInspector
        open={inspectorOpen}
        sessionId={sessionId}
        onClose={() => setInspectorOpen(false)}
        onRevealMessage={(messageId) => {
          const target = Array.from(document.querySelectorAll<HTMLElement>('[data-mid]'))
            .find((element) => element.dataset.mid === messageId);
          target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}

function Stat({ label, value, mono, title }: { label: string; value: string; mono?: boolean; title?: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[9px] uppercase tracking-[0.1em] text-text-muted">{label}</span>
      <span className={`text-text-secondary ${mono ? 'font-mono' : ''} truncate`} title={title ?? value}>
        {value}
      </span>
    </div>
  );
}

                                                                                       
function relTime(ts: number): string {
  const mins = Math.floor(Math.max(0, Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
