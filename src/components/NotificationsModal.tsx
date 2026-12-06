                                                                         
                                                                             
                                                                             
                                                                        
                                                                      
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, Check, CheckCheck, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { ErrorState } from './ui';
import { formatDateShort, formatDateTime, formatTimeShort } from '../lib/formatDate';
import type { AppNotification, NotificationCategory } from '../types';

type NotifEntry = AppNotification;

                                                                             
const CATEGORIES: NotificationCategory[] = ['worker', 'update', 'error', 'mention', 'system'];
const CATEGORY_BADGE: Record<NotificationCategory, string> = {
  worker: 'bg-info/10 border-info/30 text-info',
  update: 'bg-accent/10 border-accent/30 text-accent',
  error: 'bg-danger/10 border-danger/30 text-danger',
  mention: 'bg-warn/10 border-warn/30 text-warn',
  system: 'bg-bg-panel border-border-subtle text-text-tertiary',
};

                                                                      
function categoryOf(n: NotifEntry): NotificationCategory {
  return n.category && CATEGORIES.includes(n.category) ? n.category : 'system';
}

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                   
function dayLabel(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return formatDateShort(d);
}

export function NotificationsModal({ open, onClose }: Props) {
  const [items, setItems] = useState<NotifEntry[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [catFilter, setCatFilter] = useState<NotificationCategory | 'all'>('all');
  const [justMarked, setJustMarked] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
                                                                           
                                                                            
                                                                           
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const markFlashTimer = useRef<number | null>(null);
  const confirmTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
                                                                         
                                                                                  
    setFilter('all');
    setCatFilter('all');
    setJustMarked(false);
    setConfirmClear(false);
    setActionErr(null);
    let live = true;
    window.api.notifications
      .list()
      .then((rows) => {
        if (!live) return;
        setItems(Array.isArray(rows) ? rows : []);
        setLoadErr(null);
      })
      .catch((e) => {
        if (!live) return;
                                                                            
        setItems([]);
        setLoadErr(e instanceof Error ? e.message : String(e ?? 'unknown error'));
      });
    const off = window.api.notifications.onAdded((entry) => {
                                                                                
                                                                              
                                                                              
      setItems((cur) => [entry, ...cur.filter((n) => n.id !== entry.id)].slice(0, 200));
    });
    return () => {
      live = false;
      off();
    };
  }, [open, reloadTick]);

                                                                              
  useEffect(
    () => () => {
      if (markFlashTimer.current) window.clearTimeout(markFlashTimer.current);
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    [],
  );

  const unread = items.reduce((a, n) => a + (n.read ? 0 : 1), 0);

                                                                          
                                                 
  const catCounts = useMemo(() => {
    const out = { worker: 0, update: 0, error: 0, mention: 0, system: 0 } as Record<NotificationCategory, number>;
    for (const n of items) out[categoryOf(n)] += 1;
    return out;
  }, [items]);

                                                                               
                                                                                
  const groups = useMemo(() => {
    let visible = filter === 'unread' ? items.filter((n) => !n.read) : items;
    if (catFilter !== 'all') visible = visible.filter((n) => categoryOf(n) === catFilter);
    const out: { label: string; items: NotifEntry[] }[] = [];
    for (const n of visible) {
      const label = dayLabel(n.ts);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(n);
      else out.push({ label, items: [n] });
    }
    return out;
  }, [items, filter, catFilter]);

  async function markRead() {
    try {
      await window.api.notifications.markAllRead();
    } catch (e) {
                                                                                 
                                          
      setActionErr(`Couldn't mark all read: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setActionErr(null);
    setItems((cur) => cur.map((n) => ({ ...n, read: true })));
    setJustMarked(true);
    if (markFlashTimer.current) window.clearTimeout(markFlashTimer.current);
    markFlashTimer.current = window.setTimeout(() => setJustMarked(false), 2000);
  }

                                                                                      
  async function clearAll() {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => setConfirmClear(false), 2600);
      return;
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    setConfirmClear(false);
    try {
      await window.api.notifications.clear();
    } catch (e) {
                                                                                         
      setActionErr(`Couldn't clear the log: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setActionErr(null);
    setItems([]);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Notifications"
      icon={<Bell size={14} className="text-accent" />}
      size="md"
      footer={
        <div className="flex items-center gap-2">
          <button
            onClick={markRead}
            disabled={items.length === 0 || (unread === 0 && !justMarked)}
            aria-label={unread > 0 ? `Mark all ${unread} notifications read` : 'Mark all notifications read'}
            className={`h-8 px-3 rounded-md text-xs transition-colors disabled:opacity-40 flex items-center gap-1.5 ${
              justMarked ? 'text-success' : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {justMarked ? (
              <>
                <Check size={12} /> All read
              </>
            ) : (
              <>
                <CheckCheck size={12} />
                Mark all read
                {unread > 0 && (
                  <span className="h-4 min-w-4 px-1 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-semibold tabular-nums flex items-center justify-center">
                    {unread}
                  </span>
                )}
              </>
            )}
          </button>
          <button
            onClick={clearAll}
            disabled={items.length === 0}
            aria-label={confirmClear ? 'Confirm clearing the notification log' : 'Clear the notification log'}
            className={`h-8 px-3 rounded-md text-xs transition-colors disabled:opacity-40 flex items-center gap-1.5 ${
              confirmClear
                ? 'bg-danger/15 text-danger hover:bg-danger/25 font-medium'
                : 'text-text-secondary hover:bg-danger/10 hover:text-danger'
            }`}
          >
            <Trash2 size={12} />
            {confirmClear ? 'Confirm clear' : 'Clear all'}
          </button>
        </div>
      }
    >
      {loadErr ? (
                                                                            
        <ErrorState
          title="Couldn't load notifications"
          description={`The notification log could not be read, so this list is not your inbox. ${loadErr}`}
          onRetry={() => {
            setLoadErr(null);
            setReloadTick((n) => n + 1);
          }}
        />
      ) : items.length === 0 ? (
                                 
        <div className="flex flex-col items-center gap-2.5 py-10 text-center animate-fade-in">
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Bell size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No notifications yet</p>
          <p className="text-xs text-text-tertiary max-w-xs leading-relaxed">
            Desktop alerts the app sends, finished agent runs, approvals waiting, routine results, are logged here so you
            can catch up after stepping away.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {                                                                              }
          {actionErr && (
            <div role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              {actionErr}
            </div>
          )}
          {                                                }
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5" role="group" aria-label="Filter notifications">
              {(['all', 'unread'] as const).map((f) => {
                const on = filter === f;
                const count = f === 'all' ? items.length : unread;
                return (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    aria-pressed={on}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                      on
                        ? 'border-accent/60 bg-accent/10 text-text-primary'
                        : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                    }`}
                  >
                    {f === 'all' ? 'All' : 'Unread'}
                    <span
                      className={`h-4 min-w-4 px-1 rounded-full text-[10px] tabular-nums flex items-center justify-center border ${
                        f === 'unread' && count > 0
                          ? 'bg-accent/15 border-accent/30 text-accent font-semibold'
                          : 'bg-bg-panel border-border-subtle text-text-tertiary'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-text-muted shrink-0">
              {items.length >= 200 ? 'Showing the last 200' : unread === 0 ? 'All caught up' : `${items.length} total`}
            </span>
          </div>

          {                                                     }
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter notifications by category">
            <button
              onClick={() => setCatFilter('all')}
              aria-pressed={catFilter === 'all'}
              className={`h-6 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                catFilter === 'all'
                  ? 'border-accent/60 bg-accent/10 text-text-primary'
                  : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
              }`}
            >
              All categories
            </button>
            {CATEGORIES.map((c) => {
              const on = catFilter === c;
              return (
                <button
                  key={c}
                  onClick={() => setCatFilter(on ? 'all' : c)}
                  aria-pressed={on}
                  aria-label={`Show ${c} notifications (${catCounts[c]})`}
                  className={`h-6 px-2 rounded-lg border text-[11px] font-medium flex items-center gap-1 capitalize transition-colors ${
                    on
                      ? 'border-accent/60 bg-accent/10 text-text-primary'
                      : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                  }`}
                >
                  {c}
                  <span className="text-[10px] tabular-nums text-text-muted">{catCounts[c]}</span>
                </button>
              );
            })}
          </div>

          {groups.length === 0 ? (
                                                       
            <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
              <div className="h-10 w-10 rounded-xl bg-success/10 border border-success/20 flex items-center justify-center">
                <Check size={18} className="text-success" />
              </div>
              <p className="text-[13px] font-medium text-text-primary">
                {catFilter !== 'all' ? 'Nothing here' : 'All caught up'}
              </p>
              <p className="text-[11px] text-text-tertiary">
                {catFilter !== 'all'
                  ? `No ${filter === 'unread' ? 'unread ' : ''}${catFilter} notifications.`
                  : 'No unread notifications.'}
              </p>
            </div>
          ) : (
                                                                                         
            <div className="flex flex-col gap-2.5">
              {groups.map((g) => (
                <section key={g.label} aria-label={g.label}>
                  <div className="flex items-center gap-2 pb-1.5">
                    <MicroLabel>{g.label}</MicroLabel>
                    <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
                  </div>
                  <ul className="flex flex-col gap-1.5" aria-label={`Notifications from ${g.label}`}>
                    {g.items.map((n) => (
                      <li
                        key={n.id}
                        className={`rounded-xl border px-3.5 py-2.5 transition-colors animate-fade-in ${
                          n.read
                            ? 'bg-bg-panel border-border-subtle'
                            : 'bg-bg-elevated border-accent/30'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-[7px] h-1.5 w-1.5 rounded-full shrink-0 ${n.read ? 'bg-border' : 'bg-accent'}`}
                            aria-hidden="true"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[13px] font-medium truncate ${
                                  n.read ? 'text-text-secondary' : 'text-text-primary'
                                }`}
                              >
                                {n.title || 'Notification'}
                              </span>
                              <span className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`h-4 px-1.5 rounded-full border text-[9px] font-semibold uppercase tracking-wide flex items-center ${CATEGORY_BADGE[categoryOf(n)]}`}
                                  aria-label={`Category: ${categoryOf(n)}`}
                                >
                                  {categoryOf(n)}
                                </span>
                                {n.silent && (
                                  <span title="Delivered silently (no sound)" aria-label="Delivered silently">
                                    <BellOff size={10} className="text-text-muted" />
                                  </span>
                                )}
                                <time
                                  className="text-[10px] text-text-muted tabular-nums"
                                  title={formatDateTime(n.ts)}
                                  dateTime={new Date(n.ts).toISOString()}
                                >
                                  {formatTimeShort(n.ts)}
                                </time>
                              </span>
                            </div>
                            {n.body && (
                              <p
                                className={`mt-0.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                                  n.read ? 'text-text-tertiary' : 'text-text-secondary'
                                }`}
                              >
                                {n.body}
                              </p>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
