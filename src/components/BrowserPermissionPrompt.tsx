import { useEffect, useState } from 'react';
import { ShieldQuestion, Check, X } from 'lucide-react';
import { focusRing } from './ui/cn';
import { useOverlayGuard } from '../stores/embeds';

   
                                                                                 
                                                                                 
                                                                                
                                                                               
                                                                           
                                                                   
   

interface PermReq {
  id: string;
  origin: string;
  permission: string;
}

                                                          
function permLabel(p: string): string {
  switch (p) {
    case 'media':
      return 'use your camera and microphone';
    case 'geolocation':
      return 'know your location';
    case 'notifications':
      return 'show notifications';
    case 'midi':
    case 'midiSysex':
      return 'use your MIDI devices';
    case 'pointerLock':
      return 'lock your mouse pointer';
    case 'clipboard-read':
      return 'read your clipboard';
    case 'clipboard-sanitized-write':
      return 'write to your clipboard';
    case 'hid':
      return 'access HID devices';
    case 'serial':
      return 'access serial devices';
    case 'usb':
      return 'access USB devices';
    default:
      return `use "${p}"`;
  }
}

export function BrowserPermissionPrompt() {
  const [queue, setQueue] = useState<PermReq[]>([]);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    const off = window.api.browser.permissions.onRequest((req) => {
      setQueue((q) => (q.some((r) => r.id === req.id) ? q : [...q, req]));
    });
    return off;
  }, []);

  const current = queue[0];

                                                                              
                                                                              
  useOverlayGuard(!!current);

  if (!current) return null;

  const respond = (decision: 'allow' | 'deny') => {
    const id = current.id;
    const rememberChoice = remember;
                                                                                  
                                                                                 
                                            
    void (async () => {
      try {
        await window.api.browser.permissions.respond(id, decision, rememberChoice);
        setQueue((q) => q.filter((r) => r.id !== id));
        setRemember(false);
      } catch {                                    }
    })();
  };

  let host = current.origin;
  try {
    host = new URL(current.origin).host || current.origin;
  } catch {}

  return (
    <div className="fixed top-12 left-1/2 -translate-x-1/2 z-[300] w-[min(440px,calc(100vw-2rem))] animate-fade-in" role="dialog" aria-modal="true" aria-label="Site permission request">
      <div className="rounded-xl border border-border bg-bg-overlay shadow-e3 px-4 py-3">
        <div className="flex items-start gap-3">
          <ShieldQuestion size={18} className="text-accent shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-sm text-text-primary">
              <span className="font-semibold break-all">{host}</span> wants to {permLabel(current.permission)}.
            </div>
            <label className="mt-2 flex items-center gap-1.5 text-[11px] text-text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="accent-accent"
              />
              Remember for this site
            </label>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                onClick={() => respond('allow')}
                className={`h-7 px-3 rounded-md bg-accent text-accent-foreground text-xs font-semibold hover:bg-accent-hover transition flex items-center gap-1 ${focusRing}`}
              >
                <Check size={13} /> Allow
              </button>
              <button
                onClick={() => respond('deny')}
                className={`h-7 px-3 rounded-md bg-bg-hover text-text-secondary text-xs font-semibold hover:text-text-primary transition flex items-center gap-1 ${focusRing}`}
              >
                <X size={13} /> Block
              </button>
              {queue.length > 1 && (
                <span className="ml-auto text-[10px] text-text-muted">+{queue.length - 1} more</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
