                                                                      
                                                                             
                                              
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Plus, Trash2, FolderOpen, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                       
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

export function TrustedFoldersModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const [folders, setFolders] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
                                                                             
                                                                                
                                                                          
                                           
    try {
      const list = await window.api.trust.list();
      setFolders(list);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load trusted folders.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setLoaded(false);
      setRemoving(null);
      refresh();
    }
  }, [open, refresh]);

  async function add() {
    setAdding(true);
    setActionError(null);
    try {
      const p = await window.api.trust.add();
      if (p) await refresh();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  }

  async function remove(p: string) {
    if (!(await ask.confirm(`Untrust "${p}"?`, { okLabel: 'Untrust', danger: true }))) return;
    setRemoving(p);
    setActionError(null);
    try {
      await window.api.trust.remove(p);
      await refresh();
    } catch (e) {
      setActionError(`Untrust failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Trusted folders"
      icon={<ShieldCheck size={15} className="text-accent" />}
      footer={
        <button
          onClick={add}
          disabled={adding}
          className="h-8 px-3 rounded-lg flex items-center gap-1.5 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition-colors disabled:opacity-50"
        >
          {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
          Add folder
        </button>
      }
    >
      <div className="flex flex-col gap-4">
        {actionError && (
          <div className="text-[11px] text-danger border border-danger/25 bg-danger/10 rounded-lg px-3 py-2">
            {actionError}
          </div>
        )}
        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading folders…
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-2xl bg-danger/10 border border-danger/20 flex items-center justify-center">
              <ShieldCheck size={20} className="text-danger" />
            </div>
            <p className="text-sm font-medium text-text-primary">Couldn't load trusted folders</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              {loadError} The current list is unknown, so approval prompts still apply. Retry to confirm.
            </p>
            <button
              onClick={() => { setLoaded(false); refresh(); }}
              className="mt-1 h-7 px-3 rounded-lg bg-bg-elevated hover:bg-bg-hover border border-border-subtle text-xs font-medium text-text-secondary transition-colors"
            >
              Retry
            </button>
          </div>
        ) : folders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <ShieldCheck size={20} className="text-accent" />
            </div>
            <p className="text-sm font-medium text-text-primary">No trusted folders yet</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Add one with <span className="text-text-secondary font-medium">Add folder</span> below. Agent tools
              that run inside a trusted folder skip the per-call approval prompt.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <MicroLabel>Trusted folders</MicroLabel>
              <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                {folders.length}
              </span>
            </div>
            {folders.map((p) => (
              <div
                key={p}
                className="group rounded-xl border border-border-subtle hover:border-border bg-bg-panel px-3.5 py-3 flex items-center gap-3 transition-all animate-fade-in hover:shadow-e2"
              >
                <span
                  className="h-8 w-8 rounded-lg bg-success/10 border border-success/30 text-success flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <FolderOpen size={14} />
                </span>
                <span className="text-xs font-mono text-text-secondary truncate flex-1 min-w-0" title={p}>
                  {p}
                </span>
                <button
                  onClick={() => remove(p)}
                  disabled={!!removing}
                  className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40 disabled:pointer-events-none opacity-70 group-hover:opacity-100"
                  title="Untrust folder"
                  aria-label={`Untrust ${p}`}
                >
                  {removing === p ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3">
          Tools that touch files inside a trusted folder are auto-allowed without an approval prompt. Only trust
          folders you control.
        </p>
      </div>
    </Modal>
  );
}
