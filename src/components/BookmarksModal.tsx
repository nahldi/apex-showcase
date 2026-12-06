                                                                              
                                                                             
                                                                               
                                                                           
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ExternalLink,
  Folder,
  FolderInput,
  Loader2,
  Plus,
  Search,
  SearchX,
  Trash2,
  X,
} from 'lucide-react';
import { Modal, Button, Input, focusRing } from './ui';
import { useSessions } from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

type BookmarkItem = Awaited<ReturnType<typeof window.api.bookmarks.get>>['items'][number];

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

                                                                          
function hostOf(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname;
  } catch {
    return '';
  }
}

                                                           
function timeAgo(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 365) return `${days}d ago`;
  return `${Math.floor(days / 365)}y ago`;
}

                                                                              
                                                                 
function SiteIcon({ url, title }: { url: string; title?: string }) {
  const [failed, setFailed] = useState(false);
  const host = hostOf(url);
  const letter = (host.replace(/^www\./, '') || title || url || '?').charAt(0).toUpperCase();
  return (
    <span
      className="h-8 w-8 rounded-lg bg-bg-elevated border border-border-subtle flex items-center justify-center shrink-0 overflow-hidden"
      aria-hidden="true"
    >
      {host && !failed ? (
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
          alt=""
          className="h-4 w-4"
          draggable={false}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="text-xs font-bold text-accent select-none">{letter}</span>
      )}
    </span>
  );
}

const rowActionCls =
  'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-elevated transition-colors opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100';

