                                                                                 
                                                                       
                                                                               
                                                                                  
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { vantageApi } from './client';
import { fmtPrice, fmtUsd } from './format';
import { focusRing } from '../ui/cn';

interface Props {
  symbol: string;
  side: 'buy' | 'sell';
  onClose: () => void;
  onDone: () => void;
  initialQty?: string;
}

export function TradeModal({ symbol, side, onClose, onDone, initialQty }: Props) {
  const [price, setPrice] = useState<number | null>(null);
  const [qty, setQty] = useState(initialQty ?? '');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    vantageApi.quote(symbol).then((r) => {
      if (alive) setPrice(r.ok && r.data ? r.data.price : null);
    }).catch(() => {
      if (alive) setPrice(null);                                              
    });
    return () => {
      alive = false;
    };
  }, [symbol]);

                                                     
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const qtyNum = parseFloat(qty);
  const est = price != null && qtyNum > 0 ? price * qtyNum : null;

  const submit = async () => {
    if (busy) return;
    setErr(null);
    if (!(qtyNum > 0)) {
      setErr('Enter a positive quantity.');
      return;
    }
    if (!note.trim()) {
      setErr("The 'why' note is required.");
      return;
    }
    setBusy(true);
    try {
      const r = await vantageApi.trade(symbol, side, qtyNum, note.trim());
      if (!r.ok) {
                                                                   
        setErr(r.error || 'Order was rejected.');
        return;
      }
      onDone();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Order failed.');
    } finally {
      setBusy(false);
    }
  };

  const isBuy = side === 'buy';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fade-in" role="presentation" onClick={() => { if (!busy) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-busy={busy}
        aria-label={`${side.toUpperCase()} ${symbol}`}
        className="w-[400px] rounded-xl border border-border bg-bg-overlay shadow-e4 p-4 space-y-3 animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <span className={`text-[15px] font-semibold ${isBuy ? 'text-success' : 'text-danger'}`}>
            {side.toUpperCase()} {symbol}
          </span>
          <button
            onClick={onClose}
            disabled={busy}
            aria-label={busy ? 'Order pending' : 'Close'}
            className="p-1 rounded-md text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className="uppercase tracking-wider font-semibold text-accent">paper order · market · fractional ok</span>
          <span className="text-text-tertiary tabular-nums">last {fmtPrice(price)}</span>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted">Quantity</span>
          <input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            type="number"
            min="0"
            step="any"
            autoFocus
            className="w-full rounded-md bg-bg-input border border-border px-2.5 py-1.5 text-sm text-text-primary outline-none focus:border-accent transition"
          />
        </label>

        {est != null && <div className="text-[12px] text-text-tertiary tabular-nums">≈ {fmtUsd(est)} total</div>}

        <label className="block space-y-1.5">
          <span className="text-[10px] uppercase tracking-wider font-semibold text-text-muted">Why this trade? (required, journaled)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="thesis, trigger, exit plan…"
            className="w-full resize-none rounded-md bg-bg-input border border-border px-2.5 py-1.5 text-sm text-text-primary outline-none focus:border-accent transition"
          />
        </label>

        {err && (
                                                     
          <div className="rounded-md border border-danger/40 bg-danger/10 px-2.5 py-2 text-[12px] text-danger whitespace-pre-wrap break-words">
            {err}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[10px] text-text-muted">NOT FINANCIAL ADVICE · PAPER MODE</span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              disabled={busy}
              className={`h-8 px-3 rounded-md text-[13px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`}
            >
              Cancel
            </button>
            <button
              onClick={submit}
              disabled={busy}
              className={`h-8 px-4 rounded-md text-[13px] font-semibold transition disabled:opacity-50 ${focusRing} ${
                isBuy
                  ? 'bg-success/15 text-success hover:bg-success/25 ring-1 ring-success/20'
                  : 'bg-danger/15 text-danger hover:bg-danger/25 ring-1 ring-danger/20'
              }`}
            >
              {busy ? 'Placing…' : `${side} ${symbol}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
