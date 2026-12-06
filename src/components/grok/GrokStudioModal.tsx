                                                                             
                                                                                 
                                                                 
  
                                                                                
                                                                                 
                                                                         
  
                                                                                 
                                                    

import { useCallback, useEffect, useState } from 'react';
import { Wand2, ImageIcon, Film, Mic, Trash2, Plug, RefreshCw, Sparkles } from 'lucide-react';
import { Modal, Button, Badge, Spinner, EmptyState } from '../ui';
import { usePrompt } from '../../lib/useNativePrompt';
import type { GrokMediaItem } from '../../lib/grokMedia';
import { GROK_SERVER } from './grokCall';
import { ImageTab } from './ImageTab';
import { VideoTab } from './VideoTab';
import { VoiceTab } from './VoiceTab';
import { MediaThumb, MediaLightbox } from './MediaView';
import { loadGallery, addToGallery, saveGallery, newGalleryId } from './gallery';
import type { GrokGalleryItem, GrokStudioTab } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
                                                                                
  onStartLiveCall?: () => void;
}

type ConnState = 'checking' | 'ready' | 'down';

const TABS: { id: GrokStudioTab; label: string; icon: typeof ImageIcon }[] = [
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'video', label: 'Video', icon: Film },
  { id: 'voice', label: 'Voice', icon: Mic },
];

