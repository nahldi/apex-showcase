import { useEffect, useRef, useState } from 'react';
import {
  LayoutGrid,
  Globe,
  FileCode,
  MessageSquare,
  NotebookPen,
  PanelTop,
  PanelLeft,
  Eye,
  EyeOff,
  type LucideIcon,
} from 'lucide-react';
import { Tooltip } from './Tooltip';
import { focusRing } from './ui/cn';
import { useSessions } from '../stores/sessions';

   
                                                                        
                                                                          
                                                                        
   
export function PaneTogglePopover() {
  const { layout, setLayout } = useSessions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Tooltip label="Toggle panes" side="bottom">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle panes"
          aria-expanded={open}
          aria-haspopup="menu"
          className={`h-7 w-7 rounded-full flex items-center justify-center transition ${focusRing} ${
            open
              ? 'bg-bg-elevated text-accent'
              : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
          }`}
        >
          <LayoutGrid size={13} />
        </button>
      </Tooltip>
      {open && (
        <div
          role="menu"
                                                                      
                                                                      
          className="absolute right-0 top-full mt-1.5 z-30 w-52 rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in"
        >
          <div className="eyebrow px-3 py-1">
            Visible panes
          </div>
          <PaneToggle
            icon={Globe}
            label="Browser"
            on={layout.browserVisible}
            onClick={() => setLayout({ browserVisible: !layout.browserVisible })}
          />
          <PaneToggle
            icon={FileCode}
            label="Code editor"
            on={layout.codeVisible}
            onClick={() => setLayout({ codeVisible: !layout.codeVisible })}
          />
          <PaneToggle
            icon={MessageSquare}
            label="Chat"
            on={layout.chatVisible}
            onClick={() => setLayout({ chatVisible: !layout.chatVisible })}
          />
          <PaneToggle
            icon={NotebookPen}
            label="Scratchpad"
            on={layout.scratchpadVisible}
            onClick={() => setLayout({ scratchpadVisible: !layout.scratchpadVisible })}
          />
          {                                                                 
                                                                               
                                                                            
                                                                                  
                                                               }
          {layout.toolbarPosition !== 'left' && (
            <>
              <div className="my-1 h-px bg-border-subtle mx-2" />
              <div className="eyebrow px-3 py-1">
                Chrome
              </div>
              <PaneToggle
                icon={PanelTop}
                label="Top toolbar"
                on={layout.topToolbarVisible !== false}
                onClick={() => setLayout({ topToolbarVisible: !(layout.topToolbarVisible !== false) })}
              />
              <PaneToggle
                icon={PanelLeft}
                label="Left sidebar"
                on={layout.leftSidebarVisible !== false}
                onClick={() => setLayout({ leftSidebarVisible: !(layout.leftSidebarVisible !== false) })}
              />
            </>
          )}
          <div className="my-1 h-px bg-border-subtle mx-2" />
          <button
            onClick={() => {
              setLayout({
                browserVisible: true,
                codeVisible: true,
                chatVisible: true,
                scratchpadVisible: false,
                topToolbarVisible: true,
                leftSidebarVisible: true,
              });
              setOpen(false);
            }}
            className={`w-full text-left px-3 py-1.5 text-[11px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition ${focusRing}`}
          >
            Reset to defaults
          </button>
        </div>
      )}
    </div>
  );
}

function PaneToggle({
  icon: Icon,
  label,
  on,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      role="menuitemcheckbox"
      aria-checked={on}
      className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition text-left ${focusRing}`}
    >
      <Icon size={12} className={on ? 'text-accent' : 'text-text-muted'} />
      <span className="flex-1">{label}</span>
      {on ? <Eye size={11} className="text-accent" /> : <EyeOff size={11} className="text-text-muted" />}
    </button>
  );
}
