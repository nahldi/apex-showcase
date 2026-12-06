import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { useEmbeds, useOverlay, selectOverlayOpen } from '../stores/embeds';
import { useSessions } from '../stores/sessions';

                                                                                   
                                                                                  
                                                                                   
                                                                                  
                                                                           
  
                                                                                  
                                                                                      
                                                                                      
                                                                                    
                                                                                      
                                          
export function EmbedHost({ sessionId = null }: { sessionId?: string | null } = {}) {
  const embeds = useEmbeds((s) => s.embeds);
  const activeEmbedId = useEmbeds((s) => s.activeId);
  const setActive = useEmbeds((s) => s.setActive);
  const remove = useEmbeds((s) => s.remove);
  const globalSession = useSessions((s) => s.activeId);
                                                                                
                                                                                
                                                                              
  const overlayOpen = useOverlay(selectOverlayOpen);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const lastRectRef = useRef<string>('');

                                                                                      
                                                                                      
                                                                                       
  const isActivePane = !sessionId || sessionId === globalSession;

                                                                                      
                                               
  const mine = useMemo(
    () => embeds.filter((e) => (e.sessionId ? e.sessionId === sessionId : isActivePane)),
    [embeds, sessionId, isActivePane],
  );
                                                                                     
                                  
  const active = mine.find((e) => e.id === activeEmbedId) || (mine.length ? mine[mine.length - 1] : null);
  const activeIdForPane = active?.id || null;

  const pushBounds = useCallback(() => {
    const el = bodyRef.current;
    if (!el || !activeIdForPane) return;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;                                                 
    const dpr = window.devicePixelRatio || 1;
    const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)},${dpr}`;
    if (key === lastRectRef.current) return;
    lastRectRef.current = key;
    window.api?.embed?.setBounds?.({ id: activeIdForPane, x: r.left, y: r.top, w: r.width, h: r.height, dpr });
  }, [activeIdForPane]);

                                                                                       
                                                                                     
                                                                                       
                                                                                       
  useEffect(() => {
    if (!isActivePane) {
                                                                                      
                                          
      if (activeIdForPane) window.api?.embed?.hide?.(activeIdForPane);
      return;
    }
    for (const e of embeds) if (e.id !== activeIdForPane) window.api?.embed?.hide?.(e.id);
    if (!activeIdForPane) return;
    if (overlayOpen) {
                                                                               
                                                                                 
                                                                                
                            
      window.api?.embed?.hide?.(activeIdForPane);
      return;
    }
    window.api?.embed?.show?.(activeIdForPane);
    lastRectRef.current = '';
    pushBounds();
    let ro: ResizeObserver | null = null;
    try { ro = new ResizeObserver(() => pushBounds()); if (bodyRef.current) ro.observe(bodyRef.current); } catch {}
    const onWin = () => pushBounds();
    window.addEventListener('resize', onWin);
                                                                                 
                                                                                    
    const iv = window.setInterval(pushBounds, 250);
    return () => { try { ro?.disconnect(); } catch {} window.removeEventListener('resize', onWin); clearInterval(iv); };
  }, [isActivePane, activeIdForPane, embeds, pushBounds, overlayOpen]);

                                                                               
                                                                               
                                                                                
                              



  useEffect(() => {
    if (!isActivePane || !activeIdForPane) return;
    const reclaim = () => { try { window.api?.embed?.hostFocus?.(); } catch {} };
    window.addEventListener('mousedown', reclaim, true);
    return () => window.removeEventListener('mousedown', reclaim, true);
  }, [isActivePane, activeIdForPane]);

                                                                                 
                                                                                    
                                                                                   
                                                                                 
                                                                                 
                                                                         
  const [closeError, setCloseError] = useState('');
  const closeActive = useCallback(async (id: string) => {
    setCloseError('');
    let res: { ok?: boolean; error?: string } | undefined;
    try {
      res = await window.api?.embed?.close?.(id);
    } catch (e) {
      setCloseError(e instanceof Error ? e.message : String(e));
      return;
    }
    if (res?.ok !== true) {
                                                                              
                                                                                  
                                         
      setCloseError(res?.error || 'The app did not close. It is still running, so it was kept here.');
      return;
    }
    remove(id);
  }, [remove]);

                                                                                       
                                                          
  const unmountHideRef = useRef<string | null>(null);
  unmountHideRef.current = activeIdForPane;
  useEffect(() => {
    return () => { const id = unmountHideRef.current; if (id) window.api?.embed?.hide?.(id); };
  }, []);

  if (!isActivePane || !active) return null;

  return (
    <div
      className="embed-host"
      style={{ position: 'absolute', inset: 0, zIndex: 6, display: 'flex', flexDirection: 'column', background: 'var(--bg, #15120f)' }}
    >
      <div
        className="embed-host__bar"
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
          borderBottom: '1px solid var(--border, #2a241d)', background: 'var(--bg-elev, #1b1611)',
          font: '12px/1.4 system-ui, sans-serif', color: 'var(--text, #e8e1d6)', flex: '0 0 auto',
        }}
      >
        <span style={{ opacity: 0.7 }}>Embedded app</span>
        {mine.length > 1 ? (
          <select
            value={active.id}
            onChange={(e) => setActive(e.target.value)}
            style={{ background: 'var(--bg, #15120f)', color: 'inherit', border: '1px solid var(--border, #2a241d)', borderRadius: 6, padding: '2px 6px' }}
          >
            {mine.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select>
        ) : (
          <strong style={{ fontWeight: 600 }}>{active.title}</strong>
        )}
        <span style={{ flex: 1 }} />
        <button
          onClick={() => window.api?.embed?.focus?.(active.id)}
          style={{ background: 'transparent', color: 'inherit', border: '1px solid var(--border, #2a241d)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer' }}
        >Focus</button>
        <button
          onClick={() => { void closeActive(active.id); }}
          style={{ background: 'transparent', color: 'inherit', border: '1px solid var(--border, #2a241d)', borderRadius: 6, padding: '3px 10px', cursor: 'pointer' }}
        >Close</button>
      </div>
      {closeError ? (
        <div
          className="embed-host__close-error"
          style={{
            flex: '0 0 auto', padding: '5px 10px', background: 'var(--bg-elev, #1b1611)',
            borderBottom: '1px solid var(--border, #2a241d)', color: 'var(--danger, #e06c5a)',
            font: '11px/1.4 system-ui, sans-serif',
          }}
        >
          Could not close {active.title}: {closeError}
        </div>
      ) : null}
      <div ref={bodyRef} className="embed-host__body" style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim, #8a8178)', font: '13px system-ui' }}>
          Loading {active.title}…
        </div>
      </div>
    </div>
  );
}
