                                                                           
                                                                             
                                                                               
                                                                            
                                                                         
                                                                            
                                                                               
                                                              
import { useCallback, useEffect, useState } from 'react';
import {
  Smartphone,
  Copy,
  Check,
  Power,
  ExternalLink,
  Activity,
  AlertCircle,
  Terminal,
  QrCode,
  RefreshCw,
  Loader2,
  Play,
  Plus,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { useToast } from './ToastProvider';
import { useSessions } from '../stores/sessions';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface RemoteSession {
  id: string;
  pid?: number;
  sessionUrl?: string;
  status: 'starting' | 'live' | 'exited' | 'error';
  startedAt: number;
  recentLog: string[];
  error?: string;
  cabSessionId?: string;
  cwd?: string;
  bin?: string;
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                                
function statusMeta(status: string) {
  switch (status) {
    case 'live':
      return { label: 'Live', dot: 'bg-success', cls: 'bg-success/10 border-success/30 text-success', pulse: true };
    case 'starting':
      return { label: 'Starting', dot: 'bg-warn', cls: 'bg-warn/10 border-warn/30 text-warn', pulse: true };
    case 'error':
      return { label: 'Error', dot: 'bg-danger', cls: 'bg-danger/10 border-danger/30 text-danger', pulse: false };
    case 'exited':
      return { label: 'Exited', dot: 'bg-text-muted', cls: 'bg-bg-elevated border-border-subtle text-text-tertiary', pulse: false };
    default:
      return { label: status, dot: 'bg-text-muted', cls: 'bg-bg-elevated border-border-subtle text-text-tertiary', pulse: false };
  }
}

function fmtUptime(startedAt: number, now: number) {
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const iconBtnCls =
  'h-8 w-8 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-40 disabled:pointer-events-none';

export function MobileServerModal({ open, onClose }: Props) {
  const [detect, setDetect] = useState<{ found: boolean; path: string | null } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [sessions, setSessions] = useState<RemoteSession[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [showLog, setShowLog] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const { toast } = useToast();
  const allCabSessions = useSessions((s) => s.sessions);
  const activeCabId = useSessions((s) => s.activeId);

  function labelFor(cabId?: string) {
    if (!cabId) return null;
    const s = allCabSessions.find((x) => x.id === cabId);
    return s?.title || cabId.slice(0, 8);
  }

  const refresh = useCallback(async () => {
    try {
      const list = await window.api.remoteControl.list();
      setSessions(list as unknown as RemoteSession[]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  const redetect = useCallback(async () => {
    setDetecting(true);
    try {
      const d = await window.api.remoteControl.detect();
      setDetect(d);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setDetecting(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
                                                                               
                                                                     
      setShowLog(null);
      return;
    }
    setErr(null);
    redetect();
    refresh();
    const offUpdate = window.api.remoteControl.onUpdate(() => refresh());
    const offExit = window.api.remoteControl.onExit(() => refresh());
    return () => {
      offUpdate();
      offExit();
    };
  }, [open, refresh, redetect]);

                                                        
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [open]);

                                                                            
  useEffect(() => {
    if (!open || !showLog) return;
    let cancelled = false;
    setLogLines([]);                                          
    async function tick() {
      try {
        const lines = await window.api.remoteControl.log(showLog!, 200);
        if (!cancelled) setLogLines(lines);
      } catch {
                                                                           
      }
    }
    tick();
    const id = setInterval(tick, 1500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [open, showLog]);

  async function startSession() {
    if (starting) return;
    setStarting(true);
    setErr(null);
    try {
                                                                             
      await window.api.remoteControl.start(activeCabId ? { cabSessionId: activeCabId } : {});
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  async function stop(id: string) {
    setStopping(id);
    setErr(null);
    try {
      await window.api.remoteControl.stop(id);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setStopping(null);
    }
  }

                                                                                  
                                                                                      
  async function copy(text: string, key: string, label: string) {
    try {
      const ok = await window.api.clipboard.writeText(text);
      if (!ok) throw new Error('clipboard write failed');
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
      toast({ body: `${label} copied`, tone: 'success' });
    } catch {
      toast({ body: `Couldn't copy ${label.toLowerCase()}`, tone: 'error' });
    }
  }

  const cliMissing = !!detect && !detect.found;
  const startDisabled = starting || cliMissing;

                                                                              
  if (showLog) {
    const logSession = sessions.find((s) => s.id === showLog);
    const meta = logSession ? statusMeta(logSession.status) : null;
    return (
      <Modal
        open={open}
        onClose={() => setShowLog(null)}
        title={`Session log · ${showLog}`}
        icon={<Terminal size={14} className="text-accent" />}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => copy(logLines.join('\n'), 'log', 'Log')}
              disabled={logLines.length === 0}
              leftIcon={copied === 'log' ? <Check size={12} className="text-success" /> : <Copy size={12} />}
            >
              Copy log
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setShowLog(null)}>
              Back to sessions
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3">
            {meta ? (
              <span
                className={`inline-flex items-center gap-1.5 h-[18px] px-2 rounded-full border text-[10px] font-semibold uppercase tracking-wider ${meta.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${meta.pulse ? 'animate-pulse' : ''}`} />
                {meta.label}
              </span>
            ) : (
              <span className="text-[11px] text-text-muted">Session no longer listed</span>
            )}
            <span className="text-[10px] text-text-muted tabular-nums">
              {logLines.length} line{logLines.length === 1 ? '' : 's'} · refreshes every 1.5s
            </span>
          </div>
          <pre className="text-[11px] font-mono text-text-secondary bg-bg-base border border-border-subtle rounded-lg p-3 max-h-[60vh] min-h-[160px] overflow-auto whitespace-pre-wrap">
            {logLines.length === 0 ? '(no output yet)' : logLines.join('\n')}
          </pre>
        </div>
      </Modal>
    );
  }

                                                                              
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mobile · Remote Control"
      icon={<Smartphone size={14} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-4">
        {err && (
          <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger break-words animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1 min-w-0">{err}</span>
            <button
              onClick={() => setErr(null)}
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dismiss error"
            >
              <Plus size={12} className="rotate-45" />
            </button>
          </div>
        )}

        {                                }
        {detect === null ? (
          <div className="flex items-center gap-2 text-[11px] text-text-tertiary">
            <Loader2 size={11} className="animate-spin shrink-0" />
            Checking for the Claude Code CLI…
          </div>
        ) : !detect.found ? (
          <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-warn/10 border border-warn/30 text-[12px] text-warn">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-semibold">Claude Code CLI not found</div>
              <div className="text-warn/80 mt-1 text-[11px] leading-relaxed">
                Sessions here spawn the official binary, so the real Claude mobile app and
                claude.ai/code see them as first-party. Install it via{' '}
                <a
                  href="https://code.claude.com/docs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  code.claude.com/docs
                </a>{' '}
                (usually <code className="bg-warn/10 px-1 rounded">npm i -g @anthropic-ai/claude-code</code>),
                then re-check.
              </div>
              <button
                onClick={redetect}
                disabled={detecting}
                className="mt-2 h-7 px-2.5 rounded-md text-[11px] bg-warn/15 hover:bg-warn/25 text-warn transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {detecting ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />}
                Re-check
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11px] text-text-tertiary min-w-0">
            <Check size={11} className="text-success shrink-0" />
            <span className="shrink-0">CLI ready</span>
            <code
              className="truncate bg-bg-input border border-border-subtle rounded px-1.5 py-0.5 font-mono text-text-muted"
              title={detect.path || undefined}
            >
              {detect.path}
            </code>
            <button
              onClick={redetect}
              disabled={detecting}
              title="Re-check binary path"
              aria-label="Re-check CLI binary path"
              className="p-1 rounded hover:bg-bg-hover text-text-muted hover:text-text-primary transition-colors disabled:opacity-50 shrink-0"
            >
              {detecting ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />}
            </button>
          </div>
        )}

        {                                               }
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MicroLabel>Active sessions</MicroLabel>
            <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
              {sessions.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={refresh}
              title="Refresh list"
              aria-label="Refresh session list"
              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors"
            >
              <RefreshCw size={11} />
            </button>
            {loaded && sessions.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={startSession}
                disabled={startDisabled}
                loading={starting}
                title={cliMissing ? 'Install the Claude Code CLI first' : 'Start a new remote session'}
                leftIcon={<Plus size={11} />}
              >
                New session
              </Button>
            )}
          </div>
        </div>

        {                                      }
        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading sessions…
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 py-6 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <Smartphone size={20} className="text-accent" />
            </div>
            <p className="text-sm font-medium text-text-primary">No remote sessions running</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Start one to drive this machine from the Claude mobile app or claude.ai/code. It
              runs the official CLI in your active session's workspace.
            </p>
            <Button
              variant="primary"
              size="md"
              onClick={startSession}
              disabled={startDisabled}
              loading={starting}
              title={cliMissing ? 'Install the Claude Code CLI first' : undefined}
              leftIcon={<Play size={15} />}
              className="mt-1"
            >
              {starting ? 'Starting…' : 'Start remote session'}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {sessions.map((s) => {
              const meta = statusMeta(s.status);
              const attached = labelFor(s.cabSessionId);
              const busy = stopping === s.id;
              return (
                <div
                  key={s.id}
                  className="rounded-xl bg-bg-panel border border-border-subtle hover:border-border transition-colors p-3.5 animate-fade-in"
                >
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`shrink-0 inline-flex items-center gap-1.5 h-[18px] px-2 rounded-full border text-[10px] font-semibold uppercase tracking-wider ${meta.cls}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${meta.pulse ? 'animate-pulse' : ''}`} />
                        {meta.label}
                      </span>
                      <span className="text-[12px] font-mono font-medium text-text-primary truncate">{s.id}</span>
                      {s.pid != null && <span className="text-[10px] text-text-muted shrink-0 tabular-nums">pid {s.pid}</span>}
                      <span
                        className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded truncate max-w-[140px] ${
                          attached
                            ? 'bg-accent/15 text-accent border border-accent/30'
                            : 'bg-bg-elevated text-text-muted border border-border-subtle'
                        }`}
                        title={
                          s.cabSessionId
                            ? `Workspace of chat session ${s.cabSessionId}`
                            : 'Not attached to a chat session'
                        }
                      >
                        {attached || 'unattached'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(s.status === 'live' || s.status === 'starting') && (
                        <span className="text-[10px] text-text-muted tabular-nums mr-1" title="Uptime">
                          up {fmtUptime(s.startedAt, now)}
                        </span>
                      )}
                      <button
                        onClick={() => setShowLog(s.id)}
                        disabled={busy}
                        title="View CLI output"
                        aria-label={`View log for session ${s.id}`}
                        className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors disabled:opacity-40"
                      >
                        <Terminal size={12} />
                      </button>
                      <button
                        onClick={() => stop(s.id)}
                        disabled={busy}
                        title="Stop session"
                        aria-label={`Stop session ${s.id}`}
                        className="h-7 w-7 rounded-md flex items-center justify-center text-danger hover:bg-danger/10 transition-colors disabled:opacity-40"
                      >
                        {busy ? <Loader2 size={12} className="animate-spin" /> : <Power size={12} />}
                      </button>
                    </div>
                  </div>

                  {s.sessionUrl ? (
                    <>
                      <div className="mb-1.5">
                        <MicroLabel>Session URL · open on your phone</MicroLabel>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 text-[11px] font-mono bg-bg-input border border-border-subtle rounded px-2 py-1.5 text-text-primary truncate">
                          {s.sessionUrl}
                        </code>
                        <button
                          onClick={() => copy(s.sessionUrl!, `url:${s.id}`, 'Session URL')}
                          className={iconBtnCls}
                          title="Copy URL"
                          aria-label="Copy session URL"
                        >
                          {copied === `url:${s.id}` ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                        </button>
                        <button
                          onClick={() => {
                                                                              
                                                  
                            window.dispatchEvent(
                              new CustomEvent('cab:navigate-browser', { detail: s.sessionUrl }),
                            );
                            onClose();
                          }}
                          className={iconBtnCls}
                          title="Open in the browser pane"
                          aria-label="Open session URL in the browser pane"
                        >
                          <ExternalLink size={13} />
                        </button>
                        <button
                          onClick={async () => {
                                                                               
                                                                               
                                                                              
                                                                                   
                                                      
                            try {
                              await window.api.remoteControl.key(s.id, ' ');
                            } catch {                                }
                            setShowLog(s.id);
                          }}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-text-secondary hover:text-accent hover:bg-bg-hover transition-colors"
                          title="Show QR in the session log"
                          aria-label="Show QR code in the session log"
                        >
                          <QrCode size={13} />
                        </button>
                      </div>
                      <div className="text-[10px] text-text-tertiary mt-2 flex items-center gap-1.5">
                        <Activity size={9} className="text-success shrink-0" />
                        Registered with Anthropic. Open the URL in the Claude mobile app or at
                        claude.ai/code to connect.
                      </div>
                    </>
                  ) : s.status === 'starting' ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary italic">
                      <Loader2 size={11} className="animate-spin shrink-0" />
                      Waiting for the CLI to publish the session URL…
                    </div>
                  ) : s.error ? (
                    <div className="flex items-start gap-1.5 text-[11px] text-danger break-words">
                      <AlertCircle size={11} className="mt-0.5 shrink-0" />
                      <span className="min-w-0">{s.error}</span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-text-muted">Session ended. Check the log for details.</div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {                        }
        <div className="text-[10px] text-text-tertiary leading-relaxed border-t border-border-subtle pt-3">
          Sessions here run the official{' '}
          <code className="bg-bg-input px-1 rounded">claude remote-control</code> CLI and register
          through Anthropic's backend, so the Claude mobile app and claude.ai/code treat them as
          first-party. Each is a fresh CLI agent in your workspace, separate from this window's
          chats. To mirror this app's own chats to your phone over WiFi, use{' '}
          <code className="bg-bg-input px-1 rounded">/pair-phone</code> instead.
        </div>
      </div>
    </Modal>
  );
}
