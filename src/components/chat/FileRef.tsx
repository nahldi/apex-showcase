import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileCode, FolderOpen, Copy, ClipboardCopy, Link2 } from 'lucide-react';
import { useSessions } from '../../stores/sessions';
import { ContextMenu, type CtxItem } from '../ContextMenu';

   
                                                    
  
                                                                           
                                                                                  
                                                                                
                     
                                                  
  
                                                                             
                                                                          
                                                          
   

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;

                                                                             
                                                                                  
                                                                             
                                           
const BARE_EXT =
  'md|markdown|mdx|json|jsonc|ya?ml|toml|lock|txt|csv|tsv|log|env|ini|cfg|conf|sql|xml|gitignore';
                                                             
const BARE_EXT_PROBE = new RegExp('\\.(?:' + BARE_EXT + ')\\b', 'i');

                                                                             
                                                                          
                                                                
const FILE_REF_RE = new RegExp(
  '(' +
                  
    'file://[^\\s)<>"\']+' +
    '|' +
                                                                         
    '[A-Za-z]:[\\\\/][^\\s:<>"\'|]+(?:[#:][Ll]?\\d+(?:-[Ll]?\\d+)?)?' +
    '|' +
                                                                                          
    '(?:\\.{0,2}/)?(?:[\\w.@~-]+/)+[\\w.@~-]+\\.[A-Za-z][\\w]{0,9}(?:[#:][Ll]?\\d+(?:-[Ll]?\\d+)?)?' +
    '|' +
                                                                            
    '[\\w][\\w.@~-]*\\.(?:' + BARE_EXT + ')\\b(?:[#:][Ll]?\\d+(?:-[Ll]?\\d+)?)?' +
  ')',
  'g',
);

                                                                    
function stripLocator(ref: string): { path: string; raw: string } {
  const m = ref.match(/^(.*?)(?:[#:](?:L?\d+(?:-L?\d+)?))$/);
  if (m && m[1]) {
                                                                                     
    if (/[\\/]/.test(m[1])) return { path: m[1], raw: ref };
  }
  return { path: ref, raw: ref };
}

function fromFileUrl(u: string): string {
  let p = u.replace(/^file:\/\//, '');
                                                                                     
  if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
  try { p = decodeURIComponent(p); } catch {}
  return p;
}

function isAbsolute(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\');
}

function resolvePath(ref: string, workspaceDir?: string): string {
  let p = ref.startsWith('file://') ? fromFileUrl(ref) : ref;
  if (isAbsolute(p)) return p;
  const ws = (workspaceDir || '').replace(/[\\/]+$/, '');
  if (!ws) return p;
  const sep = ws.includes('\\') ? '\\' : '/';
  const rel = p.replace(/^\.\//, '').split('/').join(sep);
  return ws + sep + rel;
}

                                                                               
                                                                              
                                                                               
                                                                    
function ImageLightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
                                                                               
                                                                            
                                                                    
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
                                                                   
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  useEffect(() => {
    const lastActive = document.activeElement as HTMLElement | null;
    window.addEventListener('keydown', handleKey, true);
    requestAnimationFrame(() => closeRef.current?.focus());
    return () => {
      window.removeEventListener('keydown', handleKey, true);
                                                                  
      try {
        lastActive?.focus();
      } catch {
                                            
      }
    };
  }, [handleKey]);

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={panelRef}
        className="relative flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Preview of ${name}`}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="fixed top-4 right-4 h-9 w-9 rounded-full bg-bg-elevated/80 border border-border-subtle text-text-secondary hover:text-text-primary flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          aria-label="Close preview"
        >
          <X size={16} aria-hidden="true" />
        </button>
        <img src={src} className="max-w-[92vw] max-h-[88vh] rounded-lg shadow-e3 object-contain" alt={name} />
      </div>
    </div>,
    document.body,
  );
}

                                                   
function baseName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export function FileRef({ refText, workspaceDir }: { refText: string; workspaceDir?: string }) {
  const [preview, setPreview] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const { path } = stripLocator(refText);
  const abs = resolvePath(path, workspaceDir);
  const isImage = IMAGE_EXT.test(path);

                                                                               
                                                                               
  const showFlash = (msg: string) => {
    setFlash(msg);
    window.setTimeout(() => setFlash(null), 1100);
  };

  const openInEditor = () => {
    try {
      useSessions.getState().setLayout({ codeVisible: true });
    } catch {}
    window.dispatchEvent(new CustomEvent('cab:agent-open-file', { detail: abs }));
  };

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isImage) {
      setPreview(true);
      return;
    }
    openInEditor();
  };

  const copy = async (text: string, label: string) => {
    try {
      await window.api.clipboard.writeText(text);
      showFlash(label);
    } catch {}
  };

  const copyContents = async () => {
    try {
      const content = await window.api.workspace.readFile(abs);
      if (content == null) {
        showFlash('unreadable');
        return;
      }
      await window.api.clipboard.writeText(content);
      showFlash('contents copied');
    } catch {
      showFlash('read failed');
    }
  };

  const reveal = async () => {
    try {
      const r = await window.api.workspace.revealItem(abs);
      showFlash(r?.ok ? 'revealed' : 'not found');
    } catch {
      showFlash('not found');
    }
  };

  const items: CtxItem[] = [
    isImage
      ? { label: 'Preview image', icon: <FileCode size={13} />, onClick: () => setPreview(true) }
      : { label: 'Open in code editor', icon: <FileCode size={13} />, onClick: openInEditor },
    { label: 'Reveal in file explorer', icon: <FolderOpen size={13} />, onClick: reveal },
    { separator: true, label: '' },
    ...(isImage
      ? []
      : [{ label: 'Copy contents', icon: <Copy size={13} />, onClick: copyContents } as CtxItem]),
    { label: 'Copy filename', icon: <ClipboardCopy size={13} />, onClick: () => copy(baseName(path), 'name copied') },
    { label: 'Copy full path', icon: <Link2 size={13} />, onClick: () => copy(abs, 'path copied') },
  ];

  return (
    <ContextMenu items={items}>
      {(openMenu) => (
        <>
          <span
            role="link"
            tabIndex={0}
            onClick={onClick}
            onContextMenu={openMenu}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onClick(e as any);
            }}
            title={isImage ? `Preview ${abs}` : `Open ${abs} · right-click for more`}
            className="font-mono text-accent hover:underline cursor-pointer break-all"
          >
            {flash ? `✓ ${flash}` : refText}
          </span>
          {preview && (
            <ImageLightbox
              src={'file://' + abs.replace(/\\/g, '/')}
              name={baseName(abs)}
              onClose={() => setPreview(false)}
            />
          )}
        </>
      )}
    </ContextMenu>
  );
}

   
                                                                               
                                                                               
                                                                 
   
export function linkifyFileRefs(text: string, workspaceDir?: string): React.ReactNode {
  if (
    !text ||
    (!text.includes('/') &&
      !text.includes('\\') &&
      !text.includes('file://') &&
      !BARE_EXT_PROBE.test(text))
  ) {
    return text;
  }
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  FILE_REF_RE.lastIndex = 0;
  let i = 0;
  while ((m = FILE_REF_RE.exec(text)) !== null) {
    const start = m.index;
    const matched = m[0];
                                                                             
                                                         
    const before = text.slice(Math.max(0, start - 3), start);
    if (/:\/\/?$/.test(before) || before.endsWith('@')) {
      continue;
    }
    if (start > last) out.push(text.slice(last, start));
    out.push(<FileRef key={`fr-${i++}`} refText={matched} workspaceDir={workspaceDir} />);
    last = start + matched.length;
  }
  if (last === 0) return text;
  if (last < text.length) out.push(text.slice(last));
  return out;
}

                                                                             
                                                           
export function isSingleFileRef(text: string): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  FILE_REF_RE.lastIndex = 0;
  const m = FILE_REF_RE.exec(t);
  return !!m && m.index === 0 && m[0].length === t.length;
}

   
                                                                           
                                                                            
                            
   
export function linkifyChildren(children: React.ReactNode, workspaceDir?: string): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === 'string') return linkifyFileRefs(child, workspaceDir);
    return child;
  });
}
