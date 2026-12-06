import { useEffect, useRef, useState } from 'react';
import { Sparkles, Save, Check, Bot, Trash2, Folder, Quote } from 'lucide-react';
import { Modal } from './Modal';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';
import type { WorkspacePersona } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  sessionId?: string;
}

                                                                            
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

   
                                                                         
                                                                               
                                                                             
                                                                            
                                                                           
                                                              
   
export function PersonaModal({ open, onClose, sessionId }: Props) {
  const [dir, setDir] = useState('');
  const [persona, setPersona] = useState<WorkspacePersona | null>(null);
  const [name, setName] = useState('');
  const [profile, setProfile] = useState('');
  const [baseline, setBaseline] = useState('');
  const [baseName, setBaseName] = useState('');
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [loading, setLoading] = useState(false);
  const safeTimeout = useSafeTimeout();
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const ask = usePrompt();

  const dirty = profile !== baseline || name !== baseName;

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    setLoading(true);
    void window.api.persona
      .get(sessionId)
      .then((res) => {
        if (cancel) return;
        setDir(res?.dir || '');
        const p = res?.persona || null;
        setPersona(p);
        const prof = p?.profile || '';
        const nm = p?.name || '';
        setProfile(prof);
        setBaseline(prof);
        setName(nm);
        setBaseName(nm);
      })
      .finally(() => !cancel && setLoading(false));
    return () => {
      cancel = true;
    };
  }, [open, sessionId]);

  async function save() {
    if (!dir) return;
    setSaveErr('');
    try {
      const res = await window.api.persona.set({ sessionId, profile, name });
      if (res?.ok) {
        setPersona(res.persona || null);
        setBaseline(profile);
        setBaseName(name);
        setSaved(true);
        safeTimeout(() => setSaved(false), 1500);
      } else {
        setSaveErr('Save failed. Your text is kept, retry.');
      }
    } catch (e) {
                                                                                
                                                                     
      setSaveErr(`Save failed: ${e instanceof Error ? e.message : String(e)}. Your text is kept, retry.`);
    }
  }

  async function clearPersona() {
    if (!dir) return;
    setSaveErr('');
    try {
      const res = await window.api.persona.set({ sessionId, clear: true });
      if (res?.ok) {
        setPersona(null);
        setProfile('');
        setBaseline('');
        setName('');
        setBaseName('');
      } else {
        setSaveErr('Clear failed. The existing persona is untouched.');
      }
    } catch (e) {
                                                                      
      setSaveErr(`Clear failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function onEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (dirty) void save();
    }
  }

  const folder = dir ? dir.split(/[\\/]/).filter(Boolean).pop() || dir : '';
  const voice = persona?.autoVoice || [];
  const contributors = persona?.contributors?.length || 0;

  if (!dir && !loading) {
    return (
      <Modal open={open} onClose={onClose} title="Persona" icon={<Sparkles size={15} className="text-accent" />} size="md">
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Sparkles size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No workspace selected</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            Each persona belongs to a workspace. Pick a workspace folder for this session and its evolving identity will
            live here, inherited by the next session you open in that folder.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Persona"
      icon={<Sparkles size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose={dirty}
                                                                                        
      onRequestClose={
        dirty
          ? () => {
              void (async () => {
                if (await ask.confirm('Discard unsaved persona edits?', { okLabel: 'Discard', danger: true })) onClose();
              })();
            }
          : undefined
      }
      footer={
        <>
          <div className="mr-auto flex items-center gap-3 text-[11px]" role="status" aria-live="polite">
            {saveErr ? (
              <span className="text-danger animate-fade-in">{saveErr}</span>
            ) : saved ? (
              <span className="flex items-center gap-1 text-success animate-fade-in">
                <Check size={11} aria-hidden="true" /> Saved
              </span>
            ) : dirty ? (
              <span className="flex items-center gap-1.5 text-text-tertiary">
                <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" /> Unsaved changes
              </span>
            ) : persona ? (
              <span className="text-text-muted">
                rev {persona.revisions} · {contributors} session{contributors === 1 ? '' : 's'} · updated{' '}
                {new Date(persona.updatedAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="text-text-muted">Not started yet</span>
            )}
          </div>
          {persona && (
            <button
              onClick={clearPersona}
              aria-label="Clear persona for this workspace"
              className="h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
            >
              <Trash2 size={12} aria-hidden="true" /> Clear
            </button>
          )}
          <button
            onClick={save}
            disabled={!dirty}
            aria-label="Save persona"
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
        {                              }
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2">
              <Folder size={13} className="text-text-tertiary shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-text-primary truncate" title={dir}>
                {folder}
              </span>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-bg-elevated border border-border-subtle text-[10px] font-medium text-text-tertiary">
              <Bot size={11} aria-hidden="true" /> Self-authored · inherited next session
            </span>
          </div>
          <p className="text-[11px] text-text-tertiary leading-relaxed">
            This is the assistant's evolving identity for this workspace. It grows it itself via{' '}
            <code className="font-mono bg-bg-input px-1 rounded text-text-secondary">persona_update</code> as it learns
            your voice and the through-line of the work, and the next session here inherits it.
          </p>
        </div>

        {          }
        <div className="flex flex-col gap-1.5">
          <MicroLabel>Goes by</MicroLabel>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (dirty) void save();
              }
            }}
            placeholder="(unnamed, the assistant can name itself here)"
            maxLength={60}
            className="w-full h-9 px-3 rounded-lg bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary placeholder:text-text-muted transition-colors"
          />
        </div>

        {                                      }
        {(persona?.autoFocus || voice.length > 0) && (
          <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg-elevated/40 px-3 py-2.5">
            <MicroLabel>Learned automatically</MicroLabel>
            {persona?.autoFocus && (
              <div className="text-[11px] text-text-secondary leading-relaxed">
                <span className="text-text-tertiary">Through-line:</span> {persona.autoFocus}
              </div>
            )}
            {voice.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-text-tertiary">How you talk (samples it's matching):</span>
                {voice.slice(-4).map((v, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-[11px] text-text-secondary italic">
                    <Quote size={10} className="mt-0.5 shrink-0 text-text-muted" aria-hidden="true" />
                    <span className="min-w-0">{v}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {                      }
        <div className="flex flex-col gap-1.5">
          <MicroLabel>Persona (self-authored)</MicroLabel>
          <textarea
            ref={editorRef}
            value={profile}
            onChange={(e) => setProfile(e.target.value)}
            onKeyDown={onEditorKeyDown}
            placeholder="The assistant writes this itself over time: who it is in this workspace, the voice that fits you, what it's learned. You can hand-edit it too."
            rows={12}
            spellCheck={false}
            className="w-full px-3.5 py-3 rounded-lg bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm font-mono leading-relaxed text-text-primary placeholder:text-text-muted resize-none transition-colors"
          />
          <div className="flex items-center justify-between text-[10px] text-text-muted px-0.5">
            <span className="tabular-nums">{profile.length.toLocaleString()} characters</span>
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
