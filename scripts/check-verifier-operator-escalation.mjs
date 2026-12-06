#!/usr/bin/env node
                                                                                

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const START = '// VERIFIER_OPERATOR_ESCALATION_START';
const END = '// VERIFIER_OPERATOR_ESCALATION_END';
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);

function escalationBlock(text) {
  const start = text.indexOf(START);
  const end = text.indexOf(END);
  return start >= 0 && end > start ? text.slice(start, end + END.length) : '';
}

function audit(text, quiet = false) {
  const block = escalationBlock(text);
  const issues = [];
  const check = (condition, message) => {
    if (!condition) issues.push(message);
    else if (!quiet) ok(message);
  };
  check(!!block, 'operator-escalation implementation block is present');
  check(/const VERIFIER_OPERATOR_ESCALATION_TIMEOUT_MS = 120_000;/.test(block), 'wait is bounded to two minutes');
  check(/webContents\.send\('permission:request'/.test(block), 'existing permission:request renderer channel is reused');
  check(/if \(!sessionId \|\| readFocusedSessionId\(\) !== sessionId\)\s*return finishUnavailable\('background or headless session'\);/.test(block), 'background and headless sessions return null');
  check(/if \(!win \|\| win\.isDestroyed\(\) \|\| !win\.isVisible\(\) \|\| win\.isMinimized\(\)\)\s*return finishUnavailable\('no approval window available'\);/.test(block), 'missing or hidden permission window returns null');
  check(/timer = setTimeout\(\(\) => finish\(null, 'operator escalation timed out'\), VERIFIER_OPERATOR_ESCALATION_TIMEOUT_MS\);/.test(block), 'timeout resolves null');
  check(/const onWindowGone = \(\) => finish\(null, 'approval window closed'\);/.test(block), 'destroyed window resolves null');
  check(/catch \{\s*finish\(null, 'permission IPC failed'\);\s*\}/.test(block), 'IPC error resolves null');
  check(/cb: \(decision\) => finish\(decision, decision === 'allow' \? 'operator approved directly' : 'operator denied directly'\)/.test(block), 'allow can originate only from explicit permission response');
  check(!/return\s+['"]allow['"]/.test(block), 'no direct allow return exists');
  check(/recordActionDecision\(/.test(block) && /recordAppError\(/.test(block), 'all escalation outcomes are audit-visible');
  check(/onTransportFailure:/.test(block) && /onDegradedAllowAudit:/.test(block) && /onOperatorEscalation:/.test(block), 'operator hook shares the verifier hooks object');
  const hookedCalls = [...text.matchAll(/verifyRiskyAction\([\s\S]{0,900}?verifier\.call, undefined, actionVerifierHooks\(/g)].length;
  check(hookedCalls >= 2, 'both risky-action call sites pass the shared hooks object');
  check(/automatic safety verifier is UNAVAILABLE/.test(block) && /direct operator decision/.test(block), 'prompt states the verifier outage and direct decision');
  check(/blast_radius: req\.blastRadius/.test(block) && /reversibility: req\.reversibility/.test(block) && /summary: req\.whatItDoes/.test(block), 'prompt carries summary, blast radius, and reversibility');
  return issues;
}

for (const issue of audit(source)) fail(issue);

function mutation(label, from, to) {
  const changed = source.replace(from, to);
  if (changed === source) { fail('mutation anchor missing: ' + label); return; }
  if (audit(changed, true).length === 0) fail('mutation escaped guard: ' + label);
  else ok('mutation tooth: ' + label);
}

mutation(
  'allow on timeout fails',
  "finish(null, 'operator escalation timed out')",
  "finish('allow', 'operator escalation timed out')",
);
mutation(
  'allow with no window fails',
  "return finishUnavailable('no approval window available')",
  "return 'allow'",
);
mutation(
  'removing bounded timeout fails',
  "timer = setTimeout(() => finish(null, 'operator escalation timed out'), VERIFIER_OPERATOR_ESCALATION_TIMEOUT_MS);",
  'timer = undefined;',
);

if (failures) {
  console.error('check-verifier-operator-escalation: ' + failures + ' failure(s)');
  process.exitCode = 1;
} else {
  console.log('check-verifier-operator-escalation: PASS');
}
