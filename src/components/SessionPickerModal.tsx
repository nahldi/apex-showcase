import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Pin, Search } from 'lucide-react';
import { Modal } from './Modal';
import { useSessions } from '../stores/sessions';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  body?: string;
                                                                          
                                                                         
                                         
  onPick: (sessionId: string) => void;
                                                           
  closeOnPick?: boolean;
}

                                                                         
                                                   
export function SessionPickerModal({ open, onClose, title, body, onPick, closeOnPick = true }: Props) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (open) setFilter('');
  }, [open]);

  const list = useMemo(() => {
    const visible = sessions.filter((s) => !s.isArchived);
    const q = filter.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, filter]);

  function pick(sessionId: string) {
    onPick(sessionId);
    if (closeOnPick) onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title || 'Pick a session'}
      icon={<MessageSquare size={15} className="text-accent" />}
      size="md"
    >
      <div className="flex flex-col gap-3">
        {body && <p className="text-xs text-text-tertiary leading-relaxed">{body}</p>}

        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
          <input
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
                                                                           
                                        
              if (e.key === 'Enter' && list.length > 0) {
                e.preventDefault();
                pick(list[0].id);
              }
            }}
            placeholder="Filter sessions…"
            aria-label="Filter sessions"
            className="w-full h-9 pl-8 pr-3 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary transition-colors"
          />
        </div>

        <div className="max-h-[50vh] overflow-y-auto -mx-2 px-2 py-0.5 flex flex-col gap-1.5">
          {list.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
              <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                <MessageSquare size={20} className="text-accent" />
              </div>
              <p className="text-sm font-medium text-text-primary">
                {filter.trim() ? 'No sessions match' : 'No open sessions'}
              </p>
              {filter.trim() && (
                <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                  Nothing named like "{filter.trim()}". Try a shorter search.
                </p>
              )}
            </div>
          )}
          {list.map((s) => (
            <button
              key={s.id}
              onClick={() => pick(s.id)}
              className={`w-full text-left flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-all group ${
                s.id === activeId
                  ? 'bg-accent/10 border-accent/40'
                  : 'bg-bg-panel border-border-subtle hover:border-border hover:bg-bg-hover hover:shadow-e1'
              }`}
            >
              {s.pinned ? (
                <Pin size={12} className="rotate-45 text-accent shrink-0" aria-hidden="true" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-text-muted shrink-0" aria-hidden="true" />
              )}
              <span className="flex-1 truncate text-[13px] font-medium text-text-primary">
                {s.title || 'Untitled'}
              </span>
              {s.id === activeId && (
                <span className="shrink-0 inline-flex items-center h-[18px] px-1.5 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-semibold">
                  Active
                </span>
              )}
              <span className="shrink-0 h-[18px] px-1.5 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center tabular-nums">
                {s.messages.length} msgs
              </span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}
