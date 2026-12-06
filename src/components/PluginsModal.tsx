                                                                             
                                                                          
                                                                            
                                                                             
                                            
import { useCallback, useEffect, useState } from 'react';
import {
  Puzzle,
  Download,
  Trash2,
  FolderOpen,
  AlertCircle,
  FileArchive,
  Store,
  Plus,
  Check,
  Play,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { Modal, Button, Switch } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { DXTPreviewModal } from './DXTPreviewModal';

interface Props {
  open: boolean;
  onClose: () => void;
}

type InstalledPlugin = Awaited<ReturnType<typeof window.api.plugins.list>>[number];
type MarketItem = Awaited<ReturnType<typeof window.api.plugins.marketplace>>['items'][number];
type SandboxRunResult = Awaited<ReturnType<typeof window.api.plugins.runSandboxed>>;
type PluginPreviewData =
  | Awaited<ReturnType<typeof window.api.plugins.previewFile>>
  | Awaited<ReturnType<typeof window.api.plugins.previewUpdate>>;

                                                                               
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                               
                                                                              
                                 
function PluginToggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <span className="shrink-0">
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </span>
  );
}

                                                                    
function GlyphTile({ active, children }: { active?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
        active ? 'bg-accent/15 border-accent/30 text-accent' : 'bg-bg-elevated border-border-subtle text-text-muted'
      }`}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

const TAB_IDS = { installed: 'plugins-tab-installed', marketplace: 'plugins-tab-marketplace' } as const;

function hasSandboxEntry(plugin: InstalledPlugin): boolean {
  const manifest = plugin.manifest;
  if (!manifest || typeof manifest !== 'object') return false;
  const sandbox = manifest.sandbox;
  if (sandbox && typeof sandbox === 'object' && !Array.isArray(sandbox) && sandbox.enabled === true && typeof sandbox.entry === 'string') {
    return true;
  }
  return (
    typeof manifest.sandboxEntry === 'string' &&
    (sandbox === true || sandbox === 'enabled' || manifest.sandboxEnabled === true)
  );
}

function formatSandboxResult(result: SandboxRunResult): string {
  if (!result.ok) return result.error || 'Sandbox run failed';
  const payload = {
    ...(typeof result.durationMs === 'number' ? { durationMs: result.durationMs } : {}),
    ...(result.entry ? { entry: result.entry } : {}),
    result: result.result ?? null,
    ...(result.logs?.length ? { logs: result.logs } : {}),
  };
  try {
    return JSON.stringify(payload, null, 2);
  } catch {
    return String(result.result ?? '');
  }
}

export function PluginsModal({ open, onClose }: Props) {
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [listLoaded, setListLoaded] = useState(false);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
                                                                                
  const [busyAction, setBusyAction] = useState<null | 'url' | 'file' | 'commit'>(null);
  const [busyMarket, setBusyMarket] = useState<string | null>(null);
  const [busyUpdateName, setBusyUpdateName] = useState<string | null>(null);
  const [sandboxBusyName, setSandboxBusyName] = useState<string | null>(null);
  const [sandboxResult, setSandboxResult] = useState<{ name: string; result: SandboxRunResult } | null>(null);
  const [pendingToggles, setPendingToggles] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<'installed' | 'marketplace'>('installed');
  const [market, setMarket] = useState<Awaited<ReturnType<typeof window.api.plugins.marketplace>> | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<PluginPreviewData | null>(null);
  const ask = usePrompt();

  const busy = busyAction !== null || busyMarket !== null || busyUpdateName !== null || sandboxBusyName !== null;

  const refresh = useCallback(async () => {
    try {
      setInstalled(await window.api.plugins.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setListLoaded(true);
    }
  }, []);

  const loadMarket = useCallback(
    async (force?: boolean) => {
      if (market && !force) return;
      setMarketLoading(true);
      setMarketError(null);
      try {
        setMarket(await window.api.plugins.marketplace());
      } catch (e) {
                                                                         
        setMarketError(e instanceof Error ? e.message : String(e));
      } finally {
        setMarketLoading(false);
      }
    },
    [market],
  );

  useEffect(() => {
    if (open) {
      setListLoaded(false);
      setError(null);
      refresh();
    }
  }, [open, refresh]);

  useEffect(() => {
    if (open && tab === 'marketplace') loadMarket();
  }, [open, tab, loadMarket]);

  function switchTab(next: 'installed' | 'marketplace') {
    setTab(next);
    setError(null);                                          
  }

  async function install() {
    if (!url.trim() || busy) return;
    setBusyAction('url');
    setError(null);
    try {
      const r = await window.api.plugins.installFromUrl(url.trim(), name.trim() || undefined);
      if (r.ok) {
        setUrl('');
        setName('');
        refresh();
      } else {
        setError(r.error || 'Install failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  }

  async function installFromFile() {
                                                                           
                                                                             
                                  
    setBusyAction('file');
    setError(null);
    try {
      const r = await window.api.plugins.previewFile();
      if (r.ok) {
        setPreviewData(r);
      } else if (r.error && r.error !== 'cancelled') {
        setError(r.error);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  }

  async function commitPreviewedInstall(userConfig: Record<string, string | number | boolean | string[]> = {}) {
    if (!previewData?.ok || !previewData.stagedDir || !previewData.safeName) return;
    setBusyAction('commit');
    try {
      const r = previewData.mode === 'update'
        ? await window.api.plugins.commitUpdatePreview({
            stagedDir: previewData.stagedDir,
            safeName: previewData.safeName,
            sourceUrl: previewData.sourceUrl,
            expectedCurrentManifestHash: previewData.expectedCurrentManifestHash,
          })
        : await window.api.plugins.commitPreview({
            stagedDir: previewData.stagedDir,
            safeName: previewData.safeName,
             sourcePath: 'sourcePath' in previewData ? previewData.sourcePath || '' : '',
             ext: 'ext' in previewData ? previewData.ext || 'zip' : 'zip',
             userConfig,
           });
      if (r.ok) {
        setPreviewData(null);
        refresh();
      } else {
        setError(r.error || 'install failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  }

  async function updatePlugin(p: InstalledPlugin) {
    if (!p.sourceUrl || busy) return;
    setBusyUpdateName(p.name);
    setError(null);
    try {
      const r = await window.api.plugins.previewUpdate(p.name, p.sourceUrl);
      if (r.ok) {
        setPreviewData(r);
      } else {
        setError(r.error || `Could not update ${p.name}.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyUpdateName(null);
    }
  }

  async function runSandbox(p: InstalledPlugin) {
    if (busy || !p.enabled || !hasSandboxEntry(p)) return;
    setSandboxBusyName(p.name);
    setError(null);
    try {
      const result = await window.api.plugins.runSandboxed(p.name, {});
      setSandboxResult({ name: p.name, result });
      if (!result.ok) setError(result.error || `Sandbox run failed for ${p.name}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSandboxBusyName(null);
    }
  }

  async function installFromMarket(item: MarketItem) {
    setBusyMarket(item.name);
    setError(null);
    try {
      const r = await window.api.plugins.installFromUrl(item.url, item.name);
      if (r.ok) {
        refresh();
        setTab('installed');
      } else {
        setError(`Failed to install ${item.title}: ${r.error}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyMarket(null);
    }
  }

  async function toggle(n: string, enabled: boolean) {
    setPendingToggles((s) => new Set(s).add(n));
    try {
      const ok = await window.api.plugins.setEnabled(n, enabled);
      if (!ok) setError(`Could not ${enabled ? 'enable' : 'disable'} "${n}".`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPendingToggles((s) => {
        const next = new Set(s);
        next.delete(n);
        return next;
      });
    }
  }

  async function remove(n: string) {
    const ok = await ask.confirm(`Delete plugin "${n}"? Its files will be removed.`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      const deleted = await window.api.plugins.delete(n);
      if (!deleted) setError(`Could not delete plugin "${n}".`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    refresh();
  }

  const enabledCount = installed.filter((p) => p.enabled).length;

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Plugins"
      icon={<Puzzle size={15} className="text-accent" />}
      size="lg"
      footer={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => window.api.plugins.openDir()}
          leftIcon={<FolderOpen size={12} />}
        >
          Open plugins folder
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div role="tablist" aria-label="Plugin views" className="flex items-center gap-1 border-b border-border-subtle -mx-0.5 px-0.5">
          <TabButton id={TAB_IDS.installed} active={tab === 'installed'} onClick={() => switchTab('installed')}>
            <Puzzle size={11} aria-hidden="true" />
            Installed ({installed.length})
          </TabButton>
          <TabButton id={TAB_IDS.marketplace} active={tab === 'marketplace'} onClick={() => switchTab('marketplace')}>
            <Store size={11} aria-hidden="true" />
            Marketplace{market ? ` (${market.items.length})` : ''}
          </TabButton>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger break-words animate-fade-in"
          >
            <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0 break-all">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dismiss error"
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
        )}

        {tab === 'installed' && (
          <div role="tabpanel" aria-labelledby={TAB_IDS.installed} className="flex flex-col gap-5">
            {                              }
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 px-0.5">
                <MicroLabel>Installed plugins</MicroLabel>
                {listLoaded && installed.length > 0 && (
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {enabledCount}/{installed.length} on
                  </span>
                )}
              </div>

              {!listLoaded ? (
                <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-8 text-text-tertiary text-xs">
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading plugins…
                </div>
              ) : installed.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-5 text-center">
                  <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                    <Puzzle size={20} className="text-accent" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium text-text-primary">No plugins installed</p>
                  <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                    Add one from a URL or archive below, or pick something from the marketplace.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => switchTab('marketplace')}
                    className="mt-1"
                    leftIcon={<Store size={12} />}
                  >
                    Browse marketplace
                  </Button>
                </div>
              ) : (
                <div role="list" aria-label="Installed plugins" className="flex flex-col gap-2 max-h-[44vh] overflow-y-auto pr-0.5">
                  {installed.map((p) => {
                    const togglePending = pendingToggles.has(p.name);
                    const updatePending = busyUpdateName === p.name;
                    const sandboxPending = sandboxBusyName === p.name;
                    const sandboxReady = hasSandboxEntry(p);
                    return (
                      <div
                        key={p.name}
                        role="listitem"
                        className="group rounded-xl border border-border-subtle bg-bg-panel p-3.5 transition-all animate-fade-in hover:border-border hover:shadow-e2"
                      >
                        <div className="flex items-start gap-3">
                          <GlyphTile active={p.enabled}>
                            <Puzzle size={15} />
                          </GlyphTile>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[13px] font-medium text-text-primary truncate">{p.name}</span>
                              {p.manifest?.version && (
                                <code className="shrink-0 text-[10px] text-text-tertiary bg-bg-base border border-border-subtle px-1.5 rounded">
                                  v{p.manifest.version}
                                </code>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                              <span className={`h-1.5 w-1.5 rounded-full ${p.enabled ? 'bg-success' : 'bg-text-muted'}`} aria-hidden="true" />
                              <span className={p.enabled ? 'text-text-tertiary' : 'text-text-muted'}>
                                {togglePending ? 'Updating…' : p.enabled ? 'Enabled' : 'Disabled'}
                              </span>
                            </div>
                            {p.manifest?.description && (
                              <div className="mt-1.5 text-[11px] text-text-tertiary leading-relaxed">{p.manifest.description}</div>
                            )}
                            {p.sourceUrl && (
                              <div className="mt-0.5 text-[10px] text-text-muted font-mono truncate">update: {p.sourceUrl}</div>
                            )}
                            {!p.sourceUrl && p.manifest?.source && (
                              <div className="mt-0.5 text-[10px] text-text-muted font-mono truncate">source: {p.manifest.source}</div>
                            )}
                            {sandboxResult?.name === p.name && (
                              <div
                                className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] ${
                                  sandboxResult.result.ok
                                    ? 'border-success/30 bg-success/10 text-text-secondary'
                                    : 'border-danger/30 bg-danger/10 text-danger'
                                }`}
                              >
                                <div className="mb-1 font-semibold text-[10px] uppercase tracking-[0.12em]">
                                  {sandboxResult.result.ok ? 'Sandbox result' : 'Sandbox error'}
                                </div>
                                <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono leading-relaxed">
                                  {formatSandboxResult(sandboxResult.result)}
                                </pre>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <PluginToggle
                              checked={p.enabled}
                              disabled={togglePending}
                              onChange={(v) => toggle(p.name, v)}
                              label={`${p.enabled ? 'Disable' : 'Enable'} plugin ${p.name}`}
                            />
                            <button
                              type="button"
                              onClick={() => runSandbox(p)}
                              disabled={busy || !p.enabled || !sandboxReady}
                              aria-label={`Run sandbox plugin ${p.name}`}
                              title={
                                sandboxReady
                                  ? p.enabled
                                    ? 'Run sandbox entry'
                                    : 'Enable plugin to run sandbox entry'
                                  : 'No sandbox entry declared'
                              }
                              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-accent/10 transition-colors opacity-70 group-hover:opacity-100 disabled:opacity-30 disabled:hover:text-text-tertiary disabled:hover:bg-transparent"
                            >
                              {sandboxPending ? (
                                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Play size={13} aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => updatePlugin(p)}
                              disabled={busy || !p.sourceUrl}
                              aria-label={`Update plugin ${p.name}`}
                              title={p.sourceUrl ? 'Update plugin' : 'No recorded update source'}
                              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-accent/10 transition-colors opacity-70 group-hover:opacity-100 disabled:opacity-30 disabled:hover:text-text-tertiary disabled:hover:bg-transparent"
                            >
                              {updatePending ? (
                                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <RefreshCw size={13} aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => remove(p.name)}
                              aria-label={`Delete plugin ${p.name}`}
                              title="Delete plugin"
                              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors opacity-70 group-hover:opacity-100"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {                            }
            <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="h-7 w-7 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
                  <Plus size={14} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-text-primary leading-tight">Add a plugin</div>
                  <div className="text-[11px] text-text-tertiary mt-0.5">
                    From a URL (JSON manifest) or a local archive.
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') install();
                  }}
                  placeholder="https://example.com/plugin.json"
                  aria-label="Plugin URL"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary font-mono transition-colors"
                />
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Name (optional)"
                  aria-label="Plugin name (optional)"
                  className="w-32 h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary transition-colors"
                />
                <Button
                  variant="primary"
                  size="md"
                  onClick={install}
                  disabled={!url.trim() || busy}
                  loading={busyAction === 'url'}
                  leftIcon={<Download size={12} />}
                  className="shrink-0"
                >
                  Install
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={installFromFile}
                  disabled={busy}
                  loading={busyAction === 'file'}
                  leftIcon={<FileArchive size={12} />}
                >
                  From file (.zip / .dxt / .mcpb)
                </Button>
                <p className="text-[10px] text-text-muted leading-relaxed text-right">
                  Installs into userData/plugins/&lt;name&gt;. Archives are previewed first.
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'marketplace' && (
          <div role="tabpanel" aria-labelledby={TAB_IDS.marketplace} className="flex flex-col gap-2">
            {marketLoading && (
              <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
                <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading marketplace…
              </div>
            )}

            {marketError && !marketLoading && (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <AlertCircle size={20} className="text-danger" aria-hidden="true" />
                <p className="text-sm font-medium text-text-primary">Couldn't load the marketplace</p>
                <p className="text-[11px] text-text-tertiary max-w-sm break-words">{marketError}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => loadMarket(true)}
                  className="mt-1"
                  leftIcon={<RefreshCw size={12} />}
                >
                  Retry
                </Button>
              </div>
            )}

            {market?.items?.length === 0 && !marketLoading && !marketError && (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <div className="h-12 w-12 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                  <Store size={20} className="text-text-muted" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-text-primary">Marketplace is empty</p>
                <p className="text-[12px] text-text-tertiary">No plugins listed right now.</p>
              </div>
            )}

            {!marketLoading &&
              market?.items?.map((item) => {
                const isInstalled = installed.some((p) => p.name === item.name);
                const installing = busyMarket === item.name;
                return (
                  <div
                    key={item.name}
                    className="group rounded-xl border border-border-subtle bg-bg-panel p-3.5 transition-all animate-fade-in hover:border-border hover:shadow-e2 flex items-start gap-3"
                  >
                    <GlyphTile active={isInstalled}>
                      <Store size={15} />
                    </GlyphTile>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13px] font-medium text-text-primary truncate">{item.title}</span>
                        <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-bg-input text-text-tertiary border border-border-subtle">
                          {item.category}
                        </span>
                        {item.source && (
                          <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted border border-border-subtle">
                            {item.source}
                          </span>
                        )}
                        {typeof item.stars === 'number' && item.stars > 0 && (
                          <span className="shrink-0 text-[10px] tabular-nums text-text-muted">
                            {item.stars.toLocaleString()} stars
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-tertiary leading-relaxed">{item.description}</div>
                      <div className="mt-0.5 text-[10px] text-text-muted font-mono truncate">{item.url}</div>
                    </div>

                    {isInstalled ? (
                      <span className="shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-success/10 border border-success/30 text-success text-[11px] font-medium">
                        <Check size={11} aria-hidden="true" /> Installed
                      </span>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => installFromMarket(item)}
                        disabled={busy}
                        loading={installing}
                        leftIcon={<Download size={11} />}
                        className="shrink-0"
                      >
                        {installing ? 'Installing…' : 'Install'}
                      </Button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </Modal>
    <DXTPreviewModal
      open={!!previewData}
      data={previewData}
      busy={busyAction === 'commit'}
      onCancel={() => setPreviewData(null)}
      onConfirm={commitPreviewedInstall}
    />
    </>
  );
}

function TabButton({
  id,
  active,
  onClick,
  children,
}: {
  id: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`h-8 px-3 text-[11px] uppercase tracking-wider font-semibold transition-colors flex items-center gap-1.5 -mb-px border-b-2 ${
        active ? 'text-accent border-accent' : 'text-text-tertiary hover:text-text-primary border-transparent'
      }`}
    >
      {children}
    </button>
  );
}
