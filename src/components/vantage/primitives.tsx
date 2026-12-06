                                                                          
                                                                                
                                                                            
                                                                              
import { useEffect, useRef, useState } from 'react';
import { fmtChange, fmtPct, fmtPrice } from './format';

                                                                                 
export function DeltaChip({ pct, change }: { pct: number | null | undefined; change?: number | null }) {
  if (pct == null || !Number.isFinite(pct)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium bg-bg-elevated text-text-muted">
        --
      </span>
    );
  }
  const up = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
        up ? 'bg-success/12 text-success' : 'bg-danger/12 text-danger'
      }`}
    >
      <span className="text-[8px]">{up ? '▲' : '▼'}</span>
      {change != null && <span>{fmtChange(change)}</span>}
      <span>{fmtPct(pct)}</span>
    </span>
  );
}

                                                       
export function Delta({ pct, change }: { pct: number | null | undefined; change?: number | null }) {
  const cls = pct == null || !Number.isFinite(pct) ? 'text-text-muted' : pct >= 0 ? 'text-success' : 'text-danger';
  return (
    <span className={`tabular-nums ${cls}`}>
      {change != null && <span>{fmtChange(change)} </span>}
      <span>{fmtPct(pct)}</span>
    </span>
  );
}

                                                                             
                                              
export function Sparkline({
  data,
  width = 110,
  height = 28,
  up,
}: {
  data: number[];
  width?: number;
  height?: number;
  up?: boolean;
}) {
  if (!data || data.length < 2) {
    return (
      <div style={{ width, height }} className="flex items-center text-text-muted text-[10px]">
        no data
      </div>
    );
  }
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pt = (v: number, i: number) =>
    `${((i / (data.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 6)).toFixed(1)}`;
  const pts = data.map(pt).join(' ');
  const isUp = up ?? data[data.length - 1] >= data[0];
                                                                               
  const color = isUp ? 'rgb(var(--success-rgb))' : 'rgb(var(--danger-rgb))';
  const gid = `vspark-${isUp ? 'u' : 'd'}-${width}-${height}`;
  return (
    <svg width={width} height={height} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${pts} ${width},${height}`} fill={`url(#${gid})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

                                                                               
                                                                        
                                                                   
                                                                       
export function TickPrice({ value, className = '' }: { value: number | null; className?: string }) {
  const prev = useRef<number | null>(null);
  const [tone, setTone] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (value != null && prev.current != null && value !== prev.current) {
      setTone(value > prev.current ? 'up' : 'down');
      const t = setTimeout(() => setTone(null), 700);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
  }, [value]);

  return (
    <span
      className={`tabular-nums transition-colors duration-700 ${
        tone === 'up' ? 'text-success' : tone === 'down' ? 'text-danger' : ''
      } ${className}`}
    >
      {fmtPrice(value)}
    </span>
  );
}
