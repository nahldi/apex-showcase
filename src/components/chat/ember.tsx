                                                            
  
                                                                                
                                                                             
                                                                               
                                                                             
                                                                             
                                                                            
                                            
import { memo, useRef, type CSSProperties, type ReactNode } from 'react';
import './ember.css';

                                                                                 

                                                                               
                                              
export type OrbState = 'idle' | 'listening' | 'thinking' | 'working' | 'searching' | 'blocked';

   
                                                                             
                                                                           
                                                                          
                                                                             
                                                                           
                                                                      
   
export function StateOrb({
  state,
  size = 16,
  className,
  title,
}: {
  state: OrbState;
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`ember-orb${className ? ` ${className}` : ''}`}
      data-state={state}
      style={{ width: size, height: size }}
      role="img"
      aria-label={title || `Agent ${state}`}
      title={title}
    />
  );
}

                                                                                  

                                                                               
                                                                                
export const EMBER_BEAM_HOST_CLASS = 'ember-beam-host';

   
                                                                          
                                                                            
                                                                               
                                                                              
                                                  
   
export function BorderBeam({ active }: { active: boolean }) {
  if (!active) return null;
  return <span className="ember-beam" aria-hidden="true" />;
}

                                                                                  

   
                                                                             
                                                                         
                                                                          
                                  
   
export function TumblingDigits({ value, className }: { value: string; className?: string }) {
  const prevRef = useRef<string>(value);
  const epochRef = useRef(0);
  const changedAtRef = useRef<number[]>([]);
  if (prevRef.current !== value) {
    epochRef.current += 1;
    const prev = prevRef.current;
    const marks = changedAtRef.current;
    for (let i = 0; i < value.length; i++) {
      if (prev[i] !== value[i]) marks[i] = epochRef.current;
    }
    marks.length = value.length;
    prevRef.current = value;
  }
  const epoch = epochRef.current;
  const marks = changedAtRef.current;
  let staggerIndex = 0;
  return (
    <span className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {Array.from(value).map((ch, i) => {
        const fresh = marks[i] === epoch && epoch > 0;
        const delay = fresh ? Math.min(staggerIndex++, 5) * 30 : 0;
        return (
          <span
            key={`${i}:${marks[i] || 0}`}
            className={fresh ? 'ember-digit' : undefined}
            style={fresh ? { animationDelay: `${delay}ms` } : undefined}
          >
            {ch}
          </span>
        );
      })}
    </span>
  );
}

                                                                                

                                                                             
                                                                         
                                               
export function toneVarForPct(pct: number): string {
  return pct >= 92 ? '--danger-rgb' : pct >= 80 ? '--warn-rgb' : '--accent-rgb';
}

                                                                                
function halfArcPoint(f: number, cx: number, cy: number, r: number): { x: number; y: number } {
  const t = Math.max(0, Math.min(1, f));
  const angle = Math.PI - Math.PI * t;
  return { x: cx + r * Math.cos(angle), y: cy - r * Math.sin(angle) };
}

                                                                           
                                                 
function segmentDash(a: number, b: number): { dasharray: string; dashoffset: number } {
  const len = Math.max(0, b - a);
  return { dasharray: `${len} ${100 - len}`, dashoffset: -a };
}

   
                                                                           
                                                                          
                                                                              
                                                                            
                                                                         
                                                                      
  
                                                                            
                                                                              
                 
   
