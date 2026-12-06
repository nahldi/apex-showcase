import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  MessageSquarePlus,
  Pin,
  Plus,
  Power,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import { Modal } from './Modal';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { Button } from './ui';
import { focusRing } from './ui/cn';
import type { AgentTerminal, TerminalDataEvent, TerminalExitEvent } from '../types';
import { resolveTerminalSelection } from '../lib/terminalSelection';

                                                                            
                                                                           
                                                                          
type TerminalType = import('@xterm/xterm').Terminal;
type FitAddonType = import('@xterm/addon-fit').FitAddon;

interface Props {
  open: boolean;
  onClose: () => void;
  requestedId?: string | null;
}

function shellLabel(shell: AgentTerminal['shell']): string {
  return shell === 'powershell' ? 'PowerShell' : 'CMD';
}

function safeTerminals(value: unknown): AgentTerminal[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AgentTerminal => (
    !!item
    && typeof item.id === 'string'
    && typeof item.name === 'string'
    && (item.shell === 'cmd' || item.shell === 'powershell')
  ));
}

export function TerminalModal({ open, onClose, requestedId }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<TerminalType | null>(null);
  const fitRef = useRef<FitAddonType | null>(null);
  const activeIdRef = useRef('');
  const requestedIdRef = useRef(requestedId);
  requestedIdRef.current = requestedId;
  const refreshGenerationRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);

  const [terminals, setTerminals] = useState<AgentTerminal[]>([]);
  const [activeId, setActiveId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [attachError, setAttachError] = useState('');
  const [menuSel, setMenuSel] = useState('');
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  const mergeTerminal = useCallback((terminal?: AgentTerminal) => {
    if (!terminal?.id) return;
    setTerminals((current) => {
      const found = current.findIndex((item) => item.id === terminal.id);
      if (found < 0) return [...current, terminal];
      const next = [...current];
      next[found] = terminal;
      return next;
    });
  }, []);

  const refresh = useCallback((): Promise<void> => {
    refreshGenerationRef.current += 1;
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }
    let task!: Promise<void>;
    task = (async () => {
      do {
        refreshQueuedRef.current = false;
        const generation = refreshGenerationRef.current;
        setLoading(true);
        try {
          const list = safeTerminals(await window.api.terminal.list());
          if (refreshGenerationRef.current !== generation) continue;
          setTerminals(list);
          const selection = resolveTerminalSelection(list, activeIdRef.current, requestedIdRef.current);
          setAttachError(selection.missingRequestedId ? `Terminal ${selection.missingRequestedId} is no longer available.` : '');
          setActiveId(selection.id);
        } catch (error) {
          if (refreshGenerationRef.current === generation) {
            setAttachError(error instanceof Error ? error.message : String(error));
          }
        } finally {
          if (refreshGenerationRef.current === generation && !refreshQueuedRef.current) setLoading(false);
        }
      } while (refreshQueuedRef.current);
    })().finally(() => {
      if (refreshInFlightRef.current === task) refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = task;
    return task;
  }, []);

                                                                               
                                                                              
  useEffect(() => {
    refreshGenerationRef.current += 1;
    refreshQueuedRef.current = false;
    if (!open) return;
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 3000);
    return () => {
      clearInterval(timer);
      refreshGenerationRef.current += 1;
      refreshQueuedRef.current = false;
    };
  }, [open, refresh, requestedId]);

                                                                           
                                                                             
  useEffect(() => {
    if (!open || !activeId) return;
    let cancelled = false;
    let ready = false;
    let lastSeq = -1;
    let exitSeen = false;
    const pendingData: TerminalDataEvent[] = [];
    const pendingExit: TerminalExitEvent[] = [];
    const cleanups: Array<() => void> = [];

    const writeData = (event: TerminalDataEvent) => {
      if (event.seq <= lastSeq) return;
      lastSeq = event.seq;
      termRef.current?.write(event.data);
    };
    const writeExit = (event: TerminalExitEvent) => {
      if (exitSeen) return;
      if (typeof event.seq === 'number' && event.seq <= lastSeq) return;
      if (typeof event.seq === 'number') lastSeq = event.seq;
      exitSeen = true;
      const code = event.code == null ? 'unknown' : String(event.code);
      termRef.current?.write(`\r\n\x1b[2m[process exited with code ${code}]\x1b[0m\r\n`);
      setTerminals((current) => current.map((terminal) => (
        terminal.id === event.id ? { ...terminal, status: 'exited', exitCode: event.code, attached: false } : terminal
      )));
    };

    (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
        import('@xterm/addon-web-links'),
        import(/* @vite-ignore */ '@xterm/xterm/css/xterm.css' as any).catch(() => {}),
      ]);
      for (let i = 0; i < 40 && !cancelled && !containerRef.current; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (cancelled || !containerRef.current) return;

      const css = getComputedStyle(document.documentElement);
      const token = (name: string) => css.getPropertyValue(name).trim();
      const terminal = new Terminal({
        fontFamily: 'JetBrains Mono, Consolas, monospace',
        fontSize: 12.5,
        cursorBlink: true,
        scrollback: 5000,
        convertEol: true,
        theme: {
          background: token('--bg-base'),
          foreground: token('--text-primary'),
          cursor: token('--accent'),
          black: token('--bg-overlay'),
          red: token('--danger'),
          green: token('--success'),
          yellow: token('--warn'),
          blue: token('--accent'),
          magenta: token('--accent-hover'),
          cyan: token('--accent-strong'),
          white: token('--text-secondary'),
          brightBlack: token('--text-muted'),
          brightRed: token('--danger'),
          brightGreen: token('--success'),
          brightYellow: token('--warn'),
          brightBlue: token('--accent-hover'),
          brightMagenta: token('--accent'),
          brightCyan: token('--accent-strong'),
          brightWhite: token('--text-primary'),
        },
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.loadAddon(new WebLinksAddon());
      terminal.open(containerRef.current);
      fit.fit();
      termRef.current = terminal;
      fitRef.current = fit;

      const offData = window.api.terminal.onData((event) => {
        if (!event || event.id !== activeId) return;
        if (!ready) pendingData.push(event);
        else writeData(event);
      });
      const offExit = window.api.terminal.onExit((event) => {
        if (!event || event.id !== activeId) return;
        if (!ready) pendingExit.push(event);
        else writeExit(event);
      });
      cleanups.push(offData, offExit);

      const input = terminal.onData((data) => { void window.api.terminal.input(activeId, data); });
      cleanups.push(() => input.dispose());

      const resize = () => {
        try {
          fit.fit();
          void window.api.terminal.resize(activeId, terminal.cols, terminal.rows);
        } catch {}
      };
      window.addEventListener('resize', resize);
      cleanups.push(() => window.removeEventListener('resize', resize));

      const attached = await window.api.terminal.attach(activeId);
      if (cancelled) return;
      if (!attached?.ok) throw new Error(attached?.error || 'Terminal attach failed');

      terminal.write(attached.snapshotAnsi || '');
      const snapshotSeq = Number.isFinite(attached.snapshotSeq) ? attached.snapshotSeq : -1;
      lastSeq = snapshotSeq;
      ready = true;
      for (const event of pendingData.sort((a, b) => a.seq - b.seq)) {
        if (event.seq <= snapshotSeq) continue;
        writeData(event);
      }
      for (const event of pendingExit) writeExit(event);
      mergeTerminal(attached.terminal ? { ...attached.terminal, attached: true } : undefined);
      setAttachError('');
      setTimeout(resize, 0);
      terminal.focus();
    })().catch((error) => {
      if (!cancelled) setAttachError(error instanceof Error ? error.message : String(error));
    });

    return () => {
      cancelled = true;
      for (const cleanup of cleanups) {
        try { cleanup(); } catch {}
      }
      const current = termRef.current;
      if (current) {
        try { current.dispose(); } catch {}
      }
      termRef.current = null;
      fitRef.current = null;
      void window.api.terminal.detach(activeId).catch(() => {});
    };
  }, [activeId, mergeTerminal, open]);

  const createTerminal = useCallback(async (shell: AgentTerminal['shell']) => {
    setBusyAction(`create:${shell}`);
    setAttachError('');
    try {
      const result = await window.api.terminal.create({ shell });
      if (!result?.ok || !result.terminal) throw new Error(result?.error || `Could not start ${shellLabel(shell)}`);
      mergeTerminal(result.terminal);
      setActiveId(result.terminal.id);
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyAction(null);
    }
  }, [mergeTerminal]);

  const closeTerminal = useCallback(async (id: string) => {
    setBusyAction(`close:${id}`);
    try {
      const result = await window.api.terminal.close(id);
      if (!result?.ok) throw new Error(result?.error || 'Could not close terminal');
      setTerminals((current) => {
        const next = current.filter((terminal) => terminal.id !== id);
        if (activeIdRef.current === id) setActiveId(next[0]?.id || '');
        return next;
      });
      setConfirmCloseId(null);
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyAction(null);
    }
  }, []);

  const interruptTerminal = useCallback(async (id: string) => {
    setBusyAction(`interrupt:${id}`);
    try {
      const result = await window.api.terminal.interrupt(id);
      if (!result?.ok) throw new Error(result?.error || 'Interrupt failed');
      mergeTerminal(result.terminal);
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyAction(null);
    }
  }, [mergeTerminal]);

  const pinTerminal = useCallback(async (terminal: AgentTerminal) => {
    setBusyAction(`pin:${terminal.id}`);
    try {
      const result = await window.api.terminal.pin(terminal.id, !terminal.pinned);
      if (!result?.ok) throw new Error(result?.error || 'Pin update failed');
      mergeTerminal(result.terminal || { ...terminal, pinned: !terminal.pinned });
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyAction(null);
    }
  }, [mergeTerminal]);

  const termMenuItems: CtxItem[] = [
    {
      label: 'Copy',
      icon: <Copy size={13} />,
      disabled: !menuSel,
      hint: 'Ctrl+C',
      onClick: () => { if (menuSel) void window.api.clipboard.writeText(menuSel); },
    },
    {
      label: 'Paste',
      icon: <ClipboardPaste size={13} />,
      hint: 'Ctrl+V',
      onClick: async () => {
        const text = await window.api.clipboard.readText().catch(() => '');
        if (text && activeIdRef.current) void window.api.terminal.input(activeIdRef.current, text);
      },
    },
    { separator: true, label: '' },
    {
      label: 'Attach selection to chat',
      icon: <MessageSquarePlus size={13} />,
      disabled: !menuSel,
      onClick: () => {
        if (!menuSel) return;
        const when = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        window.dispatchEvent(new CustomEvent('cab:attach-text-to-chat', {
          detail: { text: menuSel, name: `Terminal selection - ${when}` },
        }));
      },
    },
  ];

  const activeTerminal = terminals.find((terminal) => terminal.id === activeId);
  const closeCandidate = terminals.find((terminal) => terminal.id === confirmCloseId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Terminal"
      icon={<TerminalIcon size={15} className="text-accent" />}
      size="lg"
    >
      <div className="overflow-hidden rounded-xl border border-border-subtle bg-bg-base shadow-e1">
        <div className="flex min-h-10 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 py-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {terminals.map((terminal) => {
              const active = terminal.id === activeId;
              return (
                <div
                  key={terminal.id}
                  className={`group inline-flex h-7 min-w-0 max-w-44 items-center rounded-md border transition-colors ${
                    active
                      ? 'border-accent/40 bg-accent/15 text-accent'
                      : 'border-border-subtle bg-bg-input text-text-tertiary hover:border-border hover:text-text-primary'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => { setConfirmCloseId(null); setActiveId(terminal.id); }}
                    className={`inline-flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 ${focusRing}`}
                    title={`${terminal.name} - ${shellLabel(terminal.shell)}`}
                    aria-label={`Open terminal ${terminal.name}`}
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${terminal.status === 'running' ? 'bg-success' : 'bg-text-muted'}`} aria-hidden />
                    <span className="truncate text-[11px] font-medium">{terminal.name}</span>
                    {terminal.pinned && <Pin size={9} className="shrink-0" aria-label="Pinned" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCloseId(terminal.id)}
                    className={`inline-flex h-full items-center px-1.5 text-text-muted hover:text-danger ${focusRing}`}
                    aria-label={`Close ${terminal.name}`}
                    title={`Close ${terminal.name}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })}
            {loading && <span className="px-2 text-[10px] text-text-muted">Refreshing...</span>}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Plus size={12} />}
              loading={busyAction === 'create:powershell'}
              onClick={() => void createTerminal('powershell')}
            >
              PowerShell
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={busyAction === 'create:cmd'}
              onClick={() => void createTerminal('cmd')}
            >
              CMD
            </Button>
          </div>
        </div>

        {activeTerminal && (
          <div className="flex h-8 items-center gap-2 border-b border-border-subtle bg-bg-panel px-3 text-[10.5px] text-text-muted">
            <span className="min-w-0 flex-1 truncate font-mono" title={activeTerminal.cwd || activeTerminal.name}>
              {activeTerminal.cwd || activeTerminal.name}
            </span>
            <span className="shrink-0 tabular-nums">PID {activeTerminal.pid ?? '-'}</span>
            <span className="shrink-0">{activeTerminal.attached ? 'attached' : activeTerminal.status}</span>
            <button
              type="button"
              onClick={() => void pinTerminal(activeTerminal)}
              disabled={busyAction === `pin:${activeTerminal.id}`}
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-bg-hover hover:text-text-primary disabled:opacity-50 ${focusRing}`}
              aria-label={activeTerminal.pinned ? 'Unpin terminal' : 'Pin terminal'}
              aria-pressed={activeTerminal.pinned}
              title={activeTerminal.pinned ? 'Unpin terminal' : 'Pin terminal'}
            >
              <Pin size={12} className={activeTerminal.pinned ? 'text-accent' : ''} />
            </button>
            <button
              type="button"
              onClick={() => void interruptTerminal(activeTerminal.id)}
              disabled={activeTerminal.status !== 'running' || busyAction === `interrupt:${activeTerminal.id}`}
              className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-warn hover:bg-bg-hover disabled:opacity-40 ${focusRing}`}
              aria-label="Interrupt terminal"
              title="Interrupt terminal"
            >
              <Square size={11} />
            </button>
          </div>
        )}

        {confirmCloseId && closeCandidate && (
          <div className="flex items-center gap-2 border-b border-danger/30 bg-danger/10 px-3 py-2" role="alert">
            <Power size={13} className="shrink-0 text-danger" />
            <p className="min-w-0 flex-1 text-[11px] text-text-secondary">
              Stop {closeCandidate.name}? Its process and running command will end.
            </p>
            <Button size="sm" variant="ghost" onClick={() => setConfirmCloseId(null)}>Keep running</Button>
            <Button
              size="sm"
              variant="danger"
              loading={busyAction === `close:${closeCandidate.id}`}
              onClick={() => void closeTerminal(closeCandidate.id)}
            >
              Stop terminal
            </Button>
          </div>
        )}

        {attachError && (
          <div className="border-b border-danger/30 bg-danger/10 px-3 py-2 text-[11px] text-danger" role="alert">
            {attachError}
          </div>
        )}

        {activeId ? (
          <ContextMenu items={termMenuItems}>
            {(openCtx) => (
              <div
                ref={containerRef}
                className="h-[60vh] p-2"
                aria-label={`Terminal view ${activeTerminal?.name || activeId}`}
                onContextMenu={(event) => {
                  try { setMenuSel(termRef.current?.getSelection() || ''); } catch { setMenuSel(''); }
                  openCtx(event);
                }}
              />
            )}
          </ContextMenu>
        ) : (
          <div className="flex h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
            <TerminalIcon size={24} className="text-text-tertiary" />
            <div className="max-w-sm">
              <h3 className="text-sm font-semibold text-text-primary">No terminal running</h3>
              <p className="mt-2 text-xs leading-relaxed text-text-tertiary">
                Start PowerShell or CMD here. The same process stays available to you and your agents when this window is closed.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus size={13} />}
                loading={busyAction === 'create:powershell'}
                onClick={() => void createTerminal('powershell')}
              >
                New PowerShell
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busyAction === 'create:cmd'}
                onClick={() => void createTerminal('cmd')}
              >
                New CMD
              </Button>
            </div>
          </div>
        )}
      </div>

      <p className="mt-3 border-t border-border-subtle pt-3 text-[11px] leading-relaxed text-text-muted">
        Closing this dialog only detaches the view. Use Stop terminal to end the process. Right-click output to copy, paste, or attach a selection to chat.
      </p>
    </Modal>
  );
}
