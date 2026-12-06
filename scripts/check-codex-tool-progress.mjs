import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'electron', 'main.ts');
const main = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n');

function section(source, start, end) {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`missing start anchor: ${start}`);
  const to = source.indexOf(end, from + start.length);
  if (to < 0) throw new Error(`missing end anchor after ${start}: ${end}`);
  return source.slice(from, to);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validate(source) {
  const deadlineOwner = section(source, 'private scheduleCodexToolDeadline(', 'private startCodexToolLiveness(');
  const timeoutBranch = section(deadlineOwner, 'const timer = setTimeout(() => {', '}, delayMs);');
  assert(timeoutBranch.includes('void this.failCodexToolOnly(active, still)'), 'exact-item deadline callback must delegate to tool-only recovery');
  for (const forbidden of ['clearInterval(doneTimer)', 'active.done = true', 'active.error =', 'ac.abort(', 'reject(', "'turn/interrupt'"]) {
    assert(!timeoutBranch.includes(forbidden), `exact-item deadline callback still ends the enclosing turn via ${forbidden}`);
  }

  const recovery = section(source, 'private async failCodexToolOnly(', 'private codexLivenessClock(');
  assert(recovery.includes("kind: 'codex-tool-no-progress'"), 'tool-only no-progress failure is not sent to recordAppError');
  assert(recovery.includes('made no progress for ${quietMinutes}m'), 'tool-only failure lacks the honest model-readable error');
  assert(recovery.includes("'thread/backgroundTerminals/list'"), 'native command recovery does not locate the exact background terminal');
  assert(recovery.includes("'thread/backgroundTerminals/terminate'"), 'native command recovery does not terminate the exact stalled terminal');
  assert(recovery.includes("'turn/steer'"), 'tool-only failure is not steered back into the live model turn');
  assert(recovery.includes('completeCodexToolLiveness(active, tool.id'), 'tool-only failure does not retire only its own liveness clock');
  for (const forbidden of ['active.done = true', 'active.error =', 'active.ac.abort(', "'turn/interrupt'", 'reject(']) {
    assert(!recovery.includes(forbidden), `tool-only recovery still aborts the enclosing turn via ${forbidden}`);
  }

  const rejectedLifecycle = section(source, 'function retireRejectedCodexToolLifecycle(', 'function shouldSuppressRejectedCodexToolTerminal(');
  const rejectionSettlement = section(source, 'private settleRejectedCodexApproval(', 'private async handleCodexApprovalRequest(');
  const approval = section(source, 'private async handleCodexApprovalRequest(', '/** item/tool/requestUserInput');
  assert(/const CODEX_APPROVAL_WAIT_MS\s*=\s*\d[\d_]*\s*;/.test(source), 'approval wait has no explicit finite deadline');
  assert(approval.includes('Promise.race(['), 'approval decision is not bounded by a timeout race');
  assert(approval.includes('CODEX_APPROVAL_WAIT_MS'), 'approval timeout does not use the finite bound');
  assert(approval.includes("kind: 'codex-approval-timeout'"), 'approval timeout is not sent to recordAppError');
  assert(/forceDeny\s*=\s*\(\s*reason\s*\)\s*=>\s*resolve\(\s*\{\s*decision:\s*'decline'/.test(approval), 'forced approval resolution does not yield a denial');
  assert(/let decision:\s*'accept'\s*\|\s*'decline'\s*=\s*'decline'/.test(approval), 'approval decision does not default to denial');
  assert(approval.includes('pendingCodexApprovalWaits'), 'no-progress recovery cannot force-resolve a pending approval');
  assert(approval.includes('this.settleRejectedCodexApproval(active, requestId, itemId, method, outcome.reason)'), 'declined approval does not enter exact terminal settlement');
  assert(rejectionSettlement.includes('return retireRejectedCodexToolLifecycle({'), 'declined approval bypasses the shared terminal owner');
  assert(rejectedLifecycle.includes('state.liveness.delete(toolCallId);'), 'declined approval leaves its exact liveness entry');
  assert(rejectedLifecycle.includes('state.timers.delete(toolCallId);'), 'declined approval leaves its exact no-progress timer');
  assert(rejectedLifecycle.includes('state.correlations.delete(requestId);'), 'declined approval leaves its exact request correlation');

                                                                              
                                                                                 
                                                                            
                                                                            
                                            
  assert(!recovery.includes('the command was blocked/awaiting approval'),
    'no-progress notice asserts an approval cause it never verified');
  assert(recovery.includes('pendingCodexApprovalWaits') && /awaitingApproval/.test(recovery),
    'no-progress notice does not check the pending approval waits before naming approval as the cause');

                                                                               
                                                                                
                                                                        
  assert(/liveProcessId = String\(probeTerminal\.processId\)/.test(recovery),
    'no-progress recovery does not derive liveness from the exact background terminal');
  assert(/tool\.livenessRenewals\s*=\s*renewals\s*\+\s*1/.test(recovery),
    'observed-live command does not renew its quiet deadline');
                                                                                 
                                                                              
                                                                          
  assert(/processAliveOnHost/.test(recovery) && /process\.kill\(numeric, 0\)/.test(recovery),
    'liveness renewal trusts the terminal listing instead of proving the process exists');
  assert(/&& processAliveOnHost\(liveProcessId\)/.test(recovery),
    'the renewal branch does not require OS-verified process liveness');
  assert(/code === 'EPERM'/.test(recovery),
    'a process that exists but cannot be signalled is misread as dead');
  assert(recovery.includes('tool.timeoutRecoveryStartedAt = undefined'),
    'renewed command is never released back to healthy, so it can never be recovered later');
  assert(/this\.scheduleCodexToolDeadline\(active, tool\.id\)/.test(recovery),
    'renewed command does not re-arm its deadline');
                                                                                
  assert(/renewals < CODEX_TOOL_LIVENESS_MAX_RENEWALS/.test(recovery),
    'liveness renewal is unbounded, so a hung command can never be terminated');
  const renewalCeiling = /const CODEX_TOOL_LIVENESS_MAX_RENEWALS\s*=\s*(\d+)\s*;/.exec(source);
  assert(!!renewalCeiling && Number(renewalCeiling[1]) > 0 && Number(renewalCeiling[1]) <= 12,
    'liveness renewal ceiling is missing or not a small finite number');

  const exemptions = section(source, 'const TOOL_TIMEOUT_EXEMPT = new Set<string>([', ']);');
  assert(!/['"](?:codex_shell|shell_exec|bash)['"]/.test(exemptions), 'shell execution was made timeout-exempt');
  const disabledNative = section(source, 'const CODEX_DISABLED_NATIVE_TOOL_FEATURES = [', '];');
  assert(disabledNative.includes("'unified_exec'"), 'unbounded unified_exec was not disabled for the managed app-server');
}

validate(main);

const mutations = [
  ['whole-turn teardown restored in exact-item deadline callback', (s) => s.replace('void this.failCodexToolOnly(active, still)', "active.done = true; active.ac.abort(new Error('timeout')); reject(new Error('timeout'))")],
  ['approval race removed', (s) => s.replace('const outcome = await Promise.race([decide(), forcedDenial]);', 'const outcome = await Promise.all([decide(), forcedDenial]);')],
  ['forced approval denial inverted', (s) => s.replace("decision: 'decline', reason, timedOut: true", "decision: 'accept', reason, timedOut: true")],
  ['approval default denial inverted', (s) => s.replace("let decision: 'accept' | 'decline' = 'decline';", "let decision: 'accept' | 'decline' = 'accept';")],
  ['declined-item retirement removed', (s) => s.replace('state.liveness.delete(toolCallId);', 'state.liveness.has(toolCallId);')],
  ['no-progress logging removed', (s) => s.replace("kind: 'codex-tool-no-progress'", "kind: 'removed-tool-progress-log'")],
  ['unbounded shell exemption restored', (s) => s.replace('const TOOL_TIMEOUT_EXEMPT = new Set<string>([', "const TOOL_TIMEOUT_EXEMPT = new Set<string>(['codex_shell',")],
  ['unverified approval cause restored', (s) => s.replace('(${causeCore}); ${remedy}', 'the command was blocked/awaiting approval; try a different approach.')],
  ['liveness renewal made unbounded', (s) => s.replace('renewals < CODEX_TOOL_LIVENESS_MAX_RENEWALS', 'renewals >= 0')],
  ['renewed command never released to healthy', (s) => s.replace('tool.timeoutRecoveryStartedAt = undefined;', 'tool.livenessRenewals = renewals + 1;')],
  ['liveness probe result discarded so a running command is killed at the first quiet deadline',
    (s) => s.replace('if (probeTerminal?.processId != null) liveProcessId = String(probeTerminal.processId);', 'void probeTerminal;')],
  ['renewal trusts the terminal listing instead of proving the process is alive',
    (s) => s.replace('&& processAliveOnHost(liveProcessId)\n', '')],
  ['a live but unsignallable process is misread as dead',
    (s) => s.replace("catch (err) { return (err as NodeJS.ErrnoException | null)?.code === 'EPERM'; }", 'catch { return false; }')],
];

for (const [name, mutate] of mutations) {
  let rejected = false;
  try { validate(mutate(main)); } catch { rejected = true; }
  assert(rejected, `mutation tooth failed: ${name}`);
}

console.log(`check-codex-tool-progress: PASS (${mutations.length}/${mutations.length} mutation teeth; ${path.relative(root, sourcePath)})`);
