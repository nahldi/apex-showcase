                                                                           
                                                                              
                                                                              
                                                                             
import { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Plus,
  Play,
  Square,
  Trash2,
  Pencil,
  FolderOpen,
  ExternalLink,
  Terminal as TerminalIcon,
  Check,
  Loader2,
  AlertCircle,
  X,
} from 'lucide-react';
import { Modal, Button, Input, focusRing } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { nanoid } from 'nanoid';
import type { SavedApp } from '../types';
import { useSessions } from '../stores/sessions';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                       
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

export function AppLauncherModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { sessions, activeId, updateSession } = useSessions();
  const session = sessions.find((s) => s.id === activeId);
  const [apps, setApps] = useState<SavedApp[]>([]);
  const [running, setRunning] = useState<Awaited<ReturnType<typeof window.api.apps.list>>>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<SavedApp | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [activeLogs, setActiveLogs] = useState<Record<string, string>>({});
  const [globalErr, setGlobalErr] = useState('');
  const [pickerPending, setPickerPending] = useState(false);
  const pickerPendingRef = useRef(false);
  const logCleanupRef = useRef<Array<() => void>>([]);

  async function refresh() {
                                                                        
                                 
    try {
      const saved = await window.api.apps.savedList();
      setApps(saved.apps || []);
      setRunning(await window.api.apps.list());
      setGlobalErr('');
    } catch (e) {
      setGlobalErr(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (open) {
      setLoaded(false);
      setErrors({});
      setGlobalErr('');
      refresh().finally(() => setLoaded(true));
    }
    return () => {
      logCleanupRef.current.forEach((f) => f());
      logCleanupRef.current = [];
    };
  }, [open]);

  function clearError(id: string) {
    setErrors((cur) => {
      const next = { ...cur };
      delete next[id];
      return next;
    });
  }

  async function detect(cwd: string): Promise<SavedApp | null> {
    if (!cwd) return null;
    const d = await window.api.apps.detect(cwd);
    if (!d.commands.length) return null;
    return {
      id: nanoid(),
      name: cwd.split(/[/\\]/).pop() || 'app',
      cwd,
      command: d.commands[0].cmd,
      type: d.type,
      framework: d.framework,
    };
  }

  async function pickWorkspaceOnce(): Promise<string | null> {
    if (pickerPendingRef.current) return null;
    pickerPendingRef.current = true;
    setPickerPending(true);
    try {
      return await window.api.workspace.pick();
    } catch (cause) {
      setGlobalErr(`Could not open the folder picker: ${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    } finally {
      pickerPendingRef.current = false;
      setPickerPending(false);
    }
  }

  async function newViaDir() {
    const dir = await pickWorkspaceOnce();
    if (!dir) return;
    try {
      const detected = await detect(dir);
      setEditing(detected || { id: nanoid(), name: dir.split(/[/\\]/).pop() || 'app', cwd: dir, command: 'npm run dev' });
    } catch (cause) {
      setGlobalErr(`Could not inspect that folder: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

                                                                                
                                                                                
  async function persistApps(next: SavedApp[]): Promise<boolean> {
    const prev = apps;
    setApps(next);
    try {
      await window.api.apps.saveList({ apps: next });
      return true;
    } catch (e) {
      setApps(prev);
      setGlobalErr(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  async function save(a: SavedApp) {
    const next = apps.find((x) => x.id === a.id)
      ? apps.map((x) => (x.id === a.id ? a : x))
      : [...apps, a];
    if (await persistApps(next)) setEditing(null);                                   
  }

  async function remove(id: string) {
    if (!(await ask.confirm('Delete saved app?', { okLabel: 'Delete', danger: true }))) return;
    await persistApps(apps.filter((a) => a.id !== id));
  }

  async function launch(a: SavedApp) {
    setBusy((b) => ({ ...b, [a.id]: true }));
    clearError(a.id);
    const offLog = window.api.apps.onLog(a.id, (text) => {
      setActiveLogs((cur) => ({ ...cur, [a.id]: ((cur[a.id] || '') + text).slice(-2000) }));
    });
    const offReady = window.api.apps.onReady(a.id, (info) => {
      setRunning((cur) => [
        ...cur.filter((r) => r.id !== a.id),
        { id: a.id, cwd: a.cwd, url: info.url, port: info.port, startedAt: Date.now() },
      ]);
      setBusy((b) => ({ ...b, [a.id]: false }));
      if (session && info.url) {
        const tabs = (session.previewTabs || []).slice();
        if (!tabs.includes(info.url)) tabs.push(info.url);
        updateSession(session.id, { previewTabs: tabs, previewUrl: info.url });
      }
    });
                                                                            
                                                                        
                                                                                
                                                                             
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      try { offLog(); } catch {}
      try { offReady(); } catch {}
      try { offExit(); } catch {}
      logCleanupRef.current = logCleanupRef.current.filter((f) => f !== cleanup);
    };
    const offExit = window.api.apps.onExit(a.id, () => {
      setRunning((cur) => cur.filter((r) => r.id !== a.id));
      setBusy((b) => ({ ...b, [a.id]: false }));
      cleanup();
    });
    logCleanupRef.current.push(cleanup);
    try {
                                                                             
                                                                              
      const r = await window.api.apps.spawn(a.id, a.cwd, a.command);
      if (!r.ok) {
        setBusy((b) => ({ ...b, [a.id]: false }));
        setErrors((cur) => ({ ...cur, [a.id]: 'Launch failed. Check the command and working directory, then see Output below.' }));
        cleanup();                                                                
      } else if (r.alreadyRunning) {
        setBusy((b) => ({ ...b, [a.id]: false }));
        cleanup();                                                            
      }
    } catch (e) {
      setBusy((b) => ({ ...b, [a.id]: false }));
      setErrors((cur) => ({ ...cur, [a.id]: e instanceof Error ? e.message : String(e) }));
      cleanup();                                                              
    }
    await refresh();
  }

  async function stop(id: string) {
    try {
      await window.api.apps.stop(id);
    } catch (e) {
      setErrors((cur) => ({ ...cur, [id]: e instanceof Error ? e.message : String(e) }));
    }
    await refresh();
  }

  function openInBrowser(url: string) {
    if (session) {
      const tabs = (session.previewTabs || []).slice();
      if (!tabs.includes(url)) tabs.push(url);
      updateSession(session.id, { previewTabs: tabs, previewUrl: url });
    }
    onClose();
  }

  if (editing) {
    const isExisting = apps.some((x) => x.id === editing.id);
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={isExisting ? 'Edit app' : 'New app'}
        icon={<AppWindow size={15} className="text-accent" />}
        size="md"
        disableBackdropClose
        footer={
          <div className="flex items-center gap-2">
            {globalErr && <span className="text-[11px] text-danger mr-auto min-w-0 truncate">{globalErr}</span>}
            <Button variant="ghost" size="sm" onClick={() => { setGlobalErr(''); setEditing(null); }}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => save(editing)}
              disabled={!editing.name.trim() || !editing.cwd.trim() || !editing.command.trim()}
              leftIcon={<Check size={12} />}
            >
              {isExisting ? 'Save changes' : 'Add app'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Input
            label={<MicroLabel>Name</MicroLabel>}
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            placeholder="my-app"
          />
          <div className="flex flex-col gap-1.5">
            <MicroLabel>Working directory</MicroLabel>
            <div className="flex gap-1.5">
              <div className="flex-1">
                <Input
                  value={editing.cwd}
                  onChange={(e) => setEditing({ ...editing, cwd: e.target.value })}
                  placeholder="C:\\path\\to\\project"
                  className="font-mono text-xs"
                />
              </div>
              <button
                disabled={pickerPending}
                aria-busy={pickerPending}
                onClick={async () => {
                  const d = await pickWorkspaceOnce();
                  if (d) {
                    try {
                      const det = await window.api.apps.detect(d);
                      setEditing({
                        ...editing,
                        cwd: d,
                        name: editing.name || d.split(/[/\\]/).pop() || 'app',
                        command: det.commands[0]?.cmd || editing.command || 'npm run dev',
                        type: det.type,
                        framework: det.framework,
                      });
                    } catch (cause) {
                      setGlobalErr(`Could not inspect that folder: ${cause instanceof Error ? cause.message : String(cause)}`);
                    }
                  }
                }}
                className={`h-9 w-9 shrink-0 rounded-md bg-bg-elevated hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary transition-colors flex items-center justify-center ${focusRing}`}
                title="Browse for a folder (re-detects the launch command)"
                aria-label="Browse for a folder"
              >
                <FolderOpen size={13} />
              </button>
            </div>
          </div>
          <Input
            label={<MicroLabel>Launch command</MicroLabel>}
            value={editing.command}
            onChange={(e) => setEditing({ ...editing, command: e.target.value })}
            placeholder="npm run dev"
            className="font-mono text-xs"
          />
          {editing.framework && (
            <p className="text-[11px] text-text-muted">
              Detected <span className="text-text-secondary font-medium">{editing.type}</span> /{' '}
              <span className="text-text-secondary font-medium">{editing.framework}</span> in this folder.
            </p>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Apps"
      icon={<AppWindow size={15} className="text-accent" />}
      size="lg"
      footer={
        <Button variant="primary" size="sm" onClick={newViaDir} disabled={pickerPending} loading={pickerPending} leftIcon={<Plus size={12} />}>
          Add from folder
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {globalErr && (
          <div className="text-[11px] text-danger border border-danger/25 bg-danger/10 rounded-lg px-3 py-2">
            {globalErr}
          </div>
        )}
        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading apps…
          </div>
        ) : (
          <>
            {apps.length === 0 && running.length === 0 && !globalErr && (
              <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
                <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                  <AppWindow size={20} className="text-accent" />
                </div>
                <p className="text-sm font-medium text-text-primary">No apps yet</p>
                <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                  Add a project folder with <span className="text-text-secondary font-medium">Add from folder</span>{' '}
                  below. The launch command is detected from package.json, and the dev server previews in the
                  browser pane.
                </p>
              </div>
            )}

            {running.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Running</MicroLabel>
                  <span className="h-4 px-1.5 rounded-full bg-success/10 border border-success/30 text-[10px] text-success flex items-center justify-center tabular-nums">
                    {running.length}
                  </span>
                </div>
                {running.map((r) => {
                  const meta = apps.find((a) => a.id === r.id);
                  const name = meta?.name || r.id;
                  return (
                    <div
                      key={r.id}
                      className="rounded-xl bg-bg-panel border border-success/30 px-3.5 py-3 flex items-center gap-3 animate-fade-in"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse shrink-0" aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-semibold text-text-primary truncate">{name}</div>
                        <div className="text-[11px] text-text-tertiary font-mono truncate">
                          {r.url || `port ${r.port || '…'}`}
                        </div>
                      </div>
                      {r.url && (
                        <button
                          onClick={() => openInBrowser(r.url!)}
                          title="Open in the browser pane"
                          className="h-7 px-2.5 rounded-md flex items-center gap-1 bg-accent/15 hover:bg-accent/25 text-accent text-[11px] font-semibold transition-colors shrink-0"
                        >
                          <ExternalLink size={11} />
                          Preview
                        </button>
                      )}
                      <button
                        onClick={() => stop(r.id)}
                        title="Stop"
                        aria-label={`Stop ${name}`}
                        className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors shrink-0"
                      >
                        <Square size={11} fill="currentColor" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {apps.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Saved</MicroLabel>
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {apps.length}
                  </span>
                </div>
                {apps.map((a) => {
                  const isRunning = running.some((r) => r.id === a.id);
                  const isBusy = !!busy[a.id];
                  const log = activeLogs[a.id];
                  const err = errors[a.id];
                  return (
                    <div
                      key={a.id}
                      className="group rounded-xl bg-bg-panel border border-border-subtle hover:border-border transition-all animate-fade-in hover:shadow-e2"
                    >
                      <div className="flex items-center gap-3 px-3.5 py-3">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${isRunning ? 'bg-success' : 'bg-text-muted'}`}
                          aria-hidden="true"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-text-primary truncate">{a.name}</div>
                          <div className="text-[11px] text-text-tertiary font-mono truncate">
                            {a.command} <span className="text-text-muted">· {a.cwd}</span>
                          </div>
                        </div>
                        {!isRunning ? (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => launch(a)}
                            disabled={isBusy}
                            loading={isBusy}
                            leftIcon={<Play size={11} fill="currentColor" />}
                            className="shrink-0"
                          >
                            {isBusy ? 'Starting…' : 'Launch'}
                          </Button>
                        ) : (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => stop(a.id)}
                            leftIcon={<Square size={11} fill="currentColor" />}
                            className="shrink-0"
                          >
                            Stop
                          </Button>
                        )}
                        <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => setEditing(a)}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors"
                            title="Edit"
                            aria-label={`Edit ${a.name}`}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => remove(a.id)}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                            title="Delete"
                            aria-label={`Delete ${a.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {err && (
                        <div className="mx-3.5 mb-3 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 text-danger px-2.5 py-1.5 text-[11px] break-words animate-fade-in">
                          <AlertCircle size={12} className="mt-0.5 shrink-0" />
                          <span className="flex-1 min-w-0">{err}</span>
                          <button
                            onClick={() => clearError(a.id)}
                            className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                            aria-label="Dismiss error"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )}

                      {log && (
                        <details className="px-3.5 pb-3">
                          <summary className="cursor-pointer text-[10px] text-text-tertiary hover:text-text-primary transition-colors flex items-center gap-1.5 select-none">
                            <TerminalIcon size={10} /> Output
                          </summary>
                          <pre className="mt-1.5 text-[10px] font-mono bg-bg-base border border-border-subtle rounded-md p-2 max-h-32 overflow-auto whitespace-pre-wrap text-text-secondary">
                            {log}
                          </pre>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        <p className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3">
          The spawned process's output is watched for a port ("localhost:1234"); once one appears, the URL
          auto-loads in the browser pane.
        </p>
      </div>
    </Modal>
  );
}