export function BookmarksModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { sessions, activeId } = useSessions();
  const session = sessions.find((s) => s.id === activeId);
  const groupListId = useId();

  const [items, setItems] = useState<BookmarkItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);      
  const [q, setQ] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [busyAdd, setBusyAdd] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

                                                                           
                                                                         
                                                                   
  const cancelRef = useRef<{ cancelled: boolean } | null>(null);
  async function refresh() {
    const tok = { cancelled: false };
    if (cancelRef.current) cancelRef.current.cancelled = true;
    cancelRef.current = tok;
                                                                                  
                                                                             
                                                                   
    try {
      const r = await window.api.bookmarks.get();
      if (tok.cancelled) return;
      setItems(r.items);
      setLoadError(null);
    } catch (e) {
      if (tok.cancelled) return;
      setItems([]);
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!tok.cancelled) setLoaded(true);
    }
  }

  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setLoadError(null);      
    setQ('');
    setNotice(null);
    refresh();
                                                                               
                                                                                
                                                
    const onChanged = () => refresh();
    window.addEventListener('cab:bookmarks-changed', onChanged);
    return () => {
      window.removeEventListener('cab:bookmarks-changed', onChanged);
      if (cancelRef.current) cancelRef.current.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

                                                                          
                                                           
  useEffect(() => {
    if (open && loaded && !loadError && items.length === 0) setFormOpen(true);                           
  }, [open, loaded, loadError, items.length]);

  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  function flashNotice(n: { ok: boolean; text: string }) {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    setNotice(n);
                                                                   
    if (n.ok) noticeTimer.current = window.setTimeout(() => setNotice(null), 2500);
  }

  async function add() {
    const url = newUrl.trim();
    if (!url || busyAdd) return;
    setBusyAdd(true);
    try {
      const ok = await window.api.bookmarks.add({
        url,
        title: newTitle.trim() || undefined,
        group: newGroup.trim() || undefined,
      });
                                                                              
                                                                             
                                                 
      if (!ok) {
        flashNotice({ ok: false, text: 'Already bookmarked. Each URL can only be saved once.' });
        return;
      }
      setNewUrl('');
      setNewTitle('');
      setNewGroup('');
      flashNotice({ ok: true, text: 'Bookmark added.' });
      urlInputRef.current?.focus();
      refresh();
      window.dispatchEvent(new CustomEvent('cab:bookmarks-changed'));
    } catch (e) {
      flashNotice({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyAdd(false);
    }
  }

  function cancelForm() {
    setNewUrl('');
    setNewTitle('');
    setNewGroup('');
    setNotice(null);
    setFormOpen(false);
  }

  async function remove(b: BookmarkItem) {
    const name = b.title || b.url;
    if (!(await ask.confirm(`Delete bookmark "${name}"?`, { okLabel: 'Delete', danger: true }))) return;
    setBusyRowId(b.id);
    try {
      await window.api.bookmarks.delete(b.id);
      refresh();
      window.dispatchEvent(new CustomEvent('cab:bookmarks-changed'));
    } catch (e) {
      flashNotice({ ok: false, text: `Delete failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusyRowId(null);
    }
  }

                                                                               
                                                      
  async function moveToGroup(b: BookmarkItem) {
    const next = await ask.prompt(`Move "${b.title || b.url}" to group`, {
      title: 'Move to group',
      placeholder: 'Group name (leave empty for Unsorted)',
      defaultValue: b.group || '',
      okLabel: 'Move',
    });
    if (next === null) return;
    setBusyRowId(b.id);
    try {
      await window.api.bookmarks.setGroup(b.id, next.trim());
      refresh();
      window.dispatchEvent(new CustomEvent('cab:bookmarks-changed'));
    } catch (e) {
      flashNotice({ ok: false, text: `Move failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusyRowId(null);
    }
  }

  function openInBrowser(url: string) {
                                                                             
                                                    
    if (!session) return;
                                                                       
                                                                        
                                                                   
    window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: url }));
    onClose();
  }

  const filtered = useMemo(
    () =>
      items.filter(
        (b) =>
          !q.trim() ||
          b.url.toLowerCase().includes(q.toLowerCase()) ||
          (b.title || '').toLowerCase().includes(q.toLowerCase()) ||
          (b.group || '').toLowerCase().includes(q.toLowerCase()),
      ),
    [items, q],
  );

  const groups = useMemo(() => {
    const g: Record<string, BookmarkItem[]> = { Unsorted: [] };
    for (const b of filtered) {
      const key = b.group || 'Unsorted';
      (g[key] = g[key] || []).push(b);
    }
    if (g.Unsorted.length === 0) delete g.Unsorted;
    return g;
  }, [filtered]);

                                                                           
                                                                             
  const existingGroups = useMemo(
    () => Array.from(new Set(items.map((b) => b.group).filter((s): s is string => !!s))).sort(),
    [items],
  );

  const searching = q.trim().length > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bookmarks"
      icon={<Bookmark size={14} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-4">
        {                                                                             }
        {loaded && items.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${items.length} bookmark${items.length === 1 ? '' : 's'}…`}
                aria-label="Search bookmarks by title, URL, or group"
                leftIcon={<Search size={13} />}
                className="pr-8 rounded-lg"
              />
              {searching && (
                <button
                  onClick={() => setQ('')}
                  aria-label="Clear search"
                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors ${focusRing}`}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            {!formOpen && (
              <Button
                variant="primary"
                size="md"
                onClick={() => setFormOpen(true)}
                leftIcon={<Plus size={14} />}
                className="shrink-0"
              >
                Add bookmark
              </Button>
            )}
          </div>
        )}

        {                                                                }
        {!loaded && (
          <div className="flex items-center justify-center gap-2 py-12 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading bookmarks…
          </div>
        )}

        {                                                                       
                                                          }
        {loaded && loadError && (
          <div className="flex flex-col items-center gap-2 py-6 text-center animate-fade-in">
            <p className="text-sm font-medium text-danger">Couldn't load bookmarks</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed break-words">{loadError}</p>
            <Button variant="secondary" size="sm" onClick={() => refresh()}>Retry</Button>
          </div>
        )}

        {                           }
        {loaded && !loadError && items.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-2 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <Bookmark size={20} className="text-accent" />
            </div>
            <p className="text-sm font-medium text-text-primary">No bookmarks yet</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Star the page you're viewing in the browser pane, or add one below.
            </p>
          </div>
        )}

        {                                                                             }
        {formOpen && (
          <div
            className="rounded-xl border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-3 animate-fade-in"
            onKeyDown={(e) => {
                                                                           
                                                                 
              if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && newUrl.trim() && !busyAdd) {
                e.preventDefault();
                add();
              }
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="h-7 w-7 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
                  <Plus size={14} />
                </span>
                <span className="text-[13px] font-semibold text-text-primary">Add a bookmark</span>
              </div>
              {items.length > 0 && (
                <button
                  onClick={cancelForm}
                  className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors shrink-0"
                  aria-label="Close the add form"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <Input
              label={<MicroLabel>URL</MicroLabel>}
              ref={urlInputRef}
              value={newUrl}
              onChange={(e) => {
                setNewUrl(e.target.value);
                if (notice && !notice.ok) setNotice(null);
              }}
              placeholder="https://example.com/page"
              autoFocus
              className="font-mono"
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label={<MicroLabel>Title (optional)</MicroLabel>}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Defaults to the URL"
              />
              <div>
                <Input
                  label={<MicroLabel>Group (optional)</MicroLabel>}
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  placeholder="e.g. Research"
                  list={groupListId}
                />
                <datalist id={groupListId}>
                  {existingGroups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>
            </div>

            {notice && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] break-words animate-fade-in ${
                  notice.ok
                    ? 'border-success/30 bg-success/5 text-success'
                    : 'border-danger/40 bg-danger/10 text-danger'
                }`}
                role="status"
              >
                {notice.ok ? (
                  <Check size={12} className="mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle size={12} className="mt-0.5 shrink-0" />
                )}
                <span className="flex-1 min-w-0">{notice.text}</span>
              </div>
            )}

            <div className="flex items-center gap-3">
              <Button
                variant="primary"
                size="md"
                onClick={add}
                disabled={!newUrl.trim()}
                loading={busyAdd}
                leftIcon={<Plus size={15} />}
              >
                Add bookmark
              </Button>
              {items.length > 0 && (
                <Button variant="secondary" size="md" onClick={cancelForm}>
                  Cancel
                </Button>
              )}
              <span className="ml-auto text-[11px] text-text-muted">Enter adds</span>
            </div>
          </div>
        )}

        {                    }
        {loaded && items.length > 0 && (
          <>
            {filtered.length === 0 ? (
                                                                             
              <div className="flex flex-col items-center gap-2 py-10 text-center animate-fade-in">
                <SearchX size={22} className="text-text-muted" />
                <p className="text-sm text-text-secondary">
                  No matches for <span className="text-text-primary font-medium">"{q.trim()}"</span>
                </p>
                <Button variant="secondary" size="sm" onClick={() => setQ('')}>
                  Clear search
                </Button>
              </div>
            ) : (
              <div className="max-h-[46vh] overflow-y-auto -mx-1 px-1 flex flex-col gap-4">
                {Object.entries(groups).map(([groupName, list]) => (
                  <div key={groupName}>
                    <div className="flex items-center gap-1.5 mb-1.5 px-1">
                      <Folder size={11} className="text-text-tertiary" />
                      <MicroLabel>{groupName}</MicroLabel>
                      <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                        {list.length}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {list.map((b) => {
                        const name = b.title || b.url;
                        const busy = busyRowId === b.id;
                        return (
                          <div
                            key={b.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => openInBrowser(b.url)}
                            onKeyDown={(e) => {
                                                                                 
                                                                              
                                               
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openInBrowser(b.url);
                              }
                            }}
                            title={`${b.url}\nAdded ${timeAgo(b.ts)}`}
                            aria-label={`Open ${name} in the browser pane`}
                            className="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-bg-hover cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <SiteIcon url={b.url} title={b.title} />
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px] font-medium text-text-primary truncate leading-tight">
                                {name}
                              </div>
                              <div className="text-[11px] text-text-muted truncate font-mono mt-0.5">{b.url}</div>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() => openInBrowser(b.url)}
                                disabled={busy}
                                className={rowActionCls}
                                title="Open in browser pane"
                                aria-label={`Open ${name} in browser pane`}
                              >
                                <ExternalLink size={13} />
                              </button>
                              <button
                                onClick={() => moveToGroup(b)}
                                disabled={busy}
                                className={rowActionCls}
                                title="Move to group…"
                                aria-label={`Move ${name} to a group`}
                              >
                                {busy ? <Loader2 size={13} className="animate-spin" /> : <FolderInput size={13} />}
                              </button>
                              <button
                                onClick={() => remove(b)}
                                disabled={busy}
                                className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
                                title="Delete"
                                aria-label={`Delete bookmark ${name}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        <p className="text-[10px] text-text-tertiary leading-snug border-t border-border-subtle pt-3">
          Saved locally on this machine. The star in the browser pane bookmarks the page you're viewing; changes show
          up here immediately.
        </p>
      </div>
    </Modal>
  );
}
