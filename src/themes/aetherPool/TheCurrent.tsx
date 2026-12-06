                                                                                                                                                                                   
  
                                                                           
                                                                              
                                                                               
                                                                               
                                                      
  
                                                                             
                                                                            

import { useEffect, useRef } from 'react';
import {
  usePrefersReducedMotion,
  type CurrentPhase,
  type LensId,
  type LensRects,
  type PoolRect,
} from './activityBus';

const MAX_DPR = 1.5;

export interface TheCurrentProps {
  phase: CurrentPhase;
                                
  energy: number;
  target: LensId | null;
  label: string | null;
  rects: LensRects;
}

interface Point {
  x: number;
  y: number;
}

function rimAnchor(rect: PoolRect, from: Point): Point {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dx = from.x - cx;
  const dy = from.y - cy;
  const sx = dx !== 0 ? (rect.w / 2) / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? (rect.h / 2) / Math.abs(dy) : Infinity;
  const scale = Math.min(sx, sy, 1);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

function pointOnQuadratic(from: Point, control: Point, to: Point, progress: number): Point {
  const u = 1 - progress;
  return {
    x: u * u * from.x + 2 * u * progress * control.x + progress * progress * to.x,
    y: u * u * from.y + 2 * u * progress * control.y + progress * progress * to.y,
  };
}

function phaseSpeed(phase: CurrentPhase): number {
  if (phase === 'tool') return 0.52;
  if (phase === 'error') return 0.62;
  if (phase === 'stream') return 0.34;
  if (phase === 'thinking') return 0.22;
  return 0.14;
}

function rgbToken(style: CSSStyleDeclaration, name: string): string | null {
  const raw = style.getPropertyValue(name).trim();
  if (!raw) return null;
  const values = raw.split(/[\s,]+/).filter(Boolean);
  if (values.length < 3 || values.slice(0, 3).some((value) => !Number.isFinite(Number(value)))) return null;
  return values.slice(0, 3).join(',');
}

export function TheCurrent({ phase, energy, target, label, rects }: TheCurrentProps) {
  const reduced = usePrefersReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ phase, energy, target, rects });
  propsRef.current = { phase, energy, target, rects };

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const style = getComputedStyle(canvas);
    const currentRgb = rgbToken(style, '--pool-current-rgb');
    const glowRgb = rgbToken(style, '--pool-glow-rgb');
    const turbulenceRgb = rgbToken(style, '--pool-turbulence-rgb');
    if (!currentRgb || !glowRgb || !turbulenceRgb) return;

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const width = Math.max(2, Math.round(bounds.width * dpr));
      const height = Math.max(2, Math.round(bounds.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    let smoothedEnergy = 0;
    const anchor = { x: 0.5, y: 0.5 };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) {
        last = now;
        return;
      }

      const snapshot = propsRef.current;
      const calmSkip = snapshot.phase === 'idle' && smoothedEnergy < 0.01;
      if (calmSkip && now - last < 250) return;

      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      elapsed += dt;
      smoothedEnergy +=
        (Math.min(1, snapshot.energy) - smoothedEnergy) * Math.min(1, dt * 4);

      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);
      if (snapshot.phase === 'idle' || smoothedEnergy < 0.01) return;

      const targetRect = (snapshot.target ? snapshot.rects[snapshot.target] : undefined) ?? snapshot.rects.chat;
      if (!targetRect) return;

      const source = { x: 0.5, y: 1.04 };
      const destination = rimAnchor(targetRect, source);
      anchor.x += (destination.x - anchor.x) * Math.min(1, dt * 3);
      anchor.y += (destination.y - anchor.y) * Math.min(1, dt * 3);

      const side = anchor.x - source.x;
      const control = {
        x: source.x + side * 0.38 - Math.sign(side || 1) * 0.035,
        y: source.y - 0.46,
      };
      const path = new Path2D();
      path.moveTo(source.x * width, source.y * height);
      path.quadraticCurveTo(
        control.x * width,
        control.y * height,
        anchor.x * width,
        anchor.y * height,
      );

      const hue = snapshot.phase === 'error' ? turbulenceRgb : currentRgb;
      const alpha = 0.08 + smoothedEnergy * 0.16;
      const wash = ctx.createLinearGradient(
        source.x * width,
        source.y * height,
        anchor.x * width,
        anchor.y * height,
      );
      wash.addColorStop(0, `rgba(${glowRgb},0)`);
      wash.addColorStop(0.42, `rgba(${hue},${(alpha * 0.45).toFixed(3)})`);
      wash.addColorStop(1, `rgba(${hue},${alpha.toFixed(3)})`);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = wash;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(6, height * (0.006 + smoothedEnergy * 0.004));
      ctx.stroke(path);
      ctx.strokeStyle = `rgba(${hue},${(0.18 + smoothedEnergy * 0.28).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, height * 0.0018);
      ctx.stroke(path);

                                                                            
                                                                            
      const crestProgress = (elapsed * phaseSpeed(snapshot.phase)) % 1;
      const crest = pointOnQuadratic(source, control, anchor, crestProgress);
      const radius = Math.max(10, Math.min(width, height) * (0.018 + smoothedEnergy * 0.012));
      const refraction = ctx.createRadialGradient(
        crest.x * width,
        crest.y * height,
        0,
        crest.x * width,
        crest.y * height,
        radius,
      );
      refraction.addColorStop(0, `rgba(${hue},${(0.32 + smoothedEnergy * 0.34).toFixed(3)})`);
      refraction.addColorStop(0.45, `rgba(${hue},${(0.1 + smoothedEnergy * 0.12).toFixed(3)})`);
      refraction.addColorStop(1, `rgba(${hue},0)`);
      ctx.fillStyle = refraction;
      ctx.beginPath();
      ctx.arc(crest.x * width, crest.y * height, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [reduced]);

  if (reduced) {
    return (
      <div
        className="pool-current-static"
        data-phase={phase}
        data-target={target ?? undefined}
        title={label ? `Agent: ${phase} — ${label}` : `Agent: ${phase}`}
        aria-hidden="true"
      >
        <span className="pool-current-static-fill" />
      </div>
    );
  }

  return <canvas ref={canvasRef} className="pool-current-canvas" aria-hidden="true" />;
}

export default TheCurrent;
