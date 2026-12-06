                                                                              
                                                                          
                                                                             
                                                                        
import { useEffect, useState } from 'react';
import {
  Puzzle,
  Plus,
  Trash2,
  FolderOpen,
  AlertCircle,
  ExternalLink,
  Info,
  Check,
  X,
} from 'lucide-react';
import { Badge, Button, EmptyState, Input, Modal, Spinner } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import type { ExtensionRuntimeState } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface ExtensionItem {
  id: string;
  name: string;
  version?: string;
  dir: string;
  state: ExtensionRuntimeState;
  source: 'web_store' | 'signed_package' | 'unpacked_developer' | 'legacy';
  requestedApis: string[];
  unsupportedApis: string[];
  unknownApis: string[];
  reasons: string[];
}

const statePresentation: Record<ExtensionRuntimeState, { label: string; variant: 'neutral' | 'accent' | 'success' | 'warn' | 'danger' }> = {
  downloaded: { label: 'Downloaded', variant: 'neutral' },
  verified: { label: 'Verified', variant: 'accent' },
  staged: { label: 'Staged', variant: 'neutral' },
  starting: { label: 'Starting', variant: 'accent' },
  ready: { label: 'Ready', variant: 'success' },
  partial: { label: 'Partial', variant: 'warn' },
  unsupported: { label: 'Unsupported', variant: 'danger' },
  failed: { label: 'Failed', variant: 'danger' },
};

                                                                               
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                            
                                                                               
function ExtGlyph({ name }: { name: string }) {
  const letter = (name || '').trim().charAt(0).toUpperCase();
  return (
    <span
      className="h-10 w-10 rounded-xl bg-accent/10 border border-accent/20 text-accent flex items-center justify-center font-bold text-base shrink-0 select-none"
      aria-hidden="true"
    >
      {letter || <Puzzle size={16} />}
    </span>
  );
}

