                                                                           
                                                                         
                                                                              
                                                                          
                                                                           
                                                                            
                                                   
  
                                                                        
                                                                            
                                                                           
                                                                           
                                    

import { useState } from 'react';
import { AlertTriangle, History, ShieldCheck } from 'lucide-react';
import { Button, Modal, cn, focusRing } from './ui';
import {
  CRASH_KINDS,
  baseName,
  crashReason,
  formatWhen,
  relativeTime,
  useLastExitDiagnosis,
  useLastSessionDigest,
} from './RecoveryBanner';
import type { CrashRecoveryModalProps } from './RecoveryBanner';

                                                                           
const MAX_FILES = 4;
                                             
const MAX_ACTIONS = 3;

   
                                                                         
                                                                          
   
export function CrashRecoveryModal({ diag, digest, onDismiss }: CrashRecoveryModalProps) {
                                                                              
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  if (!diag || !CRASH_KINDS.includes(diag.kind)) return null;

  const close = () => {
    setOpen(false);
    window.setTimeout(onDismiss, 180);                                       
  };

  const when = formatWhen(diag.whenISO);
  const files = digest?.filesTouched.slice(0, MAX_FILES) ?? [];
  const moreFiles = (digest?.filesTouched.length ?? 0) - files.length;
  const actions = digest?.lastActions.slice(-MAX_ACTIONS) ?? [];

  return (
    <Modal
      open={open}
      onClose={close}
      title="Apex recovered your work"
      icon={<ShieldCheck size={15} className="text-accent" aria-hidden />}
      size="md"
      footer={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            Dismiss
          </Button>
          <Button variant="primary" size="sm" onClick={close} autoFocus>
            Continue where I left off
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-[13px] leading-snug">
        {                                                              }
        <div className="flex items-start gap-2.5">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-text-primary">
              {crashReason(diag)}
              {when && <span className="text-text-tertiary"> · {when}</span>}
            </div>
            {diag.detail && (
              <div className="mt-1">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                  className={cn('text-xs text-accent hover:underline rounded', focusRing)}
                >
                  What happened?
                </button>
                {expanded && (
                  <div className="mt-1 px-2 py-1.5 rounded bg-bg-base text-text-tertiary font-mono text-xs break-words">
                    {diag.detail}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {                                                                     }
        {digest && (
          <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
            <div className="flex items-baseline gap-2 flex-wrap">
              <History size={13} className="self-center shrink-0 text-accent" aria-hidden />
              <span className="text-xs font-semibold uppercase tracking-wide text-text-tertiary">
                What you were doing
              </span>
              {digest.updatedAt > 0 && (
                <span className="text-xs text-text-tertiary">{relativeTime(digest.updatedAt)}</span>
              )}
            </div>

            {digest.title && (
              <div className="mt-1.5 font-semibold text-text-primary truncate" title={digest.title}>
                {digest.title}
              </div>
            )}

            {(digest.goal || digest.status) && (
              <div className="mt-0.5 text-text-secondary">
                {digest.goal && <span>{digest.goal}</span>}
                {digest.goal && digest.status && <span className="text-text-tertiary"> — </span>}
                {digest.status && <span className="text-text-tertiary">{digest.status}</span>}
              </div>
            )}

            {files.length > 0 && (
              <div className="mt-2 flex items-center gap-1.5 flex-wrap text-xs">
                <span className="text-text-tertiary shrink-0">Files:</span>
                {files.map((f) => (
                  <span
                    key={f}
                    title={f}
                    className="px-1.5 py-px rounded bg-bg-base text-text-secondary font-mono max-w-[12rem] truncate"
                  >
                    {baseName(f)}
                  </span>
                ))}
                {moreFiles > 0 && <span className="text-text-tertiary">+{moreFiles} more</span>}
              </div>
            )}

            {actions.length > 0 && (
              <div className="mt-1.5 text-xs text-text-tertiary truncate" title={actions.join(' · ')}>
                Last: {actions.join(' · ')}
              </div>
            )}
          </div>
        )}

        {                                                                         }
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-text-secondary">
            <ShieldCheck size={14} className="shrink-0 text-accent" aria-hidden />
            <span>Your sessions, messages, and memory were all saved.</span>
          </div>
          {diag.inFlightReplyMayBeTruncated && (
            <div className="flex items-center gap-2 text-xs text-text-tertiary">
              <AlertTriangle size={13} className="shrink-0 text-warn" aria-hidden />
              <span>A reply that was still streaming when the app closed may be cut off.</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

   
                                                                           
                                                                           
                                                                           
                                                                          
   
export function ConnectedCrashRecoveryModal() {
  const diag = useLastExitDiagnosis();
  const { digest } = useLastSessionDigest();
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return <CrashRecoveryModal diag={diag} digest={digest} onDismiss={() => setDismissed(true)} />;
}

export default CrashRecoveryModal;
