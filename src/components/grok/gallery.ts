                                                                                   
                                                                                
                                            

import type { GrokGalleryItem } from './types';

export const GROK_GALLERY_KEY = 'cab_grok_gallery';
const GALLERY_CAP = 60;

                                                                         
export function loadGallery(): GrokGalleryItem[] {
  try {
    const raw = localStorage.getItem(GROK_GALLERY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (it): it is GrokGalleryItem =>
          it && typeof it === 'object' && typeof it.id === 'string' && typeof it.kind === 'string' && (it.path || it.url),
      )
      .slice(0, GALLERY_CAP);
  } catch {
    return [];
  }
}

                                                                                       
export function saveGallery(items: GrokGalleryItem[]): void {
  try {
    localStorage.setItem(GROK_GALLERY_KEY, JSON.stringify(items.slice(0, GALLERY_CAP)));
  } catch {
                                                                         
  }
}

                                                                                      
export function addToGallery(current: GrokGalleryItem[], incoming: GrokGalleryItem[]): GrokGalleryItem[] {
  if (incoming.length === 0) return current;
  const seen = new Set<string>();
  const key = (it: GrokGalleryItem) => (it.path || it.url || it.id).toLowerCase();
  const merged: GrokGalleryItem[] = [];
  for (const it of [...incoming, ...current]) {
    const k = key(it);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(it);
  }
  const capped = merged.slice(0, GALLERY_CAP);
  saveGallery(capped);
  return capped;
}

                                                        
export function newGalleryId(): string {
  return `gk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
