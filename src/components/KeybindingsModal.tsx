                                                                      
                                                                              
                                                                            
                                                                           
                                                                    
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  RotateCcw,
  Save,
  Check,
  Search,
  AlertTriangle,
  Lock,
  AppWindow,
  Compass,
  MessageSquare,
  Globe,
  Wrench,
  X,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSafeTimeout } from '../lib/useSafeTimeout';

interface Props {
  open: boolean;
  onClose: () => void;
}

type IconType = typeof Keyboard;
type CatId = 'general' | 'nav' | 'chat' | 'browser' | 'tools';

interface BindDef {
  id: string;
  label: string;
  default: string;
  desc: string;
  cat: CatId;
}

const CATS: { id: CatId; label: string; icon: IconType }[] = [
  { id: 'general', label: 'General', icon: AppWindow },
  { id: 'nav', label: 'Navigation', icon: Compass },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'browser', label: 'Browser', icon: Globe },
  { id: 'tools', label: 'Tools', icon: Wrench },
];

const DEFS: BindDef[] = [
  { id: 'newSession', label: 'New session', default: 'Ctrl+N', desc: 'Create new session', cat: 'general' },
  { id: 'newWindow', label: 'New window', default: 'Ctrl+Shift+N', desc: 'Open another app window', cat: 'general' },
  { id: 'settings', label: 'Open settings', default: 'Ctrl+,', desc: 'Open settings page', cat: 'general' },
  { id: 'showShortcuts', label: 'Show shortcuts', default: 'Ctrl+/', desc: 'Open Help modal', cat: 'general' },
  { id: 'palette', label: 'Command palette', default: 'Ctrl+K', desc: 'Fuzzy-find commands + sessions', cat: 'nav' },
  { id: 'palette2', label: 'Command palette (alt)', default: 'Ctrl+Shift+P', desc: 'Alt palette shortcut', cat: 'nav' },
  { id: 'palette3', label: 'Quick switcher', default: 'Ctrl+P', desc: 'Quick session switcher', cat: 'nav' },
  { id: 'nextSession', label: 'Next session', default: 'Ctrl+Shift+]', desc: 'Switch to next session', cat: 'nav' },
  { id: 'prevSession', label: 'Previous session', default: 'Ctrl+Shift+[', desc: 'Switch to previous session', cat: 'nav' },
  { id: 'focusNextPane', label: 'Focus next pane', default: 'Ctrl+]', desc: 'Cycle focus browser → code → chat', cat: 'nav' },
  { id: 'focusPrevPane', label: 'Focus previous pane', default: 'Ctrl+[', desc: 'Cycle focus chat → code → browser', cat: 'nav' },
  { id: 'sideChat', label: 'Toggle side chat', default: 'Ctrl+;', desc: 'Branch conversation in drawer', cat: 'chat' },
  { id: 'modelPicker', label: 'Model picker', default: 'Ctrl+Shift+I', desc: 'Open model picker', cat: 'chat' },
  { id: 'permissionPicker', label: 'Permission picker', default: 'Ctrl+Shift+M', desc: 'Open permission picker', cat: 'chat' },
  { id: 'effortPicker', label: 'Effort picker', default: 'Ctrl+Shift+E', desc: 'Open effort picker', cat: 'chat' },
  { id: 'cycleView', label: 'Cycle view mode', default: 'Ctrl+O', desc: 'Cycle output view mode', cat: 'chat' },
  { id: 'bookmarks', label: 'Open bookmarks', default: 'Ctrl+Shift+B', desc: 'Open bookmarks modal', cat: 'browser' },
  { id: 'bookmarkPage', label: 'Bookmark current page', default: 'Ctrl+D', desc: 'Bookmark current webview page', cat: 'browser' },
  { id: 'focusUrlBar', label: 'Focus URL bar', default: 'Ctrl+L', desc: 'Focus browser pane URL bar', cat: 'browser' },
  { id: 'browserNewTab', label: 'New tab', default: 'Ctrl+T', desc: 'Open a new browser tab', cat: 'browser' },
  { id: 'browserCloseTab', label: 'Close tab', default: 'Ctrl+W', desc: 'Close the active browser tab', cat: 'browser' },
  { id: 'browserNextTab', label: 'Next tab', default: 'Ctrl+Tab', desc: 'Cycle to the next browser tab', cat: 'browser' },
  { id: 'browserPrevTab', label: 'Previous tab', default: 'Ctrl+Shift+Tab', desc: 'Cycle to the previous browser tab', cat: 'browser' },
  { id: 'browserBack', label: 'Back', default: 'Alt+ArrowLeft', desc: 'Navigate the active tab back', cat: 'browser' },
  { id: 'browserForward', label: 'Forward', default: 'Alt+ArrowRight', desc: 'Navigate the active tab forward', cat: 'browser' },
  { id: 'browserReload', label: 'Reload page', default: 'F5', desc: 'Reload the active browser page', cat: 'browser' },
  { id: 'terminal', label: 'Open terminal', default: 'Ctrl+Shift+T', desc: 'Spawn shell terminal', cat: 'tools' },
  { id: 'diffPane', label: 'Diff viewer', default: 'Ctrl+Shift+D', desc: 'Open diff viewer', cat: 'tools' },
];

                                                                            
                                                                              
