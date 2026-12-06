import { useEffect, useState } from 'react';
import { Copy, Globe2, Monitor, Square, Users } from 'lucide-react';
import { Modal } from './Modal';
import { useSessions } from '../stores/sessions';
import type { CollabShareStatus } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  sessionId: string | null;
}

export function CollabSessionModal({ open, onClose, sessionId }: Props) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const targetId = sessionId || activeId;
  const session = sessions.find((s) => s.id === targetId) || null;
  const [share, setShare] = useState<CollabShareStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function refresh() {
    const r = await window.api.collab.status().catch(() => null);
    const current = r?.ok ? r.shares.find((s) => s.sessionId === targetId) || null : null;
    setShare(current);
  }

  useEffect(() => {
    if (open) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, targetId]);

  async function start(bindHost: string) {
    if (!session) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await window.api.collab.start({ sessionId: session.id, bindHost });
      if (r.ok && r.share) {
        setShare(r.share);
        setMsg('Share started.');
      } else {
        setMsg(r.error || 'Could not start share.');
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!share) return;
    try {
      const r = await window.api.collab.stop(share.shareId);
      if (!r.ok) {
        setMsg(r.error || 'Could not stop the share. It may still be live.');
        return;
      }
      setShare(null);
      setMsg('Share stopped.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  async function copyInvite() {
    if (!share) return;
    try {
      await window.api.clipboard.writeText(share.url);
      setMsg('Invite link copied.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Failed to copy link');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Share live session" icon={<Users size={15} className="text-accent" />} size="md">
      <div className="space-y-4">
        <div>
          <div className="text-sm font-semibold text-text-primary truncate">{session?.title || 'No session selected'}</div>
          <div className="text-[11px] text-text-tertiary mt-1">View-only WebRTC sharing. Guests receive a redacted live transcript and cannot run tools or edit the session.</div>
        </div>

        {share ? (
          <div className="rounded-lg border border-border-subtle bg-bg-input p-3">
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-muted font-semibold">Invite link</div>
            <div className="mt-1 text-xs font-mono text-text-secondary break-all">{share.url}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={copyInvite} className="h-8 px-3 rounded-md bg-bg-panel border border-border-subtle text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5">
                <Copy size={12} /> Copy link
              </button>
              <button onClick={stop} className="h-8 px-3 rounded-md bg-danger/10 border border-danger/25 text-xs text-danger hover:bg-danger/20 inline-flex items-center gap-1.5">
                <Square size={11} /> Stop
              </button>
            </div>
            <div className="mt-3 text-[11px] text-text-tertiary">
              Connected peers: {share.peers.filter((p) => p.connected).length}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              disabled={!session || busy}
              onClick={() => start('127.0.0.1')}
              className="h-8 px-3 rounded-md bg-bg-input hover:bg-bg-hover border border-border-subtle text-xs text-text-secondary disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Monitor size={12} /> Start local
            </button>
            <button
              disabled={!session || busy}
              onClick={() => start('0.0.0.0')}
              className="h-8 px-3 rounded-md bg-bg-input hover:bg-bg-hover border border-border-subtle text-xs text-text-secondary disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Globe2 size={12} /> Start LAN
            </button>
          </div>
        )}

        {msg && <div className="text-[11px] text-text-tertiary">{msg}</div>}
      </div>
    </Modal>
  );
}
