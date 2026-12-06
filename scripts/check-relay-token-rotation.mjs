#!/usr/bin/env node

import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'relayTokenRotation.ts');

class FakeTimers {
  now = 1_000_000;
  nextId = 1;
  jobs = new Map();

  setTimer = (callback, delayMs) => {
    const id = this.nextId++;
    this.jobs.set(id, { at: this.now + delayMs, callback });
    return id;
  };

  clearTimer = (timer) => {
    this.jobs.delete(timer);
  };

  pendingCount() {
    return this.jobs.size;
  }

  advanceTo(target) {
    while (true) {
      const due = [...this.jobs.entries()]
        .filter(([, job]) => job.at <= target)
        .sort((left, right) => left[1].at - right[1].at)[0];
      if (!due) break;
      const [id, job] = due;
      this.jobs.delete(id);
      this.now = job.at;
      job.callback();
    }
    this.now = target;
  }
}

function runContract(RelayTokenRotation) {
  const failures = [];
  const check = (condition, message) => {
    if (!condition) failures.push(message);
  };

  {
    const timers = new FakeTimers();
    const socket = { open: true };
    let currentGeneration = 7;
    const rotations = [];
    const rotation = new RelayTokenRotation({
      now: () => timers.now,
      random: () => 0,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      isCurrent: (candidate, generation) => candidate === socket && generation === currentGeneration,
      isSocketOpen: (candidate) => candidate.open,
      rotate: (generation, reason) => rotations.push({ generation, reason, at: timers.now }),
    });
    const socketExp = timers.now + 120_000;
    const scheduled = rotation.schedule(socketExp, socket, currentGeneration);
    check(scheduled !== null, 'valid expiry did not create a rotation schedule');
    check(scheduled?.rotateAt < socketExp, 'rotation was not scheduled before token expiry');
    check(timers.pendingCount() === 1, 'rotation schedule did not own exactly one timer');
    if (scheduled) timers.advanceTo(scheduled.rotateAt);
    check(rotations.length === 1, 'scheduled rotation did not run exactly once');
    check(rotations[0]?.generation === 7 && rotations[0]?.reason === 'token expiring', 'rotation lost its generation or reason');
    check(rotations[0]?.at < socketExp, 'rotation ran at or after token expiry');
    check(timers.pendingCount() === 0 && !rotation.hasPendingTimer(), 'fired rotation leaked its timer');
  }

  {
    const timers = new FakeTimers();
    const socket = { open: true };
    let currentGeneration = 20;
    let rotations = 0;
    const rotation = new RelayTokenRotation({
      now: () => timers.now,
      random: () => 0,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      isCurrent: (candidate, generation) => candidate === socket && generation === currentGeneration,
      isSocketOpen: (candidate) => candidate.open,
      rotate: () => { rotations += 1; },
    });
    const scheduled = rotation.schedule(timers.now + 120_000, socket, currentGeneration);
    currentGeneration += 1;
    if (scheduled) timers.advanceTo(scheduled.rotateAt);
    check(rotations === 0, 'stale generation rotated the authorized socket');
    check(timers.pendingCount() === 0 && !rotation.hasPendingTimer(), 'stale generation leaked its timer');
  }

  {
    const timers = new FakeTimers();
    const socket = { open: true };
    let rotations = 0;
    const rotation = new RelayTokenRotation({
      now: () => timers.now,
      random: () => 0,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      isCurrent: (candidate, generation) => candidate === socket && generation === 30,
      isSocketOpen: (candidate) => candidate.open,
      rotate: () => { rotations += 1; },
    });
    rotation.schedule(timers.now + 120_000, socket, 30);
    socket.open = false;
    rotation.socketClosed(socket, 30);
    check(timers.pendingCount() === 0 && !rotation.hasPendingTimer(), 'closed socket retained its rotation timer');
    timers.advanceTo(timers.now + 120_000);
    check(rotations === 0, 'closed socket rotated after cancellation');
  }

  return failures;
}

function mutateOnce(source, before, after, label) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`${label} mutation target is missing or ambiguous`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
}

async function importSource(tempDir, source, label) {
  const entry = join(tempDir, `${label}.ts`);
  const outfile = join(tempDir, `${label}.mjs`);
  writeFileSync(entry, source);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${label}`);
}

async function main() {
  const tempDir = mkdtempSync(join(tmpdir(), 'apex-phone-relay-rotation-'));
  try {
    const source = readFileSync(sourcePath, 'utf8');
    const baseline = await importSource(tempDir, source, 'baseline');
    const baselineFailures = runContract(baseline.RelayTokenRotation);
    if (baselineFailures.length > 0) {
      throw new Error(`baseline behavior: ${baselineFailures[0]}${baselineFailures.length > 1 ? ` (+${baselineFailures.length - 1} more)` : ''}`);
    }

    const mutants = [
      {
        label: 'remove-schedule',
        source: mutateOnce(
          source,
          'this.active = { socket, generation, timer };',
          'this.hooks.clearTimer(timer);\n    this.active = null;',
          'remove-schedule',
        ),
      },
      {
        label: 'ignore-generation',
        source: mutateOnce(
          source,
          'if (!this.hooks.isCurrent(socket, generation) || !this.hooks.isSocketOpen(socket)) return;',
          'if (!this.hooks.isSocketOpen(socket)) return;',
          'ignore-generation',
        ),
      },
      {
        label: 'rotate-after-expiry',
        source: mutateOnce(
          source,
          'const delayMs = Math.max(0, socketExp - scheduledAt - leadMs);',
          'const delayMs = Math.max(0, socketExp - scheduledAt + leadMs);',
          'rotate-after-expiry',
        ),
      },
    ];

    for (const mutant of mutants) {
      const candidate = await importSource(tempDir, mutant.source, mutant.label);
      if (runContract(candidate.RelayTokenRotation).length === 0) {
        throw new Error(`${mutant.label} mutant survived the behavioral contract`);
      }
    }

    console.log('check-relay-token-rotation: PASS (baseline + 3 killed mutants)');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 500);
  console.error(`check-relay-token-rotation: FAIL - ${message}`);
  process.exitCode = 1;
});
