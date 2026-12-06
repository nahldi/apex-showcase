import { X } from 'lucide-react';
import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useOverlayGuard } from '../stores/embeds';

                                                                               
                                                                              
                                                                             
const modalStack: symbol[] = [];

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
     
                                                                               
                                                                            
                                                                   
     
  disableBackdropClose?: boolean;
     
                                                                       
                                                                              
                                                                              
                                                                               
                                                                           
                                                                               
                                      
     
  onRequestClose?: () => void;
}

export function Modal({
  open,
  onClose,
  title,
  icon,
  children,
  footer,
  size = 'md',
  disableBackdropClose,
  onRequestClose,
}: Props) {
                                                                                 
  const requestClose = () => {
    if (onRequestClose) onRequestClose();
    else onClose();
  };
  const modalRef = useRef<HTMLDivElement>(null);
  const modalTokenRef = useRef(Symbol('modal'));
  const titleId = useId();
                                                                               
                                                                             
                                                             
  const [visible, setVisible] = useState(open);
  const [closing, setClosing] = useState(false);
                                                                                
                                                                                
  useOverlayGuard(open || visible);
  useEffect(() => {
    if (open) {
      setVisible(true);
      setClosing(false);
      return;
    }
    if (visible) {
      setClosing(true);
      const t = setTimeout(() => {
        setVisible(false);
        setClosing(false);
      }, 160);
      return () => clearTimeout(t);
    }
  }, [open, visible]);
  useEffect(() => {
    if (!open) return;
    const token = modalTokenRef.current;
    modalStack.push(token);
    return () => {
      const index = modalStack.lastIndexOf(token);
      if (index >= 0) modalStack.splice(index, 1);
    };
  }, [open]);
                                                                            
                                                  
  useEffect(() => {
    if (!open) return;
    const lastActive = document.activeElement as HTMLElement | null;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
                                                                               
                                                                              
                                                        
        if (e.defaultPrevented) return;
        if (modalStack[modalStack.length - 1] !== modalTokenRef.current) return;
        e.stopImmediatePropagation();
        e.preventDefault();
                                                                                
        if (onRequestClose) onRequestClose();
        else onClose();
        return;
      }
      if (e.key !== 'Tab' || !modalRef.current) return;
                                                                              
      const focusables = modalRef.current.querySelectorAll<HTMLElement>(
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
    }
    window.addEventListener('keydown', onKey);
                                                                           
    requestAnimationFrame(() => {
      const focusables = modalRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      focusables?.[0]?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      try {
        lastActive?.focus();
      } catch {}
    };
  }, [open, onClose, onRequestClose]);

                                                                             
                                                                           
                                                                                
                                                                              
  if (!open && !visible) return null;
                                                                             
  const widths = {
    sm: 'w-[min(440px,calc(100vw-2rem))]',
    md: 'w-[min(600px,calc(100vw-2rem))]',
    lg: 'w-[min(820px,calc(100vw-2rem))]',
    xl: 'w-[min(1080px,calc(100vw-2rem))]',
  };
  return (
    <div
      className={`fixed inset-0 z-50 bg-black/45 backdrop-blur-[10px] flex items-center justify-center ${
        closing ? 'animate-fade-out' : 'animate-fade-in'
      }`}
      onClick={() => {
                                                                               
                                                                            
        if (!disableBackdropClose) requestClose();
      }}
      role="presentation"
    >
      {                                                                            
                                                                               }
      <div
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${widths[size]} max-h-[85vh] flex flex-col rounded-lg bg-bg-panel shadow-e3 overflow-hidden ${
          closing ? 'animate-scale-out' : 'animate-scale-in'
        }`}
      >
        <div className="flex items-center justify-between px-5 h-14 border-b border-[var(--hairline)] shrink-0">
          <div className="flex items-center gap-2">
            {icon}
            <h2 id={titleId} className="text-sm font-semibold text-text-secondary tracking-tight">
              {title}
            </h2>
          </div>
          <button
            onClick={requestClose}
            aria-label="Close modal"
            className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-bg-overlay text-text-muted hover:text-text-primary transition"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto p-6 flex-1">{children}</div>
        {footer && (
          <div className="border-t border-[var(--hairline)] px-5 py-3 flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
