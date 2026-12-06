   
                                             
  
                                                                                
                                                                               
                                                                                
                                                                  
   

export const DEFAULT_ROW_ESTIMATE_PX = 140;
                                                                                 
export const DEFAULT_ROW_GAP_PX = 16;
export const DEFAULT_OVERSCAN = 10;
                                                                          
export const WINDOW_THRESHOLD = 40;
   
                                                                              
                                                                              
                                                                
   
export const MAX_MOUNTED_ROWS = 64;

export type HeightLookup = Map<string, number> | Readonly<Record<string, number>>;

export function rowHeight(
  heights: HeightLookup,
  id: string,
  estimate: number = DEFAULT_ROW_ESTIMATE_PX,
): number {
  if (heights instanceof Map) {
    const v = heights.get(id);
    return typeof v === 'number' && v > 0 ? v : estimate;
  }
  const v = heights[id];
  return typeof v === 'number' && v > 0 ? v : estimate;
}

export function buildOffsets(
  ids: readonly string[],
  heights: HeightLookup,
  gap: number = DEFAULT_ROW_GAP_PX,
  estimate: number = DEFAULT_ROW_ESTIMATE_PX,
): { offsets: number[]; total: number } {
  const offsets = new Array<number>(ids.length);
  let y = 0;
  for (let i = 0; i < ids.length; i++) {
    offsets[i] = y;
    y += rowHeight(heights, ids[i], estimate);
    if (i < ids.length - 1) y += gap;
  }
  return { offsets, total: y };
}

                                                                               
export function findStartIndex(offsets: readonly number[], heights: HeightLookup, ids: readonly string[], y: number, estimate: number): number {
  let lo = 0;
  let hi = ids.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const bottom = offsets[mid] + rowHeight(heights, ids[mid], estimate);
    if (bottom <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

                                                            
export function findEndIndex(offsets: readonly number[], y: number): number {
  let lo = 0;
  let hi = offsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface WindowInput {
  ids: readonly string[];
  heights: HeightLookup;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
  gap?: number;
  estimate?: number;
                                                                  
  forceIndex?: number | null;
  maxMounted?: number;
}

export interface WindowResult {
  start: number;
  end: number;             
  topSpacer: number;
  bottomSpacer: number;
  totalHeight: number;
  offsets: number[];
  mounted: number;
}

   
                                                                               
                                                                                 
   
export function computeTranscriptWindow(input: WindowInput): WindowResult {
  const ids = input.ids;
  const estimate = input.estimate ?? DEFAULT_ROW_ESTIMATE_PX;
  const gap = input.gap ?? DEFAULT_ROW_GAP_PX;
  const overscan = input.overscan ?? DEFAULT_OVERSCAN;
  const maxMounted = input.maxMounted ?? MAX_MOUNTED_ROWS;
  const empty: WindowResult = {
    start: 0,
    end: 0,
    topSpacer: 0,
    bottomSpacer: 0,
    totalHeight: 0,
    offsets: [],
    mounted: 0,
  };
  if (!ids.length) return empty;

  const { offsets, total } = buildOffsets(ids, input.heights, gap, estimate);
  const viewTop = Math.max(0, input.scrollTop);
  const viewBottom = viewTop + Math.max(1, input.viewportHeight);

  let start = findStartIndex(offsets, input.heights, ids, viewTop, estimate);
  let end = findEndIndex(offsets, viewBottom);
                                                                                
  if (end < ids.length && offsets[end] < viewBottom) end += 1;
  end = Math.max(end, start + 1);

  start = Math.max(0, start - overscan);
  end = Math.min(ids.length, end + overscan);

  const force = input.forceIndex;
  if (typeof force === 'number' && force >= 0 && force < ids.length) {
                                                                              
                                                                        
                                                                          
                                   
    if (force < start || force >= end) {
      const half = Math.max(overscan, Math.floor(maxMounted / 2));
      start = Math.max(0, force - half);
      end = Math.min(ids.length, force + half + 1);
    } else {
      start = Math.min(start, force);
      end = Math.max(end, force + 1);
    }
  }

                                                
  if (end - start > maxMounted) {
    if (typeof force === 'number' && force >= start && force < end) {
      const half = Math.floor(maxMounted / 2);
      start = Math.max(0, Math.min(force - half, ids.length - maxMounted));
      end = Math.min(ids.length, start + maxMounted);
      if (force < start) start = force;
      if (force >= end) end = force + 1;
      if (end - start > maxMounted) {
        start = Math.max(0, end - maxMounted);
      }
    } else {
                                                                                    
      start = Math.max(0, end - maxMounted);
    }
  }

  const topSpacer = start <= 0 ? 0 : offsets[start];
  let bottomSpacer = 0;
  if (end < ids.length) {
    const last = end - 1;
    const lastBottom = offsets[last] + rowHeight(input.heights, ids[last], estimate);
    bottomSpacer = Math.max(0, total - lastBottom - gap);
  }

  return {
    start,
    end,
    topSpacer,
    bottomSpacer,
    totalHeight: total,
    offsets,
    mounted: Math.max(0, end - start),
  };
}

   
                                                                                
                                
   
export function scrollJumpCompensation(
  rowOffset: number,
  oldHeight: number,
  newHeight: number,
  scrollTop: number,
): number {
  if (!(newHeight > 0) || oldHeight === newHeight) return 0;
                                                                                
  if (rowOffset + Math.min(oldHeight, newHeight) >= scrollTop) return 0;
  return newHeight - oldHeight;
}
