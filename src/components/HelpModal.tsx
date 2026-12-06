                                                                          
                                                                        
                                                                             
                                                                                
                                                                          
                                                                   
import { useEffect, useMemo, useState } from 'react';
import {
  HelpCircle,
  Keyboard,
  ExternalLink,
  AppWindow,
  Compass,
  MessageSquare,
  Globe,
  Wrench,
  Lock,
  Settings2,
} from 'lucide-react';
import { Modal } from './Modal';

interface Props {
  open: boolean;
  onClose: () => void;
}

type CatId = 'general' | 'nav' | 'chat' | 'browser' | 'tools';

const CATS: { id: CatId; label: string; icon: typeof Keyboard }[] = [
  { id: 'general', label: 'General', icon: AppWindow },
  { id: 'nav', label: 'Navigation', icon: Compass },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'browser', label: 'Browser', icon: Globe },
  { id: 'tools', label: 'Tools', icon: Wrench },
];

                                                                          
const DEFS: { id: string; label: string; default: string; cat: CatId }[] = [
  { id: 'newSession', label: 'New session', default: 'Ctrl+N', cat: 'general' },
  { id: 'newWindow', label: 'New window', default: 'Ctrl+Shift+N', cat: 'general' },
  { id: 'settings', label: 'Open settings', default: 'Ctrl+,', cat: 'general' },
  { id: 'showShortcuts', label: 'Show this help', default: 'Ctrl+/', cat: 'general' },
  { id: 'palette', label: 'Command palette', default: 'Ctrl+K', cat: 'nav' },
  { id: 'palette2', label: 'Command palette (alt)', default: 'Ctrl+Shift+P', cat: 'nav' },
  { id: 'palette3', label: 'Quick switcher', default: 'Ctrl+P', cat: 'nav' },
  { id: 'nextSession', label: 'Next session', default: 'Ctrl+Shift+]', cat: 'nav' },
  { id: 'prevSession', label: 'Previous session', default: 'Ctrl+Shift+[', cat: 'nav' },
  { id: 'sideChat', label: 'Toggle side chat', default: 'Ctrl+;', cat: 'chat' },
  { id: 'modelPicker', label: 'Model picker', default: 'Ctrl+Shift+I', cat: 'chat' },
  { id: 'permissionPicker', label: 'Permission picker', default: 'Ctrl+Shift+M', cat: 'chat' },
  { id: 'effortPicker', label: 'Effort picker', default: 'Ctrl+Shift+E', cat: 'chat' },
  { id: 'cycleView', label: 'Cycle view mode', default: 'Ctrl+O', cat: 'chat' },
  { id: 'bookmarks', label: 'Open bookmarks', default: 'Ctrl+Shift+B', cat: 'browser' },
  { id: 'bookmarkPage', label: 'Bookmark current page', default: 'Ctrl+D', cat: 'browser' },
  { id: 'focusUrlBar', label: 'Focus URL bar', default: 'Ctrl+L', cat: 'browser' },
  { id: 'browserNewTab', label: 'New tab', default: 'Ctrl+T', cat: 'browser' },
  { id: 'browserCloseTab', label: 'Close tab', default: 'Ctrl+W', cat: 'browser' },
  { id: 'browserNextTab', label: 'Next tab', default: 'Ctrl+Tab', cat: 'browser' },
  { id: 'browserPrevTab', label: 'Previous tab', default: 'Ctrl+Shift+Tab', cat: 'browser' },
  { id: 'browserBack', label: 'Back', default: 'Alt+ArrowLeft', cat: 'browser' },
  { id: 'browserForward', label: 'Forward', default: 'Alt+ArrowRight', cat: 'browser' },
  { id: 'browserReload', label: 'Reload page', default: 'F5', cat: 'browser' },
  { id: 'terminal', label: 'Open terminal', default: 'Ctrl+Shift+T', cat: 'tools' },
  { id: 'diffPane', label: 'Diff viewer', default: 'Ctrl+Shift+D', cat: 'tools' },
];

                                                                              
const BUILTINS: { label: string; keys: string; desc: string }[] = [
  { label: 'Send message', keys: 'Enter', desc: 'Chat composer' },
  { label: 'Insert newline', keys: 'Shift+Enter', desc: 'Chat composer' },
  { label: 'Find', keys: 'Ctrl+F', desc: 'Page / editor search' },
  { label: 'Save file', keys: 'Ctrl+S', desc: 'Code editor' },
  { label: 'Reload page', keys: 'F5', desc: 'Browser pane' },
  { label: 'Close dialog', keys: 'Escape', desc: 'Any open modal' },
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

                                                                          
                                                       
function KeyChips({ chord, tone = 'neutral' }: { chord: string; tone?: 'neutral' | 'custom' | 'muted' }) {
  const tones = {
    neutral: 'bg-bg-input border-border-subtle text-text-secondary',
    custom: 'bg-accent/15 border-accent/30 text-accent',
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

export function HelpModal({ open, onClose }: Props) {
  const [binds, setBinds] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const load = () => {
      window.api.keybindings
        .get()
        .then((r) => setBinds(r.binds || {}))
        .catch(() => setBinds({}));                                  
    };
    load();
                                                               
    window.addEventListener('cab:keybindings-changed', load);
    return () => window.removeEventListener('cab:keybindings-changed', load);
  }, [open]);

  const customCount = useMemo(() => DEFS.filter((d) => binds[d.id]).length, [binds]);

  function openKeybindings() {
    onClose();
    window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'keybindings' }));
  }

  return (
    <Modal open={open} onClose={onClose} title="Help" icon={<HelpCircle size={15} className="text-accent" />}>
      <div className="flex flex-col gap-5">
        {                                }
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard size={13} className="text-text-tertiary" aria-hidden="true" />
            <MicroLabel>Keyboard shortcuts</MicroLabel>
            {customCount > 0 && (
              <span className="inline-flex items-center h-[18px] px-1.5 rounded-full bg-accent/15 border border-accent/30 text-accent text-[10px] font-semibold tabular-nums">
                {customCount} customized
              </span>
            )}
          </div>
          <button
            onClick={openKeybindings}
            className="h-7 px-2.5 rounded-md flex items-center gap-1.5 bg-bg-elevated hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary text-[11px] transition-colors"
            title="Open the keybindings editor"
          >
            <Settings2 size={11} />
            Customize
          </button>
        </div>

        {                                      }
        <div className="flex flex-col gap-3.5 -mt-1.5">
          {CATS.map((c) => {
            const CIcon = c.icon;
            const items = DEFS.filter((d) => d.cat === c.id);
            if (items.length === 0) return null;
            return (
              <section key={c.id} className="rounded-xl border border-border-subtle bg-bg-panel overflow-hidden">
                <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border-subtle bg-bg-elevated/50">
                  <CIcon size={11} className="text-text-tertiary" aria-hidden="true" />
                  <MicroLabel>{c.label}</MicroLabel>
                </div>
                <div className="px-3 py-1.5">
                  {items.map((d) => {
                    const current = binds[d.id] || d.default;
                    const custom = !!binds[d.id];
                    return (
                      <div key={d.id} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="text-xs text-text-secondary truncate">{d.label}</span>
                        <KeyChips chord={current} tone={custom ? 'custom' : 'neutral'} />
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {                         }
          <section className="rounded-xl border border-border-subtle bg-bg-panel overflow-hidden">
            <div className="flex items-center gap-1.5 px-3 py-2 border-b border-border-subtle bg-bg-elevated/50">
              <Lock size={11} className="text-text-tertiary" aria-hidden="true" />
              <MicroLabel>Built in</MicroLabel>
            </div>
            <div className="px-3 py-1.5">
              {BUILTINS.map((b) => (
                <div key={b.label} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 flex items-baseline gap-2">
                    <span className="text-xs text-text-secondary whitespace-nowrap">{b.label}</span>
                    <span className="text-[11px] text-text-muted truncate">{b.desc}</span>
                  </span>
                  <KeyChips chord={b.keys} tone="muted" />
                </div>
              ))}
            </div>
          </section>
        </div>

        {                     }
        <section className="flex flex-col gap-2 border-t border-border-subtle pt-4">
          <MicroLabel>About</MicroLabel>
          <p className="text-xs text-text-tertiary leading-relaxed">
            Apex: desktop client with browser preview, code editor, and chat across Claude, OpenAI/Codex, and xAI/Grok provider paths.
          </p>
          <p className="text-xs text-text-tertiary leading-relaxed">
            Sign in with your Claude.ai Pro/Max account, connect your ChatGPT/Codex account, or connect Grok in
            Settings. Sessions, files, and tokens are stored locally.
          </p>
          <div className="flex items-center gap-3">
            <a
              href="https://docs.claude.com/en/api/messages"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-accent hover:text-accent-hover transition-colors"
            >
              Claude API docs <ExternalLink size={10} />
            </a>
            <a
              href="https://platform.openai.com/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-accent hover:text-accent-hover transition-colors"
            >
              OpenAI API docs <ExternalLink size={10} />
            </a>
            <a
              href="https://docs.x.ai"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-accent hover:text-accent-hover transition-colors"
            >
              xAI API docs <ExternalLink size={10} />
            </a>
          </div>
        </section>
      </div>
    </Modal>
  );
}
