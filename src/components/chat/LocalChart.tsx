                                                                                
  
                                                                        
                                                     
                                                                                 
                                                                                 
                                                                               
                                                                                 
                                                                                 
                                                                              
                                                                           
                                   
  
                                                                             
                                                                      
                                                                               
                                                           

import { useMemo } from 'react';

export interface ChartDataset {
  label?: string;
  data?: unknown;
  backgroundColor?: unknown;
  borderColor?: unknown;
}

export interface ChartConfigLike {
  type?: unknown;
  data?: { labels?: unknown; datasets?: unknown };
  options?: { plugins?: { title?: { text?: unknown } } };
}

const PALETTE = [
  'var(--accent)',
  '#5b8def',
  '#3fb984',
  '#e2a03f',
  '#c0607a',
  '#7d6bd6',
  '#4aa6b8',
  '#b8794a',
];

function numbers(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === 'number' && Number.isFinite(entry)) return entry;
    if (typeof entry === 'string' && entry.trim() !== '' && Number.isFinite(Number(entry))) return Number(entry);
                                                                                 
    if (entry && typeof entry === 'object' && Number.isFinite(Number((entry as { y?: unknown }).y))) {
      return Number((entry as { y?: unknown }).y);
    }
    return NaN;
  }).filter((n) => Number.isFinite(n));
}

function labelsOf(value: unknown, fallbackCount: number): string[] {
  if (Array.isArray(value)) return value.map((entry) => String(entry ?? ''));
  return Array.from({ length: fallbackCount }, (_unused, i) => String(i + 1));
}

function datasetsOf(config: ChartConfigLike): ChartDataset[] {
  const raw = config?.data?.datasets;
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is ChartDataset => !!d && typeof d === 'object');
}

                                                                            
function axisMax(maxValue: number): number {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  return Math.ceil(maxValue / magnitude) * magnitude;
}

                                                                           
                                                                             
                                                                            
                                                                                
                                                        
const MAX_SERIES = 12;
const MAX_POINTS_PER_SERIES = 400;

