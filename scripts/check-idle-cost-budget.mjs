#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const source = fs.readFileSync(mainPath, 'utf8');

const contracts = [
  {
    name: 'wake-pump-idle-backoff',
    check: (text) =>
      /const SUBAGENT_WAKE_RETRY_IDLE_MS = 5 \* 60_000;/.test(text)
      && /function subagentWakeRetryPumpIsIdle\(\): boolean \{[\s\S]*?\.envelopes\.some\(\(env\) => !env\.orphaned\)[\s\S]*?\}/.test(text),
    mutate: (text) => text.replace('const SUBAGENT_WAKE_RETRY_IDLE_MS = 5 * 60_000;', ''),
  },
  {
    name: 'wake-pump-event-reset',
    check: (text) =>
      /function resetSubagentWakeRetryPump\(\): void \{/.test(text)
      && /const persisted = store\.enqueue\([\s\S]*?if \(persisted\) resetSubagentWakeRetryPump\(\);/.test(text),
    mutate: (text) => text.replace('if (persisted) resetSubagentWakeRetryPump();', ''),
  },
  {
    name: 'wake-pump-empty-early-out',
    check: (text) => {
      const start = text.indexOf('function runSubagentWakeRetryPump(): void {');
      const work = text.indexOf('redeliverWakeEnvelopes();', start);
      const early = text.indexOf('if (subagentWakeRetryPumpIsIdle()) {', start);
      const stop = text.indexOf('return;', early);
      return start >= 0 && early > start && stop > early && work > stop;
    },
    mutate: (text) => text.replace('if (subagentWakeRetryPumpIsIdle()) {', 'if (false) {'),
  },
  {
    name: 'conversation-pump-empty-early-out',
    check: (text) => {
      const timer = text.indexOf('const subagentConversationReaperTimer = setInterval(() => {');
      const early = text.indexOf('if (subagentConversations.size === 0) return;', timer);
      const work = text.indexOf('const now = Date.now();', timer);
      return timer >= 0 && early > timer && work > early;
    },
    mutate: (text) => text.replace('if (subagentConversations.size === 0) return;', ''),
  },
  {
    name: 'lifecycle-beats-coalesced',
    check: (text) => {
      const blockStart = text.indexOf('eld = monitorEventLoopDelay({ resolution: 20 });');
      const heartbeat = text.indexOf('const hb = setInterval(() => {', blockStart);
      const reset = text.indexOf('delayHistogram.reset();', heartbeat);
      const blockEnd = text.indexOf('hb.unref();', heartbeat);
      return blockStart >= 0 && heartbeat > blockStart && reset > heartbeat && reset < blockEnd
        && !text.includes('const eldTimer = setInterval(() => {');
    },
    mutate: (text) => text.replace('delayHistogram.reset();', ''),
  },
  {
    name: 'continuity-capture-empty-early-out',
    check: (text) => {
      const start = text.indexOf('function captureRecentEpisodes(): void {');
      const early = text.indexOf('if (!continuityCaptureHasRecentCandidate()) return;', start);
      const io = text.indexOf('readWholeStoreCompat()', start);
      return start >= 0 && early > start && io > early;
    },
    mutate: (text) => text.replace('if (!continuityCaptureHasRecentCandidate()) return;', ''),
  },
  {
    name: 'companion-hidden-early-out',
    check: (text) => {
      const start = text.indexOf('function publishCompanionState(force = false): void {');
      const early = text.indexOf('if (!quickWin || quickWin.isDestroyed() || (!force && !quickWin.isVisible())) return;', start);
      const work = text.indexOf('const state = currentCompanionState();', start);
      return start >= 0 && early > start && work > early;
    },
    mutate: (text) => text.replace('if (!quickWin || quickWin.isDestroyed() || (!force && !quickWin.isVisible())) return;', ''),
  },
];

function failedContracts(text) {
  return contracts.filter((contract) => !contract.check(text)).map((contract) => contract.name);
}

const failed = failedContracts(source);
if (failed.length) {
  console.error(`check-idle-cost-budget: FAIL ${failed.join(', ')}`);
  process.exit(1);
}

for (const contract of contracts) {
  const mutated = contract.mutate(source);
  if (mutated === source || contract.check(mutated)) {
    console.error(`check-idle-cost-budget: FAIL mutation-teeth:${contract.name}`);
    process.exit(1);
  }
}

console.log('check-idle-cost-budget: PASS');
