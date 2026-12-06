import { useEffect, useRef, useState } from 'react';
import { Smartphone, X, LogOut, Loader2, AlertCircle } from 'lucide-react';
import { Tooltip } from './Tooltip';

type Status = 'off' | 'connecting' | 'live' | 'error';
interface Cfg {
  status?: string;
  clients?: number;
  device?: string;
  enabled?: boolean;
  relayUrl?: string;
  deviceName?: string;
  email?: string;
  signedIn?: boolean;
  autoStart?: boolean;
  error?: string;
}

                                                                            
                                                                                  
                                                                           
const CONNECT_TIMEOUT_MS = 20_000;

const DOT: Record<Status, string> = {
  off: 'bg-text-tertiary',
  connecting: 'bg-warn animate-pulse',
  live: 'bg-success',
  error: 'bg-danger',
};

   
                                                                                
                                                                             
                                                                          
                                                                              
   
export function MobilePortalButton() {
  const [open, setOpen] = useState(false);
  const [cfg, setCfg] = useState<Cfg>({ status: 'off', enabled: false });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [preferenceBusy, setPreferenceBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const refreshGenerationRef = useRef(0);
  const preferenceWriteRef = useRef<symbol | null>(null);

  const refresh = async (): Promise<Cfg | null> => {
    const generation = ++refreshGenerationRef.current;
    try {
      const r = await window.api.mobilePortal.get();
      if (!r || refreshGenerationRef.current !== generation) return null;
      setCfg((c) => {
        const next = { ...c, ...r };
        if (r.status === 'live' || r.status === 'connecting') next.enabled = true;
        else if (r.status === 'off' || r.status === 'error') next.enabled = false;
        return next;
      });
      if (r.status === 'live' || r.status === 'off') setErr('');
      return r;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    void refresh();
    return () => { refreshGenerationRef.current += 1; };
  }, []);
  useEffect(() => {
    const off = window.api.mobilePortal.onStatus((info) => {
      refreshGenerationRef.current += 1;
      if (info.status === 'live' || info.status === 'off') setErr('');
      setCfg((c) => ({
        ...c,
        status: info.status,
        enabled: info.status === 'live' || info.status === 'connecting',
        clients: info.clients,
        device: info.device,
        error: info.error,
      }));
    });
    return () => { try { off(); } catch {} };
  }, []);
  useEffect(() => {
    if (!open) return;
    void refresh();
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const status = (cfg.status as Status) || 'off';
  const live = status === 'live';

  const signIn = async () => {
    setErr('');
    if (!email.trim() || !password) { setErr('Enter your portal email + password'); return; }
    setBusy(true);
    try {
      const r = await window.api.mobilePortal.signIn(email.trim(), password);
      if (!r.ok) { setErr(r.error || 'Sign-in failed'); return; }
      setPassword('');
      setCfg((c) => ({ ...c, signedIn: true, email: r.email || email.trim() }));
                                                                              
                                                                                
      await connect(true);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Sign-in failed'); }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    setErr('');
    setBusy(true);
    try {
      const receipt = await window.api.mobilePortal.signOut();
      if (!receipt.ok) throw new Error('Apex did not confirm that phone access was removed.');
      setCfg((c) => ({ ...c, signedIn: false, email: '', enabled: false, status: 'off' }));
    } catch (e) {
                                                                               
                                                                                
                                                                        
      setErr(e instanceof Error ? e.message : 'Sign-out failed: phone access may still be active. Retry.');
      void refresh();
    } finally {
      setBusy(false);
    }
  };

                                                                             
                                                                          
  const connect = async (next: boolean) => {
    setErr('');
    setCfg((c) => ({ ...c, enabled: next, status: next ? 'connecting' : 'off', error: undefined }));
    try {
      const r = await window.api.mobilePortal.setEnabled(next);
      if (r && r.ok === false) {
        setCfg((c) => ({ ...c, enabled: false, status: 'error', error: r.error || 'The portal could not start' }));
        return;
      }
    } catch (e) {
      setCfg((c) => ({
        ...c,
        enabled: false,
        status: 'error',
        error: e instanceof Error ? e.message : String(e),
      }));
      return;
    }
    void refresh();
  };

  const toggle = () => {
    if (!cfg.signedIn) return;
    void connect(!cfg.enabled);
  };

  // Bounded connect                                                         
                                                                             
                                                                                 
  useEffect(() => {
    if (cfg.status !== 'connecting') return;
    const timer = setTimeout(() => {
      void refresh().then((authoritative) => {
        if (authoritative?.status === 'connecting') {
          setErr(`The relay is still connecting after ${Math.round(CONNECT_TIMEOUT_MS / 1000)}s. Check the network or turn it off and retry.`);
        }
      });
    }, CONNECT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [cfg.status]);

  const save = async (patch: Partial<Cfg>) => {
    if (preferenceWriteRef.current) return;
    const writeId = Symbol('mobile-preference-write');
    preferenceWriteRef.current = writeId;
    setPreferenceBusy(true);
    const previousValues = Object.fromEntries(
      (Object.keys(patch) as Array<keyof Cfg>).map((key) => [key, cfg[key]]),
    ) as Partial<Cfg>;
    setCfg((c) => ({ ...c, ...patch }));
    setErr('');
    try {
      const receipt = await window.api.mobilePortal.save(patch as any);
      if (!receipt.ok) throw new Error('Apex did not confirm that setting was saved.');
    } catch (e) {
      if (preferenceWriteRef.current === writeId) {
                                                                              
                                                                                 
        setCfg((current) => ({ ...current, ...previousValues }));
        setErr(e instanceof Error ? e.message : 'Could not save that setting');
      }
    } finally {
      if (preferenceWriteRef.current === writeId) {
        preferenceWriteRef.current = null;
        setPreferenceBusy(false);
      }
    }
  };

  const statusLabel =
    status === 'live' ? `Phone control live${cfg.clients ? ` · ${cfg.clients} connected` : ''}`
    : status === 'connecting' ? 'Connecting to relay…'
    : status === 'error' ? `Portal error${cfg.error ? `: ${cfg.error}` : ''}`
    : 'Phone control off';

  return (
    <div ref={ref} className="relative no-drag">
      <Tooltip label={statusLabel} side="bottom-left">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-label="Mobile portal"
          aria-expanded={open}
          className={`relative h-6 px-1.5 rounded-md flex items-center gap-1 transition ${
            live ? 'text-success hover:bg-success/15' : 'hover:bg-bg-hover text-text-tertiary hover:text-text-primary'
          }`}
        >
          <Smartphone size={13} />
          <span className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-bg-base ${DOT[status]}`} />
        </button>
      </Tooltip>

      {open && (
        <div className="absolute right-0 top-8 z-50 w-80 rounded-xl border border-border-subtle bg-bg-overlay shadow-e3 p-3.5 text-sm animate-scale-in origin-top-right">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2 font-medium text-text-primary">
              <Smartphone size={15} /> Mobile Portal
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close" className="text-text-tertiary hover:text-text-primary"><X size={15} /></button>
          </div>

          <p className="text-xs text-text-tertiary leading-relaxed mb-3">
            Control this desktop's chats from your phone at <span className="text-text-secondary">portal.example.com</span> over a secure relay. No open ports on your PC.
          </p>

          {!cfg.signedIn ? (
            <>
              <label className="block text-[11px] uppercase tracking-wide text-text-tertiary mb-1">Portal admin login</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email"
                autoComplete="username"
                className="w-full bg-bg-base border border-border-subtle rounded-md px-2.5 py-1.5 text-xs text-text-primary mb-1.5 outline-none focus:border-accent"
              />
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void signIn(); }}
                placeholder="password"
                type="password"
                autoComplete="current-password"
                className="w-full bg-bg-base border border-border-subtle rounded-md px-2.5 py-1.5 text-xs text-text-primary mb-2 outline-none focus:border-accent"
              />
              {err && <p className="text-[11px] text-danger mb-2">{err}</p>}
              <button
                onClick={() => void signIn()}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-lg px-3 py-2 bg-accent text-accent-foreground font-semibold text-xs hover:bg-accent-hover transition disabled:opacity-60"
              >
                {busy ? <><Loader2 size={13} className="animate-spin" /> Signing in…</> : 'Sign in + go live'}
              </button>
            </>
          ) : (
            <>
              {                                    }
              <div className="flex items-center justify-between rounded-lg bg-bg-base border border-border-subtle px-3 py-2 mb-2.5">
                <span className="text-xs text-text-secondary truncate">{cfg.email || 'Signed in'}</span>
                <Tooltip label="Sign out" side="bottom-left"><button onClick={() => void signOut()} disabled={busy} aria-label="Sign out" className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary disabled:opacity-50"><LogOut size={13} /></button></Tooltip>
              </div>

              {                     }
              <button
                onClick={toggle}
                className={`w-full flex items-center justify-between rounded-lg px-3 py-2.5 mb-2.5 transition ${
                  cfg.enabled ? 'bg-success/10 border border-success/30' : 'bg-bg-base border border-border-subtle hover:bg-bg-hover'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${DOT[status]}`} />
                  <span className="text-text-primary">{cfg.enabled ? 'On' : 'Off'}</span>
                </span>
                <span className="text-xs text-text-tertiary">{statusLabel}</span>
              </button>

              {                                                                 
                                                                            }
              {status === 'error' && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 mb-2.5 text-[11px] text-danger"
                >
                  <AlertCircle size={13} className="shrink-0 mt-px" aria-hidden="true" />
                  <span className="min-w-0 flex-1 leading-relaxed">
                    {cfg.error || 'The portal could not connect'}
                  </span>
                  <button
                    onClick={() => void connect(true)}
                    disabled={busy}
                    className="shrink-0 rounded px-1.5 py-0.5 font-semibold text-danger hover:bg-danger/15 transition disabled:opacity-60"
                  >
                    Retry
                  </button>
                </div>
              )}
              {err && status !== 'error' && <p className="text-[11px] text-danger mb-2.5">{err}</p>}

              {                }
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-xs text-text-secondary">Auto-connect on launch</span>
                <button
                  onClick={() => save({ autoStart: !(cfg.autoStart !== false) })}
                  disabled={preferenceBusy}
                  aria-busy={preferenceBusy || undefined}
                  className={`w-9 h-5 rounded-full transition relative ${cfg.autoStart !== false ? 'bg-accent' : 'bg-bg-hover'}`}
                  aria-label="Auto-connect on launch"
                >
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${cfg.autoStart !== false ? 'left-4' : 'left-0.5'}`} />
                </button>
              </label>
            </>
          )}
        </div>
      )}
    </div>
  );
}
