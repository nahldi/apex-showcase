import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Button, cn } from '../ui';
import { MOTION_PHASES, motionAriaLabel, type MotionPhase } from './motionState';
import { LiquidGlassStatus } from './ThoughtCartography';
import './motion.css';

const EXPLICIT_PREVIEW: ReadonlyArray<{ phase: MotionPhase; at: number }> = [
  { phase: 'queued', at: 0 },
  { phase: 'thinking', at: 420 },
  { phase: 'tool', at: 840 },
  { phase: 'browser', at: 1260 },
  { phase: 'streaming', at: 1680 },
  { phase: 'compaction', at: 2100 },
  { phase: 'steered', at: 2520 },
  { phase: 'done', at: 2940 },
];
const THEMES = ['current', 'light', 'high-contrast', 'aether'] as const;

type MotionLabEvent = { phase: MotionPhase; at: number; event: string; eventKey: string; live?: boolean };

export function MotionLab({ latestEvent }: { latestEvent?: MotionLabEvent | null }) {
  const [previewIndex, setPreviewIndex] = useState(0);
  const [manualPhase, setManualPhase] = useState<MotionPhase | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [paused, setPaused] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [staticFallback, setStaticFallback] = useState(false);
  const [hiddenSim, setHiddenSim] = useState(false);
  const [unfocusedSim, setUnfocusedSim] = useState(false);
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('current');
  const [fps, setFps] = useState<number | null>(null);
  const [longTasks, setLongTasks] = useState(0);
  const probeRef = useRef<number | null>(null);
  const phase = previewing
    ? EXPLICIT_PREVIEW[previewIndex]?.phase ?? 'idle'
    : manualPhase ?? latestEvent?.phase ?? 'idle';

  useEffect(() => {
    if (!previewing) return;
    setPaused(false);
    setPreviewIndex(0);
    const timers = EXPLICIT_PREVIEW.slice(1).map((step, index) => window.setTimeout(() => setPreviewIndex(index + 1), step.at));
    timers.push(window.setTimeout(() => {
      setPreviewing(false);
      setPaused(true);
      setManualPhase(null);
    }, EXPLICIT_PREVIEW[EXPLICIT_PREVIEW.length - 1].at + 700));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [previewing]);

  useEffect(() => {
    if (previewing) return;
    setManualPhase(null);
  }, [latestEvent?.at, previewing]);

  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') return;
    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => setLongTasks((n) => n + list.getEntries().length));
      observer.observe({ type: 'longtask', buffered: true });
    } catch {                               }
    return () => observer?.disconnect();
  }, []);

  const measure = useCallback(() => {
    if (probeRef.current != null) cancelAnimationFrame(probeRef.current);
    if (document.hidden || hiddenSim || unfocusedSim || paused) { setFps(0); return; }
    const started = performance.now();
    let frames = 0;
    const tick = (now: number) => {
      if (document.hidden || hiddenSim || unfocusedSim || paused) {
        probeRef.current = null;
        setFps(0);
        return;
      }
      frames += 1;
      if (now - started >= 1000) {
        setFps(Math.round((frames * 1000) / (now - started)));
        probeRef.current = null;
        return;
      }
      probeRef.current = requestAnimationFrame(tick);
    };
    probeRef.current = requestAnimationFrame(tick);
  }, [hiddenSim, paused, unfocusedSim]);

  useEffect(() => () => {
    if (probeRef.current != null) cancelAnimationFrame(probeRef.current);
  }, []);

  if (!import.meta.env.DEV) return null;
  const motionPaused = paused || hiddenSim || unfocusedSim;
  const eventCopy = previewing
    ? `finite preview ${previewIndex + 1}/${EXPLICIT_PREVIEW.length}`
    : manualPhase
      ? 'explicit state preview'
      : latestEvent
        ? `${latestEvent.event} · ${new Date(latestEvent.at).toLocaleTimeString()}`
        : 'No workflow event yet';

  return (
    <section
      className="rounded-lg bg-bg-elevated p-3 shadow-[inset_0_0_0_1px_var(--cd-hairline)]"
      data-motion-lab-theme={theme}
      data-motion-reduced={reduced ? 'true' : 'false'}
      data-motion-paused={motionPaused ? 'true' : 'false'}
      data-motion-previewing={previewing ? 'true' : 'false'}
      aria-labelledby="motion-lab-title"
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 id="motion-lab-title" className="text-[12px] font-semibold text-text-primary">Motion Lab</h3>
          <p className="text-[10px] text-text-tertiary">Dev-only · one object · paused</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => previewing
            ? (setPreviewing(false), setPaused(true))
            : setPreviewing(true)}
          aria-pressed={previewing}
          aria-label={previewing ? 'Pause finite motion preview' : 'Play finite motion preview'}
        >
          {previewing ? <Pause size={12} /> : <Play size={12} />}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setPreviewing(false); setPreviewIndex(0); setManualPhase(null); setPaused(true); }} aria-label="Reset to latest real event">
          <RotateCcw size={12} />
        </Button>
      </div>

      <div className="mt-2 grid grid-cols-[42px_1fr] items-center gap-2 rounded-md bg-bg-base px-2 py-2">
        <LiquidGlassStatus
          phase={phase}
          paused={motionPaused}
          staticFallback={staticFallback || reduced}
          eventKey={previewIndex}
        />
        <div className="min-w-0">
          <div className="truncate text-[11px] font-medium text-text-primary">{motionAriaLabel(phase)}</div>
          <div className="truncate font-mono text-[9.5px] text-text-muted">{eventCopy}</div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1" aria-label="Preview a motion state">
        {MOTION_PHASES.map((state) => (
          <button
            key={state}
            type="button"
            onClick={() => { setPreviewing(false); setPaused(true); setManualPhase(state); }}
            className={cn(
              'min-h-7 rounded-md px-1.5 text-[9px] capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
              manualPhase === state ? 'bg-accent/15 text-accent' : 'bg-bg-base text-text-muted hover:text-text-primary',
            )}
            aria-pressed={manualPhase === state}
          >
            {state}
          </button>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {[
          ['Reduced', reduced, () => setReduced((v) => !v)],
          ['Static', staticFallback, () => setStaticFallback((v) => !v)],
          ['Hidden', hiddenSim, () => setHiddenSim((v) => !v)],
          ['Unfocused', unfocusedSim, () => setUnfocusedSim((v) => !v)],
        ].map(([label, active, action]) => (
          <button key={String(label)} type="button" onClick={action as () => void} aria-pressed={Boolean(active)} className={cn('min-h-7 rounded-md px-2 text-[9.5px]', active ? 'bg-accent/15 text-accent' : 'bg-bg-base text-text-tertiary')}>
            {String(label)}
          </button>
        ))}
        <button type="button" onClick={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length])} className="min-h-7 rounded-md bg-bg-base px-2 text-[9.5px] text-text-tertiary" aria-label={`Preview theme: ${theme}`}>
          Theme · {theme}
        </button>
        <button type="button" onClick={measure} className="min-h-7 rounded-md bg-bg-base px-2 text-[9.5px] text-text-tertiary">Measure</button>
        <span className="ml-auto font-mono text-[9px] text-text-muted">FPS {fps ?? '–'} · long {longTasks}</span>
      </div>
    </section>
  );
}
