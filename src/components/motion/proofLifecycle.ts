import type { ProofState } from './motionState';

export function shouldAnimateProofEvent({
  mounted,
  live,
  eventKeyPresent,
  eventChanged,
  stateChanged,
  previousLive,
  state,
}: {
  mounted: boolean;
  live: boolean;
  eventKeyPresent: boolean;
  eventChanged: boolean;
  stateChanged: boolean;
  previousLive: boolean;
  state: ProofState;
}): boolean {
  if (state === 'pending') return false;
  if (!mounted) return live && eventKeyPresent;
  return (live && eventChanged) || (stateChanged && (live || previousLive));
}
