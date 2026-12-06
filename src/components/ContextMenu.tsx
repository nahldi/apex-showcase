import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface CtxItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  destructive?: boolean;
  separator?: boolean;
  disabled?: boolean;
                                                                              
                                                                               
  ariaLabel?: string;
  onClick?: () => void;
}

interface Props {
  items: CtxItem[];
                                                                 
  menuLabel?: string;
  children: (open: (e: React.MouseEvent) => void) => ReactNode;
}

export interface ContextMenuPlacement {
  left: number;
  top: number;
  maxWidth: number;
  maxHeight: number;
}

                                                                                 
export function getContextMenuPlacement(
  anchorX: number,
  anchorY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  gap = 8,
): ContextMenuPlacement {
  const horizontalGap = Math.max(0, Math.min(gap, viewportWidth / 2));
  const verticalGap = Math.max(0, Math.min(gap, viewportHeight / 2));
  const maxWidth = Math.max(0, viewportWidth - horizontalGap * 2);
  const maxHeight = Math.max(0, viewportHeight - verticalGap * 2);
  const width = Math.min(Math.max(0, menuWidth), maxWidth);
  const height = Math.min(Math.max(0, menuHeight), maxHeight);
  const maxLeft = Math.max(horizontalGap, viewportWidth - horizontalGap - width);
  const left = Math.min(Math.max(anchorX, horizontalGap), maxLeft);

  let top: number;
  if (anchorY + height <= viewportHeight - verticalGap) {
    top = Math.max(verticalGap, anchorY);
  } else if (anchorY - height >= verticalGap) {
    top = anchorY - height;
  } else {
    const maxTop = Math.max(verticalGap, viewportHeight - verticalGap - height);
    top = Math.min(Math.max(anchorY, verticalGap), maxTop);
  }

  return { left, top, maxWidth, maxHeight };
}

export function ContextMenu({ items, menuLabel, children }: Props) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [placement, setPlacement] = useState<ContextMenuPlacement | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!pos || !ref.current) return;
    const menu = ref.current;
    const place = () => {
      const gap = 8;
      const maxWidth = Math.max(0, window.innerWidth - gap * 2);
      const maxHeight = Math.max(0, window.innerHeight - gap * 2);
      menu.style.maxWidth = `${maxWidth}px`;
      menu.style.maxHeight = `${maxHeight}px`;
      const rect = menu.getBoundingClientRect();
      setPlacement(getContextMenuPlacement(
        pos.x,
        pos.y,
        rect.width,
        rect.height,
        window.innerWidth,
        window.innerHeight,
        gap,
      ));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [pos, items]);

  useEffect(() => {
    if (!pos) return;
    function close(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setPos(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setPos(null);
    }
                                                                            
                                                                                
                                            
    function onBlur() { setPos(null); }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
                                                                           
                                                                    
    const first = ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
    first?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [pos]);

                                                                             
                                                                                
  function onMenuKeyDown(e: React.KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const menuItems = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (!menuItems.length) return;
    const cur = menuItems.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = menuItems.length - 1;
    else if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % menuItems.length;
    else next = cur < 0 ? menuItems.length - 1 : (cur - 1 + menuItems.length) % menuItems.length;
    menuItems[next]?.focus();
  }

  function open(e: React.MouseEvent) {
    e.preventDefault();
    setPlacement(null);
    setPos({ x: e.clientX, y: e.clientY });
  }

  return (
    <>
      {children(open)}
      {pos && (
        <div
          ref={ref}
          role="menu"
          aria-label={menuLabel}
          aria-orientation="vertical"
          onKeyDown={onMenuKeyDown}
          className="fixed z-[200] min-w-44 overflow-y-auto overscroll-contain rounded-[14px] bg-bg-elevated shadow-e3 p-[7px] animate-slide-up"
          style={{
            left: placement?.left ?? 8,
            top: placement?.top ?? 8,
            maxWidth: placement?.maxWidth ?? Math.max(0, window.innerWidth - 16),
            maxHeight: placement?.maxHeight ?? Math.max(0, window.innerHeight - 16),
            visibility: placement ? 'visible' : 'hidden',
          }}
        >
          {items.map((it, i) =>
            it.separator ? (
              <div key={i} role="separator" className="my-1.5 mx-1 h-px bg-[var(--hairline)]" />
            ) : (
              <button
                key={i}
                role="menuitem"
                aria-label={it.ariaLabel || it.label}
                tabIndex={-1}
                disabled={it.disabled}
                onClick={() => {
                  it.onClick?.();
                  setPos(null);
                }}
                className={`w-full flex items-center gap-2 px-2.5 py-[7px] rounded-[9px] text-xs font-medium text-left disabled:opacity-40 transition ${
                  it.destructive ? 'text-danger hover:bg-danger/10' : 'text-text-secondary hover:bg-bg-overlay hover:text-text-primary'
                }`}
              >
                {it.icon && <span className="shrink-0">{it.icon}</span>}
                <span className="flex-1">{it.label}</span>
                {it.hint && <span className="text-[10px] text-text-muted font-mono">{it.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}
