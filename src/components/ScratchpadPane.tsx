import { useEffect, useRef, useState } from 'react';
import { Check, Copy, NotebookPen, Trash2, X } from 'lucide-react';
import { useSessions } from '../stores/sessions';
import { copyText } from '../lib/clipboard';
import { usePrompt } from '../lib/useNativePrompt';

const iconBtnCls =
  'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-40 disabled:pointer-events-none';

export function ScratchpadPane() {
                                                                              
                                                         
  const ask = usePrompt();
  const scratchpad = useSessions((s) => s.scratchpad);
  const setScratchpad = useSessions((s) => s.setScratchpad);
  const setLayout = useSessions((s) => s.setLayout);

  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    },
    [],
  );

  const chars = scratchpad.length;
  const words = scratchpad.trim() ? scratchpad.trim().split(/\s+/).length : 0;

  function onEdit(value: string) {
    setScratchpad(value);                                        
    setSaved(false);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
                                                                          
                                               
    saveTimer.current = window.setTimeout(() => {
      setSaved(true);
      saveTimer.current = window.setTimeout(() => setSaved(false), 2000);
    }, 600);
  }

  function copyAll() {
    if (!scratchpad) return;
    void copyText(scratchpad);
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1400);
  }

  async function clearAll() {
    if (!scratchpad) return;
    if (!(await ask.confirm('Clear the scratchpad? All notes are deleted.', { okLabel: 'Clear', danger: true }))) return;
    setScratchpad('');
  }

  return (
    <div className="flex flex-col h-full bg-bg-panel">
      <div className="h-9 shrink-0 flex items-center justify-between pl-2.5 pr-1.5 border-b border-border-subtle bg-bg-elevated/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <NotebookPen size={12} className="text-accent shrink-0" />
          <span className="text-xs uppercase tracking-wider text-text-muted font-semibold">Scratchpad</span>
          <span className="text-[10px] text-text-tertiary tabular-nums truncate">
            {chars.toLocaleString()} chars · {words.toLocaleString()} words
          </span>
          {saved && (
            <span className="inline-flex items-center gap-1 text-[10px] text-success animate-fade-in shrink-0">
              <Check size={10} /> Saved
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={copyAll}
            disabled={!scratchpad}
            className={iconBtnCls}
            title="Copy all notes"
            aria-label="Copy all scratchpad notes"
          >
            {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
          </button>
          <button
            onClick={clearAll}
            disabled={!scratchpad}
            className="h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40 disabled:pointer-events-none"
            title="Clear all notes"
            aria-label="Clear all scratchpad notes"
          >
            <Trash2 size={12} />
          </button>
          <button
            onClick={() => setLayout({ scratchpadVisible: false })}
            title="Close scratchpad"
            aria-label="Close scratchpad"
            className={iconBtnCls}
          >
            <X size={12} />
          </button>
        </div>
      </div>
      <textarea
        value={scratchpad}
        onChange={(e) => onEdit(e.target.value)}
        spellCheck={false}
        aria-label="Scratchpad notes"
        placeholder={`Persistent notes. They survive sessions, app restarts, and rebuilds.

Good for:
- TODOs across projects
- Reusable snippets and commands
- Context to hand the agent later
- Quick brainstorming

Auto-saves on every keystroke.`}
        className="flex-1 w-full bg-transparent outline-none p-3.5 text-[13px] leading-relaxed text-text-primary placeholder:text-text-muted resize-none font-mono scrollbar-thin"
      />
    </div>
  );
}
