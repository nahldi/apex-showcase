import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Undo2, Eraser, Check } from 'lucide-react';

                                                                             
                                                                                
                                                                                
                                                                               
const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff', '#111111'];
const WIDTHS = [3, 6, 12];
const MAX_DIM = 1600;                                      

type Pt = { x: number; y: number };
type Stroke = { color: string; width: number; pts: Pt[] };

export function AttachmentAnnotator({
  src,
  name,
  onSave,
  onClose,
}: {
  src: string;                                     
  name: string;
  onSave: (pngBase64: string) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const drawingRef = useRef(false);
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);                                        

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokesRef.current) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      s.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      if (s.pts.length === 1) { ctx.lineTo(s.pts[0].x + 0.1, s.pts[0].y + 0.1); }
      ctx.stroke();
    }
  }, []);

                                                               
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      let w = img.naturalWidth || 800;
      let h = img.naturalHeight || 600;
      const scale = Math.min(1, MAX_DIM / Math.max(w, h));
      w = Math.round(w * scale); h = Math.round(h * scale);
      canvas.width = w; canvas.height = h;
      imgRef.current = img;
      setReady(true);
      redraw();
    };
    img.src = src;
  }, [src, redraw]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const toCanvasPt = (e: React.PointerEvent): Pt => {
    const canvas = canvasRef.current!;
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.width,
      y: ((e.clientY - r.top) / r.height) * canvas.height,
    };
  };
  const onDown = (e: React.PointerEvent) => {
    if (!ready) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    strokesRef.current.push({ color, width, pts: [toCanvasPt(e)] });
    redraw();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawingRef.current) return;
    const s = strokesRef.current[strokesRef.current.length - 1];
    if (s) { s.pts.push(toCanvasPt(e)); redraw(); }
  };
  const onUp = () => { if (drawingRef.current) { drawingRef.current = false; setCount((c) => c + 1); } };
  const undo = () => { strokesRef.current.pop(); redraw(); setCount((c) => Math.max(0, c - 1)); };
  const clearAll = () => { strokesRef.current = []; redraw(); setCount(0); };
  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const b64 = url.slice(url.indexOf(',') + 1);
    onSave(b64);
  };

  return createPortal(
    <div className="fixed inset-0 z-[210] bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-fade-in" role="dialog" aria-modal="true" aria-label={`Markup ${name}`}>
      {             }
      <div className="flex items-center gap-3 mb-3 px-3 py-2 rounded-xl bg-bg-overlay border border-border shadow-e3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-1.5">
          {COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} title={c}
              className={`h-5 w-5 rounded-full border transition ${color === c ? 'ring-2 ring-accent ring-offset-1 ring-offset-bg-overlay border-transparent' : 'border-border-subtle'}`}
              style={{ background: c }} aria-label={`Pen color ${c}`} />
          ))}
        </div>
        <div className="w-px h-5 bg-border-subtle" />
        <div className="flex items-center gap-1">
          {WIDTHS.map((w) => (
            <button key={w} onClick={() => setWidth(w)} title={`Width ${w}`}
              className={`h-7 w-7 rounded-md flex items-center justify-center transition ${width === w ? 'bg-accent/15' : 'hover:bg-bg-hover'}`} aria-label={`Pen width ${w}`}>
              <span className="rounded-full bg-text-primary" style={{ height: w, width: w }} />
            </button>
          ))}
        </div>
        <div className="w-px h-5 bg-border-subtle" />
        <button onClick={undo} disabled={count === 0} title="Undo (Ctrl+Z)" className="h-7 px-2 rounded-md flex items-center gap-1 text-xs text-text-secondary hover:bg-bg-hover disabled:opacity-40 transition"><Undo2 size={13} /> Undo</button>
        <button onClick={clearAll} disabled={count === 0} title="Clear all" className="h-7 px-2 rounded-md flex items-center gap-1 text-xs text-text-secondary hover:bg-bg-hover disabled:opacity-40 transition"><Eraser size={13} /> Clear</button>
        <div className="w-px h-5 bg-border-subtle" />
        <button onClick={onClose} className="h-7 px-2.5 rounded-md text-xs text-text-secondary hover:bg-bg-hover transition">Cancel</button>
        <button onClick={save} className="h-7 px-3 rounded-md flex items-center gap-1 text-xs font-semibold bg-accent text-accent-foreground hover:bg-accent-hover transition"><Check size={13} /> Done</button>
      </div>
      {            }
      <div className="max-w-[92vw] max-h-[78vh] overflow-auto rounded-lg shadow-e3 bg-bg-base" onClick={(e) => e.stopPropagation()}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
          className="block touch-none cursor-crosshair max-w-[92vw] max-h-[78vh]"
          style={{ width: 'auto', height: 'auto' }}
        />
      </div>
      <div className="mt-2 text-[11px] text-text-tertiary">Draw on the image, then Done to attach the marked-up copy.</div>
      <button onClick={onClose} className="absolute top-4 right-4 h-9 w-9 rounded-full bg-bg-elevated/80 border border-border flex items-center justify-center text-text-secondary hover:text-text-primary transition" title="Close (Esc)" aria-label="Close markup"><X size={18} /></button>
    </div>,
    document.body,
  );
}
