import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Film, Loader2, Music, Pause, Play, X, Pencil } from 'lucide-react';
import type { Attachment } from '../../types';
import { focusRing } from '../ui/cn';
import { AttachmentAnnotator } from './AttachmentAnnotator';

                                                                               
                                                                              
                               
export function imageDataUrl(a: Attachment): string {
  if (a.type === 'image' && a.data) return `data:${a.mediaType || 'image/png'};base64,${a.data}`;
  return '';
}

export function isMediaAttachment(a: Attachment): boolean {
  return a.type === 'image' || a.type === 'video' || a.type === 'audio';
}

export function prettySize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

                                                          
function fmtTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

   
                                                                                
                                                                   
                                                                                
                                                                  
   
export function useAttachmentSrc(a: Attachment): { src: string; loading: boolean; failed: boolean } {
  const inline = imageDataUrl(a);
                                                                                 
                                                                                
  const direct = !inline && /^https?:\/\//i.test(a.path || '') ? (a.path as string) : '';
  const ready = inline || direct;
  const [src, setSrc] = useState<string>(ready);
  const [loading, setLoading] = useState<boolean>(!ready);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (ready) {
      setSrc(ready);
      setLoading(false);
      setFailed(false);
      return;                                           
    }
    let alive = true;
    setLoading(true);
    setFailed(false);
    (async () => {
      try {
        const url = a.path ? await window.api.attachment.dataUrl(a.path) : null;
        if (!alive) return;
        if (url) setSrc(url);
        else setFailed(true);
      } catch {
        if (alive) setFailed(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [a.path, ready]);

  return { src, loading, failed };
}

   
                                                                               
                                                                                
                                                                                 
                             
   
export function AudioPlayer({ a }: { a: Attachment }) {
  const { src, loading, failed } = useAttachmentSrc(a);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  if (failed) {
    return (
      <span className="inline-flex items-center gap-1.5 pl-2 pr-2.5 py-1 rounded-lg bg-bg-base border border-border-subtle text-2xs text-text-tertiary">
        <Music size={12} className="text-text-muted shrink-0" aria-hidden="true" />
        <span className="max-w-40 truncate">{a.name}</span>
        <span className="text-text-muted">couldn't load</span>
      </span>
    );
  }

  return (
    <div
      className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full bg-bg-elevated/80 max-w-72"
      style={{ boxShadow: 'var(--shadow-e1), inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)' }}
    >
      <button
        type="button"
        onClick={toggle}
        disabled={loading}
        aria-label={playing ? `Pause ${a.name}` : `Play ${a.name}`}
        className={`h-8 w-8 shrink-0 rounded-full bg-accent text-accent-foreground flex items-center justify-center hover:bg-accent-hover active:bg-accent-strong transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${focusRing}`}
      >
        {loading ? (
          <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : playing ? (
          <Pause size={14} aria-hidden="true" />
        ) : (
          <Play size={14} className="ml-0.5" aria-hidden="true" />
        )}
      </button>
      <div className="min-w-0 flex flex-col">
        <span className="flex items-center gap-1.5 text-xs text-text-secondary truncate">
          <Music size={11} className="text-text-tertiary shrink-0" aria-hidden="true" />
          <span className="truncate">{a.name}</span>
        </span>
        <span className="font-mono text-2xs text-text-muted tabular-nums">
          {fmtTime(cur)}
          {dur ? ` / ${fmtTime(dur)}` : ''}
        </span>
      </div>
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCur((e.target as HTMLAudioElement).currentTime)}
        onLoadedMetadata={(e) => {
          const d = (e.target as HTMLAudioElement).duration;
          if (Number.isFinite(d)) setDur(d);
        }}
        className="hidden"
      />
    </div>
  );
}

   
                                                                                
                                                                           
                                                                      
   
export function AttachmentThumb({
  a,
  size = 'md',
  onRemove,
  onAnnotated,
}: {
  a: Attachment;
  size?: 'sm' | 'md';
  onRemove?: () => void;
                                                                                
                                                                                    
  onAnnotated?: (pngBase64: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [markup, setMarkup] = useState(false);
                                                                         
                                                                              
                                                                            
                                                                               
                                                                                
  useEffect(() => {
    setOpen(false);
    setMarkup(false);
  }, [a]);
  const dim = size === 'sm' ? 'h-12 w-12' : 'h-16 w-16';

  if (!isMediaAttachment(a)) {
                                              
    return (
      <span className="inline-flex items-center gap-1 pl-1.5 pr-2 py-0.5 rounded bg-bg-base border border-border-subtle text-[10px] text-text-tertiary">
        <FileText size={10} />
        <span className="max-w-32 truncate">{a.name}</span>
        {onRemove && (
          <button
            onClick={onRemove}
            className="ml-0.5 p-0.5 rounded hover:bg-bg-hover text-text-tertiary hover:text-danger transition"
            title={`Remove ${a.name}`}
            aria-label={`Remove attachment ${a.name}`}
          >
            <X size={9} />
          </button>
        )}
      </span>
    );
  }

  const thumb = imageDataUrl(a);
  return (
    <>
      <div className={`relative group/att ${dim} shrink-0`}>
        <button
          onClick={() => setOpen(true)}
          title={`${a.name}${a.size ? ` · ${prettySize(a.size)}` : ''} - click to preview`}
          aria-label={`Preview ${a.name}`}
          className={`${dim} rounded-lg overflow-hidden bg-bg-base flex items-center justify-center shadow-[inset_0_0_0_1px_var(--cd-hairline)] hover:shadow-[inset_0_0_0_1px_rgb(var(--accent-rgb)/0.6)] transition ${focusRing}`}
        >
          {a.type === 'image' && thumb ? (
            <img src={thumb} alt={a.name} className="h-full w-full object-cover" draggable={false} />
          ) : a.type === 'video' ? (
            <span className="relative h-full w-full flex items-center justify-center bg-bg-elevated">
              <Film size={18} className="text-text-tertiary" />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="h-5 w-5 rounded-full bg-black/55 flex items-center justify-center">
                  <Play size={11} className="text-white ml-0.5" />
                </span>
              </span>
            </span>
          ) : a.type === 'audio' ? (
            <span className="relative h-full w-full flex items-center justify-center bg-bg-elevated">
              <Music size={18} className="text-text-tertiary" />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="h-5 w-5 rounded-full bg-black/55 flex items-center justify-center">
                  <Play size={11} className="text-white ml-0.5" />
                </span>
              </span>
            </span>
          ) : (
            <FileText size={18} className="text-text-tertiary" />
          )}
        </button>
        {onAnnotated && a.type === 'image' && thumb && (
          <button
            onClick={(e) => { e.stopPropagation(); setMarkup(true); }}
            className="absolute -bottom-1.5 -right-1.5 h-4 w-4 rounded-full bg-bg-elevated border border-border shadow-e1 flex items-center justify-center text-text-tertiary hover:text-accent opacity-0 group-hover/att:opacity-100 transition"
            title={`Markup ${a.name}`}
            aria-label={`Markup image ${a.name}`}
          >
            <Pencil size={9} />
          </button>
        )}
        {onRemove && (
          <button
            onClick={onRemove}
            className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-bg-elevated border border-border shadow-e1 flex items-center justify-center text-text-tertiary hover:text-danger opacity-0 group-hover/att:opacity-100 transition"
            title={`Remove ${a.name}`}
            aria-label={`Remove attachment ${a.name}`}
          >
            <X size={9} />
          </button>
        )}
      </div>
      {open && <MediaLightbox a={a} onClose={() => setOpen(false)} />}
      {markup && thumb && (
        <AttachmentAnnotator
          src={thumb}
          name={a.name}
          onClose={() => setMarkup(false)}
          onSave={(b64) => { setMarkup(false); onAnnotated?.(b64); }}
        />
      )}
    </>
  );
}

                                                                          
                                                                               
                                                                                 
                                              
export function MediaLightbox({ a, onClose }: { a: Attachment; onClose: () => void }) {
  const { src, loading, failed } = useAttachmentSrc(a);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${a.name}`}
    >
      <button
        onClick={onClose}
        className={`absolute top-4 right-4 h-9 w-9 rounded-full bg-bg-elevated/80 border border-border flex items-center justify-center text-text-secondary hover:text-text-primary transition ${focusRing}`}
        title="Close (Esc)"
        aria-label="Close preview"
      >
        <X size={18} />
      </button>
      <div className="max-w-[92vw] max-h-[88vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        {loading ? (
          <div className="text-text-tertiary text-sm animate-pulse">Loading {a.name}...</div>
        ) : failed ? (
          <div className="text-text-tertiary text-sm">Couldn't load {a.name}.</div>
        ) : a.type === 'video' ? (
          <video
            src={src}
            controls
            autoPlay
            className="max-w-[92vw] max-h-[80vh] rounded-lg shadow-e3 bg-black"
          />
        ) : a.type === 'audio' ? (
          <div className="w-[min(34rem,90vw)] flex flex-col items-center gap-4 rounded-2xl bg-bg-panel border border-border-subtle shadow-e4 p-8">
            <span className="h-16 w-16 rounded-full bg-accent/15 flex items-center justify-center">
              <Music size={28} className="text-accent" aria-hidden="true" />
            </span>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio src={src} controls autoPlay className="w-full" aria-label={`Audio: ${a.name}`} />
          </div>
        ) : (
          <img src={src} alt={a.name} className="max-w-[92vw] max-h-[80vh] rounded-lg shadow-e3 object-contain" />
        )}
        <div
          className="rounded-full bg-bg-elevated/70 px-3 py-1 text-[11px] text-text-tertiary font-mono"
          style={{ boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)' }}
        >
          {a.name}
          {a.size ? ` · ${prettySize(a.size)}` : ''}
        </div>
      </div>
    </div>,
    document.body,
  );
}