export function GrokStudioModal({ open, onClose, onStartLiveCall }: Props) {
  const ask = usePrompt();
  const [tab, setTab] = useState<GrokStudioTab>('image');
  const [conn, setConn] = useState<ConnState>('checking');
  const [gallery, setGallery] = useState<GrokGalleryItem[]>([]);
  const [lightbox, setLightbox] = useState<GrokGalleryItem | null>(null);

                                                         
  useEffect(() => {
    if (open) setGallery(loadGallery());
  }, [open]);

                                                                           
  const checkConn = useCallback(async () => {
    setConn('checking');
    try {
      const statuses = await window.api.mcp.status();
      const grok = (statuses || []).find((s) => s.name === GROK_SERVER);
      setConn(grok && grok.running && grok.ready ? 'ready' : 'down');
    } catch {
      setConn('down');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    checkConn();
                                                                               
                                                                                 
                                                                               
                                                                         
    let stopped = false;
    const timer = setInterval(() => {
      window.api.mcp
        .status()
        .then((statuses) => {
          if (stopped) return;
          const grok = (statuses || []).find((s) => s.name === GROK_SERVER);
          if (grok && grok.running && grok.ready) {
            setConn('ready');
            stopped = true;
            clearInterval(timer);
          } else {
                                                                                 
            setConn((prev) => (prev === 'ready' ? 'ready' : 'down'));
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [open, checkConn]);

                                                                             
  const handleGenerated = useCallback((items: GrokMediaItem[], prompt: string) => {
    if (!items.length) return;
    const now = Date.now();
    const mapped: GrokGalleryItem[] = items.map((m) => ({
      id: newGalleryId(),
      kind: m.kind,
      path: m.path,
      url: m.url,
      mime: m.mime,
      name: m.name,
      prompt,
      createdAt: now,
    }));
    setGallery((cur) => addToGallery(cur, mapped));
  }, []);

                                                                              
                              
  const handleSendToChat = useCallback((item: GrokMediaItem) => {
    try {
      window.dispatchEvent(new CustomEvent('cab:grok-send-to-chat', { detail: { item } }));
    } catch {
                  
    }
  }, []);

  async function clearGallery() {
                                                                            
    if (!(await ask.confirm('Clear the whole gallery? Generated items are removed from this list.', { okLabel: 'Clear', danger: true }))) return;
    setGallery([]);
    saveGallery([]);
  }

  const tabProps = { onGenerated: handleGenerated, onSendToChat: handleSendToChat };

  return (
                                                                               
                                                                            
                                                                                  
                                                                                  
                                                                                 
    <Modal open={open} onClose={onClose} title="Grok Create" icon={<Wand2 size={15} className="text-accent" />} size="xl" disableBackdropClose>
      <div className="flex flex-col gap-4">
        {                               }
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div
            role="tablist"
            aria-label="Grok Create mode"
            className="inline-flex items-center gap-1 rounded-lg bg-bg-elevated p-1"
          >
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={active}
                  aria-controls={`grok-panel-${t.id}`}
                  id={`grok-tab-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={[
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium',
                    'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
                    active
                      ? 'bg-accent text-accent-foreground shadow-e1'
                      : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover',
                  ].join(' ')}
                >
                  <Icon size={14} aria-hidden="true" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <ConnChip state={conn} onRetry={checkConn} />
        </div>

        {                                                        }
        {conn === 'down' ? (
          <EmptyState
            icon={<Plug size={20} />}
            title="Grok is not connected"
            description="The grok-mcp server isn't running or ready yet. Start it in MCP servers, then retry."
            action={
              <Button variant="primary" onClick={checkConn} leftIcon={<RefreshCw size={14} />}>
                Retry connection
              </Button>
            }
          />
        ) : conn === 'checking' && gallery.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-text-tertiary">
            <Spinner size={22} label="Connecting to Grok" />
            <span className="text-xs">Connecting to Grok…</span>
          </div>
        ) : (
          <div role="tabpanel" id={`grok-panel-${tab}`} aria-labelledby={`grok-tab-${tab}`}>
            {                                                          }
            {conn === 'checking' && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-[11px] text-warn">
                <Spinner size={12} className="text-warn" />
                Connecting to Grok… generation unlocks when it's ready.
              </div>
            )}
            {tab === 'image' && <ImageTab {...tabProps} />}
            {tab === 'video' && <VideoTab {...tabProps} />}
            {                                                                     
                                                                               }
            {tab === 'voice' && <VoiceTab {...tabProps} onStartLiveCall={onStartLiveCall} />}
          </div>
        )}

        {             }
        <div className="flex flex-col gap-2.5 border-t border-border-subtle pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={13} className="text-text-tertiary" aria-hidden="true" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">Gallery</span>
              {gallery.length > 0 && <Badge variant="neutral">{gallery.length}</Badge>}
            </div>
            {gallery.length > 0 && (
              <Button variant="ghost" size="sm" onClick={clearGallery} leftIcon={<Trash2 size={13} />}>
                Clear
              </Button>
            )}
          </div>

          {gallery.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border-subtle bg-bg-panel/30 px-3 py-4 text-center text-[12px] text-text-muted">
              Nothing generated yet. Your images, videos, and voice clips will collect here.
            </p>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto pb-1.5">
              {gallery.map((it) => (
                <MediaThumb
                  key={it.id}
                  item={it}
                  selected={lightbox?.id === it.id}
                  onClick={() => setLightbox(it)}
                  label={it.prompt || it.name}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {lightbox && (
        <MediaLightbox
          item={lightbox}
          prompt={lightbox.prompt}
          onClose={() => setLightbox(null)}
          onSendToChat={() => handleSendToChat(lightbox)}
        />
      )}
    </Modal>
  );
}

                                                      
function ConnChip({ state, onRetry }: { state: ConnState; onRetry: () => void }) {
  if (state === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 border border-success/30 px-2.5 py-1 text-[11px] font-medium text-success">
        <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
        Grok connected
      </span>
    );
  }
  if (state === 'checking') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-bg-elevated border border-border-subtle px-2.5 py-1 text-[11px] font-medium text-text-tertiary">
        <Spinner size={11} className="text-text-tertiary" />
        Connecting
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 border border-danger/30 px-2.5 py-1 text-[11px] font-medium text-danger hover:bg-danger/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      title="Retry connection"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden="true" />
      Offline · retry
    </button>
  );
}

export default GrokStudioModal;