const BUILTINS: { label: string; keys: string; desc: string }[] = [
  { label: 'Send message', keys: 'Enter', desc: 'Chat composer' },
  { label: 'Insert newline', keys: 'Shift+Enter', desc: 'Chat composer' },
  { label: 'Close dialog', keys: 'Escape', desc: 'Any open modal' },
  { label: 'Find', keys: 'Ctrl+F', desc: 'Page / editor search' },
  { label: 'Save file', keys: 'Ctrl+S', desc: 'Code editor' },
];

                                                                            
                                                     
function splitChord(chord: string): string[] {
  if (!chord) return [];
  const parts: string[] = [];
  let rest = chord;
  for (const mod of ['Ctrl', 'Shift', 'Alt']) {
    if (rest.startsWith(mod + '+') && rest.length > mod.length + 1) {
      parts.push(mod);
      rest = rest.slice(mod.length + 1);
    }
  }
  parts.push(rest);
  return parts;
}

                                                                                 
const KEY_GLYPHS: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
  Backspace: '⌫',
  Delete: 'Del',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  CapsLock: 'Caps',
};
const prettyKey = (k: string) => KEY_GLYPHS[k] || k;

                                                                         
                                                         
function KeyChips({ chord, tone = 'neutral' }: { chord: string; tone?: 'neutral' | 'custom' | 'conflict' | 'muted' }) {
  const tones = {
    neutral: 'bg-bg-input border-border-subtle text-text-secondary',
    custom: 'bg-accent/15 border-accent/30 text-accent',
    conflict: 'bg-warn/10 border-warn/40 text-warn',
    muted: 'bg-bg-input border-border-subtle text-text-muted',
  } as const;
  return (
    <span className="inline-flex items-center gap-1">
      {splitChord(chord).map((k, i) => (
        <kbd
          key={i}
          className={`px-1.5 py-1 rounded border text-[10px] font-mono leading-none shadow-e1 whitespace-nowrap ${tones[tone]}`}
        >
          {prettyKey(k)}
        </kbd>
      ))}
    </span>
  );
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function KeybindingsModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const [binds, setBinds] = useState<Record<string, string>>({});
                                                                               
  const [savedSnapshot, setSavedSnapshot] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const [query, setQuery] = useState('');
  const safeTimeout = useSafeTimeout();
                                                                             
                                                                             
                              
  const captureCleanupRef = useRef<(() => void) | null>(null);

  const cancelCapture = useCallback(() => {
    captureCleanupRef.current?.();
    captureCleanupRef.current = null;
    setEditing(null);
  }, []);

  useEffect(() => {
    if (!open) {
      cancelCapture();
      return;
    }
    setQuery('');
    window.api.keybindings.get().then((r) => {
      const b = r.binds || {};
      setBinds(b);
      setSavedSnapshot(b);
    }).catch(() => {});
                                                
    return () => cancelCapture();
  }, [open, cancelCapture]);

  function captureKey(id: string) {
                                                                       
    if (editing === id) {
      cancelCapture();
      return;
    }
                                                                           
                                                                        
                                                                          
    cancelCapture();
    setEditing(id);

    function listener(e: KeyboardEvent) {
      e.preventDefault();
                                                                           
                                                                             
                                                                       
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        cancelCapture();
        return;
      }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;                                        
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
      const chord = parts.join('+');
      setBinds((b) => {
                                                                             
                                                      
        const def = DEFS.find((d) => d.id === id);
        if (def && chord === def.default) {
          if (!(id in b)) return b;
          const next = { ...b };
          delete next[id];
          return next;
        }
        return { ...b, [id]: chord };
      });
      cancelCapture();
    }
                                                                        
                                                                      
    function mouseCancel(ev: MouseEvent) {
      const t = ev.target as HTMLElement | null;
      if (t && typeof t.closest === 'function' && t.closest(`[data-bind-chip="${id}"]`)) return;
      cancelCapture();
    }
    captureCleanupRef.current = () => {
      window.removeEventListener('keydown', listener, true);
      window.removeEventListener('mousedown', mouseCancel, true);
    };
    window.addEventListener('keydown', listener, true);
    window.addEventListener('mousedown', mouseCancel, true);
  }

  async function save() {
    setSaveErr('');
    try {
      await window.api.keybindings.set(binds);
    } catch (e) {
      setSaveErr(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
      return;                                                                         
    }
    window.dispatchEvent(new CustomEvent('cab:keybindings-changed'));
    setSavedSnapshot(binds);
    setSavedFlash(true);
    safeTimeout(() => setSavedFlash(false), 1500);
  }

  async function reset() {
    if (!(await ask.confirm('Reset all keyboard shortcuts to their defaults? This applies immediately.', { okLabel: 'Reset all', danger: true })))
      return;
    cancelCapture();
    setSaveErr('');
    setBinds({});
                                                                              
                                                                       
    try {
      await window.api.keybindings.set({});
    } catch (e) {
      setSaveErr(`Reset failed: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    window.dispatchEvent(new CustomEvent('cab:keybindings-changed'));
    setSavedSnapshot({});
  }

  function restoreDefault(id: string) {
    setBinds((b) => {
      if (!(id in b)) return b;
      const next = { ...b };
      delete next[id];
      return next;
    });
  }

                                                                             
                                                                               
  const conflicts = useMemo(() => {
    const byChord = new Map<string, BindDef[]>();
    for (const d of DEFS) {
      const c = binds[d.id] || d.default;
      const list = byChord.get(c);
      if (list) list.push(d);
      else byChord.set(c, [d]);
    }
    const out: Record<string, BindDef[]> = {};
    for (const list of byChord.values()) {
      if (list.length < 2) continue;
      for (const d of list) out[d.id] = list.filter((x) => x.id !== d.id);
    }
    return out;
  }, [binds]);

  const customCount = useMemo(() => DEFS.filter((d) => binds[d.id]).length, [binds]);

  const dirty = useMemo(() => {
    const a = Object.keys(binds);
    const b = Object.keys(savedSnapshot);
    if (a.length !== b.length) return true;
    return a.some((k) => binds[k] !== savedSnapshot[k]);
  }, [binds, savedSnapshot]);

  const q = query.trim().toLowerCase();
  const matches = (label: string, desc: string, keys: string) =>
    !q || label.toLowerCase().includes(q) || desc.toLowerCase().includes(q) || keys.toLowerCase().includes(q);
  const groups = CATS.map((c) => ({
    ...c,
    items: DEFS.filter((d) => d.cat === c.id && matches(d.label, d.desc, binds[d.id] || d.default)),
  })).filter((g) => g.items.length > 0);
  const builtinsVisible = BUILTINS.filter((b) => matches(b.label, b.desc, b.keys));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      icon={<Keyboard size={15} className="text-accent" />}
      size="lg"
      footer={
        <div className="flex items-center justify-between w-full gap-3">
          <Button variant="ghost" size="sm" onClick={reset} leftIcon={<RotateCcw size={11} />}>
            Reset all
          </Button>
          <div className="flex items-center gap-3">
            {saveErr && <span className="text-[11px] text-danger animate-fade-in">{saveErr}</span>}
            {dirty && !savedFlash && (
              <span className="flex items-center gap-1.5 text-[11px] text-warn animate-fade-in">
                <span className="h-1.5 w-1.5 rounded-full bg-warn" />
                Unsaved changes
              </span>
            )}
            <button
              onClick={save}
              className={`h-8 px-4 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                savedFlash ? 'bg-success text-bg-base' : 'bg-accent hover:bg-accent-hover text-accent-foreground'
              }`}
            >
              {savedFlash ? <Check size={12} /> : <Save size={12} />}
              {savedFlash ? 'Saved' : 'Save'}
            </button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-text-secondary leading-relaxed">
          Click a key combo to record a replacement; Esc cancels recording. Changes take effect when you Save.
        </p>

        {                               }
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter shortcuts…"
              aria-label="Filter shortcuts"
              className="w-full h-8 pl-8 pr-7 rounded-md bg-bg-input border border-border-subtle text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-accent transition-colors"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-5 w-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary transition-colors"
              >
                <X size={11} />
              </button>
            )}
          </div>
          {customCount > 0 && (
            <span className="shrink-0 inline-flex items-center h-6 px-2 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-semibold tabular-nums">
              {customCount} customized
            </span>
          )}
        </div>

        {                                       }
        <div className="max-h-[50vh] overflow-y-auto pr-1 -mr-2 flex flex-col gap-4">
          {groups.map((g) => {
            const GIcon = g.icon;
            return (
              <section key={g.id}>
                <div className="sticky top-0 z-10 bg-bg-overlay flex items-center gap-1.5 px-2.5 pb-1.5 pt-0.5">
                  <GIcon size={11} className="text-text-tertiary" aria-hidden="true" />
                  <MicroLabel>{g.label}</MicroLabel>
                </div>
                <div className="flex flex-col">
                  {g.items.map((d) => {
                    const current = binds[d.id] || d.default;
                    const custom = !!binds[d.id];
                    const isEditing = editing === d.id;
                    const others = conflicts[d.id];
                    return (
                      <div
                        key={d.id}
                        className={`rounded-lg px-2.5 py-2 transition-colors ${isEditing ? 'bg-accent/5' : 'hover:bg-bg-hover'}`}
                      >
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] text-text-primary font-medium truncate">{d.label}</div>
                            <div className="text-[11px] text-text-tertiary truncate">{d.desc}</div>
                          </div>
                          {custom && !isEditing && (
                            <button
                              onClick={() => restoreDefault(d.id)}
                              className="h-6 w-6 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-bg-hover transition-colors shrink-0"
                              title={`Restore default (${d.default}); applies on Save`}
                              aria-label={`Restore default shortcut for ${d.label}`}
                            >
                              <RotateCcw size={11} />
                            </button>
                          )}
                          <button
                            data-bind-chip={d.id}
                            onClick={() => captureKey(d.id)}
                            title={isEditing ? 'Press the new keys; Esc cancels' : 'Click, then press the new keys'}
                            aria-label={
                              isEditing
                                ? `Recording new keys for ${d.label}. Press a combination, or Escape to cancel.`
                                : `Shortcut for ${d.label}: ${current}. Click to change.`
                            }
                            className={`shrink-0 min-w-[92px] h-7 px-1.5 rounded-md flex items-center justify-end transition-colors ${
                              isEditing
                                ? 'border border-accent/50 bg-accent/10 justify-center'
                                : 'border border-transparent hover:border-border-subtle'
                            }`}
                          >
                            {isEditing ? (
                              <span className="flex items-center gap-1.5 text-[11px] text-accent font-medium whitespace-nowrap">
                                <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
                                Recording…
                              </span>
                            ) : (
                              <KeyChips chord={current} tone={others ? 'conflict' : custom ? 'custom' : 'neutral'} />
                            )}
                          </button>
                        </div>
                        {others && !isEditing && (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-warn animate-fade-in">
                            <AlertTriangle size={11} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              Same keys as {others.map((o) => o.label).join(', ')}; only one of them will fire.
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {                                                                        }
          {builtinsVisible.length > 0 && (
            <section>
              <div className="sticky top-0 z-10 bg-bg-overlay flex items-center gap-1.5 px-2.5 pb-1.5 pt-0.5">
                <Lock size={11} className="text-text-tertiary" aria-hidden="true" />
                <MicroLabel>Built in</MicroLabel>
              </div>
              <div className="mx-0.5 rounded-lg border border-border-subtle bg-bg-panel px-3 py-2.5 flex flex-col gap-2">
                {builtinsVisible.map((b) => (
                  <div key={b.label} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0 flex items-baseline gap-2">
                      <span className="text-[12px] text-text-secondary whitespace-nowrap">{b.label}</span>
                      <span className="text-[11px] text-text-muted truncate">{b.desc}</span>
                    </div>
                    <KeyChips chord={b.keys} tone="muted" />
                  </div>
                ))}
                <p className="text-[10px] text-text-muted leading-snug pt-0.5">
                  Fixed in their components; remapping them is not supported.
                </p>
              </div>
            </section>
          )}

          {                         }
          {groups.length === 0 && builtinsVisible.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
              <div className="h-10 w-10 rounded-xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                <Search size={16} className="text-text-muted" aria-hidden="true" />
              </div>
              <p className="text-sm text-text-secondary">No shortcuts match "{query.trim()}"</p>
              <button onClick={() => setQuery('')} className="text-xs text-accent hover:text-accent-hover transition-colors">
                Clear filter
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
