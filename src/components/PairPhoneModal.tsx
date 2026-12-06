                                                                                
                                                                                
                                                                            
                                                                          
                                                                        
import { useCallback, useEffect, useState } from 'react';
import { Smartphone, Copy, Check, Wifi, ShieldCheck, Power, RefreshCw, AlertTriangle, Bell } from 'lucide-react';
import { Modal, Button, Switch } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface MobileState {
  running: boolean;
  port?: number;
  url?: string;
  lanUrl?: string;
  localUrl?: string;
  pairingToken?: string;
}

interface PushState {
  enabled: boolean;
  topic: string;
  server: string;
}

                                                                               
                                                                         
function MiniToggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <span className="shrink-0">
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label="Toggle setting" />
    </span>
  );
}

                                                                                
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function PairPhoneModal({ open, onClose }: Props) {
  const [state, setState] = useState<MobileState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyErr, setCopyErr] = useState<string | null>(null);                          
  const [qr, setQr] = useState<string | null>(null);
  const [push, setPush] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await window.api.mobile.status();
      setState(s as MobileState);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setTestMsg(null);
    refresh();
    window.api.push
      .get()
      .then((p) => setPush({ enabled: !!p.enabled, topic: p.topic || '', server: p.server || 'https://ntfy.sh' }))
      .catch(() => {});
  }, [open, refresh]);

  const link = state?.lanUrl || state?.url || '';
  const hasLan = !!state?.lanUrl;
                                                                       
  const shortHost = link ? link.replace(/^https?:\/\//, '').replace(/\/mobile.*$/, '') : '';

                                                                            
                                                                             
                                                                        
  useEffect(() => {
    let alive = true;
    if (!link) {
      setQr(null);
      return;
    }
    import('qrcode')
      .then((m) => m.toDataURL(link, { width: 384, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1a1611', light: '#ffffff' } }))
      .then((url) => {
        if (alive) setQr(url);
      })
      .catch(() => {
        if (alive) setQr(null);
      });
    return () => {
      alive = false;
    };
  }, [link]);

  const startPairing = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
                                                                                
      const r = await window.api.mobile.start({ bindHost: '0.0.0.0' });
      if (!r.ok) setErr(r.error || 'could not start');
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const stop = useCallback(async () => {
    setBusy(true);
    try {
      await window.api.mobile.stop();
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const rotate = useCallback(async () => {
    setBusy(true);
    try {
      await window.api.mobile.rotateToken();
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  async function togglePush(v: boolean) {
    setPushBusy(true);
    setTestMsg(null);
    try {
      const r = await window.api.push.set({ enabled: v });
      if (r.ok) setPush({ enabled: !!r.enabled, topic: r.topic || '', server: r.server || 'https://ntfy.sh' });
      else setTestMsg({ ok: false, text: r.error || 'could not save' });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setPushBusy(false);
    }
  }

  async function testBuzz() {
    setPushBusy(true);
    setTestMsg(null);
    try {
      const r = await window.api.push.test();
      setTestMsg(r.ok ? { ok: true, text: 'Sent. Your phone should buzz within a few seconds.' } : { ok: false, text: r.error || 'send failed' });
    } catch (e) {
      setTestMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setPushBusy(false);
    }
  }

                                                                                  
                                                                           
  async function copy(text: string, which: string) {
    setCopyErr(null);
    try {
      const ok = await window.api.clipboard.writeText(text);
      if (ok) {
        setCopied(which);
        setTimeout(() => setCopied(null), 1500);
      } else {
        setCopyErr(which);
        setTimeout(() => setCopyErr((c) => (c === which ? null : c)), 1500);
      }
    } catch {
      setCopyErr(which);
      setTimeout(() => setCopyErr((c) => (c === which ? null : c)), 1500);
    }
  }

  const subscribeUrl = push?.topic ? `${push.server}/${push.topic}` : '';

  return (
    <Modal open={open} onClose={onClose} title="Pair your phone" icon={<Smartphone size={15} className="text-accent" />} size="md">
      <div className="flex flex-col gap-6">
        {err && <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words">{err}</div>}

        {!state?.running ? (
                                                                        
          <div className="flex flex-col gap-3">
            <p className="text-sm text-text-secondary leading-relaxed">
              Pair over your home WiFi. The app serves a small page your phone opens. You get the daily brief and one-tap
              Approve/Reject cards, no account, no cloud, no cost.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] text-text-tertiary">
              <ShieldCheck size={14} className="text-success shrink-0" />
              The link only works on your own network and needs a secret token. Nothing is sent to any server.
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={startPairing}
              loading={busy}
              leftIcon={<Wifi size={15} />}
              className="self-start"
            >
              Start + show pairing link
            </Button>
          </div>
        ) : (
                                                                                   
          <div className="flex flex-col gap-3">
            {!hasLan && (
              <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                Running on loopback only (no LAN address found). Make sure WiFi is connected, then click Restart on LAN.
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-4">
              {               }
              <div className="shrink-0 self-center sm:self-start flex flex-col items-center gap-1.5">
                <div className="w-44 h-44 rounded-xl bg-white border border-border-subtle p-2.5 overflow-hidden">
                  {qr ? (
                    <img src={qr} alt="QR code with the pairing link" className="w-full h-full" draggable={false} />
                  ) : (
                    <div className="w-full h-full rounded-md bg-black/5 animate-pulse" />
                  )}
                </div>
                <span className="text-[11px] text-text-tertiary">Scan with your phone camera</span>
              </div>

              {                                                        }
              <div className="flex-1 min-w-0 flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Pairing link</MicroLabel>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 text-[11px] font-mono bg-bg-input border border-border-subtle rounded px-2 py-1.5 text-text-primary break-all">
                      {link}
                    </code>
                    <button
                      onClick={() => copy(link, 'link')}
                      className="h-8 w-8 shrink-0 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                      title="Copy link"
                    >
                      {copied === 'link' ? <Check size={14} className="text-success" /> : copyErr === 'link' ? <AlertTriangle size={14} className="text-danger" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>

                {state.pairingToken && (
                  <div className="flex flex-col gap-1.5">
                    <MicroLabel>Token (manual fallback)</MicroLabel>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 min-w-0 text-[11px] font-mono bg-bg-input border border-border-subtle rounded px-2 py-1.5 text-text-secondary break-all">
                        {state.pairingToken}
                      </code>
                      <button
                        onClick={() => copy(state.pairingToken!, 'tok')}
                        className="h-8 w-8 shrink-0 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                        title="Copy token"
                      >
                        {copied === 'tok' ? <Check size={14} className="text-success" /> : copyErr === 'tok' ? <AlertTriangle size={14} className="text-danger" /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )}

                <ul className="flex flex-col gap-1 text-[11px] text-text-tertiary leading-relaxed">
                  <li>Phone must be on the same WiFi as this PC.</li>
                  <li>If Windows asks about firewall access, allow on Private networks.</li>
                  {shortHost && (
                    <li>
                      No camera? Type <code className="font-mono text-text-secondary">{shortHost}</code> in the phone browser and paste the
                      token.
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={startPairing}
                disabled={busy}
                title="Rebind to the LAN"
                leftIcon={<RefreshCw size={12} />}
              >
                Restart on LAN
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={rotate}
                disabled={busy}
                title="New token (revokes the old one)"
              >
                New token
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={stop}
                disabled={busy}
                leftIcon={<Power size={12} />}
                className="ml-auto"
              >
                Stop
              </Button>
            </div>
          </div>
        )}

        {                                                                            }
        <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell size={14} className="text-text-tertiary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-text-primary leading-tight">Background buzz</div>
                <div className="text-[11px] text-text-tertiary mt-0.5 leading-relaxed">
                  Phone notification when an approval is waiting, even with the page closed. Free, via the ntfy app.
                </div>
              </div>
            </div>
            <MiniToggle checked={!!push?.enabled} disabled={pushBusy || !push} onChange={togglePush} />
          </div>

          {push?.enabled && push.topic && (
            <>
              <div className="flex flex-col gap-1.5">
                <MicroLabel>Your private topic</MicroLabel>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 text-[11px] font-mono bg-bg-input border border-border-subtle rounded px-2 py-1.5 text-text-secondary break-all">
                    {subscribeUrl}
                  </code>
                  <button
                    onClick={() => copy(subscribeUrl, 'topic')}
                    className="h-8 w-8 shrink-0 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                    title="Copy subscribe link"
                  >
                    {copied === 'topic' ? <Check size={14} className="text-success" /> : copyErr === 'topic' ? <AlertTriangle size={14} className="text-danger" /> : <Copy size={14} />}
                  </button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={testBuzz}
                    loading={pushBusy}
                    className="shrink-0"
                  >
                    Test buzz
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-text-tertiary leading-relaxed">
                Install <span className="text-text-secondary">ntfy</span> from your phone's app store, subscribe to this topic, done.
                Buzzes say only that something is waiting. No details leave this PC.
              </p>
              {testMsg && (
                <div className={`text-[11px] ${testMsg.ok ? 'text-success' : 'text-danger'} break-words`}>{testMsg.text}</div>
              )}
            </>
          )}
        </div>

        <p className="text-[10px] text-text-tertiary leading-snug border-t border-border-subtle pt-3">
          Want full two-way control (send prompts from your phone)? Run{' '}
          <code className="font-mono bg-bg-input px-1 rounded">/remote-control</code> in a chat: it mirrors this session over your
          LAN so a prompt typed on the phone lands in the live thread here. Same network, no account, also free.
        </p>
      </div>
    </Modal>
  );
}
