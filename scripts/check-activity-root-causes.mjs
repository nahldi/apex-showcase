#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
let failures = 0;
let assertions = 0;
const check = (value, message) => {
  assertions++;
  if (!value) { failures++; console.error('FAIL:', message); }
};

function violations(text) {
  const issues = [];
  const need = (needle, label) => { if (!text.includes(needle)) issues.push(label); };
  need('const ACTION_VERIFIER_FAILURE_COOLDOWN_MS = 5 * 60_000;', 'verifier cooldown');
  need('selectHealthyVerifierTransports(available, actionVerifierFailureCooldownUntil, now)', 'healthy transport selection');
  need('if (verifierReasonIsCachedCircuit(reason)) return;', 'circuit reuse is not a transport error');
  if ((text.match(/if \(verifierReasonIsCachedCircuit\(reason\)\) return;/g) || []).length !== 2) issues.push('both circuit error hooks');
  need("type StreamLivenessPhase = 'provider' | 'tool' | 'approval' | 'subagent-wait';", 'approval liveness phase');
  need("if (phase === 'approval') return CODEX_APPROVAL_WAIT_MS + 15_000;", 'short approval deadline');
  need("state.phase = 'approval';", 'exact approval phase transition');
  need("only.phase = 'approval';", 'unattributed approval phase transition');
  need('const EXACT_FILE_TOOL_FAILURE_CIRCUIT = new Set', 'file failure circuit');
  need("const pathState = requestedPath ? (fileStatSignature(requestedPath) || 'missing')", 'file-state invalidation');
  need('blocked an identical failed \${toolName} call before dispatch', 'pre-dispatch repeated-failure block');
  need('const UNREFERENCED_PARTIAL_GRACE_MS = 60_000;', 'artifact grace');
  need("!entry.name.endsWith('.partial.md')", 'partial-only cleanup');
  need('protectedPaths.has(subagentArtifactPathKey(candidate))', 'referenced artifact preservation');
  need('scheduleUnreferencedSubagentPartialReaper();', 'boot reaper scheduling');
  return issues;
}

const baseline = violations(source);
check(baseline.length === 0, 'all Activity root-cause invariants present: ' + baseline.join(', '));

const mutations = [
  ['const ACTION_VERIFIER_FAILURE_COOLDOWN_MS = 5 * 60_000;', 'const ACTION_VERIFIER_FAILURE_COOLDOWN_MS = 0;', 'verifier cooldown'],
  ['selectHealthyVerifierTransports(available, actionVerifierFailureCooldownUntil, now)', '({ ready: available, skipped: [] })', 'healthy transport selection'],
  ['if (verifierReasonIsCachedCircuit(reason)) return;', 'if (false) return;', 'both circuit error hooks'],
  ["type StreamLivenessPhase = 'provider' | 'tool' | 'approval' | 'subagent-wait';", "type StreamLivenessPhase = 'provider' | 'tool' | 'subagent-wait';", 'approval liveness phase'],
  ["if (phase === 'approval') return CODEX_APPROVAL_WAIT_MS + 15_000;", '', 'short approval deadline'],
  ["state.phase = 'approval';", "state.phase = 'tool';", 'exact approval phase transition'],
  ['const EXACT_FILE_TOOL_FAILURE_CIRCUIT = new Set', 'const DISABLED_FILE_TOOL_FAILURE_CIRCUIT = new Set', 'file failure circuit'],
  ["const pathState = requestedPath ? (fileStatSignature(requestedPath) || 'missing')", "const pathState = 'never-invalidates'", 'file-state invalidation'],
  ['const UNREFERENCED_PARTIAL_GRACE_MS = 60_000;', 'const UNREFERENCED_PARTIAL_GRACE_MS = 0;', 'artifact grace'],
  ["!entry.name.endsWith('.partial.md')", 'false', 'partial-only cleanup'],
  ['protectedPaths.has(subagentArtifactPathKey(candidate))', 'false', 'referenced artifact preservation'],
  ['scheduleUnreferencedSubagentPartialReaper();', '', 'boot reaper scheduling'],
];
for (const [from, to, expected] of mutations) {
  check(source.includes(from), 'mutation anchor exists: ' + expected);
  const changed = source.replace(from, to);
  check(violations(changed).includes(expected), 'mutation rejected: ' + expected);
}

console.log('check-activity-root-causes: ' + (assertions - failures) + '/' + assertions + ' assertions passed; ' + mutations.length + ' mutations exercised');
process.exit(failures ? 1 : 0);
