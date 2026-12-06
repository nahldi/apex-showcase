import { useEffect } from 'react';
import { create } from 'zustand';

                                                                                
                                                                                  
                                                                                  
                                                                                   
                         
                                                                                
                                                                                   
                                                                                 
                                                                             
export interface EmbedItem { id: string; title: string; sessionId?: string | null }

interface EmbedState {
  embeds: EmbedItem[];
  activeId: string | null;
  add: (item: EmbedItem) => void;
  remove: (id: string) => void;
  setActive: (id: string | null) => void;
}

export const useEmbeds = create<EmbedState>((set) => ({
  embeds: [],
  activeId: null,
  add: (item) => set((s) => {
    if (s.embeds.some((e) => e.id === item.id)) return { activeId: item.id };
    return { embeds: [...s.embeds, item], activeId: item.id };
  }),
  remove: (id) => set((s) => {
    const embeds = s.embeds.filter((e) => e.id !== id);
    const activeId = s.activeId === id ? (embeds.length ? embeds[embeds.length - 1].id : null) : s.activeId;
    return { embeds, activeId };
  }),
  setActive: (id) => set({ activeId: id }),
}));

// ---------------------------------------------------------------------------
                                                                              
                                                                             
                                                                              
                                                                             
                                                                             
                                                                        
interface OverlayState {
  overlayDepth: number;
  pushOverlay: () => void;
  popOverlay: () => void;
}

export const useOverlay = create<OverlayState>((set) => ({
  overlayDepth: 0,
  pushOverlay: () => set((s) => ({ overlayDepth: s.overlayDepth + 1 })),
  popOverlay: () => set((s) => ({ overlayDepth: Math.max(0, s.overlayDepth - 1) })),
}));

                                               
export const selectOverlayOpen = (s: OverlayState) => s.overlayDepth > 0;

                                                                              
                                                                             
                                                                              
                                                     
export function useOverlayGuard(active: boolean) {
  const pushOverlay = useOverlay((s) => s.pushOverlay);
  const popOverlay = useOverlay((s) => s.popOverlay);
  useEffect(() => {
    if (!active) return;
    pushOverlay();
    return () => popOverlay();
  }, [active, pushOverlay, popOverlay]);
}

                                                                                  
                                                      
let wired = false;
export function wireEmbedEvents() {
  if (wired) return;
  wired = true;
  try {
    window.api?.embed?.onOpened?.((info) => { if (info?.id) useEmbeds.getState().add({ id: info.id, title: info.title || 'App', sessionId: info.sessionId ?? null }); });
    window.api?.embed?.onExited?.((info) => { if (info?.id) useEmbeds.getState().remove(info.id); });
  } catch {                                                  }
}
