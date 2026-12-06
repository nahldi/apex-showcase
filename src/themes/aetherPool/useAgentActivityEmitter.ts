                                                                                                                                                             
  
                                                                            
                   
                                                                          
                                                                          
                                                          
  
                                                                        
                                                                              
                                          
  
                                                                          
                                                                                
                                                                      
                                                                                
                                                    
                                                                               
                                                      
  
                                                                          
                                                                               
                                                                            
                                                                            
                                               

import { useEffect } from 'react';
import { useSessions } from '../../stores/sessions';
import { emitAgentActivity, type CurrentPhase, type LensId } from './activityBus';

                                                                             
const TOOL_ERROR_RE = /^(error|tool error|permission denied)/i;

                                                                                  
const MIN_EMIT_GAP_MS = 250;
                                                                     
const ERROR_HOLD_MS = 1200;

                                                                                         
const EDITOR_TOOLS = new Set([
  'read_file',
  'write_file',
  'edit_file',
  'list_files',
  'grep',
  'open_file_in_editor',
  'undo_file_edit',
  'file_edit_history',
  'file_diff',
  'workspace_search_semantic',
]);
const BROWSER_PREFIXES = ['browser_', 'http_', 'ghost_', 'web_search', 'download_website', 'dom_trace'];
const EDITOR_PREFIXES = ['code'];

function lensForTool(name: string): LensId {
  const n = name.toLowerCase();
  if (BROWSER_PREFIXES.some((p) => n.startsWith(p))) return 'browser';
  if (EDITOR_TOOLS.has(n) || EDITOR_PREFIXES.some((p) => n.startsWith(p))) return 'editor';
  return 'chat';
}

const INTENSITY: Record<CurrentPhase, number> = {
  idle: 0,
  attending: 0.35,
  thinking: 0.55,
  stream: 0.7,
  tool: 0.85,
  error: 1,
};

interface Derived {
  phase: CurrentPhase;
  target: LensId | null;
  label: string | null;
}

const IDLE: Derived = { phase: 'idle', target: null, label: null };

                                                                             
                                                                    
                                                                          
interface StoreView {
  activeId: string | null;
  sessions: Array<{
    id: string;
    messages: Array<{
      role: 'user' | 'assistant';
      content: string;
      streaming?: boolean;
      thinkingStartedAt?: number;
      thinkingMs?: number;
      toolCalls?: Array<{ id: string; name: string; inProgress?: boolean; result?: string }>;
    }>;
  }>;
  streamingSessions: Record<string, boolean>;
}

function derive(state: StoreView): Derived {
  const activeId = state.activeId;
  if (!activeId) return IDLE;
  const session = state.sessions.find((s) => s.id === activeId);
  if (!session) return IDLE;
  const msgs = session.messages;
  let last: StoreView['sessions'][number]['messages'][number] | null = null;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'assistant') {
      last = msgs[i];
      break;
    }
  }
  const streaming = !!state.streamingSessions[activeId] || !!last?.streaming;
  if (!streaming || !last) return IDLE;

  const live = last.toolCalls?.filter((tc) => tc.inProgress);
  if (live && live.length > 0) {
    const tc = live[live.length - 1];
    return { phase: 'tool', target: lensForTool(tc.name), label: tc.name };
  }
  if (last.thinkingStartedAt && last.thinkingMs == null && !last.content) {
    return { phase: 'thinking', target: 'chat', label: null };
  }
  if (last.content) return { phase: 'stream', target: 'chat', label: null };
  return { phase: 'attending', target: 'chat', label: null };
}

   
                                                                             
                                                                              
   
export function useAgentActivityEmitter(): void {
  useEffect(() => {
    let lastKey = '';
    let lastEmitAt = 0;
    let trailing: ReturnType<typeof setTimeout> | null = null;
    let errorTimer: ReturnType<typeof setTimeout> | null = null;
    let errorHold: Derived | null = null;
    let pending: Derived = IDLE;
                                                                              
                                                                     
    let doneSeen = new Set<string>();
    let seenSessionId: string | null = null;
    let disposed = false;

    const dispatch = (d: Derived, key: string) => {
      lastKey = key;
      lastEmitAt = Date.now();
      emitAgentActivity({
        active: d.phase !== 'idle',
        intensity: INTENSITY[d.phase],
        phase: d.phase,
        target: d.target ?? undefined,
        label: d.label ?? undefined,
      });
    };

    const push = (d: Derived) => {
      if (disposed) return;
      pending = d;
      const key = `${d.phase}|${d.target ?? ''}|${d.label ?? ''}`;
      if (key === lastKey) return;                                            
      const wait = MIN_EMIT_GAP_MS - (Date.now() - lastEmitAt);
      if (wait > 0) {
        if (!trailing) {
          trailing = setTimeout(() => {
            trailing = null;
            const k = `${pending.phase}|${pending.target ?? ''}|${pending.label ?? ''}`;
            if (k !== lastKey) dispatch(pending, k);
          }, wait);
        }
        return;
      }
      if (trailing) {
        clearTimeout(trailing);
        trailing = null;
      }
      dispatch(d, key);
    };

    const handle = (state: StoreView) => {
      if (disposed) return;
                                                                      
      if (state.activeId !== seenSessionId) {
        seenSessionId = state.activeId;
        doneSeen = new Set<string>();
                                                                        
                                                                          
        const s = state.activeId ? state.sessions.find((x) => x.id === state.activeId) : null;
        for (const m of s?.messages ?? []) {
          for (const tc of m.toolCalls ?? []) {
            if (!tc.inProgress && tc.result != null) doneSeen.add(tc.id);
          }
        }
      }

      const derived = derive(state);

                                                                              
                                                                  
      if (state.activeId) {
        const s = state.sessions.find((x) => x.id === state.activeId);
        const msgs = s?.messages ?? [];
        for (let i = msgs.length - 1; i >= 0; i--) {
          const m = msgs[i];
          if (m.role !== 'assistant') continue;
          for (const tc of m.toolCalls ?? []) {
            if (tc.inProgress || tc.result == null || doneSeen.has(tc.id)) continue;
            doneSeen.add(tc.id);
            if (TOOL_ERROR_RE.test(tc.result)) {
              errorHold = { phase: 'error', target: lensForTool(tc.name), label: tc.name };
              if (errorTimer) clearTimeout(errorTimer);
              errorTimer = setTimeout(() => {
                errorTimer = null;
                errorHold = null;
                try {
                  push(derive(useSessions.getState() as unknown as StoreView));
                } catch {
                                                  
                }
              }, ERROR_HOLD_MS);
            }
          }
          break;                                 
        }
      }

      push(errorHold ?? derived);
    };

                                                                          
                                                                               
    handle(useSessions.getState() as unknown as StoreView);
    const unsub = useSessions.subscribe((state) => handle(state as unknown as StoreView));

    return () => {
      disposed = true;
      unsub();
      if (trailing) clearTimeout(trailing);
      if (errorTimer) clearTimeout(errorTimer);
                                                                             
      if (lastKey && !lastKey.startsWith('idle|')) {
        emitAgentActivity({ active: false, phase: 'idle' });
      }
    };
  }, []);
}

export default useAgentActivityEmitter;
