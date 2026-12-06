import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  FolderOpen,
  FolderTree,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Unlink,
  UserRoundCheck,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { Badge, Button, EmptyState, Input, Modal, cn, focusRing } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSessions } from '../stores/sessions';
import type { Space, SpaceLink } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

const COLORS = ['#cc785c', '#22c55e', '#3b82f6', '#a855f7', '#facc15', '#f87171', '#06b6d4'];
const COLOR_NAMES: Record<string, string> = {
  '#cc785c': 'Clay',
  '#22c55e': 'Green',
  '#3b82f6': 'Blue',
  '#a855f7': 'Purple',
  '#facc15': 'Yellow',
  '#f87171': 'Red',
  '#06b6d4': 'Cyan',
};

function checkColor(hex: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return '#ffffff';
  const value = parseInt(match[1], 16);
  const yiq = (((value >> 16) & 255) * 299 + ((value >> 8) & 255) * 587 + (value & 255) * 114) / 1000;
  return yiq > 150 ? '#1a1611' : '#ffffff';
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() || path;
}

function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">{children}</span>;
}

function SpaceGlyph({ color, size = 'md' }: { color?: string; size?: 'sm' | 'md' }) {
  const value = color || COLORS[0];
  const dimensions = size === 'md' ? 'h-9 w-9 rounded-lg' : 'h-7 w-7 rounded-md';
  return (
    <span
      className={`${dimensions} flex shrink-0 select-none items-center justify-center border`}
      style={{ backgroundColor: `${value}1f`, borderColor: `${value}33`, color: value }}
      aria-hidden="true"
    >
      <FolderTree size={size === 'md' ? 15 : 13} />
    </span>
  );
}

function normalizeLink(label: string, value: string): SpaceLink | null {
  const candidate = value.trim().match(/^https?:\/\//i) ? value.trim() : `https://${value.trim()}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return { url: url.toString(), label: label.trim() || url.hostname };
  } catch {
    return null;
  }
}

