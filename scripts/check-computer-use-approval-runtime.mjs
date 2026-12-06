#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');
const source = readFileSync(join(electronDir, 'actionApproval.ts'), 'utf8').replace(/\r\n/g, '\n');
const scratch = mkdtempSync(join(tmpdir(), 'apex-computer-approval-'));
const ctx = {
  workspaceDir: process.platform === 'win32' ? 'C:\\Users\\tester\\workspace' : '/home/tester/workspace',
  allowDirs: [],
  homeDir: process.platform === 'win32' ? 'C:\\Users\\tester' : '/home/tester',
};

async function importVariant(contents, label) {
  const outfile = join(scratch, `${label}.mjs`);
  await build({
    stdin: {
      contents,
      sourcefile: `${label}.ts`,
      loader: 'ts',
      resolveDir: electronDir,
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function approvalFailures(mod) {
  const failures = [];
  const expect = (action, tier) => {
    const actual = mod.classifyActionRisk('computer_use', {
      action,
      coordinate: [120, 90],
      text: 'fixture',
      key: 'ENTER',
      duration: 0.1,
    }, ctx).tier;
    if (actual !== tier) failures.push(`${action}: expected Tier ${tier}, got ${actual}`);
  };
  for (const action of ['screenshot', 'list_windows', 'zoom', 'wait']) expect(action, 'A');
  for (const action of [
    'mouse_move', 'left_click', 'right_click', 'middle_click', 'double_click',
    'triple_click', 'left_mouse_down', 'left_mouse_up', 'left_click_drag',
    'scroll', 'type', 'key', 'hold_key',
  ]) expect(action, 'B');
  return failures;
}

function mutateOnce(before, after, label) {
  const mutated = source.replace(before, after);
  if (mutated === source) throw new Error(`${label} mutation anchor not found`);
  return mutated;
}

try {
  const live = await importVariant(source, 'live');
  const liveFailures = approvalFailures(live);
  if (liveFailures.length) throw new Error(`live classifier failures: ${liveFailures.join('; ')}`);

  const readonlyMutant = await importVariant(mutateOnce(
    "const READONLY_COMPUTER_ACTIONS = new Set(['screenshot', 'list_windows', 'zoom', 'wait']);",
    "const READONLY_COMPUTER_ACTIONS = new Set(['screenshot', 'list_windows', 'zoom', 'wait', 'left_click']);",
    'readonly click',
  ), 'readonly-click-mutant');
  if (!approvalFailures(readonlyMutant).some((failure) => failure.startsWith('left_click:'))) {
    throw new Error('readonly click mutant survived');
  }

  const tierMutant = await importVariant(mutateOnce(
    "return mk('B', 'native-app', false, `computer_use: ${act}`);",
    "return mk('A', 'none', true, `computer_use: ${act}`);",
    'native input tier',
  ), 'native-tier-mutant');
  if (!approvalFailures(tierMutant).some((failure) => /mouse_move|left_click|scroll/.test(failure))) {
    throw new Error('native input Tier-B-to-A mutant survived');
  }

  console.log('check-computer-use-approval-runtime: PASS (production classifier executed; 2 mutants rejected)');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
