export const MAXIMUM_ALLOWED_GUARD_DRIFT = 4;

export function validateGuardFloor(options = {}) {
  const registeredCount = Number(options.registeredCount);
  const floor = options.floor || {};
  const minimumGuards = Number(floor.minimumGuards);
  const maximumGuardDrift = Number(floor.maximumGuardDrift);
  const executionPolicyDigest = String(floor.executionPolicyDigest || '').toLowerCase();
  const errors = [];
  if (!Number.isSafeInteger(registeredCount) || registeredCount < 1) {
    errors.push('registered guard count must be a positive integer');
  }
  if (!Number.isSafeInteger(minimumGuards) || minimumGuards < 1) {
    errors.push('minimumGuards must be a positive integer');
  }
  if (!Number.isSafeInteger(maximumGuardDrift) || maximumGuardDrift < 0 || maximumGuardDrift > MAXIMUM_ALLOWED_GUARD_DRIFT) {
    errors.push(`maximumGuardDrift must be an integer between 0 and ${MAXIMUM_ALLOWED_GUARD_DRIFT}`);
  }
  if (!/^[0-9a-f]{64}$/.test(executionPolicyDigest)) errors.push('executionPolicyDigest must be a lowercase SHA-256 digest');
  if (!errors.length && registeredCount < minimumGuards) {
    errors.push(`discovered ${registeredCount} registered guards but the committed floor is ${minimumGuards}`);
  }
  if (!errors.length && registeredCount - minimumGuards > maximumGuardDrift) {
    errors.push(`committed guard floor trails the registered count by ${registeredCount - minimumGuards}, above the allowed drift ${maximumGuardDrift}`);
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    minimumGuards,
    maximumGuardDrift,
    executionPolicyDigest,
  });
}
