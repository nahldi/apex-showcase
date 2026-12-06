import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, LogIn, MessageSquare, Sparkles, type LucideIcon } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                             
                                                                               
const EXAMPLE_PROMPT = 'Find three easy dinner recipes and save them to a note.';

type TourStep = {
  title: string;
  eyebrow: string;
  body: string;
  icon: LucideIcon;
                                                 
  actionLabel: string;
};

                                                                               
                                                                      
const STEPS: TourStep[] = [
  {
    title: 'Welcome to Apex',
    eyebrow: 'Welcome',
    body: 'Apex puts a browser, a code editor and an AI assistant in one window, so you can research, build and ask questions without switching apps.',
    icon: Sparkles,
    actionLabel: 'Next',
  },
  {
    title: 'Sign in to start',
    eyebrow: 'Sign in',
    body: 'Apex talks to Claude, ChatGPT, Grok and Kimi. Sign in to at least one to begin.',
    icon: LogIn,
    actionLabel: 'Sign in',
  },
  {
    title: 'Ask for anything',
    eyebrow: 'Ask',
    body: 'Type what you want in the chat box on the right. Apex can browse the web, read your files and write code for you.',
    icon: MessageSquare,
    actionLabel: 'Start chatting',
  },
];

function MicroLabel({ children }: { children: ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

export function OnboardingTour({ open, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const step = STEPS[index];
  const Icon = step.icon;
  const atFirst = index === 0;
  const atLast = index === STEPS.length - 1;

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const editable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (target && (target as any).isContentEditable);
      if (editable) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIndex((i) => Math.min(STEPS.length - 1, i + 1));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

                                                                             
                                                                             
                                                         
  const runStepAction = useCallback(() => {
    if (index === 0) {
      setIndex(1);
      return;
    }
    if (index === 1) {
                                                                                
      window.dispatchEvent(new CustomEvent('cab:open-settings-page', { detail: 'account' }));
      onClose();
      return;
    }
                                                                 
    window.dispatchEvent(new CustomEvent('cab:prefill-input', { detail: EXAMPLE_PROMPT }));
    onClose();
  }, [index, onClose]);

  const footer = useMemo(
    () => (
      <>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Skip
        </Button>
        <div className="flex-1" />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          disabled={atFirst}
          aria-label="Previous step"
          aria-keyshortcuts="ArrowLeft"
          leftIcon={<ChevronLeft size={13} aria-hidden="true" />}
        >
          Back
        </Button>
        {index === 1 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIndex(2)}
            aria-keyshortcuts="ArrowRight"
          >
            Later
          </Button>
        )}
        <Button
          variant="primary"
          size="sm"
          onClick={runStepAction}
          rightIcon={atFirst ? <ChevronRight size={13} aria-hidden="true" /> : undefined}
        >
          {step.actionLabel}
        </Button>
      </>
    ),
    [atFirst, index, onClose, runStepAction, step.actionLabel],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Getting started"
      size="md"
      icon={<MessageSquare size={15} className="text-accent" aria-hidden="true" />}
      footer={footer}
    >
      <section aria-live="polite" className="min-w-0">
        <div className="rounded-xl border border-border-subtle bg-bg-panel p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <MicroLabel>{step.eyebrow}</MicroLabel>
              <h3 className="mt-2 text-title font-semibold tracking-tight text-text-primary">{step.title}</h3>
            </div>
            <div className="h-10 w-10 rounded-lg border border-border-subtle bg-bg-elevated flex items-center justify-center text-accent shrink-0">
              <Icon size={18} aria-hidden="true" />
            </div>
          </div>

          <p className="mt-4 text-sm leading-6 text-text-secondary">{step.body}</p>

          {atLast && (
            <div className="mt-5 rounded-lg border border-border-subtle bg-bg-elevated/60 px-3 py-2.5">
              <MicroLabel>Example</MicroLabel>
              <p className="mt-1.5 text-sm text-text-primary">{EXAMPLE_PROMPT}</p>
              <p className="mt-1 text-[11px] text-text-tertiary">
                Start chatting drops this into the chat box for you. Edit it or write your own.
              </p>
            </div>
          )}

          <div className="mt-6 flex items-center gap-1.5" aria-label="Progress">
            {STEPS.map((item, i) => (
              <button
                key={item.title}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Go to step ${i + 1}`}
                aria-current={i === index ? 'step' : undefined}
                className={`h-1.5 rounded-full transition-all ${
                  i === index ? 'w-7 bg-accent' : 'w-3 bg-border hover:bg-text-tertiary'
                }`}
              />
            ))}
          </div>
        </div>
      </section>
    </Modal>
  );
}
