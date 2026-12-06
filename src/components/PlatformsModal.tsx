                                                                               
                                                                               
                                                                                
                                                                                
                                                
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Loader2, Check, AlertCircle, Trash2, Plug, ExternalLink, X } from 'lucide-react';
import { Modal, Input } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSessions } from '../stores/sessions';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface PlatformRow {
  platform: string;
  name: string;
  configured: boolean;
  has_token: boolean;
  has_username: boolean;
  needs_username: boolean;
  token_help: string;
  note: string | null;
}

const BRAND: Record<string, string> = {
  hackerone: '#494649',
  bugcrowd: '#f26822',
  intigriti: '#161a42',
  huntr: '#16a34a',
};

function Glyph({ id, name }: { id: string; name: string }) {
  const c = BRAND[id] || '#cc785c';
  return (
    <span
      className="h-10 w-10 rounded-xl flex items-center justify-center font-bold text-base shrink-0 border select-none"
      style={{ backgroundColor: `${c}22`, borderColor: `${c}44`, color: c === '#161a42' ? '#8b90c8' : c }}
      aria-hidden="true"
    >
      {name.charAt(0)}
    </span>
  );
}

export function PlatformsModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const [rows, setRows] = useState<PlatformRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState<{ id: string; action: 'save' | 'test' | 'remove' } | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(async () => {
    try {
      const r = await window.api.platform.status();
      if (r.ok) {
        setRows(((r.data?.platforms as PlatformRow[]) || []));
        setErr(null);
      } else setErr(r.error || 'could not load platforms');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setErr(null);
      setMsg({});
      setBusy(null);
      setEditing(null);
      setToken('');
      setUsername('');
      setLoaded(false);
      load();
    }
  }, [open, load]);

  function beginEdit(row: PlatformRow) {
    setEditing(row.platform);
    setToken('');
    setUsername('');
    setMsg((m) => {
      const n = { ...m };
      delete n[row.platform];
      return n;
    });
  }

  function openHelp(url: string) {
                                                                                 
                                                                                   
    try { useSessions.getState().setLayout({ browserVisible: true }); } catch {       }
    onClose();
    setTimeout(() => { try { window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: url })); } catch {       } }, 80);
  }

  const save = useCallback(
    async (row: PlatformRow) => {
      if (!token.trim()) return;
      setBusy({ id: row.platform, action: 'save' });
      try {
        const r = await window.api.platform.config(row.platform, token.trim(), username.trim() || undefined);
        if (!r.ok) setMsg((m) => ({ ...m, [row.platform]: { ok: false, text: r.error || 'save failed' } }));
        else {
          setMsg((m) => ({ ...m, [row.platform]: { ok: true, text: 'Connected. Try Test to list your programs.' } }));
          setEditing(null);
          setToken('');
          setUsername('');
          await load();
        }
      } catch (e) {
        setMsg((m) => ({ ...m, [row.platform]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
      } finally {
        setBusy(null);
      }
    },
    [token, username, load],
  );

  const test = useCallback(async (row: PlatformRow) => {
    setBusy({ id: row.platform, action: 'test' });
    setMsg((m) => {
      const n = { ...m };
      delete n[row.platform];
      return n;
    });
    try {
      const r = await window.api.platform.test(row.platform);
      setMsg((m) => ({ ...m, [row.platform]: r.ok ? { ok: true, text: r.summary || 'Reachable.' } : { ok: false, text: r.error || 'test failed' } }));
    } catch (e) {
      setMsg((m) => ({ ...m, [row.platform]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
    } finally {
      setBusy(null);
    }
  }, []);

  const remove = useCallback(
    async (row: PlatformRow) => {
      if (!(await ask.confirm(`Disconnect ${row.name}? Its stored API token is deleted from this machine.`, { okLabel: 'Disconnect', danger: true }))) return;
      setBusy({ id: row.platform, action: 'remove' });
      try {
        await window.api.platform.remove(row.platform);
        setMsg((m) => {
          const n = { ...m };
          delete n[row.platform];
          return n;
        });
        setEditing((e) => (e === row.platform ? null : e));
        await load();
      } catch (e) {
        setMsg((m) => ({ ...m, [row.platform]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  return (
    <Modal open={open} onClose={onClose} title="Bounty platforms" icon={<Plug size={15} className="text-accent" />} size="lg">
      <div className="flex flex-col gap-5">
        {err && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2">
            <AlertCircle size={13} className="mt-0.5 shrink-0" /> {err}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <p className="text-sm text-text-secondary leading-relaxed">
            Connect the bug-bounty platforms you are authorized on by API token. Once connected, the agent can read your
            program scope and submissions, and file reports over each platform's official API (preview first, you approve).
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] text-text-tertiary">
            <ShieldCheck size={14} className="text-success shrink-0" />
            Tokens are stored encrypted on this machine and sent straight to the app, never through the AI model.
          </div>
        </div>

        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row) => {
              const isEditing = editing === row.platform;
              const b = busy?.id === row.platform ? busy.action : null;
              const m = msg[row.platform];
              return (
                <div
                  key={row.platform}
                  className={`rounded-xl border bg-bg-panel p-3.5 transition-all ${
                    isEditing ? 'border-accent/50 shadow-e1' : 'border-border-subtle hover:border-border'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <Glyph id={row.platform} name={row.name} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-text-primary">{row.name}</span>
                        {row.configured ? (
                          <span className="inline-flex items-center gap-1 h-[18px] px-1.5 rounded-full bg-success/15 border border-success/30 text-success text-[10px] font-semibold">
                            <span className="h-1.5 w-1.5 rounded-full bg-success" /> Connected
                          </span>
                        ) : (
                          <span className="h-[18px] px-1.5 rounded-full bg-bg-elevated border border-border-subtle text-text-tertiary text-[10px] flex items-center">
                            Not connected
                          </span>
                        )}
                      </div>
                      {row.note && <p className="mt-1 text-[11px] text-text-tertiary leading-snug">{row.note}</p>}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {row.configured && (
                        <button
                          onClick={() => test(row)}
                          disabled={!!busy}
                          title="Test (list your programs)"
                          aria-label={`Test ${row.name}`}
                          className="h-7 px-2 rounded-md flex items-center gap-1 text-[11px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-40"
                        >
                          {b === 'test' ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Test
                        </button>
                      )}
                      <button
                        onClick={() => (isEditing ? setEditing(null) : beginEdit(row))}
                        disabled={!!busy}
                        className="h-7 px-2 rounded-md text-[11px] text-accent hover:bg-accent/10 transition-colors disabled:opacity-40"
                      >
                        {isEditing ? 'Close' : row.configured ? 'Update' : 'Connect'}
                      </button>
                      {row.configured && (
                        <button
                          onClick={() => remove(row)}
                          disabled={!!busy}
                          title="Disconnect"
                          aria-label={`Disconnect ${row.name}`}
                          className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40"
                        >
                          {b === 'remove' ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 flex flex-col gap-2.5 animate-fade-in">
                      {row.needs_username && (
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-semibold">API token identifier</span>
                          <Input
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            placeholder="token identifier (NOT your handle/email)"
                            className="font-mono"
                          />
                          <span className="text-[10px] text-text-tertiary leading-snug">
                            The <span className="text-text-secondary">identifier</span> you named your token at Settings → API Token, not your HackerOne username. A 401 almost always means this field is wrong.
                          </span>
                        </label>
                      )}
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-text-tertiary font-semibold">
                          API token{row.configured ? ' (leave blank to keep current)' : ''}
                        </span>
                        <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="paste token" className="font-mono" />
                      </label>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          onClick={() => openHelp(row.token_help)}
                          className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-hover transition-colors"
                        >
                          Get an API token <ExternalLink size={10} />
                        </button>
                        <button
                          onClick={() => save(row)}
                          disabled={!!busy || !token.trim() || (row.needs_username && !row.configured && !username.trim())}
                          className="h-8 px-4 rounded-lg bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-2"
                        >
                          {b === 'save' && <Loader2 size={13} className="animate-spin" />} Save
                        </button>
                      </div>
                    </div>
                  )}

                  {m && (
                    <div
                      className={`mt-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] break-words ${
                        m.ok ? 'border-success/30 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
                      }`}
                    >
                      {m.ok ? <Check size={12} className="mt-0.5 shrink-0" /> : <AlertCircle size={12} className="mt-0.5 shrink-0" />}
                      <span className="flex-1 min-w-0">{m.text}</span>
                      <button
                        onClick={() => setMsg((mm) => { const n = { ...mm }; delete n[row.platform]; return n; })}
                        className="shrink-0 opacity-60 hover:opacity-100"
                        aria-label="Dismiss"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
