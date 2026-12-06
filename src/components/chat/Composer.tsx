import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { matchSlash } from '../../lib/slashCommands';
import { participantHandle } from '../../lib/participants';
import { useSessions } from '../../stores/sessions';
import type { Participant } from '../../types';
import { BorderBeam } from './ember';

type ComposerValueUpdater = string | ((current: string) => string);

export type ComposerController = {
  getValue: () => string;
  setValue: (next: ComposerValueUpdater) => void;
  subscribe: (listener: () => void) => () => void;
  setElement: (element: HTMLTextAreaElement | null) => void;
  focus: () => void;
  setSelectionRange: (start: number, end: number) => void;
};

export function createComposerController(initialValue = ''): ComposerController {
  let value = initialValue;
  let element: HTMLTextAreaElement | null = null;
  const listeners = new Set<() => void>();

  return {
    getValue: () => value,
    setValue: (next) => {
      const resolved = typeof next === 'function' ? next(value) : next;
      if (resolved === value) return;
      value = resolved;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setElement: (next) => { element = next; },
    focus: () => { element?.focus(); },
    setSelectionRange: (start, end) => {
      try { element?.setSelectionRange(start, end); } catch {}
    },
  };
}

export function ComposerValue({
  controller,
  children,
}: {
  controller: ComposerController;
  children: (value: string) => ReactNode;
}) {
  const value = useSyncExternalStore(controller.subscribe, controller.getValue, controller.getValue);
  return children(value);
}

type MentionEntry = {
  name: string;
  path: string;
  sessionId?: string;
  color?: string;
};

type MentionState = {
  prefix: string;
  start: number;
  kind: 'file' | 'session' | 'participant';
  results: MentionEntry[];
};

type ComposerProps = {
  controller: ComposerController;
  targetId?: string;
  workspaceDir?: string;
  participants?: Participant[];
  primaryHandle?: string;
  primaryName?: string;
  model: string;
  streaming: boolean;
  hasAttachments: boolean;
  streamSendMode: 'steer' | 'queue';
  steerDockDismissed: boolean;
  steerNoteReceiptPresent: boolean;
  beforeTextarea?: ReactNode;
  onPickAttachments: () => void | Promise<void>;
  onPaste: (event: ReactClipboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  onSteer: () => void;
  onStop: () => void;
  onDismissSteerDock: () => void;
  onRunSlash: (command: string) => Promise<boolean>;
  onNonEmpty: () => void;
};

export function Composer({
  controller,
  targetId,
  workspaceDir,
  participants,
  primaryHandle,
  primaryName,
  model,
  streaming,
  hasAttachments,
  streamSendMode,
  steerDockDismissed,
  steerNoteReceiptPresent,
  beforeTextarea,
  onPickAttachments,
  onPaste,
  onSend,
  onSteer,
  onStop,
  onDismissSteerDock,
  onRunSlash,
  onNonEmpty,
}: ComposerProps) {
  const value = useSyncExternalStore(controller.subscribe, controller.getValue, controller.getValue);
  const [showSlashHints, setShowSlashHints] = useState(false);
  const [mentionState, setMentionState] = useState<MentionState | null>(null);
  const [popoverIdx, setPopoverIdx] = useState(0);
  const hashMentionCacheRef = useRef<null | { key: string; results: MentionEntry[] }>(null);
  const atMentionTimerRef = useRef<number | null>(null);
  const atMentionSeqRef = useRef(0);

  const cancelPendingAtMention = useCallback(() => {
    if (atMentionTimerRef.current != null) {
      window.clearTimeout(atMentionTimerRef.current);
      atMentionTimerRef.current = null;
    }
    atMentionSeqRef.current++;
  }, []);

  useEffect(() => () => cancelPendingAtMention(), [cancelPendingAtMention]);

  const updateCompletions = useCallback((nextValue: string, caret: number) => {
    setShowSlashHints(/^\/[\w-]*$/.test(nextValue));
    const before = nextValue.slice(0, caret);
    const hashMatch = before.match(/#([\w-]*)$/);
    const atMatch = !hashMatch && before.match(/@([\w.\-/]*)$/);

    if (hashMatch) {
      cancelPendingAtMention();
      const prefix = hashMatch[1];
      const cacheKey = `${targetId ?? ''}\u0000${prefix}`;
      let results = hashMentionCacheRef.current?.key === cacheKey
        ? hashMentionCacheRef.current.results
        : null;
      if (!results) {
        const lowerPrefix = prefix.toLowerCase();
        results = useSessions.getState().sessions
          .filter((session) => session.id !== targetId && (!prefix || session.title.toLowerCase().includes(lowerPrefix)))
          .slice(0, 12)
          .map((session) => ({
            name: session.title,
            path: `${session.messages.length} msgs · ${session.model}`,
            sessionId: session.id,
          }));
        hashMentionCacheRef.current = { key: cacheKey, results };
      }
      setMentionState({
        prefix,
        start: caret - prefix.length - 1,
        kind: 'session',
        results,
      });
      return;
    }

    const activeParticipants = participants?.filter((participant) => participant.active) ?? [];
    const resolvedPrimaryHandle = primaryHandle || participantHandle(primaryName || 'primary');
    if (atMatch && activeParticipants.length > 0
      && (activeParticipants.some((participant) => participant.handle.startsWith(atMatch[1].toLowerCase()))
        || resolvedPrimaryHandle.startsWith(atMatch[1].toLowerCase()))) {
      cancelPendingAtMention();
      hashMentionCacheRef.current = null;
      const prefix = atMatch[1];
      const lowerPrefix = prefix.toLowerCase();
      const results: MentionEntry[] = [
        ...activeParticipants
          .filter((participant) => participant.handle.startsWith(lowerPrefix))
          .map((participant) => ({
            name: participant.handle,
            path: `${participant.name} · ${participant.model}`,
            color: participant.color,
          })),
        ...(resolvedPrimaryHandle.startsWith(lowerPrefix)
          ? [{ name: resolvedPrimaryHandle, path: `${primaryName || 'primary'} (primary agent) · ${model}` }]
          : []),
      ].slice(0, 12);
      setMentionState({
        prefix,
        start: caret - prefix.length - 1,
        kind: 'participant',
        results,
      });
      return;
    }

    if (atMatch && workspaceDir) {
      hashMentionCacheRef.current = null;
      const prefix = atMatch[1];
      const start = caret - prefix.length - 1;
      if (atMentionTimerRef.current != null) window.clearTimeout(atMentionTimerRef.current);
      const seq = ++atMentionSeqRef.current;
      atMentionTimerRef.current = window.setTimeout(async () => {
        atMentionTimerRef.current = null;
        const entries = await window.api.workspace.listDir(workspaceDir);
        if (seq !== atMentionSeqRef.current) return;
        const results = entries
          .filter((entry) => !entry.isDir && entry.name.toLowerCase().includes(prefix.toLowerCase()))
          .slice(0, 12)
          .map((entry) => ({ name: entry.name, path: entry.path }));
        setMentionState({ prefix, start, kind: 'file', results });
      }, 160);
      return;
    }

    cancelPendingAtMention();
    hashMentionCacheRef.current = null;
    setMentionState(null);
  }, [cancelPendingAtMention, model, participants, primaryHandle, primaryName, targetId, workspaceDir]);

  useEffect(() => {
    const element = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null;
    updateCompletions(value, element?.selectionStart ?? value.length);
  }, [updateCompletions, value]);

  useEffect(() => {
    setPopoverIdx(0);
  }, [showSlashHints, mentionState?.prefix, mentionState?.kind, value.length === 0 ? 0 : value[0]]);

  const slashHints = showSlashHints ? matchSlash(value) : [];

  function pickSlashHint(index: number) {
    const command = slashHints[index];
    if (!command) return;
    controller.setValue(command.name + ' ');
    setShowSlashHints(false);
    controller.focus();
  }

  async function runSlashHint(index: number) {
    const command = slashHints[index];
    if (!command) return;
    setShowSlashHints(false);
    let handled = false;
    try { handled = await onRunSlash(command.name); } catch {}
    if (handled) controller.setValue('');
    else pickSlashHint(index);
  }

  function pickMention(index: number) {
    if (!mentionState) return;
    const item = mentionState.results[index];
    if (!item) return;
    const cutEnd = mentionState.start + 1 + mentionState.prefix.length;
    const before = value.slice(0, mentionState.start);
    const after = value.slice(cutEnd);
    const symbol = mentionState.kind === 'session' ? '#' : '@';
    const token = mentionState.kind === 'session' ? item.name.replace(/\s+/g, '_') : item.name;
    const inserted = `${symbol}${token} `;
    const next = before + inserted + after;
    controller.setValue(next);
    setMentionState(null);
    cancelPendingAtMention();
    const caretAt = (before + inserted).length;
    window.setTimeout(() => {
      controller.focus();
      controller.setSelectionRange(caretAt, caretAt);
    }, 0);
  }

  function dismissPopovers() {
    setShowSlashHints(false);
    setMentionState(null);
    cancelPendingAtMention();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if ((event.key === 'u' || event.key === 'U') && (event.ctrlKey || event.metaKey) && !event.altKey) {
      event.preventDefault();
      void onPickAttachments();
      return;
    }

    const popoverOpen = (showSlashHints && slashHints.length > 0)
      || !!(mentionState && mentionState.results.length > 0);
    if (popoverOpen) {
      const max = showSlashHints ? slashHints.length : mentionState!.results.length;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setPopoverIdx((index) => (index + 1) % max);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setPopoverIdx((index) => (index - 1 + max) % max);
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        if (showSlashHints) pickSlashHint(popoverIdx);
        else pickMention(popoverIdx);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        if (showSlashHints) void runSlashHint(popoverIdx);
        else pickMention(popoverIdx);
        return;
      }
    }

    if (event.key === 'Enter' && event.altKey && streaming) {
      event.preventDefault();
      onSteer();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const hasContent = !!value.trim() || hasAttachments;
      if (streaming && hasContent && streamSendMode === 'steer') onSteer();
      else onSend();
      return;
    }
    if (event.key === 'Escape') {
      if (showSlashHints || (mentionState && mentionState.results.length > 0)) {
        dismissPopovers();
      } else if (streaming && !steerDockDismissed && (!!value.trim() || steerNoteReceiptPresent)) {
        event.preventDefault();
        onDismissSteerDock();
      } else if (streaming) {
        event.preventDefault();
        onStop();
      }
    }
  }

  return (
    <>
      {slashHints.length > 0 && (
        <div className="absolute bottom-[105px] left-2 right-2 mb-1 rounded-md bg-bg-overlay border border-border-subtle shadow-e3 py-1 max-h-48 overflow-y-auto z-30">
          {slashHints.map((command, index) => (
            <button
              key={command.name}
              onClick={() => void runSlashHint(index)}
              onMouseEnter={() => setPopoverIdx(index)}
              className={`w-full text-left px-3 py-1.5 text-xs transition ${
                index === popoverIdx ? 'bg-bg-hover' : 'hover:bg-bg-hover'
              }`}
            >
              <div className="font-mono text-accent">{command.name}</div>
              <div className="text-[10px] text-text-muted">{command.desc}</div>
            </button>
          ))}
        </div>
      )}

      {mentionState && mentionState.results.length > 0 && (
        <div className="absolute bottom-[105px] left-2 right-2 mb-1 rounded-md bg-bg-overlay border border-border-subtle shadow-e3 py-1 max-h-48 overflow-y-auto z-30">
          <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">
            {mentionState.kind === 'session' ? 'Other sessions' : mentionState.kind === 'participant' ? 'Agents in this chat' : 'Files in workspace'}
          </div>
          {mentionState.results.slice(0, 12).map((item, index) => (
            <button
              key={item.sessionId || item.path}
              onClick={() => pickMention(index)}
              onMouseEnter={() => setPopoverIdx(index)}
              className={`w-full text-left px-3 py-1 text-xs transition flex items-center gap-2 ${
                index === popoverIdx ? 'bg-bg-hover' : 'hover:bg-bg-hover'
              }`}
            >
              {mentionState.kind === 'participant' && (
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.color || 'rgb(var(--text-muted-rgb))' }} aria-hidden="true" />
              )}
              <span className="font-mono text-accent">
                {mentionState.kind === 'session' ? '#' : '@'}
                {item.name}
              </span>
              <span className="text-[10px] text-text-muted truncate flex-1">{item.path}</span>
            </button>
          ))}
        </div>
      )}

      {beforeTextarea}

      {                                                                       
                                                                           
                                                                           
                                                                        }
      <div className="relative rounded-2xl bg-bg-elevated border border-border shadow-e2 hover:border-accent/25 hover:shadow-e3 focus-within:border-accent/60 focus-within:shadow-accent transition-all duration-200">
        <BorderBeam active={streaming} />
        <textarea
          ref={controller.setElement}
          spellCheck={true}
          value={value}
          onChange={(event) => {
            const next = event.target.value;
            controller.setValue(next);
            if (next.trim() && steerDockDismissed) onNonEmpty();
          }}
          onKeyDown={handleKeyDown}
          onPaste={onPaste}
          placeholder={value ? '' : 'Type / for commands · @ for file · drag to attach'}
          rows={2}
          className="w-full bg-transparent outline-none px-3 py-2 text-sm text-text-primary placeholder:text-text-muted resize-none"
          style={{ fieldSizing: 'content', maxHeight: 220, minHeight: 'calc(2lh + 16px)' } as CSSProperties}
        />
      </div>
    </>
  );
}
