import { useEffect, useRef, useState } from 'react';
import { Notebook, Save, Check, Bot, AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { useSessions } from '../stores/sessions';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

   
                                                                        
                                                                          
                                                                       
   

                                                                                
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function NotesModal({ open, onClose }: Props) {
  const activeSession = useSessions((s) => s.sessions.find((x) => x.id === s.activeId) || null);
  const updateSession = useSessions((s) => s.updateSession);
  const [value, setValue] = useState('');
                                                                               
                                                                                
  const [baseline, setBaseline] = useState('');
  const [saved, setSaved] = useState(false);
  const safeTimeout = useSafeTimeout();
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const ask = usePrompt();

  const remoteNotes = activeSession?.notes || '';
  const dirty = value !== baseline;
                                                                              
                                                                    
  const conflict = !!activeSession && remoteNotes !== baseline && remoteNotes !== value;

                                                              
  useEffect(() => {
    if (open && activeSession) {
      const v = activeSession.notes || '';
      setValue(v);
      setBaseline(v);
    }
  }, [open, activeSession?.id]);

                                                                             
                                                                           
  useEffect(() => {
    if (!open || !activeSession) return;
    if (dirty) return;
    if (remoteNotes !== value) setValue(remoteNotes);
    setBaseline(remoteNotes);
  }, [activeSession?.notes, open]);

                                                                          
                                                                             
                                      
  useEffect(() => {
    if (!open || !activeSession) return;
    safeTimeout(() => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      const n = el.value.length;
      el.setSelectionRange(n, n);
    }, 80);
  }, [open, activeSession?.id]);

  function save() {
    if (!activeSession) return;
    updateSession(activeSession.id, { notes: value });
    setBaseline(value);
    setSaved(true);
    safeTimeout(() => setSaved(false), 1500);
  }

                                                                                 
  function loadRemote() {
    setValue(remoteNotes);
    setBaseline(remoteNotes);
    editorRef.current?.focus();
  }

  function onEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (dirty) save();
    }
  }

  if (!activeSession) {
    return (
      <Modal open={open} onClose={onClose} title="Notes" icon={<Notebook size={15} className="text-accent" />} size="md">
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Notebook size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No active session</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            Notes are stored per session. Open or start a session and its notes will live here.
          </p>
        </div>
      </Modal>
    );
  }

  const chars = value.length;
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Notes"
      icon={<Notebook size={15} className="text-accent" />}
      size="lg"
                                                            
      disableBackdropClose={dirty}
                                                                                
      onRequestClose={
        dirty
          ? () => {
              void (async () => {
                if (await ask.confirm('Discard unsaved notes?', { okLabel: 'Discard', danger: true })) onClose();
              })();
            }
          : undefined
      }
      footer={
        <>
          <div className="mr-auto flex items-center text-[11px]" role="status" aria-live="polite">
            {saved ? (
              <span className="flex items-center gap-1 text-success animate-fade-in">
                <Check size={11} aria-hidden="true" /> Saved
              </span>
            ) : dirty ? (
              <span className="flex items-center gap-1.5 text-text-tertiary">
                <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" /> Unsaved changes
              </span>
            ) : (
              <span className="text-text-muted">All changes saved</span>
            )}
          </div>
          <button
            onClick={save}
            disabled={!dirty}
            aria-label="Save notes"
            className={`h-8 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              saved
                ? 'bg-success text-bg-base'
                : 'bg-accent hover:bg-accent-hover text-accent-foreground disabled:opacity-40 disabled:pointer-events-none'
            }`}
          >
            {saved ? <Check size={12} aria-hidden="true" /> : <Save size={12} aria-hidden="true" />}
            {saved ? 'Saved' : 'Save'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {                                                                   }
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex flex-col gap-1">
              <MicroLabel>Session</MicroLabel>
              <div className="text-[13px] font-medium text-text-primary truncate" title={activeSession.title}>
                {activeSession.title}
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-bg-elevated border border-border-subtle text-[10px] font-medium text-text-tertiary">
              <Bot size={11} aria-hidden="true" /> Shared with the agent
            </span>
          </div>
          <p className="text-[11px] text-text-tertiary leading-relaxed">
            The agent reads and updates this note via{' '}
            <code className="font-mono bg-bg-input px-1 rounded text-text-secondary">note_get</code> /{' '}
            <code className="font-mono bg-bg-input px-1 rounded text-text-secondary">note_put</code>, so it doubles as
            shared scratch context for this session.
          </p>
        </div>

        {                                                                        }
        {conflict && (
          <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[11px] text-warn animate-fade-in">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              The agent changed this note while you were editing. Save keeps your text and overwrites theirs; Load
              latest discards your edits.
            </span>
            <button
              onClick={loadRemote}
              className="shrink-0 font-semibold hover:underline"
              aria-label="Load the agent's latest note, discarding local edits"
            >
              Load latest
            </button>
          </div>
        )}

        {            }
        <div className="flex flex-col gap-1.5">
          <textarea
            ref={editorRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onEditorKeyDown}
            placeholder="Notes that live alongside this session. Reminders, TODOs, context the agent should keep in mind…"
            rows={16}
            spellCheck={false}
            aria-label={`Notes for session ${activeSession.title}`}
            className="w-full px-3.5 py-3 rounded-lg bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm font-mono leading-relaxed text-text-primary placeholder:text-text-muted resize-none transition-colors"
          />
          <div className="flex items-center justify-between text-[10px] text-text-muted px-0.5">
            <span className="tabular-nums">
              {words} {words === 1 ? 'word' : 'words'} · {chars.toLocaleString()}{' '}
              {chars === 1 ? 'character' : 'characters'}
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded bg-bg-elevated border border-border-subtle font-mono text-[9px] text-text-tertiary">
                Ctrl+S
              </kbd>
              to save
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
