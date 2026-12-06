export type GuidanceTone = 'note' | 'redirect';

export interface PendingGuidanceSubmission {
  id: string;
  tone: GuidanceTone;
}

export type PendingGuidanceStore = Map<string, PendingGuidanceSubmission[]>;

export function addPendingGuidance(
  store: PendingGuidanceStore,
  requestId: string,
  submission: PendingGuidanceSubmission,
): void {
  const current = store.get(requestId) ?? [];
  store.set(requestId, [...current.filter((entry) => entry.id !== submission.id), submission]);
}

export function removePendingGuidance(
  store: PendingGuidanceStore,
  requestId: string,
  submissionId: string,
): void {
  const remaining = (store.get(requestId) ?? []).filter((entry) => entry.id !== submissionId);
  if (remaining.length) store.set(requestId, remaining);
  else store.delete(requestId);
}

export function hasPendingGuidance(
  store: PendingGuidanceStore,
  requestId: string,
  submissionId: string,
): boolean {
  return (store.get(requestId) ?? []).some((entry) => entry.id === submissionId);
}

export function consumePendingGuidanceTone(
  store: PendingGuidanceStore,
  requestId: string,
  throughSubmissionId?: string,
): GuidanceTone | undefined {
  const pending = store.get(requestId);
  if (!pending?.length) return undefined;

  let consumedCount = pending.length;
  if (throughSubmissionId) {
    const boundary = pending.findIndex((entry) => entry.id === throughSubmissionId);
    if (boundary < 0) return undefined;
    consumedCount = boundary + 1;
  }
  const consumed = pending.slice(0, consumedCount);
  const remaining = pending.slice(consumedCount);
  if (remaining.length) store.set(requestId, remaining);
  else store.delete(requestId);
  return consumed.some((entry) => entry.tone === 'redirect') ? 'redirect' : 'note';
}

export function shouldShowProvisionalReceipt(
  store: PendingGuidanceStore,
  requestId: string,
  submissionId: string,
  accepted: boolean,
): boolean {
  return accepted && hasPendingGuidance(store, requestId, submissionId);
}

export interface SteerToneKeyEvent {
  key: string;
  targetRole: string | null;
  preventDefault: () => void;
}

export interface SteerToneKeyActions {
  selectTone: (tone: GuidanceTone) => void;
  focusTone: (tone: GuidanceTone) => void;
  dismissDock: () => void;
}

export function handleSteerToneKeyDown(
  event: SteerToneKeyEvent,
  currentTone: GuidanceTone,
  actions: SteerToneKeyActions,
): boolean {
  if (event.key === 'Escape') {
    event.preventDefault();
    actions.dismissDock();
    return true;
  }
  if (event.targetRole !== 'radio') return false;

  let nextTone: GuidanceTone | null = null;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextTone = currentTone === 'redirect' ? 'note' : 'redirect';
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextTone = currentTone === 'note' ? 'redirect' : 'note';
  } else if (event.key === 'Home') {
    nextTone = 'redirect';
  } else if (event.key === 'End') {
    nextTone = 'note';
  }
  if (!nextTone) return false;

  event.preventDefault();
  actions.selectTone(nextTone);
  actions.focusTone(nextTone);
  return true;
}
