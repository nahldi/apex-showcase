                                                                            
                                                                                 
                                                                                 
                                                                                
                                            
import { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import { vantageApi, type HotSymbol } from './client';
import { fmtPct, fmtPrice } from './format';

export function SuggestionBubbles({ onPick }: { onPick?: (symbol: string) => void }) {
  const [hot, setHot] = useState<HotSymbol[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      vantageApi.hotSignals().then((r) => {
        if (alive) setHot(r.ok && Array.isArray(r.data) ? r.data : []);
      });
    };
    load();
    const t = setInterval(load, 120_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (hot === null) {
    return (
      <div className="flex gap-2.5 overflow-hidden">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[58px] w-48 shrink-0 rounded-xl bg-bg-elevated animate-pulse-soft" />
        ))}
      </div>
    );
  }
  if (hot.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-text-primary">
          <Flame size={13} className="text-accent" /> Catching attention
        </span>
        <span className="text-[11px] text-text-muted">most signal activity lately. a starting point, not a recommendation.</span>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin">
        {hot.map((h) => {
          const up = h.direction === 'bullish';
          return (
            <button
              key={h.symbol}
              type="button"
              title={h.headline}
              onClick={() => onPick?.(h.symbol)}
              className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition-colors bg-bg-panel hover:bg-bg-hover ${
                up ? 'border-success/30 hover:border-success/60' : 'border-danger/30 hover:border-danger/60'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`text-[10px] ${up ? 'text-success' : 'text-danger'}`}>{up ? '▲' : '▼'}</span>
                <span className="text-[14px] font-semibold text-text-primary">{h.symbol}</span>
                {h.price != null && <span className="text-[11.5px] text-text-tertiary tabular-nums">{fmtPrice(h.price)}</span>}
                {h.change_pct != null && (
                  <span className={`text-[10.5px] tabular-nums ${h.change_pct >= 0 ? 'text-success' : 'text-danger'}`}>
                    {fmtPct(h.change_pct)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-[10.5px] text-text-muted">
                {h.count} signal{h.count > 1 ? 's' : ''} · {h.sources.join(' · ')}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
