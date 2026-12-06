                                                                                  
                                                                                     
                                                                           
  
                                                                                
                                              

import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ImageIcon, Film, AudioLines, FileQuestion, X, Send } from 'lucide-react';
import { Spinner, Button } from '../ui';
import type { GrokMediaKind } from '../../lib/grokMedia';

export interface MediaSource {
  kind: GrokMediaKind;
  path?: string;
  url?: string;
  mime?: string;
  name?: string;
}

                                                                                  
                                                                                       
                                                                    
  
                                                                              
                                                                              
                                                                                  
                                                                                  
const dataUrlCache = new Map<string, { url: string; bytes: number }>();
const CACHE_BYTE_CAP = 96 * 1024 * 1024;                       
const ITEM_BYTE_CAP = 24 * 1024 * 1024;                                              
let cacheBytes = 0;
function cacheDataUrl(path: string, url: string) {
  const bytes = url.length;
  if (bytes > ITEM_BYTE_CAP) return;                                          
  const existing = dataUrlCache.get(path);
  if (existing) cacheBytes -= existing.bytes;
  dataUrlCache.delete(path);
                                                                             
  while (cacheBytes + bytes > CACHE_BYTE_CAP && dataUrlCache.size) {
    const oldest = dataUrlCache.keys().next().value;
    if (oldest === undefined) break;
    const ev = dataUrlCache.get(oldest);
    dataUrlCache.delete(oldest);
    if (ev) cacheBytes -= ev.bytes;
  }
  dataUrlCache.set(path, { url, bytes });
  cacheBytes += bytes;
}

   
                                                                                      
                                                                                    
                                                                                     
   
function useResolvedSrc(item: MediaSource, enabled = true): { src: string | null; loading: boolean; failed: boolean } {
  const [src, setSrc] = useState<string | null>(() => (enabled && item.path && dataUrlCache.get(item.path)?.url) || null);
  const [loading, setLoading] = useState(() => enabled && !!item.path && !dataUrlCache.has(item.path));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
                                                                                
    if (!enabled) {
      setLoading(false);
      return;
    }
                                                     
    if (item.path && dataUrlCache.has(item.path)) {
      setSrc(dataUrlCache.get(item.path)!.url);
      setLoading(false);
      setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    setSrc(null);
    (async () => {
                                                                                 
      if (item.path) {
        try {
          const url = await window.api.attachment.dataUrl(item.path);
          if (!alive) return;
          if (url) {
            cacheDataUrl(item.path, url);
            setSrc(url);
            setLoading(false);
            return;
          }
        } catch {
                                   
        }
      }
      if (!alive) return;
      if (item.url) {
        setSrc(item.url);
        setLoading(false);
        return;
      }
      setFailed(true);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [item.path, item.url, enabled]);

  return { src, loading, failed };
}

function KindIcon({ kind, size = 22 }: { kind: GrokMediaKind; size?: number }) {
  if (kind === 'image') return <ImageIcon size={size} aria-hidden="true" />;
  if (kind === 'video') return <Film size={size} aria-hidden="true" />;
  if (kind === 'audio') return <AudioLines size={size} aria-hidden="true" />;
  return <FileQuestion size={size} aria-hidden="true" />;
}

                                                                                     
export function MediaThumb({
  item,
  selected,
  onClick,
  label,
}: {
  item: MediaSource;
  selected?: boolean;
  onClick?: () => void;
  label?: string;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
                                                                              
                                                                                  
                                                                                
                                                                           
  useEffect(() => {
    const el = btnRef.current;
    if (!el || visible) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) { setVisible(true); io.disconnect(); break; }
        }
      },
      { rootMargin: '250px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);
  const decodeThumb = visible && item.kind === 'image';
  const { src, loading, failed } = useResolvedSrc(item, decodeThumb);
  return (
    <button
      ref={btnRef}
      type="button"
      onClick={onClick}
      title={label || item.name}
      aria-label={label || `${item.kind} result`}
      className={[
        'group relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border bg-bg-elevated',
        'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
        selected ? 'border-accent ring-2 ring-accent/40' : 'border-border-subtle hover:border-border',
      ].join(' ')}
    >
      {item.kind === 'image' ? (
        loading ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <Spinner size={16} className="text-text-tertiary" />
          </span>
        ) : failed || !src ? (
          <span className="absolute inset-0 flex items-center justify-center text-text-muted">
            <KindIcon kind={item.kind} size={18} />
          </span>
        ) : (
          <img src={src} alt={item.name || 'image'} className="h-full w-full object-cover" loading="lazy" />
        )
      ) : item.kind === 'video' ? (
        <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-text-secondary">
          <Film size={18} aria-hidden="true" />
        </span>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-accent">
          <AudioLines size={18} aria-hidden="true" />
        </span>
      )}
      {                            }
      <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/55 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-white">
        {item.kind}
      </span>
    </button>
  );
}

                                                                 
export function MediaResult({ item, className }: { item: MediaSource; className?: string }) {
  const { src, loading, failed } = useResolvedSrc(item);

  if (loading) {
    return (
      <div className={['flex items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated py-10', className || ''].join(' ')}>
        <Spinner size={20} label="Loading media" />
      </div>
    );
  }
  if (failed || !src) {
    return (
      <div className={['flex flex-col items-center justify-center gap-2 rounded-xl border border-border-subtle bg-bg-elevated py-10 text-text-muted', className || ''].join(' ')}>
        <KindIcon kind={item.kind} />
        <span className="text-xs">Could not load this {item.kind}.</span>
      </div>
    );
  }

  if (item.kind === 'image') {
    return (
      <img
        src={src}
        alt={item.name || 'Generated image'}
        className={['w-full rounded-xl border border-border-subtle bg-bg-base object-contain', className || ''].join(' ')}
      />
    );
  }
  if (item.kind === 'video') {
    return (
      <video
        src={src}
        controls
        className={['w-full rounded-xl border border-border-subtle bg-black', className || ''].join(' ')}
      />
    );
  }
  if (item.kind === 'audio') {
    return (
      <div className={['flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-elevated p-4', className || ''].join(' ')}>
        <div className="flex items-center gap-2 text-accent">
          <AudioLines size={18} aria-hidden="true" />
          <span className="text-[13px] font-medium text-text-primary">{item.name || 'Generated speech'}</span>
        </div>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <audio src={src} controls className="w-full" />
      </div>
    );
  }
  return (
    <div className={['flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-elevated p-4 text-text-secondary', className || ''].join(' ')}>
      <FileQuestion size={18} aria-hidden="true" />
      <span className="text-xs">{item.name || 'File'}</span>
    </div>
  );
}

                                                                                
export function MediaLightbox({ item, prompt, onClose, onSendToChat }: { item: MediaSource; prompt?: string; onClose: () => void; onSendToChat?: () => void }) {
  const { src, loading, failed } = useResolvedSrc(item);
  const closeRef = useRef<HTMLButtonElement>(null);
                                                                               
                                                                          
  const canSend = !!onSendToChat && (!!item.path || !!item.url);

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
                                                                               
                                                                              
                                                                              
                                                                           
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    },
    [onClose],
  );

  useEffect(() => {
                                                                              
                                                                 
    window.addEventListener('keydown', handleKey, true);
    requestAnimationFrame(() => closeRef.current?.focus());
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [handleKey]);

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/80 backdrop-blur-md animate-fade-in p-6"
      onClick={onClose}
      role="presentation"
    >
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close preview"
        className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-full bg-bg-overlay/80 text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <div
        className="flex max-h-[82vh] w-full max-w-4xl flex-col items-center gap-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${item.kind} preview`}
      >
        {loading ? (
          <Spinner size={26} label="Loading preview" />
        ) : failed || !src ? (
          <div className="flex flex-col items-center gap-2 text-text-muted">
            <KindIcon kind={item.kind} size={28} />
            <span className="text-sm">Could not load this {item.kind}.</span>
          </div>
        ) : item.kind === 'image' ? (
          <img src={src} alt={item.name || 'Generated image'} className="max-h-[74vh] w-auto rounded-xl object-contain" />
        ) : item.kind === 'video' ? (
          <video src={src} controls autoPlay className="max-h-[74vh] w-auto rounded-xl bg-black" />
        ) : item.kind === 'audio' ? (
          <div className="flex w-full max-w-lg flex-col gap-3 rounded-2xl border border-border bg-bg-overlay p-6 shadow-e4">
            <div className="flex items-center gap-2 text-accent">
              <AudioLines size={20} aria-hidden="true" />
              <span className="text-sm font-medium text-text-primary">{item.name || 'Generated speech'}</span>
            </div>
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio src={src} controls autoPlay className="w-full" />
          </div>
        ) : (
          <div className="text-text-secondary text-sm">{item.name || 'File'}</div>
        )}
        {prompt && (
          <p className="max-w-2xl text-center text-[12px] leading-relaxed text-white/70 line-clamp-3">{prompt}</p>
        )}
        {canSend && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { onSendToChat?.(); onClose(); }}
            leftIcon={<Send size={14} />}
            className="mt-1"
          >
            Send to chat
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