export function LocalChart({ config }: { config: ChartConfigLike }) {
  const model = useMemo(() => {
    const type = String(config?.type ?? 'bar').toLowerCase();
    const sets = datasetsOf(config).slice(0, MAX_SERIES);
    const series = sets.map((set, index) => ({
      label: typeof set.label === 'string' ? set.label : `Series ${index + 1}`,
      values: numbers(set.data).slice(0, MAX_POINTS_PER_SERIES),
      color: PALETTE[index % PALETTE.length],
    })).filter((s) => s.values.length > 0);
    const truncated = datasetsOf(config).length > MAX_SERIES
      || datasetsOf(config).some((set) => numbers(set.data).length > MAX_POINTS_PER_SERIES);
    const longest = series.reduce((n, s) => Math.max(n, s.values.length), 0);
    const labels = labelsOf(config?.data?.labels, longest);
    const title = typeof config?.options?.plugins?.title?.text === 'string'
      ? config.options.plugins.title.text
      : '';
    return { type, series, labels, title, longest, truncated };
  }, [config]);

  if (!model.series.length) {
    return (
      <div className="p-3 text-xs text-text-tertiary">
        This chart configuration has no numeric data to plot.
      </div>
    );
  }

  const W = 480;
  const H = 260;
  const padL = 44;
  const padR = 12;
  const padT = model.title ? 28 : 12;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allValues = model.series.flatMap((s) => s.values);
  const rawMax = Math.max(...allValues, 0);
  const rawMin = Math.min(...allValues, 0);
  const top = axisMax(rawMax);
  const bottom = rawMin < 0 ? -axisMax(Math.abs(rawMin)) : 0;
  const span = top - bottom || 1;
  const yFor = (v: number) => padT + plotH - ((v - bottom) / span) * plotH;

  const isPie = model.type === 'pie' || model.type === 'doughnut';
  const isLine = model.type === 'line' || model.type === 'scatter';

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => bottom + span * t);

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={model.title || `${model.type} chart`}
        style={{ display: 'block', maxWidth: '100%' }}
      >
        {model.title && (
          <text x={W / 2} y={18} textAnchor="middle" fontSize="12" fill="var(--text-primary)" fontWeight="600">
            {model.title}
          </text>
        )}

        {isPie ? (
          (() => {
            const values = model.series[0].values;
            const total = values.reduce((a, b) => a + Math.abs(b), 0) || 1;
            const cx = W / 2;
            const cy = padT + plotH / 2;
            const r = Math.min(plotW, plotH) / 2 - 6;
            const inner = model.type === 'doughnut' ? r * 0.55 : 0;
            let angle = -Math.PI / 2;
            return values.map((value, i) => {
              const slice = (Math.abs(value) / total) * Math.PI * 2;
              const end = angle + slice;
              const large = slice > Math.PI ? 1 : 0;
              const x0 = cx + r * Math.cos(angle);
              const y0 = cy + r * Math.sin(angle);
              const x1 = cx + r * Math.cos(end);
              const y1 = cy + r * Math.sin(end);
              const path = inner > 0
                ? `M ${cx + inner * Math.cos(angle)} ${cy + inner * Math.sin(angle)} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} L ${cx + inner * Math.cos(end)} ${cy + inner * Math.sin(end)} A ${inner} ${inner} 0 ${large} 0 ${cx + inner * Math.cos(angle)} ${cy + inner * Math.sin(angle)} Z`
                : `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
              angle = end;
              return <path key={i} d={path} fill={PALETTE[i % PALETTE.length]} opacity={0.85} />;
            });
          })()
        ) : (
          <>
            {gridLines.map((value, i) => (
              <g key={i}>
                <line
                  x1={padL} x2={W - padR} y1={yFor(value)} y2={yFor(value)}
                  stroke="var(--border-subtle)" strokeWidth="1"
                />
                <text x={padL - 6} y={yFor(value) + 3} textAnchor="end" fontSize="9" fill="var(--text-tertiary)">
                  {Math.round(value * 100) / 100}
                </text>
              </g>
            ))}

            {isLine
              ? model.series.map((s, si) => {
                  const step = model.longest > 1 ? plotW / (model.longest - 1) : 0;
                  const d = s.values
                    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${padL + i * step} ${yFor(v)}`)
                    .join(' ');
                  return <path key={si} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />;
                })
              : (() => {
                  const groups = model.longest || 1;
                  const groupW = plotW / groups;
                  const barW = Math.max(2, (groupW * 0.7) / model.series.length);
                  return model.series.flatMap((s, si) =>
                    s.values.map((v, i) => {
                      const x = padL + i * groupW + groupW * 0.15 + si * barW;
                      const y = yFor(Math.max(v, 0));
                      const h = Math.abs(yFor(v) - yFor(0));
                      return <rect key={`${si}-${i}`} x={x} y={y} width={barW} height={Math.max(1, h)} fill={s.color} rx="1" />;
                    }),
                  );
                })()}

            <line x1={padL} x2={W - padR} y1={yFor(0)} y2={yFor(0)} stroke="var(--text-tertiary)" strokeWidth="1" />

            {model.labels.slice(0, model.longest).map((label, i) => {
              const groups = model.longest || 1;
              const x = isLine
                ? padL + (groups > 1 ? (plotW / (groups - 1)) * i : 0)
                : padL + (plotW / groups) * i + plotW / groups / 2;
              return (
                <text key={i} x={x} y={H - padB + 14} textAnchor="middle" fontSize="9" fill="var(--text-tertiary)">
                  {label.length > 10 ? `${label.slice(0, 9)}…` : label}
                </text>
              );
            })}
          </>
        )}
      </svg>

      {model.truncated && (
        <figcaption className="px-3 pt-1 text-[10px] text-text-tertiary">
          Truncated for rendering: at most {MAX_SERIES} series and {MAX_POINTS_PER_SERIES} points each.
        </figcaption>
      )}
      {model.series.length > 1 && (
        <figcaption className="flex flex-wrap gap-3 px-3 pb-1 pt-2">
          {model.series.map((s, i) => (
            <span key={i} className="flex items-center gap-1.5 text-[10px] text-text-tertiary">
              <span style={{ background: s.color }} className="inline-block h-2 w-2 rounded-sm" />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
