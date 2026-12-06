export const BROWSER_GUESTS_PER_PANE = 3;

export interface BrowserGuestRetention {
  retained: string[];
  evicted: string[];
}

   
                                                                             
                                                                            
                                                                   
   
export function retainBrowserGuestUids(
  current: readonly string[],
  activeUid: string,
  presentUids: readonly string[],
  touchedUid = activeUid,
  limit = BROWSER_GUESTS_PER_PANE,
): BrowserGuestRetention {
  const present = new Set(presentUids);
  const boundedLimit = Math.max(1, Math.floor(limit));
  const ordered = [activeUid, touchedUid, ...current.filter((uid) => uid !== activeUid && uid !== touchedUid)]
    .filter((uid) => present.has(uid))
    .filter((uid, index, rows) => rows.indexOf(uid) === index);
  const retained = ordered.slice(0, boundedLimit);
  const retainedSet = new Set(retained);
  const evicted = current
    .filter((uid) => present.has(uid))
    .filter((uid, index, rows) => rows.indexOf(uid) === index)
    .filter((uid) => !retainedSet.has(uid));
  return { retained, evicted };
}
