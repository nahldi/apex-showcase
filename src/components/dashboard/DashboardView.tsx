                                                                                 
                                                                              
                                                                               
                                                                       
  
                                                                                
                                                                                
                                                                                 
                                                                            
                                
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutDashboard, RefreshCw } from 'lucide-react';
import type { Dashboard } from '../../types';

const basename = (dir: string) => (dir || '').replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || 'dashboard';

                                                                                    
                                                                                     
                                                                                       
                                                                                     
                                                                                   
                                                                          
                                                                                       
                                                                                    
  
                                                                                   
                                                                                       
                                                                                       
                                                                                        
                                                                                   
const DASHBOARD_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const DASHBOARD_CSP_META = `<meta http-equiv="Content-Security-Policy" content="${DASHBOARD_FRAME_CSP}">`;

                                                                                  
                                                                               
                                                                                   
                                                
export function withDashboardCsp(html: string): string {
  const source = typeof html === 'string' ? html : '';
  const head = /<head[^>]*>/i.exec(source);
  if (head) {
    const at = head.index + head[0].length;
    return source.slice(0, at) + DASHBOARD_CSP_META + source.slice(at);
  }
  const htmlTag = /<html[^>]*>/i.exec(source);
  if (htmlTag) {
    const at = htmlTag.index + htmlTag[0].length;
    return `${source.slice(0, at)}<head>${DASHBOARD_CSP_META}</head>${source.slice(at)}`;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(source);
  if (doctype) {
    const at = doctype.index + doctype[0].length;
    return source.slice(0, at) + DASHBOARD_CSP_META + source.slice(at);
  }
  return DASHBOARD_CSP_META + source;
}

export function DashboardView({ workspaceDir, dashboardId }: { workspaceDir: string | null | undefined; dashboardId?: string | null }) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'empty'>('loading');
  const [nonce, setNonce] = useState(0);                                                 
  const mounted = useRef(true);
                                                                            
                                                                          
                                                      
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const ws = (workspaceDir || '').trim();
    const id = (dashboardId || '').trim();
    const myReq = ++reqIdRef.current;       
    const fresh = () => mounted.current && reqIdRef.current === myReq;       
    try {
                                                                                    
                                                                         
      if (id) {
        const res = await window.api?.dashboards?.list?.();
        if (!fresh()) return;       
        const d = (res?.dashboards || []).find((x) => x.id === id);
        if (d) { setDashboard(d); setPhase('ready'); setNonce((n) => n + 1); return; }
      }
      if (!ws) { if (fresh()) { setDashboard(null); setPhase('empty'); } return; }
      const r = await window.api?.dashboards?.get?.(ws);
      if (!fresh()) return;       
      if (r?.ok && r.dashboard) { setDashboard(r.dashboard); setPhase('ready'); setNonce((n) => n + 1); }
      else { setDashboard(null); setPhase('empty'); }
    } catch {
      if (fresh()) { setDashboard(null); setPhase('empty'); }
    }
  }, [workspaceDir, dashboardId]);

  useEffect(() => {
    mounted.current = true;
    void load();
                                                                                 
                                            
    const off = window.api?.dashboards?.onChanged?.(() => { void load(); });
    return () => { mounted.current = false; off?.(); };
  }, [load]);

  const label = useMemo(() => dashboard?.name || basename(workspaceDir || ''), [dashboard, workspaceDir]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-bg-base">
      <div className="h-9 flex items-center gap-2 px-3 border-b border-border-subtle shrink-0 bg-bg-elevated/40">
        <LayoutDashboard size={13} className="text-accent shrink-0" />
        <span className="text-xs font-semibold text-text-primary truncate">{label}</span>
        <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold">Dashboard</span>
        <span className="flex-1" />
        <button
          onClick={() => void load()}
          title="Reload dashboard"
          aria-label="Reload dashboard"
          className="p-1 rounded text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="flex-1 min-h-0 relative bg-bg-base">
        {phase === 'ready' && dashboard ? (
                                                                                      
                                                                                   
          <iframe
            key={nonce}
            title={`dashboard-${label}`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={withDashboardCsp(dashboard.html)}
            className="absolute inset-0 w-full h-full border-0 bg-bg-base"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-8">
            <LayoutDashboard size={28} className="text-text-muted" />
            {phase === 'loading' ? (
              <div className="text-sm text-text-muted">Loading dashboard...</div>
            ) : (
              <>
                <div className="text-sm text-text-secondary font-medium">No dashboard yet for {basename(workspaceDir || '')}</div>
                <div className="text-xs text-text-muted max-w-sm leading-relaxed">
                  This session's agent can build one. Ask it: <span className="text-text-secondary">"design a dashboard for this workspace"</span>.
                  It has a <span className="font-mono text-text-secondary">dashboard</span> tool and will author it here, named after this folder.
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
