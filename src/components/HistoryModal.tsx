                                                                               
                                                                             
                                                                             
                                                                            
                                                                     
import {
  History,
  Search,
  MessageSquare,
  Pin,
  Trash2,
  Archive,
  ArchiveRestore,
  FileText,
  X,
} from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { Modal, Button } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSessions } from '../stores/sessions';
import { providerForModel, providerLabel } from '../lib/models';
import { formatDateShort, formatDateTime, formatTimeShort } from '../lib/formatDate';
import type { Session } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface MatchHit {
  sessionId: string;
  sessionTitle: string;
  messageId: string;
  role: string;
  snippet: string;
  ts: number;
  model?: string;
}

                                                                                 
const MAX_HITS = 200;

const MONTH_FMT = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

                                                                               
function dayBucket(ts: number, todayStart: number): string {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return 'Earlier';                            
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((todayStart - dayStart) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return 'Previous 7 days';
  if (diff < 30) return 'Previous 30 days';
  return MONTH_FMT.format(d);
}

                                                                         
function shortWhen(ts: number): string {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '-';                            
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? formatTimeShort(d) : formatDateShort(d);
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                         
function EmptyState({
  icon,
  accent,
  title,
  sub,
  children,
}: {
  icon: React.ReactNode;
  accent?: boolean;
  title: string;
  sub?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-6 animate-fade-in">
      <div
        className={`h-12 w-12 rounded-2xl border flex items-center justify-center ${
          accent ? 'bg-accent/10 border-accent/20 text-accent' : 'bg-bg-elevated border-border-subtle text-text-tertiary'
        }`}
      >
        {icon}
      </div>
      <div className="text-sm font-medium text-text-primary mt-1">{title}</div>
      {sub && <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">{sub}</p>}
      {children && <div className="flex items-center gap-2 mt-1.5">{children}</div>}
    </div>
  );
}

                                                
const rowActionCls =
  'h-7 w-7 rounded-md flex items-center justify-center transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-text-tertiary hover:text-text-primary hover:bg-bg-elevated';

export function HistoryModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { sessions, setActive, deleteSession, pinSession, archiveSession } = useSessions();
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [mode, setMode] = useState<'sessions' | 'transcripts'>('sessions');
                                                                         
                                                                             
  const dq = useDeferredValue(q);

  const archivedCount = useMemo(() => sessions.filter((s) => s.isArchived).length, [sessions]);
  const scopeTotal = useMemo(
    () => sessions.filter((s) => (showArchived ? s.isArchived : !s.isArchived)).length,
    [sessions, showArchived],
  );

  const filteredSessions = useMemo(
    () =>
      sessions
        .filter((s) => (showArchived ? s.isArchived : !s.isArchived))
        .filter((s) => s.title.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [sessions, q, showArchived],
  );

                                                                              
                                                               
  const groups = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const order: string[] = [];
    const byLabel = new Map<string, Session[]>();
    for (const s of filteredSessions) {
      const label = s.pinned ? 'Pinned' : dayBucket(s.lastActivityAt, todayStart);
      if (!byLabel.has(label)) {
        byLabel.set(label, []);
        order.push(label);
      }
      byLabel.get(label)!.push(s);
    }
    const sorted = order.includes('Pinned') ? ['Pinned', ...order.filter((l) => l !== 'Pinned')] : order;
    return sorted.map((label) => ({ label, items: byLabel.get(label)! }));
  }, [filteredSessions]);

  const transcriptHits = useMemo<MatchHit[]>(() => {
    if (!dq.trim()) return [];
    const needle = dq.toLowerCase();
    const hits: MatchHit[] = [];
    for (const s of sessions) {
      if (showArchived !== s.isArchived) continue;
      for (const m of s.messages) {
        const idx = m.content.toLowerCase().indexOf(needle);
        if (idx === -1) continue;
        const start = Math.max(0, idx - 60);
        const end = Math.min(m.content.length, idx + needle.length + 60);
        const snippet = (start > 0 ? '…' : '') + m.content.slice(start, end) + (end < m.content.length ? '…' : '');
        hits.push({
          sessionId: s.id,
          sessionTitle: s.title,
          messageId: m.id,
          role: m.role,
          snippet,
          ts: m.ts,
                                                                              
                                                                           
                                                                          
                                                   
          model: m.provider || m.model || s.provider || s.model,
        });
        if (hits.length >= MAX_HITS) break;
      }
      if (hits.length >= MAX_HITS) break;
    }
    return hits.sort((a, b) => b.ts - a.ts);
  }, [sessions, dq, showArchived]);

  const capped = transcriptHits.length >= MAX_HITS;

  function highlight(text: string, needle: string) {
    if (!needle.trim()) return text;
    const idx = text.toLowerCase().indexOf(needle.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-warn/30 text-text-primary rounded px-0.5">{text.slice(idx, idx + needle.length)}</mark>
        {text.slice(idx + needle.length)}
      </>
    );
  }

                                                                            
                                                                         
  function openById(id: string) {
    const s = sessions.find((x) => x.id === id);
    if (s?.isArchived) archiveSession(id, false);
    setActive(id);
    onClose();
  }

  function rowKey(e: React.KeyboardEvent, fn: () => void) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Session history"
      icon={<History size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-3">
        {                                                       }
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                                                                                
                if (e.key === 'Escape' && q) {
                  e.stopPropagation();
                  setQ('');
                }
              }}
              placeholder={mode === 'sessions' ? 'Search session titles' : 'Search inside messages'}
              aria-label={mode === 'sessions' ? 'Search session titles' : 'Search inside messages'}
              className="w-full h-8 pl-8 pr-8 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary placeholder:text-text-muted transition-colors"
            />
            {q && (
              <button
                onClick={() => setQ('')}
                aria-label="Clear search"
                title="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors"
              >
                <X size={11} />
              </button>
            )}
          </div>
          <div className="flex bg-bg-input rounded-md border border-border-subtle p-0.5 text-[11px] shrink-0">
            <button
              onClick={() => setMode('sessions')}
              aria-pressed={mode === 'sessions'}
              className={`h-7 px-2.5 rounded transition-colors ${
                mode === 'sessions' ? 'bg-accent text-accent-foreground font-semibold' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Titles
            </button>
            <button
              onClick={() => setMode('transcripts')}
              aria-pressed={mode === 'transcripts'}
              className={`h-7 px-2.5 rounded transition-colors ${
                mode === 'transcripts' ? 'bg-accent text-accent-foreground font-semibold' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Transcripts
            </button>
          </div>
          <button
            onClick={() => setShowArchived((v) => !v)}
            aria-pressed={showArchived}
            title={showArchived ? 'Showing archived sessions. Click to show active.' : 'Show archived sessions'}
            className={`h-8 px-3 rounded-md text-xs flex items-center gap-1.5 transition-colors shrink-0 ${
              showArchived
                ? 'bg-accent/20 text-accent border border-accent/30'
                : 'bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary'
            }`}
          >
            <Archive size={11} />
            Archived
            {archivedCount > 0 && (
              <span
                className={`h-4 min-w-4 px-1 rounded-full text-[10px] tabular-nums flex items-center justify-center ${
                  showArchived ? 'bg-accent/20' : 'bg-bg-elevated border border-border-subtle text-text-tertiary'
                }`}
              >
                {archivedCount}
              </span>
            )}
          </button>
        </div>

        {                                              }
        {q.trim() && (
          <div className="text-[11px] text-text-muted px-0.5 animate-fade-in" aria-live="polite">
            {mode === 'sessions'
              ? `${filteredSessions.length} of ${scopeTotal} ${showArchived ? 'archived' : 'active'} session${scopeTotal === 1 ? '' : 's'} match`
              : `${transcriptHits.length}${capped ? '+' : ''} message ${transcriptHits.length === 1 ? 'match' : 'matches'} in ${showArchived ? 'archived' : 'active'} sessions`}
          </div>
        )}

        {                                                                                 }
        <div className="h-[min(56vh,540px)] overflow-y-auto overscroll-contain pr-1">
          {mode === 'sessions' ? (
            filteredSessions.length === 0 ? (
              q.trim() ? (
                <EmptyState
                  icon={<Search size={20} />}
                  title={`No titles match "${q}"`}
                  sub="Titles only cover session names. Transcript search reads the full message text."
                >
                  <Button variant="secondary" size="sm" onClick={() => setQ('')}>
                    Clear search
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setMode('transcripts')}>
                    Search transcripts instead
                  </Button>
                </EmptyState>
              ) : showArchived ? (
                <EmptyState
                  icon={<Archive size={20} />}
                  title="No archived sessions"
                  sub="Archive a session from its row here to tuck it away without deleting. It can be restored any time."
                />
              ) : (
                <EmptyState
                  icon={<MessageSquare size={20} />}
                  accent
                  title="No sessions yet"
                  sub="Start a conversation and it shows up here, grouped by day."
                />
              )
            ) : (
              groups.map((g) => (
                <section key={g.label} aria-label={g.label} className="mb-1.5 last:mb-0">
                  <div className="sticky top-0 z-10 bg-bg-overlay/95 backdrop-blur-sm px-2 py-1.5 flex items-center gap-2">
                    {g.label === 'Pinned' && <Pin size={9} className="text-accent shrink-0" fill="currentColor" />}
                    <MicroLabel>{g.label}</MicroLabel>
                    <span className="text-[10px] text-text-muted tabular-nums">{g.items.length}</span>
                    <span className="flex-1 border-t border-border-subtle" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    {g.items.map((s) => (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Open session: ${s.title}${s.isArchived ? ' (restores from archive)' : ''}`}
                        title={s.isArchived ? 'Open (restores from archive)' : undefined}
                        onClick={() => openById(s.id)}
                        onKeyDown={(e) => rowKey(e, () => openById(s.id))}
                        className="group flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-bg-hover focus-visible:bg-bg-hover outline-none cursor-pointer transition-colors"
                      >
                        <span className="h-7 w-7 rounded-lg bg-bg-elevated border border-border-subtle flex items-center justify-center shrink-0 text-text-tertiary group-hover:text-text-secondary transition-colors">
                          {s.isArchived ? <Archive size={12} /> : <MessageSquare size={12} />}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] text-text-primary truncate leading-tight">
                            {highlight(s.title, q)}
                          </div>
                          <div
                            className="text-[11px] text-text-muted mt-0.5 tabular-nums"
                            title={formatDateTime(s.lastActivityAt)}
                          >
                            {s.messages.length === 0
                              ? 'No messages yet'
                              : `${s.messages.length} message${s.messages.length === 1 ? '' : 's'}`}
                            {' · '}
                            {shortWhen(s.lastActivityAt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              pinSession(s.id, !s.pinned);
                            }}
                            title={s.pinned ? 'Unpin' : 'Pin'}
                            aria-label={`${s.pinned ? 'Unpin' : 'Pin'} session: ${s.title}`}
                            className={`h-7 w-7 rounded-md flex items-center justify-center transition-colors hover:bg-bg-elevated ${
                              s.pinned
                                ? 'opacity-100 text-accent hover:text-accent-hover'
                                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-text-tertiary hover:text-text-primary'
                            }`}
                          >
                            <Pin size={12} fill={s.pinned ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              archiveSession(s.id, !s.isArchived);
                            }}
                            title={s.isArchived ? 'Restore' : 'Archive'}
                            aria-label={`${s.isArchived ? 'Restore' : 'Archive'} session: ${s.title}`}
                            className={rowActionCls}
                          >
                            {s.isArchived ? <ArchiveRestore size={12} /> : <Archive size={12} />}
                          </button>
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true }))
                                deleteSession(s.id);
                            }}
                            title="Delete"
                            aria-label={`Delete session: ${s.title}`}
                            className="h-7 w-7 rounded-md flex items-center justify-center transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-text-tertiary hover:text-danger hover:bg-danger/10"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )
          ) : transcriptHits.length === 0 ? (
            dq.trim() ? (
              <EmptyState
                icon={<FileText size={20} />}
                title={`No messages match "${dq}"`}
                sub={`Searched every message in your ${showArchived ? 'archived' : 'active'} sessions.`}
              >
                <Button variant="secondary" size="sm" onClick={() => setQ('')}>
                  Clear search
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setMode('sessions')}>
                  Search titles instead
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                icon={<FileText size={20} />}
                accent
                title="Search message text"
                sub={`Type above to find text in every message of your ${showArchived ? 'archived' : 'active'} sessions, from you and from the assistant.`}
              />
            )
          ) : (
            <div className="space-y-0.5">
              {transcriptHits.map((h, i) => (
                <div
                  key={`${h.sessionId}-${h.messageId}-${i}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open session: ${h.sessionTitle}`}
                  onClick={() => openById(h.sessionId)}
                  onKeyDown={(e) => rowKey(e, () => openById(h.sessionId))}
                  className="group flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-bg-hover focus-visible:bg-bg-hover outline-none cursor-pointer transition-colors"
                >
                  <span className="h-7 w-7 rounded-lg bg-bg-elevated border border-border-subtle flex items-center justify-center shrink-0 text-text-tertiary group-hover:text-text-secondary transition-colors mt-0.5">
                    <FileText size={12} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[12px] text-text-secondary font-medium truncate">{h.sessionTitle}</span>
                      <span
                        className={`shrink-0 h-4 px-1.5 rounded-full text-[9px] font-semibold uppercase tracking-wider flex items-center border ${
                          h.role === 'user'
                            ? 'bg-bg-elevated text-text-tertiary border-border-subtle'
                            : 'bg-accent/10 text-accent border-accent/20'
                        }`}
                      >
                        {h.role === 'user' ? 'You' : providerLabel(providerForModel(h.model))}
                      </span>
                      <span
                        className="ml-auto shrink-0 text-[11px] text-text-muted tabular-nums"
                        title={formatDateTime(h.ts)}
                      >
                        {shortWhen(h.ts)}
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary mt-1 break-words line-clamp-2 leading-relaxed">
                      {highlight(h.snippet, dq)}
                    </div>
                  </div>
                </div>
              ))}
              {capped && (
                <div className="text-[11px] text-text-muted text-center py-2.5">
                  Showing the first {MAX_HITS} matches. Narrow your search to see the rest.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
