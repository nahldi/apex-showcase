#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const guards = [
  "check-total-verify-closeout.mjs",
  "check-dead-ipc.mjs",
  "check-provider-switch-continuity.mjs",
  "check-http-mcp-auth-recovery.mjs",
  "check-appview-workspace-binding.mjs",
  "check-mobile-workspace-resolution.mjs",
  "check-mobile-ack-chunking.mjs",
  "check-mcp-ready-degraded.mjs",
  "check-kimi-auth-persistence.mjs",
  "check-verifier-outage-escalation.mjs",
  "check-action-approval.mjs",
  "check-perf-200msg.mjs",
  "check-native-capture-memory.mjs",
  "check-ipc-payload-shape.mjs",
  "check-total-verify-contracts.mjs",
  "check-auto-wake-active-notify.mjs",
  "check-embed-self-and-visible.mjs",
  "check-honesty-pending.mjs",
  "check-dashboard-csp.mjs",
  "check-durable-error-ledger.mjs",
  "check-skill-frontmatter-scalars.mjs",
  "check-skill-trigger-scan.mjs",
  "check-brain-open-safety.mjs",
  "check-terminal-persist-debounce.mjs",
  "check-agent-control-boundary.mjs",
  "check-cold-store-boundary.mjs",
  "check-sync-transaction-boundary.mjs",
  "check-durable-fs-boundary.mjs",
  "check-session-index-merge-boundary.mjs",
  "check-sw-precache-hash.mjs",
  "check-guard-contract-ownership.mjs",
  "check-provider-model-header.mjs"
];
const root = process.cwd();
const args = process.argv.slice(2);
let resumeAt = '';
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg.startsWith('--resume-at=')) resumeAt = arg.slice('--resume-at='.length);
  else if (arg === '--resume-at') resumeAt = args[++i] || '';
  else {
    console.error(`unknown focused total-verify argument: ${arg}`);
    process.exit(2);
  }
}
const resumeIndex = resumeAt ? guards.indexOf(resumeAt) : 0;
if (resumeAt && resumeIndex < 0) {
  console.error(`unknown focused total-verify guard for --resume-at: ${resumeAt}`);
  process.exit(2);
}
const startAt = resumeIndex + 1;
const skipped = guards.slice(0, startAt - 1);
if (skipped.length) console.log(`focused total verification skipped ${skipped.length}: ${skipped.join(', ')}`);
for (let i = startAt - 1; i < guards.length; i += 1) {
  const guard = guards[i];
  console.log(`\n[${i + 1}/${guards.length}] ${guard}`);
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', guard)], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 5 * 60_000,
  });
  if (result.error) {
    console.error(`focused total-verify guard could not run ${guard}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`focused total-verify guard failed: ${guard} (exit ${result.status ?? 'signal'})`);
    process.exit(result.status || 1);
  }
}
console.log(`\nfocused total verification passed: ran ${guards.length - startAt + 1}/${guards.length}; skipped ${skipped.length}; starting at ${guards[startAt - 1]}`);
