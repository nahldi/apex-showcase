                                                                                
  
                                                                            
                                                                                 
                                                                                 
                                                                               
                                                                                 
                                                                         
                                                                                
                                                                            
  
                                                                              
                                                                                
                                                                             
                                                                               
                                                                 

import { useState, type ComponentPropsWithoutRef } from 'react';
import { ImageOff } from 'lucide-react';

                                                                             
type MarkdownImageProps = ComponentPropsWithoutRef<'img'> & { node?: unknown };

const LOCAL_SCHEMES = /^(?:data:|blob:|file:)/i;

function hostOf(src: string): string {
  try { return new URL(src).host || 'remote host'; }
  catch { return 'remote host'; }
}

export function SafeMarkdownImage({ src, alt, title, node: _node, ...rest }: MarkdownImageProps) {
  const url = typeof src === 'string' ? src.trim() : '';
  const label = typeof alt === 'string' && alt.trim() ? alt.trim() : '';
  const [allowed, setAllowed] = useState(false);
                                                                               
                                                                          
                                                                              
                                                               
  const [loaded, setLoaded] = useState<string>('');
  const [failure, setFailure] = useState<string>('');

  if (!url) return null;

                                                                
  if (LOCAL_SCHEMES.test(url)) {
    // eslint-disable-next-line jsx-a11y/alt-text
    return <img {...rest} src={url} alt={label} title={title} />;
  }

                                                                                
                                                                           
                                                 
  if (!allowed) {
    return (
      <button
        type="button"
        onClick={() => {
          setAllowed(true);
          setFailure('');
          void (async () => {
            try {
              const result = await window.api.attachment.fetchActivatedImage(url);
              if (result.ok) setLoaded(result.dataUrl);
              else { setFailure(result.error); setAllowed(false); }
            } catch (error) {
              setFailure(error instanceof Error ? error.message : String(error));
              setAllowed(false);
            }
          })();
        }}
        title={`Loads from ${hostOf(url)} through the host, without cookies or redirects. Nothing is requested until you click.`}
        className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-[11px] text-text-tertiary hover:text-text-primary hover:border-border transition align-middle"
      >
        <ImageOff size={11} className="shrink-0" />
        <span className="truncate">
          {failure
            ? `${failure}`
            : `${label ? `${label}: ` : ''}image from ${hostOf(url)}. Click to load.`}
        </span>
      </button>
    );
  }

  if (!loaded) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] text-text-tertiary align-middle">
        <ImageOff size={11} className="shrink-0" />
        loading image from {hostOf(url)}...
      </span>
    );
  }

                                                                     
  // eslint-disable-next-line jsx-a11y/alt-text
  return <img {...rest} src={loaded} alt={label} title={title} />;
}

   
                                                                                
                                                                             
                                                      
   
export function safeMarkdownUrl(url: string): string {
  const value = String(url ?? '').trim();
  if (/^(?:javascript|vbscript):/i.test(value)) return '';
  return value;
}
