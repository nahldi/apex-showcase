export type CodexDenialBasis = 'policy-deny' | 'verifier-deny' | 'timeout' | 'operator-deny';

export type CodexDenialContext =
  | { basis: 'operator-deny'; reason: string; operatorDecisionObserved: true }
  | { basis: Exclude<CodexDenialBasis, 'operator-deny'>; reason: string; operatorDecisionObserved?: false };

const PREFIX_RE = /^\[apex-codex-denial:(policy-deny|verifier-deny|timeout|operator-deny):(observed|unobserved)\]\s*/;

export function encodeCodexDenial(input: CodexDenialContext): string {
  const observed = input.basis === 'operator-deny' && input.operatorDecisionObserved === true;
  return `[apex-codex-denial:${input.basis}:${observed ? 'observed' : 'unobserved'}] ${String(input.reason || 'approval declined')}`;
}

export function decodeCodexDenial(reason: string): CodexDenialContext {
  const raw = String(reason || 'approval declined');
  const match = PREFIX_RE.exec(raw);
  if (!match) {
    return { basis: 'policy-deny', reason: raw, operatorDecisionObserved: false };
  }
  const basis = match[1] as CodexDenialBasis;
  const observed = match[2] === 'observed';
  const detail = raw.slice(match[0].length) || 'approval declined';
  if (basis === 'operator-deny' && observed) {
    return { basis, reason: detail, operatorDecisionObserved: true };
  }
  if (basis === 'operator-deny') {
    return {
      basis: 'policy-deny',
      reason: `operator denial was not backed by an observed decision marker: ${detail}`,
      operatorDecisionObserved: false,
    };
  }
  return { basis, reason: detail, operatorDecisionObserved: false };
}

export function gateDenialBasis(reason: string): 'policy-deny' | 'verifier-deny' {
  return /^(?:Tier C|Not supported here|Codex approval carries|unparseable Codex|Codex approval gate error)|audit append failed/i.test(String(reason || ''))
    ? 'policy-deny'
    : 'verifier-deny';
}

export function formatCodexDenial(input: CodexDenialContext): string {
  const detail = String(input.reason || 'approval declined');
  if (input.basis === 'operator-deny' && input.operatorDecisionObserved === true) {
    return `rejected by user: ${detail}`;
  }
  if (input.basis === 'verifier-deny') {
    return `denied by safety verifier (no operator involved): ${detail}. Remedy: narrow the command to a deterministic read-only action or use the matching Apex read tool.`;
  }
  if (input.basis === 'timeout') {
    return `approval timed out (no operator decision observed): ${detail}. Remedy: retry after the approval surface is responsive.`;
  }
  return `denied by safety policy (no operator involved): ${detail}. Remedy: use an in-scope Apex tool or remove the blocked capability.`;
}