export function ArcMeter({
  value,
  size,
  stroke = 3,
  live = false,
  startLabel,
  endLabel,
  ariaLabel,
  ariaValueNow,
  className,
  children,
}: {
  value: number;
  size: number;
  stroke?: number;
  live?: boolean;
  startLabel?: string;
  endLabel?: string;
  ariaLabel?: string;
                                                                         
  ariaValueNow?: number;
  className?: string;
  children?: ReactNode;
}) {
  const f = Math.max(0, Math.min(1, value));
  const pct = f * 100;
  const tone = toneVarForPct(pct);
  const compact = size < 64;
  const labelFont = compact ? 6.5 : 9;
  const labelH = startLabel || endLabel ? labelFont + 4 : 2;
  const pad = 4;
  const W = size + pad * 2;
  const r = size / 2 - stroke / 2 - 2;
  const cx = W / 2;
  const cy = r + stroke / 2 + 3;
  const H = cy + labelH + 2;
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const sweep: CSSProperties = {
    transition: 'stroke-dasharray 420ms cubic-bezier(0.32, 0.72, 0, 1), stroke-dashoffset 420ms cubic-bezier(0.32, 0.72, 0, 1)',
  };
  const base = segmentDash(0, Math.min(pct, 80));
  const warn = pct > 80 ? segmentDash(80, Math.min(pct, 92)) : null;
  const danger = pct > 92 ? segmentDash(92, pct) : null;
  const node = halfArcPoint(f, cx, cy, r);
  return (
    <span
      className={`relative inline-block shrink-0 ${className || ''}`}
      role="meter"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={ariaValueNow ?? Math.round(pct)}
    >
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" style={{ display: 'block' }}>
        {            }
        <path d={d} fill="none" stroke="var(--border)" strokeWidth={stroke} strokeLinecap="round" />
        {                                                                 
                                                                         
                                                                              
                                                          }
        {pct > 0.2 && (
          <path
            className="ember-arc-fill"
            d={d}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={stroke}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={base.dasharray}
            strokeDashoffset={base.dashoffset}
            style={sweep}
          />
        )}
        {warn && (
          <path
            key="warn-band"
            className="ember-arc-fill ember-arc-pulse"
            d={d}
            fill="none"
            stroke="var(--warn)"
            strokeWidth={stroke}
            strokeLinecap="butt"
            pathLength={100}
            strokeDasharray={warn.dasharray}
            strokeDashoffset={warn.dashoffset}
            style={sweep}
          />
        )}
        {danger && (
          <path
            key="danger-band"
            className="ember-arc-fill ember-arc-pulse"
            d={d}
            fill="none"
            stroke="var(--danger)"
            strokeWidth={stroke}
            strokeLinecap="butt"
            pathLength={100}
            strokeDasharray={danger.dasharray}
            strokeDashoffset={danger.dashoffset}
            style={sweep}
          />
        )}
        {                          }
        <line x1={cx - r} y1={cy + 1.5} x2={cx - r} y2={cy + 4} stroke="rgb(var(--text-muted-rgb))" strokeWidth={1} />
        <line x1={cx + r} y1={cy + 1.5} x2={cx + r} y2={cy + 4} stroke="rgb(var(--text-muted-rgb))" strokeWidth={1} />
        {startLabel && (
          <text
            x={cx - r - 1}
            y={cy + labelH}
            fontSize={labelFont}
            fill="rgb(var(--text-muted-rgb))"
            fontFamily="var(--font-mono, ui-monospace, monospace)"
          >
            {startLabel}
          </text>
        )}
        {endLabel && (
          <text
            x={cx + r + 1}
            y={cy + labelH}
            fontSize={labelFont}
            fill="rgb(var(--text-muted-rgb))"
            textAnchor="end"
            fontFamily="var(--font-mono, ui-monospace, monospace)"
          >
            {endLabel}
          </text>
        )}
        {                                        }
        {live && (
          <>
            <circle
              className="ember-arc-node"
              cx={node.x}
              cy={node.y}
              r={3.5}
              fill={`rgb(var(${tone}) / 0.3)`}
              style={{ transition: 'cx 420ms cubic-bezier(0.32, 0.72, 0, 1), cy 420ms cubic-bezier(0.32, 0.72, 0, 1)' }}
            />
            <circle
              className="ember-arc-node"
              cx={node.x}
              cy={node.y}
              r={1.6}
              fill="var(--accent-hover)"
              style={{ transition: 'cx 420ms cubic-bezier(0.32, 0.72, 0, 1), cy 420ms cubic-bezier(0.32, 0.72, 0, 1)' }}
            />
          </>
        )}
      </svg>
      {children && (
        <span
          className="absolute inset-x-0 flex flex-col items-center justify-end text-center pointer-events-none"
          style={{ top: compact ? cy - 12 : cy - size * 0.42, bottom: H - cy - 1 }}
        >
          {children}
        </span>
      )}
    </span>
  );
}

                                                                                  

                                                                          
                                                                           
                                                                              
                                                                               
const toolTimes = new Map<string, { start: number; end?: number }>();
const TOOL_TIMES_CAP = 800;

                                                                            
                                                                           
export function observeToolTiming(id: string | undefined, inProgress: boolean): number | null {
  if (!id) return null;
  const seen = toolTimes.get(id);
  if (inProgress) {
    if (!seen) {
      if (toolTimes.size >= TOOL_TIMES_CAP) {
        const oldest = toolTimes.keys().next().value;
        if (oldest !== undefined) toolTimes.delete(oldest);
      }
      toolTimes.set(id, { start: Date.now() });
    }
    return null;
  }
  if (!seen) return null;
  if (seen.end === undefined) seen.end = Date.now();
  return Math.max(0, seen.end - seen.start);
}

                                                                  
export function fmtToolDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 10) return `${s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

                                                                             
                                  
export function orbStateForTool(name?: string): OrbState {
  return /search|grep|glob|list_files|browser_|web_|fetch|find/i.test(name || '') ? 'searching' : 'working';
}

                                                                                 

                                                                           
                                                                            
           
export const MicroTag = memo(function MicroTag({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={`font-mono text-[10px] uppercase tracking-[0.1em] text-text-muted ${className || ''}`}
      title={title}
    >
      {children}
    </span>
  );
});