export function BrowserExtensionsModal({ open, onClose }: Props) {
  const [items, setItems] = useState<ExtensionItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);                     
  const [cwsInput, setCwsInput] = useState('');                                     
  const [cwsBusy, setCwsBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);                
  const ask = usePrompt();

  async function refresh() {
    try {
      setItems(await window.api.browser.listExtensions());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }

                                                                          
                                                         
  useEffect(() => {
    if (open) {
      setError(null);
      setNotice(null);
      setRemoving(null);
      setLoaded(false);
      refresh();
    }
  }, [open]);

  async function install(kind: 'unpacked' | 'package') {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = kind === 'unpacked'
        ? await window.api.browser.installUnpackedExtension()
        : await window.api.browser.installExtensionPackage();
      if (!r.ok && r.error && r.error !== 'cancelled') {
        setError(r.error);
      } else if (r.ok) {
        const status = statePresentation[r.state]?.label || r.state;
        setNotice(`${r.name || 'Extension'}${r.version ? ` v${r.version}` : ''} installed. Runtime status: ${status}.`);
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

                                                                                
                                                                                
                                                                               
  async function installFromStore() {
    const m = cwsInput.trim().match(/([a-p]{32})/);
    if (!m) {
      setError('Paste a Chrome Web Store link (or the 32-character extension ID). Example: chromewebstore.google.com/detail/phantom/bfnaelmomeimhlpmgjnjophhpkkoljpa');
      return;
    }
    setCwsBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await window.api.browser.installFromWebStore(m[1]);
      if (!r.ok) {
        setError(r.error || 'Could not install from the Chrome Web Store.');
      } else {
        const status = statePresentation[r.state]?.label || r.state;
        setNotice(`${r.name || 'Extension'}${r.version ? ` v${r.version}` : ''} installed. Runtime status: ${status}.`);
        setCwsInput('');
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCwsBusy(false);
    }
  }

  async function remove(id: string, name: string) {
    const ok = await ask.confirm(`Remove extension "${name}"? Its data + files are deleted.`, {
      okLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    setRemoving(id);
    setNotice(null);
    try {
      const r = await window.api.browser.removeExtension(id);
      if (!r.ok && r.error) setError(r.error);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Browser extensions"
      icon={<Puzzle size={15} className="text-accent" />}
      size="lg"
      footer={
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.api.browser.openExtensionsDir()}
            title="Open the managed extensions folder on disk"
            leftIcon={<FolderOpen size={12} />}
          >
            Open folder
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void install('unpacked')}
            disabled={busy}
            loading={busy}
            title="Pick an unpacked developer extension folder"
            leftIcon={<FolderOpen size={12} />}
          >
            Load unpacked
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void install('package')}
            disabled={busy}
            loading={busy}
            title="Pick a signed CRX extension package"
            leftIcon={<Plus size={12} />}
          >
            Install CRX
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {                                       }
        <div className="flex flex-col gap-2.5">
          <p className="text-sm text-text-secondary leading-relaxed">
            Install a signed Chrome Web Store package or load an unpacked developer folder into Apex's
            persistent browser session. Apex verifies the package, checks requested APIs, and reports the
            measured runtime state.
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-panel px-3 py-2 text-[11px] text-text-tertiary">
            <Info size={14} className="text-accent shrink-0" />
            <span>
              Ready means the extension started and its requested APIs are supported. Partial and Unsupported
              states explain what is missing. Browser VPN routing belongs to the Browser route control, not an
              inert extension badge. Agents can inspect status via{' '}
              <code className="font-mono bg-bg-input px-1 rounded">browser_list_extensions</code>.
            </span>
          </div>
        </div>

        {                                                                   }
        <div className="flex flex-col gap-2 rounded-xl border border-accent/25 bg-accent/[0.04] p-3.5">
          <div className="flex items-center gap-2">
            <Puzzle size={14} className="text-accent shrink-0" />
            <MicroLabel>Install from the Chrome Web Store</MicroLabel>
          </div>
          <p className="text-[11px] text-text-tertiary leading-snug">
            Paste a store link or extension ID. Apex streams the signed CRX through the browser session, verifies
            it, then activates it only when its required APIs are supported.
          </p>
          <div className="flex items-center gap-2">
            <Input
              value={cwsInput}
              onChange={(e) => setCwsInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !cwsBusy) void installFromStore(); }}
              placeholder="chromewebstore.google.com/detail/... or 32-char ID"
              spellCheck={false}
              className="flex-1 min-w-0"
              aria-label="Chrome Web Store link or extension ID"
            />
            <Button
              variant="primary"
              size="md"
              onClick={() => void installFromStore()}
              disabled={cwsBusy || !cwsInput.trim()}
              loading={cwsBusy}
              leftIcon={<Plus size={13} />}
              className="shrink-0"
            >
              Add
            </Button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1 min-w-0 break-all">{error}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setError(null)}
              className="shrink-0 !h-6 !w-6 !p-0 opacity-60 hover:opacity-100"
              aria-label="Dismiss error"
            >
              <X size={12} />
            </Button>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/5 text-success text-xs px-3 py-2 animate-fade-in">
            <Check size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1 min-w-0 break-words">{notice}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNotice(null)}
              className="shrink-0 !h-6 !w-6 !p-0 opacity-60 hover:opacity-100"
              aria-label="Dismiss message"
            >
              <X size={12} />
            </Button>
          </div>
        )}

        {!loaded ? (
                                                                                   
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Spinner size={14} label="Loading extensions" /> Loading extensions...
          </div>
        ) : items.length > 0 ? (
                                        
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <MicroLabel>Installed extensions</MicroLabel>
              <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                {items.length}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {items.map((e) => {
                const isRemoving = removing === e.id;
                const status = statePresentation[e.state] || statePresentation.failed;
                const capabilityDetail = [
                  ...e.unsupportedApis.map((api) => `Unsupported: ${api}.`),
                  ...e.unknownApis.map((api) => `Unverified: ${api}.`),
                  ...e.reasons,
                ];
                return (
                  <div
                    key={e.id}
                    className="group rounded-xl border border-border-subtle bg-bg-panel p-3.5 transition-all animate-fade-in hover:border-border hover:shadow-e2"
                  >
                    <div className="flex items-start gap-3">
                      <ExtGlyph name={e.name} />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[13px] font-medium text-text-primary truncate">{e.name}</span>
                          {e.version && (
                            <code className="shrink-0 text-[10px] text-text-tertiary bg-bg-input border border-border-subtle px-1.5 py-px rounded-full tabular-nums">
                              v{e.version}
                            </code>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-tertiary font-mono truncate" title={e.dir}>
                          {e.dir}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] min-w-0">
                          <Badge variant={status.variant}>{status.label}</Badge>
                          <span className="text-text-muted shrink-0">·</span>
                          <span className="text-text-muted font-mono truncate min-w-0" title={e.id}>
                            {e.id}
                          </span>
                        </div>
                        {capabilityDetail.length > 0 && (
                          <div className="mt-2 text-[11px] leading-snug text-text-tertiary">
                            {capabilityDetail.slice(0, 3).join(' ')}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => remove(e.id, e.name)}
                          disabled={!!removing}
                          loading={isRemoving}
                          className="!h-7 !w-7 !p-0"
                          title="Remove (deletes its files + data)"
                          aria-label={`Remove ${e.name}`}
                        >
                          {!isRemoving && <Trash2 size={13} />}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
                                     
          <div className="flex flex-col items-center gap-2 py-2 text-center animate-fade-in">
            <EmptyState
              icon={<Puzzle size={20} />}
              title="No extensions installed"
              description="Use a signed CRX package or an unpacked developer folder. Apex shows actual runtime compatibility before calling it ready."
              action={(
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => void install('unpacked')}
                    disabled={busy}
                    loading={busy}
                    leftIcon={<FolderOpen size={14} />}
                  >
                    Load unpacked
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void install('package')}
                    disabled={busy}
                    loading={busy}
                    leftIcon={<Plus size={14} />}
                  >
                    Install CRX
                  </Button>
                </div>
              )}
              className="py-6"
            />
            <p className="text-[11px] text-text-muted mt-1">
              Find extensions on the{' '}
              <a
                href="https://chromewebstore.google.com"
                onClick={(e) => {
                                                                                  
                                                                                     
                                                                           
                  e.preventDefault();
                  window.dispatchEvent(
                    new CustomEvent('cab:browser-open-tab', { detail: { url: 'https://chromewebstore.google.com' } }),
                  );
                  onClose?.();
                }}
                rel="noopener noreferrer"
                className="text-accent hover:text-accent-hover hover:underline inline-flex items-center gap-0.5 transition-colors"
              >
                Chrome Web Store <ExternalLink size={9} aria-hidden="true" />
              </a>{' '}
              (opens in the browser pane) or use an unpacked developer folder.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
