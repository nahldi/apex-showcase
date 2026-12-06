                                                                               
                                                                                   
                                                                                
                                                                                 
                                                                            
                                                                                 
                                                              
import { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  Plus,
  Trash2,
  Star,
  Check,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                                
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                            
                                                                                
function parseMcpJson(r: { ok?: boolean; result?: any; error?: string } | null): any | null {
  if (!r || !r.ok) return null;
  try {
    const t = r.result?.content?.[0]?.text;
    return typeof t === 'string' ? JSON.parse(t) : (r.result ?? null);
  } catch {
    return null;
  }
}

   
                                                                             
                                                                          
                                 
   
function GoogleAccountsSection() {
  const ask = usePrompt();
  const [accounts, setAccounts] = useState<Array<{ email: string; isCurrent: boolean }>>([]);
  const [state, setState] = useState<'checking' | 'ready' | 'down'>('checking');
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);                                

  const gmailProc = useCallback(async () => {
    try {
      const st = (await window.api.mcp.status()) as Array<{ name: string; running: boolean; ready: boolean }>;
      return (st || []).find((s) => /^gmail$/i.test(s.name)) || null;
    } catch {
      return null;
    }
  }, []);

  const refresh = useCallback(async () => {
    const g = await gmailProc();
    if (!g || !g.running || !g.ready) { setState('down'); return; }
    try {
      const data = parseMcpJson(await window.api.mcp.call('gmail', 'accounts_list', {}));
      const list = data && Array.isArray(data.accounts)
        ? data.accounts.map((a: any) => ({ email: String(a.email || ''), isCurrent: !!a.isCurrent })).filter((a: any) => a.email)
        : [];
      setAccounts(list);
      setState('ready');
    } catch {
      setState('ready');                               
    }
  }, [gmailProc]);

  useEffect(() => { void refresh(); }, [refresh]);

  const connect = useCallback(async () => {
    setError(null);
    setLinking(true);
    try {
      let g = await gmailProc();
      if (!g || !g.running) { try { await window.api.mcp.start('gmail'); } catch {} g = await gmailProc(); }
      if (!g) { setError('The Gmail connector is not installed. (mcp server "gmail")'); return; }
                                                                               
                                                                              
                                                                            
      const r = await window.api.mcp.call('gmail', 'accounts_add', { set_current: true });
      if (!r || !r.ok) setError(r?.error || 'Google sign-in did not complete. Make sure the Gmail connector has its Google OAuth credentials set up.');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLinking(false);
    }
  }, [gmailProc, refresh]);

  const setDefault = useCallback(async (email: string) => {
    setError(null); setBusy(email);
    try {
      const r = await window.api.mcp.call('gmail', 'accounts_switch', { email });
      if (!r || !r.ok) setError(r?.error || 'Could not set the default account.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  }, [refresh]);

  const remove = useCallback(async (email: string) => {
                                                                             
                                                                    
    if (!(await ask.confirm(`Remove ${email}? You'll need to sign in with Google again to re-add it.`, { okLabel: 'Remove', danger: true }))) return;
    setError(null); setBusy(email);
    try {
      const r = await window.api.mcp.call('gmail', 'accounts_remove', { email });
      if (!r || !r.ok) setError(r?.error || 'Could not remove the account.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  }, [refresh, ask]);

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-accent/25 bg-accent/[0.04] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="h-7 w-7 rounded-lg bg-bg-elevated border border-border-subtle flex items-center justify-center text-[13px] font-bold" style={{ color: '#ea4335' }}>G</span>
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-text-primary">Sign in with Google</span>
            <span className="text-[11px] text-text-tertiary">Connect multiple Gmail accounts via the Google popup. The agent reads ALL of them. No password in Apex.</span>
          </div>
        </div>
        {                                                                     
                                                                              
                                                                        }
        <Button onClick={connect} disabled={linking} className="shrink-0">
          {linking ? <><Loader2 size={13} className="animate-spin" /> Approve in browser...</> : <><Plus size={13} /> Connect</>}
        </Button>
      </div>

      {state === 'down' && (
        <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-[11px] text-text-tertiary">
          <AlertCircle size={13} className="mt-0.5 shrink-0 text-warn" />
          Gmail connector not running. It auto-starts with Apex; if this persists, check the Gmail MCP server in Settings.
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger break-words">
          <AlertCircle size={13} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {accounts.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-0.5">
          <MicroLabel>{accounts.length === 1 ? 'Connected account' : `${accounts.length} connected accounts`}</MicroLabel>
          {accounts.map((a) => {
            const b = busy === a.email;
            return (
              <div key={a.email} className="flex items-center gap-2 rounded-lg bg-bg-panel border border-border-subtle px-2.5 py-1.5">
                <Check size={13} className="text-success shrink-0" />
                <span className="text-xs text-text-secondary truncate flex-1">{a.email}</span>
                {a.isCurrent ? (
                  <span className="text-[9px] uppercase tracking-wider text-accent font-semibold shrink-0 flex items-center gap-1"><Star size={10} /> Default</span>
                ) : (
                  <button onClick={() => setDefault(a.email)} disabled={!!busy} className="text-[10px] text-text-tertiary hover:text-accent shrink-0 disabled:opacity-50 transition">
                    {b ? <Loader2 size={11} className="animate-spin" /> : 'Set default'}
                  </button>
                )}
                <button onClick={() => remove(a.email)} disabled={!!busy} title={`Remove ${a.email}`} aria-label={`Remove ${a.email}`} className="p-1 rounded text-text-tertiary hover:text-danger shrink-0 disabled:opacity-50 transition">
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
          <p className="text-[10.5px] text-text-tertiary leading-snug pt-0.5">
            All connected accounts are readable by the agent. "Default" is just the one used when you don't name a
            specific inbox; ask the agent to check a specific account by its address.
          </p>
        </div>
      )}

      {linking && (
        <p className="text-[11px] text-text-tertiary">A Google sign-in page opened in your browser. Approve access there, then this list updates.</p>
      )}
    </div>
  );
}

export function EmailConfigModal({ open, onClose }: Props) {
  return (
    <Modal open={open} onClose={onClose} title="Email accounts" icon={<Mail size={15} className="text-accent" />} size="lg">
      <GoogleAccountsSection />
    </Modal>
  );
}
