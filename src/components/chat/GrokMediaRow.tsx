import { useMemo, useState } from 'react';
import { Film, FileText, ImageOff, Play } from 'lucide-react';
import type { Attachment } from '../../types';
import type { GrokMediaItem } from '../../lib/grokMedia';
import { focusRing } from '../ui/cn';
import { Skeleton } from '../ui';
import { AudioPlayer, MediaLightbox, useAttachmentSrc } from './MediaPreview';

                                                                                 
                                                                                 
                                                                                  
                                                                                  

                                                                                
                                                                            
                                                                       
function toAttachment(item: GrokMediaItem): Attachment {
  const type: Attachment['type'] =
    item.kind === 'image' ? 'image' : item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'audio' : 'note';
  return {
    type,
    name: item.name || `grok-${item.kind}`,
    size: item.sizeBytes || 0,
    mediaType: item.mime,
                                                                           
    path: item.path || item.url,
  };
}

                                                                             
                                          
function GrokThumb({ item }: { item: GrokMediaItem }) {
  const att = useMemo(() => toAttachment(item), [item]);
  const [open, setOpen] = useState(false);
  const { src, loading, failed } = useAttachmentSrc(att);
  const isVideo = item.kind === 'video';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`${att.name} - click to preview`}
        aria-label={`Preview ${att.name}`}
        className={`relative h-28 w-28 shrink-0 rounded-lg overflow-hidden border border-border-subtle bg-bg-base flex items-center justify-center hover:border-accent/60 transition-colors ${focusRing}`}
      >
        {failed ? (
          <span className="flex flex-col items-center gap-1 text-text-muted">
            <ImageOff size={18} aria-hidden="true" />
            <span className="text-2xs px-1 max-w-24 truncate">{att.name}</span>
          </span>
        ) : loading ? (
          <Skeleton className="h-full w-full" rounded="rounded-none" />
        ) : isVideo ? (
          <>
            <video src={src} className="h-full w-full object-cover" muted preload="metadata" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/20">
              <span className="h-8 w-8 rounded-full bg-black/55 flex items-center justify-center">
                <Play size={15} className="text-white ml-0.5" aria-hidden="true" />
              </span>
            </span>
          </>
        ) : (
          <img src={src} alt={att.name} className="h-full w-full object-cover" draggable={false} />
        )}
        <span className="absolute top-1 left-1 h-5 w-5 rounded-full bg-black/55 flex items-center justify-center">
          {isVideo ? (
            <Film size={11} className="text-white" aria-hidden="true" />
          ) : (
            <Play size={11} className="text-white" aria-hidden="true" />
          )}
        </span>
      </button>
      {open && <MediaLightbox a={att} onClose={() => setOpen(false)} />}
    </>
  );
}

export function GrokMediaRow({ items, className }: { items: GrokMediaItem[]; className?: string }) {
  if (!items || items.length === 0) return null;

  const visual = items.filter((m) => m.kind === 'image' || m.kind === 'video');
  const audio = items.filter((m) => m.kind === 'audio');
                                                                             
  const files = items.filter((m) => m.kind === 'file');

  return (
    <div className={`flex flex-col gap-2 ${className || ''}`}>
      {visual.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {visual.map((m, i) => (
            <GrokThumb key={`${m.path || m.url || 'v'}-${i}`} item={m} />
          ))}
        </div>
      )}
      {audio.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {audio.map((m, i) => (
            <AudioPlayer key={`${m.path || m.url || 'a'}-${i}`} a={toAttachment(m)} />
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {files.map((m, i) => (
            <span
              key={`${m.path || m.url || 'f'}-${i}`}
              className="inline-flex items-center gap-1.5 pl-2 pr-2.5 py-1 rounded-lg bg-bg-base border border-border-subtle text-2xs text-text-tertiary"
            >
              <FileText size={11} className="text-text-muted shrink-0" aria-hidden="true" />
              <span className="max-w-44 truncate">{m.name || m.path || m.url}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
