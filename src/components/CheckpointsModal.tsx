                                                                               
                                                                             
                                                                         
                                                                             
                                                              
import { useCallback, useEffect, useRef, useState } from 'react';
import { Save, RotateCcw, Trash2, Plus, History, Check, AlertTriangle, Loader2 } from 'lucide-react';
import { Modal } from './Modal';
import { usePrompt } from '../lib/useNativePrompt';
import { sessionsListEqual, useSessions } from '../stores/sessions';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { formatDateTime, formatDateShort } from '../lib/formatDate';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                                     
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                               
                                                                            
                                                                                  
function timeAgo(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  if (diff < 45_000) return 'just now';
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return days === 1 ? '1 day ago' : `${days} days ago`;
  return formatDateShort(ts);
}

function countMessages(n: number): string {
  return n === 1 ? '1 message' : `${n} messages`;
}

export function CheckpointsModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const sessions = useSessions((state) => state.sessions, sessionsListEqual);
  const activeId = useSessions((state) => state.activeId);
  const { saveCheckpoint, deleteCheckpoint, restoreCheckpoint, listCheckpoints } = useSessions.getState();
  const session = sessions.find((s) => s.id === activeId);
  const sessionId = session?.id;
  const [list, setList] = useState<ReturnType<typeof listCheckpoints>>([]);
  const [label, setLabel] = useState('');
  const [flash, setFlash] = useState<{ text: string; tone: 'success' | 'warn' } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const flashSeq = useRef(0);
  const safeTimeout = useSafeTimeout();

  type Checkpoint = ReturnType<typeof listCheckpoints>[number];

  const refresh = useCallback(() => {
    if (!sessionId) return;
    setList(listCheckpoints(sessionId));
  }, [sessionId, listCheckpoints]);

                                                                              
  useEffect(() => {
    if (!open) return;
    setLabel('');
    setFlash(null);
    refresh();
  }, [open, refresh]);

                                                                        
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [open]);

                                                                             
                                                                    
  function showFlash(text: string, tone: 'success' | 'warn' = 'success') {
    const id = ++flashSeq.current;
    setFlash({ text, tone });
    safeTimeout(() => {
      if (flashSeq.current === id) setFlash(null);
    }, 2600);
  }

  async function save() {
    if (!session || busyAction) return;
    const sid = session.id;
    setBusyAction('save');
    try {
      const result = await saveCheckpoint(sid, label.trim() || undefined);
      if (useSessions.getState().activeId !== sid) return;
      setList(listCheckpoints(sid));
      if (!result.ok) {
        showFlash(result.error || 'Checkpoint was not created.', 'warn');
        return;
      }
      setLabel('');
      if (result.warning) showFlash(result.warning, 'warn');
      else showFlash(`Checkpoint saved with ${countMessages(result.messageCount || 0)}.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function restore(cp: Checkpoint) {
    if (!session || busyAction) return;
    const sid = session.id;
    const ok = await ask.confirm(
      `Restore "${cp.label}"? The session rewinds to this snapshot (${countMessages(cp.messages)}). Current messages are replaced, so save a new checkpoint first if you want to keep them.`,
      { okLabel: 'Restore' },
    );
    if (!ok) return;
    setBusyAction(cp.id);
    try {
      const result = await restoreCheckpoint(sid, cp.id);
      if (useSessions.getState().activeId !== sid) return;
      setList(listCheckpoints(sid));
      if (!result.ok) showFlash(result.error || 'Checkpoint was not restored.', 'warn');
      else if (result.warning) showFlash(result.warning, 'warn');
      else showFlash(`Rewound to "${cp.label}".`);
    } finally {
      setBusyAction(null);
    }
  }

  async function remove(cp: Checkpoint) {
    if (!session || busyAction) return;
    const ok = await ask.confirm(`Delete checkpoint "${cp.label}"? This cannot be undone.`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
                                                                                
                                                                                
    deleteCheckpoint(session.id, cp.id);
    refresh();
  }

  if (!session) {
    return (
      <Modal open={open} onClose={onClose} title="Checkpoints" icon={<Save size={15} className="text-accent" />}>
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <div className="h-12 w-12 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
            <History size={20} className="text-text-tertiary" />
          </div>
          <p className="text-sm font-medium text-text-primary">No active session</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            Open a session first; checkpoints save and restore its message history.
          </p>
        </div>
      </Modal>
    );
  }

  const sorted = [...list].sort((a, b) => b.ts - a.ts);
  const latestId = sorted[0]?.id;

  return (
    <Modal open={open} onClose={onClose} title="Checkpoints" icon={<Save size={15} className="text-accent" />}>
      <div className="flex flex-col gap-5">
        {                                   }
        <div className="flex flex-col gap-2">
          <p className="text-sm text-text-secondary leading-relaxed">
            Save a snapshot of <span className="text-text-primary font-medium">{session.title}</span> before a risky
            agent run or a big edit; you can rewind the conversation to it anytime.
          </p>
          <div className="flex gap-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void save();
              }}
              placeholder="Label this snapshot (optional)"
              aria-label="Checkpoint label"
              className="flex-1 min-w-0 h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary transition-colors"
            />
            <button
              onClick={() => { void save(); }}
              disabled={!!busyAction}
              className="h-9 px-3.5 shrink-0 rounded-lg text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition-colors flex items-center gap-1.5"
            >
              {busyAction === 'save' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              Save now
            </button>
          </div>
          <p className="text-[11px] text-text-muted">
            Captures the {countMessages(session.messages.length)} currently in this session.
          </p>
        </div>

        {                                                   }
        {flash && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] animate-fade-in ${
              flash.tone === 'warn'
                ? 'border border-warning/30 bg-warning/5 text-warning'
                : 'border border-success/30 bg-success/5 text-success'
            }`}
          >
            {flash.tone === 'warn'
              ? <AlertTriangle size={13} className="shrink-0" />
              : <Check size={13} className="shrink-0" />}
            <span className="flex-1 min-w-0 break-words">{flash.text}</span>
          </div>
        )}

        {                                 }
        {sorted.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <History size={20} className="text-accent" />
            </div>
            <p className="text-sm font-medium text-text-primary">No checkpoints yet</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Snapshots you save appear here, newest first, ready to restore with one click.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <MicroLabel>Saved checkpoints</MicroLabel>
              <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                {sorted.length}
              </span>
            </div>
            <div className="flex flex-col gap-2 max-h-[46vh] overflow-y-auto pr-0.5">
              {sorted.map((c) => {
                const isLatest = c.id === latestId;
                return (
                  <div
                    key={c.id}
                    className="group rounded-xl border border-border-subtle bg-bg-panel p-3 transition-all animate-fade-in hover:border-border hover:shadow-e2"
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${
                          isLatest
                            ? 'bg-accent/10 border-accent/20 text-accent'
                            : 'bg-bg-elevated border-border-subtle text-text-tertiary'
                        }`}
                        aria-hidden="true"
                      >
                        <History size={15} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[13px] font-medium text-text-primary truncate">{c.label}</span>
                          {isLatest && (
                            <span className="shrink-0 inline-flex items-center h-[18px] px-1.5 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-semibold">
                              Latest
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-tertiary truncate" title={formatDateTime(c.ts)}>
                          {countMessages(c.messages)} · {timeAgo(c.ts, now)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 opacity-70 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          onClick={() => restore(c)}
                          disabled={!!busyAction}
                          className="h-7 px-2.5 rounded-md flex items-center gap-1.5 text-[11px] font-medium bg-bg-elevated text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                          title="Rewind the session to this snapshot"
                          aria-label={`Restore checkpoint ${c.label}`}
                        >
                          <RotateCcw size={11} />
                          Restore
                        </button>
                        <button
                          onClick={() => remove(c)}
                          disabled={!!busyAction}
                          className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                          title="Delete checkpoint"
                          aria-label={`Delete checkpoint ${c.label}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {                                   }
        <p className="text-[10px] text-text-tertiary leading-snug border-t border-border-subtle pt-3">
          Checkpoints keep a full copy of the message list at save time, stored locally in{' '}
          <code className="font-mono bg-bg-input px-1 rounded">store.json</code> next to your sessions. Restoring
          replaces the current messages but never touches other checkpoints.
        </p>
      </div>
    </Modal>
  );
}
