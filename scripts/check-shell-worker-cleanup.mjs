import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');

function section(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`missing ${label} section anchors`);
  return source.slice(from, to);
}

function assertContract(source) {
  const errors = [];
  const main = source.replace(/\r\n/g, '\n');
  const shells = section(main, 'interface PersistentShell', '// Orphan reaper:', 'persistent-shell/background-process');
  const toolHandlers = section(main, "if (name === 'shell_status')", "if (name === 'bash')", 'shell/process tool handlers');
  const finalizer = section(main, 'function deliverSubagentResult(', 'function launchSubagentJob(', 'subagent terminal finalizer');
  const requireMatch = (scope, re, message) => { if (!re.test(scope)) errors.push(message); };

  requireMatch(shells,
    /function workerResourceKey\(agentId: string\): string \{\s*return `worker:\$\{agentId\}`;\s*\}/,
    'worker resources no longer have a stable agent-specific owner key');
  requireMatch(shells,
    /function resourceOwnerKey\(sessionId\?: string\): string \{[\s\S]{0,240}?getActingAgent\(\)[\s\S]{0,240}?workerResourceKey\(acting\.agentId\)[\s\S]{0,240}?sessionId \|\| '__global__'/,
    'resource owner selection no longer isolates a worker from its parent/operator session');
  const ownerKeyUses = toolHandlers.match(/const key = resourceOwnerKey\(sessionId\);/g)?.length || 0;
  if (ownerKeyUses !== 3) errors.push(`shell_status/shell_reset/shell_exec must all use the scoped resource owner key (found ${ownerKeyUses}/3)`);

  requireMatch(shells, /interface BgProcess \{[^\n]*workerAgentId\?: string/, 'background processes no longer record their worker owner');
  requireMatch(shells,
    /function startBgProcess\([\s\S]{0,900}?const workerAgentId = getActingAgent\(\)\?\.agentId;[\s\S]{0,1800}?workerAgentId,/,
    'process_start children are no longer attributed to the acting worker');

  const cleanup = section(main, 'function reapWorkerProcessResources(', 'function startBgProcess(', 'worker resource cleanup');
  requireMatch(cleanup,
    /persistentShells\.get\(workerResourceKey\(agentId\)\)[\s\S]{0,300}?treeKill\(sh\.child\)[\s\S]{0,300}?persistentShells\.delete\(shellKey\)/,
    'worker cleanup no longer tree-kills and deletes only that worker persistent shell');
  requireMatch(cleanup,
    /for \(const \[id, bp\] of bgProcesses\)[\s\S]{0,160}?if \(bp\.workerAgentId !== agentId\) continue;[\s\S]{0,300}?treeKill\(bp\.child\)[\s\S]{0,220}?bgProcesses\.delete\(id\)/,
    'worker cleanup no longer tree-kills and deletes only that worker process_start children');
  if (/parentSessionId/.test(cleanup)) errors.push('worker cleanup is parent-session keyed and could kill operator/sibling resources');

  requireMatch(finalizer,
    /if \(job\.status === 'queued' \|\| job\.status === 'running'\) return;[\s\S]{0,500}?reapWorkerProcessResources\(job\.agentId\);[\s\S]{0,500}?if \(job\.terminalDelivered\) return;/,
    'done/error terminal finalizer no longer promptly reaps worker resources before its idempotency latch');
                                                                                                
                                                                                             
                                                                                               
                                                                                                 
                                                                                       
  const reapIdx = main.indexOf('reapWorkerProcessResources(ctx.agentId);');
  if (reapIdx < 0) {
    errors.push('runSubagent physical completion no longer reaps worker process resources (direct/late completion leak)');
  } else {
    const finallyIdx = main.lastIndexOf('finally {', reapIdx);
    const between = finallyIdx < 0 ? '' : main.slice(finallyIdx, reapIdx);
    if (finallyIdx < 0 || /\bfunction\s/.test(between)) {
      errors.push('runSubagent physical cleanup is no longer inside a finally block (direct/late completion leak)');
    }
    if (!/scheduleAgentTabCleanup\(/.test(main.slice(reapIdx, reapIdx + 400))) {
      errors.push('runSubagent physical completion no longer schedules agent tab cleanup after reaping');
    }
  }
  requireMatch(main,
    /idle auto-kill: persistent shell[\s\S]{0,900}?for \(const \[id, bp\] of bgProcesses\)/,
    'existing idle-timeout sweep was removed instead of retained as a backstop');

  if (errors.length) throw new Error(errors.join('\n'));
}

const main = fs.readFileSync(mainPath, 'utf8');
try {
  assertContract(main);
} catch (error) {
  console.error(`check:shell-worker-cleanup FAIL\n${error.message}`);
  process.exit(1);
}

const mutants = [
  ['terminal cleanup call', main.replace('reapWorkerProcessResources(job.agentId);', '')],
  ['per-worker process filter', main.replace('if (bp.workerAgentId !== agentId) continue;', '')],
  ['worker shell ownership', main.replace('return workerResourceKey(acting.agentId);', "return sessionId || '__global__';")],
];
for (const [label, mutant] of mutants) {
  if (mutant === main) throw new Error(`removal mutant did not alter source: ${label}`);
  let rejected = false;
  try { assertContract(mutant); } catch { rejected = true; }
  if (!rejected) throw new Error(`guard accepted removal mutant: ${label}`);
}

console.log(`check:shell-worker-cleanup PASS (${mutants.length} removal mutants rejected)`);
