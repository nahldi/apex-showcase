                                                                                 
                                                                         
                                                                               
                                                                            
                                                                         
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cookie,
  Check,
  RefreshCw,
  ShieldCheck,
  Chrome,
  Loader2,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import { Modal, Button } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Phase = 'intro' | 'waiting' | 'expired' | 'pick' | 'done';
interface SiteGroup {
  site: string;
  count: number;
}
interface CookieFailure {
  name: string;
  ok: boolean;
  reason?: string;
}

                                                 
const CODE_TTL_MS = 3 * 60 * 1000;

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function CookieSyncModal({ open, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>('intro');
  const [sites, setSites] = useState<SiteGroup[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ imported: number; sites: number } | null>(null);
  const [failed, setFailed] = useState(0);
  const [failures, setFailures] = useState<CookieFailure[]>([]);
                                                                                
                                                                             
                                                                            
  const [deadline, setDeadline] = useState<number | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const startedRef = useRef(false);

                                                             
  useEffect(() => {
    if (open) {
      setPhase('intro');
      setSites([]);
      setSelected(new Set());
      setBusy(false);
      setErr(null);
      setResult(null);
      setFailed(0);
      setFailures([]);
      setDeadline(null);
      startedRef.current = false;
    }
  }, [open]);

                                                                                
                                                                              
                                                               
  const finishImport = useCallback((imported: number, siteCount: number) => {
    setResult({ imported, sites: siteCount });
    setPhase('done');
    setBusy(false);
    window.api.cookieSync
      .lastResults()
      .then((r) => {
        if (r.ok) {
          setFailed(r.failed);
          setFailures((r.failures || []).filter((f) => !f.ok));
        }
      })
      .catch(() => {});
  }, []);

                                                         
  useEffect(() => {
    if (!open) return;
    function onReceived(e: Event) {
      const detail = (e as CustomEvent).detail as { sites?: SiteGroup[] };
      const groups = detail?.sites || [];
      setSites(groups);
      setSelected(new Set(groups.map((g) => g.site)));                         
      setPhase('pick');
      setErr(null);
    }
    function onDone(e: Event) {
      const detail = (e as CustomEvent).detail as { imported?: number; sites?: number };
      finishImport(detail?.imported || 0, detail?.sites || 0);
    }
    window.addEventListener('cab:cookie-sync-received', onReceived);
    window.addEventListener('cab:cookie-sync-done', onDone);
    return () => {
      window.removeEventListener('cab:cookie-sync-received', onReceived);
      window.removeEventListener('cab:cookie-sync-done', onDone);
    };
  }, [open, finishImport]);

                                                                              
                                                                     
  useEffect(() => {
    if (!open || phase !== 'waiting') return;
    let alive = true;
    const t = window.setInterval(async () => {
      try {
        const r = await window.api.cookieSync.sites();
        if (!alive || !r.ok) return;
        if (r.sites.length > 0) {
          setSites(r.sites);
          setSelected(new Set(r.sites.map((g) => g.site)));
          setPhase('pick');
          setErr(null);
        } else if (!r.windowOpen) {
          setPhase('expired');
        }
      } catch {
                                                                     
      }
    }, 2500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [open, phase]);

                                                                           
  useEffect(() => {
    if (!open || phase !== 'waiting' || !deadline) return;
    const t = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [open, phase, deadline]);
  const secsLeft = deadline ? Math.max(0, Math.ceil((deadline - nowTs) / 1000)) : 0;
  useEffect(() => {
    if (phase === 'waiting' && deadline && secsLeft <= 0) setPhase('expired');
  }, [phase, deadline, secsLeft]);

                                                                            
                                                           
  const startSync = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await window.api.cookieSync.start();
      if (!r.ok) {
        setErr(r.error || 'Could not open a sync window.');
        return;
      }
      setNowTs(Date.now());
      setDeadline(r.expiresAt || Date.now() + CODE_TTL_MS);
      setPhase('waiting');
      startedRef.current = true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const doImport = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await window.api.cookieSync.import([...selected]);
      if (!r.ok) {
        setErr(r.error || 'Import failed.');
        setBusy(false);
        return;
      }
                                                                           
                                                                            
                                              
      finishImport(r.imported || 0, r.sites || 0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }, [selected, finishImport]);

                                                              
  const cancelToIntro = useCallback(async () => {
    try {
      const r = await window.api.cookieSync.cancel();
      if (r && r.ok === false) throw new Error(r.error || 'Cancel failed');
    } catch (e) {
                                                                                
                                                                             
      setErr(e instanceof Error ? e.message : 'Could not cancel the sync. Retry.');
      return;
    }
    startedRef.current = false;
    setDeadline(null);
    setErr(null);
    setPhase('intro');
  }, []);

  const close = useCallback(async () => {
                                                                                   
                                                                     
    if (startedRef.current) {
      try {
        await window.api.cookieSync.cancel();
        startedRef.current = false;
      } catch {                                                             }
    }
    onClose();
  }, [onClose]);

  function toggle(site: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(site)) next.delete(site);
      else next.add(site);
      return next;
    });
  }

  const totalCookies = sites.reduce((n, s) => n + s.count, 0);
  const selectedCookies = sites.filter((s) => selected.has(s.site)).reduce((n, s) => n + s.count, 0);
  const countdown = `${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, '0')}`;
                                                                                  
  const googleSelected = selected.has('google.com');

  const steps: Array<React.ReactNode> = [
    <>Click <span className="text-text-primary font-medium">Start sync</span> below to open a three-minute encrypted import window.</>,
    <>
      In Chrome, open the <span className="text-text-primary font-medium">Apex Connector</span> popup, choose the site, and click{' '}
      <span className="text-text-primary font-medium">Sync</span>.
    </>,
    <>Pick which sites to bring in. Only those cookies are imported.</>,
  ];

  return (
    <Modal open={open} onClose={close} title="Import logins from Chrome" icon={<Cookie size={15} className="text-accent" />} size="md">
      <div className="flex flex-col gap-4">
        {err && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2 animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {err}
          </div>
        )}

        {           }
        {phase === 'intro' && (
          <>
            <p className="text-sm text-text-secondary leading-relaxed">
              Bring your logged-in sessions from Chrome into this app's browser. The companion{' '}
              <span className="text-text-primary font-medium">Apex Connector</span> extension reads your cookies with Chrome's
              official API and hands them to the exact registered Apex native host. No cookie enters a URL or open port.
            </p>

            <div className="rounded-xl border border-border-subtle bg-bg-panel p-3.5 flex flex-col gap-2.5">
              <MicroLabel>How it works</MicroLabel>
              {steps.map((s, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className="h-5 w-5 rounded-full bg-accent/10 border border-accent/20 text-accent text-[10px] font-bold flex items-center justify-center shrink-0 mt-px">
                    {i + 1}
                  </span>
                  <span className="text-[12px] text-text-secondary leading-relaxed">{s}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] text-text-tertiary">
              <ShieldCheck size={14} className="text-success shrink-0" />
              Syncs are accepted only while this window is open, and nothing is imported until you pick the sites. Nothing leaves your
              machine.
            </div>

            <div className="flex items-start gap-2 text-[11px] text-text-muted leading-relaxed">
              <Chrome size={13} className="mt-0.5 shrink-0" />
              <span>
                First time? Load the extension in Chrome: <span className="font-mono text-text-tertiary">chrome://extensions</span> &rarr;
                Developer mode &rarr; Load unpacked &rarr; the <span className="font-mono text-text-tertiary">chrome-connector</span> folder
                in this project.
              </span>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={startSync}
              disabled={busy}
              loading={busy}
              leftIcon={<RefreshCw size={15} />}
              className="self-start"
            >
              Start sync
            </Button>
          </>
        )}

        {                                       }
        {phase === 'waiting' && (
          <>
            <p className="text-sm text-text-secondary leading-relaxed">
              In Chrome, open the <span className="text-text-primary font-medium">Apex Connector</span> popup, choose the site, and
              click <span className="text-text-primary font-medium">Sync</span>.
            </p>

            <div className="rounded-xl border border-border-subtle bg-bg-panel px-4 py-5 flex flex-col items-center gap-2.5 animate-fade-in">
              <MicroLabel>Encrypted import window</MicroLabel>
              <div className="flex items-center gap-2 text-sm font-medium text-success">
                <ShieldCheck size={18} /> Ready for Apex Connector
              </div>
              <span className={`text-[11px] tabular-nums ${secsLeft <= 30 ? 'text-warn' : 'text-text-tertiary'}`}>
                Code expires in {countdown}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[12px] text-text-tertiary min-w-0" aria-live="polite">
                <Loader2 size={14} className="animate-spin shrink-0" />
                Waiting for cookies from Chrome…
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={startSync}
                  disabled={busy}
                  title="Revoke the old window and open a fresh one"
                  leftIcon={<RefreshCw size={12} />}
                >
                  New window
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={cancelToIntro}
                  disabled={busy}
                  title="Close the sync window"
                >
                  Cancel
                </Button>
              </div>
            </div>
          </>
        )}

        {                                                         }
        {phase === 'expired' && (
          <>
            <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[12px] text-warn animate-fade-in">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              The encrypted import window expired after three minutes and no cookies arrived. Open a fresh window and retry.
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="md"
                onClick={startSync}
                disabled={busy}
                loading={busy}
                leftIcon={<RefreshCw size={15} />}
              >
                Open a new window
              </Button>
              <Button variant="secondary" size="sm" onClick={cancelToIntro} disabled={busy}>
                Back
              </Button>
            </div>
          </>
        )}

        {                                }
        {phase === 'pick' && (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MicroLabel>Sites received</MicroLabel>
                <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                  {sites.length}
                </span>
              </div>
              <div className="flex gap-1 text-[11px]">
                <button
                  onClick={() => setSelected(new Set(sites.map((s) => s.site)))}
                  disabled={busy}
                  className="px-2 py-1 rounded-md hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  All
                </button>
                <button
                  onClick={() => setSelected(new Set())}
                  disabled={busy}
                  className="px-2 py-1 rounded-md hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  None
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1 max-h-72 overflow-y-auto scrollbar-thin rounded-xl border border-border-subtle bg-bg-panel p-1.5 animate-fade-in">
              {sites.length === 0 ? (
                <div className="py-6 flex flex-col items-center gap-2 text-center">
                  <span className="text-[12px] text-text-tertiary">Nothing staged. The cookie jar may have been cleared.</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={startSync}
                    disabled={busy}
                    leftIcon={<RefreshCw size={12} />}
                  >
                    Open a new window
                  </Button>
                </div>
              ) : (
                sites.map((s) => {
                  const on = selected.has(s.site);
                  return (
                    <button
                      key={s.site}
                      role="checkbox"
                      aria-checked={on}
                      disabled={busy}
                      onClick={() => toggle(s.site)}
                      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-left transition-colors disabled:opacity-60 disabled:pointer-events-none ${
                        on ? 'bg-accent/10' : 'hover:bg-bg-hover'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          on ? 'bg-accent border-accent' : 'border-border bg-bg-input'
                        }`}
                      >
                        {on && <Check size={11} className="text-bg-base" />}
                      </span>
                      <span className="flex-1 min-w-0 text-sm text-text-primary truncate">{s.site}</span>
                      <span className="text-[11px] text-text-muted tabular-nums shrink-0">
                        {s.count} cookie{s.count === 1 ? '' : 's'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {sites.length > 0 && (
              <div className="flex items-center justify-between gap-3">
                <Button
                  variant="primary"
                  size="md"
                  onClick={doImport}
                  disabled={busy || selected.size === 0}
                  loading={busy}
                  leftIcon={<Check size={15} />}
                >
                  {busy ? 'Importing…' : `Import ${selected.size} site${selected.size === 1 ? '' : 's'}`}
                </Button>
                <span className="text-[11px] text-text-tertiary tabular-nums shrink-0">
                  {selectedCookies} of {totalCookies} cookies selected
                </span>
              </div>
            )}
          </>
        )}

        {          }
        {phase === 'done' && result && (
          <div className="flex flex-col items-center gap-3 py-2 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-full bg-success/15 border border-success/30 flex items-center justify-center animate-scale-in">
              <Check size={24} className="text-success" />
            </div>
            <div className="flex flex-col gap-0.5">
              <p className="text-sm text-text-primary font-medium">
                Imported {result.imported} cookie{result.imported === 1 ? '' : 's'} across {result.sites} site
                {result.sites === 1 ? '' : 's'}
              </p>
              {failed > 0 && (
                <p className="text-[11px] text-warn">
                  {failed} cookie{failed === 1 ? '' : 's'} skipped
                </p>
              )}
            </div>

            {failed > 0 && failures.length > 0 && (
              <div className="w-full rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-left flex flex-col gap-1">
                <MicroLabel>Skipped cookies</MicroLabel>
                {failures.slice(0, 4).map((f, i) => (
                  <div key={i} className="text-[11px] text-warn font-mono truncate" title={f.reason || f.name}>
                    {f.name}
                    {f.reason ? `: ${f.reason}` : ''}
                  </div>
                ))}
                {failures.length > 4 && <div className="text-[11px] text-warn/70">+{failures.length - 4} more</div>}
              </div>
            )}

            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Open the Browser pane and navigate <span className="text-text-secondary font-medium">fresh</span> to a synced site (type the
              URL and press Enter); already-open tabs need a reload to pick up the cookies.
            </p>
            {googleSelected && (
              <p className="text-[11px] text-text-muted max-w-sm leading-relaxed">
                Heads up: Google aggressively detects cookie transplants and may still show signed-out for accounts.google.com. Most other
                sites carry over cleanly.
              </p>
            )}
            <Button variant="primary" size="md" onClick={close}>
              Done
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
