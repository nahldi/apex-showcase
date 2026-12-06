                                                                                   
                                                                                   
                                                                                   
                                                                                 
                                                                           
import { useCallback, useEffect, useRef, useState } from 'react';
import { Github, Plus, Trash2, Check, Loader2, KeyRound, ExternalLink } from 'lucide-react';
import { Modal } from './Modal';
import { Button, Input } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import type { GithubAccountInfo } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function GitHubModal({ open, onClose }: Props) {
  const [accounts, setAccounts] = useState<GithubAccountInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState('');
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);                              
  const ask = usePrompt();

                                                                          
                                                                              
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthCode, setOauthCode] = useState('');
  const [oauthMsg, setOauthMsg] = useState('');
  const [oauthErr, setOauthErr] = useState('');
  const oauthPollRef = useRef<number | null>(null);

  const stopOauthPoll = useCallback(() => {
    if (oauthPollRef.current !== null) {
      window.clearInterval(oauthPollRef.current);
      oauthPollRef.current = null;
    }
  }, []);
  useEffect(() => stopOauthPoll, [stopOauthPoll]);

  const refresh = useCallback(async () => {
                                                                             
                                                                            
                                                                               
    try {
      setAccounts(await window.api.github.list());
      setLoadErr(null);
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setLoaded(false);
      setLoadErr(null);
      setErr(null);
      setOk(null);
      setToken('');
      refresh();
    } else {
      stopOauthPoll();
      setOauthBusy(false);
      setOauthCode('');
      setOauthMsg('');
      setOauthErr('');
    }
  }, [open, refresh, stopOauthPoll]);

  async function doGithubSignIn() {
    if (oauthBusy) return;
    setOauthBusy(true);
    setOauthErr('');
    setOauthCode('');
    setOauthMsg('Starting GitHub sign-in.');
    try {
      const before = await window.api.github.status();
      const r = await window.api.github.signIn();
      if (r.configured === false) {
                                                                             
        setOauthBusy(false);
        setOauthMsg('OAuth app not configured yet — paste a token below for now.');
        return;
      }
      if (!r.ok) throw new Error(r.error || 'Could not start GitHub sign-in.');
      setOauthCode(r.userCode || '');
                                                                                  
                                                                               
      setOauthMsg('Waiting for you to finish signing in.');
      const startedAt = Date.now();
      stopOauthPoll();
      oauthPollRef.current = window.setInterval(async () => {
        try {
          const s = await window.api.github.status();
          const signedIn = s.count > before.count
            || (s.active !== null && s.active.addedAt !== (before.active?.addedAt ?? 0));
          if (signedIn) {
            stopOauthPoll();
            setOauthBusy(false);
            setOauthCode('');
            setOauthMsg(`Signed in as ${s.active?.login || 'your GitHub account'}.`);
            await refresh();
          } else if (Date.now() - startedAt > 5 * 60_000) {
            stopOauthPoll();
            setOauthBusy(false);
            setOauthErr('GitHub sign-in timed out. Try again, or paste a token below.');
          }
        } catch {
                                                                     
        }
      }, 2500);
    } catch (e) {
      setOauthBusy(false);
      setOauthErr(e instanceof Error ? e.message : 'Could not start GitHub sign-in.');
    }
  }

  async function cancelGithubSignIn() {
    stopOauthPoll();
    try { await window.api.github.cancelSignIn(); } catch {                   }
    setOauthBusy(false);
    setOauthCode('');
    setOauthErr('');
    setOauthMsg('GitHub sign-in cancelled.');
  }

  async function add() {
    const t = token.trim();
    if (!t || adding) return;
    setAdding(true);
    setErr(null);
    setOk(null);
    try {
      const r = await window.api.github.add(t);
      if (r.ok) {
        setOk(`Signed in as ${r.login}`);
        setToken('');
        await refresh();
      } else {
        setErr(r.error || 'Could not add this token');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  }

  async function setActive(id: string) {
    setBusyId(id);
    try { await window.api.github.setActive(id); await refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusyId(null); }
  }
  async function remove(id: string) {
                                                                                   
    const acct = accounts.find((a) => a.id === id);
    const ok = await ask.confirm(`Remove GitHub account ${acct?.login || id}? Its token will be deleted from this machine.`, { okLabel: 'Remove', danger: true });
    if (!ok) return;
    setBusyId(id);
    setErr(null);
    try {
      await window.api.github.remove(id);
      await refresh();
    } catch (e) {
      setErr(`Couldn't remove ${acct?.login || id}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="GitHub accounts" icon={<Github size={18} />} size="md" disableBackdropClose>
      <div className="flex flex-col gap-5">
        <p className="text-xs text-text-secondary leading-relaxed">
          Sign in with GitHub (or paste a Personal Access Token) so your in-app agents can use GitHub:
          push, pull, clone, and <code className="text-text-primary">gh</code> commands authenticate as the
          active account, and the GitHub MCP picks it up too. Add more than one and switch the active
          account anytime. Your token is encrypted on this machine and never leaves it.
        </p>

        <div className="flex flex-col gap-2">
          <MicroLabel>Signed-in accounts</MicroLabel>
          {!loaded ? (
            <div className="flex items-center gap-2 text-xs text-text-tertiary py-3"><Loader2 size={14} className="animate-spin" /> Loading…</div>
          ) : loadErr ? (
                                                                          
            <div className="flex flex-col gap-2 py-2">
              <div className="text-xs text-danger">Couldn't load your GitHub accounts: {loadErr}</div>
              <Button variant="secondary" size="sm" onClick={() => refresh()} className="w-fit">Retry</Button>
            </div>
          ) : accounts.length === 0 ? (
            <div className="text-xs text-text-tertiary py-2">No GitHub accounts yet. Add one below.</div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {accounts.map((a) => (
                <div key={a.id} className="flex items-center gap-3 rounded-lg border border-border-subtle bg-bg-elevated px-3 py-2">
                  <Github size={16} className="shrink-0 text-text-secondary" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-text-primary truncate">{a.login}</span>
                      {a.active && <span className="text-[10px] uppercase tracking-wide rounded bg-accent/15 text-accent px-1.5 py-0.5">Active</span>}
                    </div>
                    <div className="text-[11px] text-text-tertiary truncate">
                      {a.name ? a.name + ' · ' : ''}{a.scopes ? `scopes: ${a.scopes}` : 'fine-grained token'}
                    </div>
                  </div>
                  {!a.active && (
                    <Button variant="ghost" size="sm" onClick={() => setActive(a.id)} disabled={busyId === a.id} title="Make this the active account">
                      {busyId === a.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Use
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => remove(a.id)} disabled={busyId === a.id} title="Remove this account" aria-label={`Remove ${a.login}`}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
          <MicroLabel>Sign in with GitHub</MicroLabel>
          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={doGithubSignIn} disabled={oauthBusy}>
              {oauthBusy ? <Loader2 size={14} className="animate-spin" /> : <Github size={14} />}
              Sign in with GitHub (OAuth)
            </Button>
            {oauthBusy && (
              <Button variant="ghost" size="sm" onClick={cancelGithubSignIn}>Cancel</Button>
            )}
          </div>
          {oauthCode && (
            <div className="rounded-lg border border-border-subtle bg-bg-elevated px-3 py-2 text-sm text-text-primary">
              Enter code <code className="font-semibold tracking-widest text-accent">{oauthCode}</code> at{' '}
              <a
                href="https://github.com/login/device"
                onClick={(e) => { e.preventDefault(); window.api.browser?.openExternal?.('https://github.com/login/device'); }}
                className="text-accent hover:underline"
              >
                github.com/login/device
              </a>
            </div>
          )}
          {oauthMsg && !oauthErr && <div className="text-xs text-text-secondary">{oauthMsg}</div>}
          {oauthErr && <div className="text-xs text-danger">{oauthErr}</div>}
        </div>

        <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
          <MicroLabel>Or paste a token</MicroLabel>
          <div className="flex items-center gap-2">
            <KeyRound size={15} className="shrink-0 text-text-tertiary" />
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
              placeholder="Paste a GitHub Personal Access Token (ghp_… or github_pat_…)"
              className="flex-1"
              autoComplete="off"
              spellCheck={false}
            />
            <Button variant="primary" size="sm" onClick={add} disabled={adding || !token.trim()}>
              {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Add
            </Button>
          </div>
          {err && <div className="text-xs text-danger">{err}</div>}
          {ok && <div className="text-xs text-success">{ok}</div>}
          <a
            href="https://github.com/settings/tokens"
            onClick={(e) => { e.preventDefault(); window.api.browser?.openExternal?.('https://github.com/settings/tokens'); }}
            className="inline-flex items-center gap-1 text-[11px] text-text-tertiary hover:text-accent w-fit"
          >
            <ExternalLink size={11} /> Create a token on github.com — scopes: <code className="text-text-secondary">repo</code>, <code className="text-text-secondary">workflow</code>, <code className="text-text-secondary">read:org</code>
          </a>
        </div>
      </div>
    </Modal>
  );
}
