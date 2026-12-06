import { useEffect, useMemo, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { forcePersistNow, mergePeerSessionState, sessionsListEqual, useSessions } from '../stores/sessions';
import * as queueDrain from '../lib/queueDrain';
import * as streamManager from '../lib/streamManager';
import { ChatPane } from './ChatPane';
import { ToastProvider } from './ToastProvider';
import { PromptProvider } from './PromptProvider';
import { applyStoredTheme } from './ThemeModal';

                                                                              
                                                                        
                                                                         
                                                              
function readSessionIdFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const h = window.location.hash || '';
                                      
  const q = h.indexOf('?');
  if (q === -1) return null;
  const params = new URLSearchParams(h.slice(q + 1));
  return params.get('id');
}

export function SessionWindow() {
  return (
    <ToastProvider>
      <PromptProvider>
        <SessionShell />
      </PromptProvider>
    </ToastProvider>
  );
}

function SessionShell() {
  const load = useSessions.getState().load;
  const loaded = useSessions((state) => state.loaded);
  const sessions = useSessions((state) => state.sessions, sessionsListEqual);
  const [hashChanged, setHashChanged] = useState(0);
                                                                                 
                                                                              
                                                                           
  const sessionId = useMemo(readSessionIdFromHash, [hashChanged]);
  const session = sessions.find((s) => s.id === sessionId);

  useEffect(() => {
    const loadBarrier = Promise.resolve(load()).then(() => undefined);
    void loadBarrier.catch(() => {});
    applyStoredTheme();
    const onHash = () => setHashChanged((n) => n + 1);
    window.addEventListener('hashchange', onHash);
                                                                             
                                                                              
                                                                               
                                                                               
                                                                   
    let off: (() => void) | null = null;
    let highestQueuedRev = 0;
    let processedRev = 0;
    let disposed = false;
    let syncChain: Promise<void> = loadBarrier.catch(() => {});
    const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const fetchChanged = async (
      ids: string[],
      forceFull: boolean,
    ): Promise<{ sessions: any[]; full: boolean } | null> => {
      let attempt = 0;
      while (!disposed) {
        if (!forceFull && ids.length) {
          try {
            const result = await window.api.store.getSessions(ids);
            return { sessions: (result && result.sessions) || [], full: false };
          } catch {                                                 }
        }
        try {
          const result = await window.api.store.get();
          return { sessions: (result && result.sessions) || [], full: true };
        } catch { /* retry without accepting this revision */ }
        attempt += 1;
        await pause(Math.min(2_000, 50 * (2 ** Math.min(attempt, 5))));
      }
      return null;
    };
    try {
      off = window.api.store.onSessionsChanged((info: any) => {
        if (
          !info
          || typeof info.rev !== 'number'
          || info.rev <= highestQueuedRev
          || info.rev <= processedRev
        ) return;
        highestQueuedRev = info.rev;
        syncChain = syncChain.then(async () => {
          if (disposed) return;
          const ids: string[] = Array.isArray(info.ids) ? info.ids : [];
          const removedIds: string[] = Array.isArray(info.removedIds) ? info.removedIds : [];
          let allDirty = info.allDirty === true;
          if (!ids.length && !removedIds.length && !allDirty) {
            processedRev = Math.max(processedRev, info.rev);
            return;
          }
          let changed: any[] = [];
          if (ids.length || allDirty) {
            const fetched = await fetchChanged(ids, allDirty && !ids.length);
            if (!fetched || disposed) return;
            changed = fetched.sessions;
            allDirty = allDirty || fetched.full;
          }
          if (disposed) return;
          const reconciliationIds = new Set<string>();
          const supersededLocalStreams = new Set<string>();
          useSessions.setState((state) => {
            const changedById = new Map<string, any>(changed.map((item: any) => [item.id, item]));
            const removedSet = new Set(removedIds);
            const kept = new Set<string>();
            const localById = new Map(state.sessions.map((item) => [item.id, item]));
            const mergeOne = (current: any, incoming: any) => {
              const localStreaming = !!state.streamingSessions?.[current.id]
                || streamManager.isActive(current.id);
              if (
                localStreaming
                && Number(incoming.lastActivityAt || 0) > Number(current.lastActivityAt || 0)
              ) supersededLocalStreams.add(current.id);
              const merged = mergePeerSessionState(current, incoming, localStreaming);
              if (merged.writebackNeeded) reconciliationIds.add(current.id);
              return merged.session;
            };
            for (const removedId of removedSet) {
              if (state.streamingSessions?.[removedId] || streamManager.isActive(removedId)) {
                supersededLocalStreams.add(removedId);
              }
            }
            const next: any[] = [];
            if (allDirty) {
                                                                                 
                                                                               
              for (const incoming of changed) {
                if (removedSet.has(incoming.id) || kept.has(incoming.id)) continue;
                kept.add(incoming.id);
                const current = localById.get(incoming.id);
                next.push(current ? mergeOne(current, incoming) : incoming);
              }
              for (const current of state.sessions) {
                if (removedSet.has(current.id) || kept.has(current.id)) continue;
                kept.add(current.id);
                next.push(current);
                reconciliationIds.add(current.id);
              }
            } else {
              for (const current of state.sessions) {
                if (removedSet.has(current.id)) continue;
                const incoming = changedById.get(current.id);
                if (!incoming) {
                  next.push(current);
                  continue;
                }
                kept.add(current.id);
                next.push(mergeOne(current, incoming));
              }
            }
            for (const incoming of changed) {
              if (!kept.has(incoming.id) && !removedSet.has(incoming.id)) next.push(incoming);
            }
            const stillExists = next.some((item) => item.id === state.activeId);
            return {
              sessions: next,
              activeId: stillExists ? state.activeId : next.find((item) => !item.isArchived)?.id || next[0]?.id || null,
            };
          });
          for (const id of supersededLocalStreams) void queueDrain.supersedeLocalStream(id);
          if (reconciliationIds.size) {
            const state = useSessions.getState();
            for (const id of reconciliationIds) void state.persist(id);
            void forcePersistNow(reconciliationIds.values().next().value as string);
          }
          processedRev = Math.max(processedRev, info.rev);
        }).catch(() => {});
      });
    } catch {}
    return () => {
      disposed = true;
      window.removeEventListener('hashchange', onHash);
      off?.();
    };
                                                                              
                                                                                 
  }, [load]);

  if (!loaded) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-bg-base text-text-tertiary text-xs">
        Loading session…
      </div>
    );
  }

  if (!sessionId || !session) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center gap-2 bg-bg-base text-text-tertiary text-xs">
        <MessageSquare size={24} className="text-text-muted" />
        <div>Session not found.</div>
        <div className="text-text-muted text-[10px]">id={sessionId || '(missing)'}</div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-bg-base text-text-primary" key={hashChanged}>
      <div className="titlebar-drag h-7 flex items-center px-3 border-b border-border-subtle bg-bg-panel text-[11px] text-text-secondary gap-2 shrink-0">
        <MessageSquare size={11} className="text-accent" />
        <span className="font-semibold text-text-primary truncate">{session.title || 'Untitled session'}</span>
        <span className="text-text-muted">·</span>
        <span className="text-text-muted">{session.model.split('-').slice(1, 3).join(' ')}</span>
        <span className="ml-auto text-[10px] text-text-muted">Side window. Edits sync live with the main window</span>
      </div>
      <div className="flex-1 min-h-0">
        <ChatPane sessionIdOverride={session.id} />
      </div>
    </div>
  );
}