export function SpacesModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { sessions, setActive } = useSessions();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [editing, setEditing] = useState<Space | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkErr, setLinkErr] = useState<string | null>(null);

  async function refresh() {
    try {
      const settings = await window.api.settings.get();
      setSpaces(((settings.spaces as Space[]) || []).slice());
      setErr(null);
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  }

  function resetDrafts() {
    setQuery('');
    setLinkLabel('');
    setLinkUrl('');
    setLinkErr(null);
  }

  useEffect(() => {
    if (!open) return;
    setEditing(null);
    setErr(null);
    resetDrafts();
    void refresh();
  }, [open]);

  async function persist(next: Space[]): Promise<boolean> {
    const previous = spaces;
    setSpaces(next);
    try {
      await window.api.settings.set({ spaces: next });
      window.dispatchEvent(new CustomEvent('cab:spaces-changed'));
      setErr(null);
      return true;
    } catch (error) {
      setSpaces(previous);
      setErr(error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  function newSpace() {
    resetDrafts();
    const now = Date.now();
    setEditing({
      id: nanoid(),
      name: 'New space',
      color: COLORS[0],
      sessionIds: [],
      folders: [],
      links: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  function beginEdit(space: Space) {
    resetDrafts();
    setEditing({
      ...space,
      sessionIds: space.sessionIds.slice(),
      folders: (space.folders ?? []).slice(),
      links: (space.links ?? []).map((link) => ({ ...link })),
    });
  }

  function cancelEdit() {
    setEditing(null);
    resetDrafts();
  }

  async function save(space: Space) {
    if (!space.name.trim()) return;
    const clean: Space = {
      ...space,
      name: space.name.trim(),
      sessionIds: Array.from(new Set(space.sessionIds)),
      folders: Array.from(new Set((space.folders ?? []).filter(Boolean))),
      links: (space.links ?? []).filter((link) => link.url && link.label),
      updatedAt: Date.now(),
    };
    const next = spaces.some((item) => item.id === clean.id)
      ? spaces.map((item) => item.id === clean.id ? clean : item)
      : [...spaces, clean];
    if (await persist(next)) cancelEdit();
  }

  async function remove(space: Space) {
    const ok = await ask.confirm(
      `Delete "${space.name}"? Its sessions and folders stay on disk and only leave this space.`,
      { okLabel: 'Delete', danger: true },
    );
    if (!ok) return;
    await persist(spaces.filter((item) => item.id !== space.id));
  }

  function toggleSession(space: Space, sessionId: string) {
    const has = space.sessionIds.includes(sessionId);
    setEditing({
      ...space,
      sessionIds: has
        ? space.sessionIds.filter((id) => id !== sessionId)
        : [...space.sessionIds, sessionId],
    });
  }

  async function addFolder() {
    if (!editing) return;
    const folder = await window.api.workspace.pick();
    if (!folder) return;
    if ((editing.folders ?? []).includes(folder)) {
      setErr('That folder is already pinned to this space.');
      return;
    }
    setEditing({ ...editing, folders: [...(editing.folders ?? []), folder] });
    setErr(null);
  }

  function addLink() {
    if (!editing) return;
    const link = normalizeLink(linkLabel, linkUrl);
    if (!link) {
      setLinkErr('Enter a valid http or https link.');
      return;
    }
    if ((editing.links ?? []).some((item) => item.url === link.url)) {
      setLinkErr('That link is already in this space.');
      return;
    }
    setEditing({ ...editing, links: [...(editing.links ?? []), link] });
    setLinkLabel('');
    setLinkUrl('');
    setLinkErr(null);
  }

  const isNew = !!editing && !spaces.some((space) => space.id === editing.id);
  const nameValid = !!editing?.name.trim();

  const memberState = useMemo(() => {
    if (!editing) return { existing: [], missing: [] as string[] };
    const existing = sessions.filter((session) => (
      !session.isArchived || editing.sessionIds.includes(session.id)
    ));
    const knownIds = new Set(sessions.map((session) => session.id));
    const missing = editing.sessionIds.filter((id) => !knownIds.has(id));
    return { existing, missing };
  }, [editing, sessions]);

  const needle = query.trim().toLowerCase();
  const visibleSessions = needle
    ? memberState.existing.filter((session) => session.title.toLowerCase().includes(needle))
    : memberState.existing;
  const visibleMissing = needle
    ? memberState.missing.filter((id) => id.toLowerCase().includes(needle))
    : memberState.missing;
  const memberRows = visibleSessions.length + visibleMissing.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      onRequestClose={editing
        ? () => {
            void (async () => {
              if (await ask.confirm('Discard this unsaved space?', { okLabel: 'Discard', danger: true })) onClose();
            })();
          }
        : undefined}
      title={editing ? (isNew ? 'New space' : 'Edit space') : 'Spaces'}
      icon={<FolderTree size={14} className="text-accent" />}
      size="lg"
      disableBackdropClose={!!editing}
      footer={editing ? (
        <>
          <Button variant="secondary" size="sm" onClick={cancelEdit}>Cancel</Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void save(editing)}
            disabled={!nameValid}
            title={nameValid ? undefined : 'Name the space first'}
            leftIcon={<Check size={13} />}
          >
            {isNew ? 'Create space' : 'Save changes'}
          </Button>
        </>
      ) : (
        <Button variant="primary" size="sm" onClick={newSpace} leftIcon={<Plus size={14} />}>
          New space
        </Button>
      )}
    >
      <div className="flex flex-col gap-4">
        {err && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="break-words">{err}</span>
          </div>
        )}

        {editing ? (
          <div
            className="flex flex-col gap-5"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                cancelEdit();
              }
            }}
          >
            <section className="flex flex-col gap-2" aria-labelledby="space-identity-label">
              <MicroLabel>Identity</MicroLabel>
              <div className="flex items-end gap-2.5">
                <SpaceGlyph color={editing.color} />
                <Input
                  autoFocus
                  value={editing.name}
                  onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                  onFocus={(event) => event.target.select()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && nameValid) void save(editing);
                  }}
                  label="Space name"
                  placeholder="Project, client, or context"
                  error={!nameValid ? 'Give the space a name to save it.' : undefined}
                  className="flex-1"
                />
              </div>
              <div>
                <span id="space-identity-label" className="sr-only">Space identity</span>
                <div className="mt-1 flex flex-wrap gap-2" aria-label="Space color">
                  {COLORS.map((color) => {
                    const selected = editing.color === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setEditing({ ...editing, color })}
                        aria-label={`${COLOR_NAMES[color] || color} color`}
                        aria-pressed={selected}
                        title={COLOR_NAMES[color] || color}
                        className={cn(
                          'flex h-7 w-7 items-center justify-center rounded-lg border-2 transition-transform',
                          focusRing,
                          selected ? 'border-text-primary' : 'border-transparent hover:scale-105',
                        )}
                        style={{ backgroundColor: color }}
                      >
                        {selected && <Check size={13} strokeWidth={3} style={{ color: checkColor(color) }} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-2" aria-labelledby="space-members-label">
              <div className="flex items-center justify-between gap-2">
                <MicroLabel>Members</MicroLabel>
                <span className="text-[10px] tabular-nums text-text-muted">
                  {editing.sessionIds.length} assigned
                </span>
              </div>
              <span id="space-members-label" className="sr-only">Session members</span>
              {memberState.existing.length + memberState.missing.length > 7 && (
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter sessions"
                  aria-label="Filter sessions"
                  size="sm"
                  leftIcon={<Search size={12} />}
                />
              )}
              <div className="overflow-hidden rounded-lg border border-border-subtle">
                {memberRows === 0 ? (
                  <div className="px-3 py-6 text-center text-[11px] text-text-muted">
                    {query.trim() ? `No members match "${query.trim()}".` : 'No sessions to add yet.'}
                  </div>
                ) : (
                  <div className="max-h-56 divide-y divide-border-subtle overflow-y-auto">
                    {visibleSessions.map((session) => {
                      const checked = editing.sessionIds.includes(session.id);
                      return (
                        <button
                          key={session.id}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => toggleSession(editing, session.id)}
                          className={cn(
                            'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-bg-hover',
                            focusRing,
                          )}
                        >
                          <span className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                            checked ? 'border-accent bg-accent' : 'border-border bg-bg-input',
                          )}>
                            {checked && <Check size={11} className="text-accent-foreground" aria-hidden="true" />}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs text-text-secondary">{session.title}</span>
                          {session.isArchived && <Badge variant="neutral">Archived</Badge>}
                          <span className="shrink-0 text-[10px] tabular-nums text-text-muted">{session.messages.length} msgs</span>
                        </button>
                      );
                    })}
                    {visibleMissing.map((id) => (
                      <button
                        key={id}
                        type="button"
                        role="checkbox"
                        aria-checked="true"
                        onClick={() => toggleSession(editing, id)}
                        className={cn(
                          'flex w-full items-center gap-2.5 bg-warn/5 px-3 py-2 text-left transition-colors hover:bg-warn/10',
                          focusRing,
                        )}
                      >
                        <Unlink size={13} className="shrink-0 text-warn" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text-tertiary" title={id}>{id}</span>
                        <Badge variant="warn">Missing session</Badge>
                        <span className="text-[10px] text-text-muted">Remove</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {memberState.missing.length > 0 && (
                <p className="text-[11px] text-warn">
                  {memberState.missing.length} saved member {memberState.missing.length === 1 ? 'is' : 'are'} no longer in the session store. Remove or keep each id explicitly.
                </p>
              )}
            </section>

            <section className="flex flex-col gap-2" aria-labelledby="space-folders-label">
              <div className="flex items-center justify-between gap-2">
                <MicroLabel>Workspace folders</MicroLabel>
                <Button variant="secondary" size="sm" onClick={() => void addFolder()} leftIcon={<Plus size={12} />}>
                  Pin folder
                </Button>
              </div>
              <span id="space-folders-label" className="sr-only">Workspace folders</span>
              {(editing.folders ?? []).length === 0 ? (
                <p className="text-[11px] text-text-muted">Pin the folders this space works from. Apex never moves or copies them.</p>
              ) : (
                <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle">
                  {(editing.folders ?? []).map((folder) => (
                    <li key={folder} className="flex items-center gap-2 px-3 py-2">
                      <FolderOpen size={13} className="shrink-0 text-text-tertiary" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-xs text-text-secondary" title={folder}>{folder}</span>
                      <Button variant="ghost" size="sm" onClick={() => void window.api.workspace.openInExplorer(folder)}>
                        Open
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${folder}`}
                        onClick={() => setEditing({
                          ...editing,
                          folders: (editing.folders ?? []).filter((item) => item !== folder),
                        })}
                      >
                        <Trash2 size={12} />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2" aria-labelledby="space-links-label">
              <MicroLabel>Reference links</MicroLabel>
              <span id="space-links-label" className="sr-only">Reference links</span>
              <div className="grid grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto] items-start gap-2">
                <Input
                  value={linkLabel}
                  onChange={(event) => setLinkLabel(event.target.value)}
                  placeholder="Label"
                  aria-label="Link label"
                  size="sm"
                />
                <Input
                  value={linkUrl}
                  onChange={(event) => {
                    setLinkUrl(event.target.value);
                    setLinkErr(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') addLink();
                  }}
                  placeholder="https://"
                  aria-label="Link URL"
                  size="sm"
                  error={linkErr ?? undefined}
                />
                <Button variant="secondary" size="sm" onClick={addLink} disabled={!linkUrl.trim()}>
                  Add
                </Button>
              </div>
              {(editing.links ?? []).length > 0 && (
                <ul className="divide-y divide-border-subtle overflow-hidden rounded-lg border border-border-subtle">
                  {(editing.links ?? []).map((link) => (
                    <li key={link.url} className="flex items-center gap-2 px-3 py-2">
                      <Link2 size={13} className="shrink-0 text-text-tertiary" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => void window.api.browser.openExternal(link.url)}
                        className={cn(
                          'min-w-0 flex-1 truncate text-left text-xs text-text-secondary hover:text-accent',
                          focusRing,
                        )}
                        title={link.url}
                      >
                        {link.label}
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${link.label}`}
                        onClick={() => setEditing({
                          ...editing,
                          links: (editing.links ?? []).filter((item) => item.url !== link.url),
                        })}
                      >
                        <Trash2 size={12} />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : spaces.length === 0 ? (
          <EmptyState
            icon={<FolderTree size={20} />}
            title="No spaces yet"
            description="Create a workspace container for sessions, folders, and reference links."
            action={(
              <Button variant="primary" size="md" onClick={newSpace} leftIcon={<Plus size={14} />}>
                Create your first space
              </Button>
            )}
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border-subtle">
            <ul className="divide-y divide-border-subtle" aria-label="Spaces">
              {spaces.map((space) => {
                const members = space.sessionIds
                  .map((id) => sessions.find((session) => session.id === id))
                  .filter((session): session is NonNullable<typeof session> => !!session);
                const missingCount = Math.max(0, space.sessionIds.length - members.length);
                return (
                  <li key={space.id} className="bg-bg-panel px-3.5 py-3 transition-colors hover:bg-bg-hover">
                    <div className="flex items-start gap-3">
                      <SpaceGlyph color={space.color} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-text-primary">{space.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral">
                            <UserRoundCheck size={10} className="mr-1" aria-hidden="true" />
                            {space.sessionIds.length} member{space.sessionIds.length === 1 ? '' : 's'}
                          </Badge>
                          <Badge variant="neutral">{(space.folders ?? []).length} folder{(space.folders ?? []).length === 1 ? '' : 's'}</Badge>
                          <Badge variant="neutral">{(space.links ?? []).length} link{(space.links ?? []).length === 1 ? '' : 's'}</Badge>
                          {missingCount > 0 && <Badge variant="warn">{missingCount} missing</Badge>}
                        </div>
                        {members.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {members.slice(0, 5).map((session) => (
                              <button
                                key={session.id}
                                type="button"
                                onClick={() => {
                                  setActive(session.id);
                                  onClose();
                                }}
                                className={cn(
                                  'max-w-[180px] truncate rounded-md border border-border-subtle bg-bg-input px-2 py-1 text-[11px] text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary',
                                  focusRing,
                                )}
                                title={`Open "${session.title}"`}
                              >
                                {session.title}
                              </button>
                            ))}
                            {members.length > 5 && <span className="px-1 py-1 text-[10px] text-text-muted">+{members.length - 5} more</span>}
                          </div>
                        )}
                        {((space.folders ?? []).length > 0 || (space.links ?? []).length > 0) && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {(space.folders ?? []).slice(0, 2).map((folder) => (
                              <button
                                key={folder}
                                type="button"
                                onClick={() => void window.api.workspace.openInExplorer(folder)}
                                className={cn(
                                  'inline-flex max-w-[200px] items-center gap-1 truncate text-[10.5px] text-text-tertiary hover:text-accent',
                                  focusRing,
                                )}
                                title={folder}
                              >
                                <FolderOpen size={10} aria-hidden="true" />
                                {basename(folder)}
                              </button>
                            ))}
                            {(space.links ?? []).slice(0, 2).map((link) => (
                              <button
                                key={link.url}
                                type="button"
                                onClick={() => void window.api.browser.openExternal(link.url)}
                                className={cn(
                                  'inline-flex max-w-[180px] items-center gap-1 truncate text-[10.5px] text-text-tertiary hover:text-accent',
                                  focusRing,
                                )}
                                title={link.url}
                              >
                                <ExternalLink size={10} aria-hidden="true" />
                                {link.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button variant="ghost" size="sm" onClick={() => beginEdit(space)} aria-label={`Edit ${space.name}`}>
                          <Pencil size={13} />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void remove(space)} aria-label={`Delete ${space.name}`}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
