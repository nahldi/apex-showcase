#!/usr/bin/env node
                                                                         
                                                                           
                                                                                

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(join(tmpdir(), 'apex-orchestrator-headroom-'));
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);
const expect = (condition, message) => (condition ? ok(message) : fail(message));

async function bundleImport(mutate) {
  const entry = join(root, 'src/lib/orchestratorHeadroom.ts');
  const outfile = join(temp, `headroom-${Math.random().toString(36).slice(2)}.mjs`);
  const options = { outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' };
  if (mutate) {
    const source = readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
    const patched = mutate(source);
    if (patched === source) throw new Error('negative mutation did not change the source');
    options.stdin = { contents: patched, resolveDir: dirname(entry), sourcefile: entry, loader: 'ts' };
  } else {
    options.entryPoints = [entry];
  }
  await build(options);
  return import(pathToFileURL(outfile).href);
}

const futureReset = 1_900_000_000_000;
const fixture = {
  nowMs: 1_800_000_000_000,
  usageByProvider: {
    claude: { total: 999 },
    openai: { total: 420 },
  },
  rateLimitWindows: {
    claude: [{ key: 'tokens', label: 'Tokens', limit: 100, remaining: 0, usedPct: 1, resetAt: futureReset, status: 'rejected' }],
  },
  runningWorkers: { claude: 2, openai: 1, xai: 0, moonshot: 0 },
  workerSlotTotals: { claude: 2, openai: 2, xai: 4, moonshot: 2 },
};

try {
  const mod = await bundleImport();
  expect(typeof mod.buildOrchestratorHeadroom === 'function', 'exports buildOrchestratorHeadroom');
  const rows = mod.buildOrchestratorHeadroom(fixture);
  expect(rows.map((row) => row.provider).join(',') === 'claude,openai,xai,moonshot', 'returns four providers in stable order');
  const claude = rows.find((row) => row.provider === 'claude');
  expect(claude?.workerSlotsFree === 0 && claude?.workerSlotsTotal === 2, 'all-slots-full fixture returns 0/2 free');
  expect(claude?.tokensUsed === 100 && claude?.tokenLimit === 100, 'absolute provider window returns 100/100 use');
  expect(claude?.rateLimitResetMs === futureReset, 'rate-limited fixture preserves reset timestamp');
  expect(claude?.status === 'exhausted', 'full and rate-limited provider is exhausted');
  const openai = rows.find((row) => row.provider === 'openai');
  expect(openai?.tokensUsed === 420 && openai?.tokenLimit === null, 'ledger totals remain visible when no absolute limit exists');
  expect(openai?.workerSlotsFree === 1 && openai?.status === 'limited', 'one remaining worker slot is limited');
  expect(rows.find((row) => row.provider === 'xai')?.status === 'ok', 'unused provider lane is ok');

  const rateOnly = mod.buildOrchestratorHeadroom({
    nowMs: fixture.nowMs,
    runningWorkers: { moonshot: 0 },
    workerSlotTotals: fixture.workerSlotTotals,
    rateLimitWindows: {
      moonshot: [{ key: 'tokens', label: 'Tokens', limit: 1_000, remaining: 0, usedPct: 1, resetAt: futureReset, status: 'rejected' }],
    },
  }).find((row) => row.provider === 'moonshot');
  expect(rateOnly?.workerSlotsFree === 2 && rateOnly?.status === 'exhausted', 'rate limit alone exhausts a provider with free worker slots');

  const expired = mod.buildOrchestratorHeadroom({
    ...fixture,
    runningWorkers: { claude: 0 },
    rateLimitWindows: { claude: [{ ...fixture.rateLimitWindows.claude[0], resetAt: fixture.nowMs - 1 }] },
  }).find((row) => row.provider === 'claude');
  expect(expired?.status === 'ok' && expired?.rateLimitResetMs === null, 'expired provider window cannot leave stale exhaustion');

  const mutated = await bundleImport((source) => source.replace(
    'const workerExhausted = workerSlotsFree === 0;',
    'const workerExhausted = false;',
  ));
  const mutationResult = mutated.buildOrchestratorHeadroom({
    nowMs: fixture.nowMs,
    runningWorkers: { claude: 2 },
    workerSlotTotals: fixture.workerSlotTotals,
  }).find((row) => row.provider === 'claude');
  expect(mutationResult?.status !== 'exhausted', 'negative mutation changes full-lane status');

  const rateMutated = await bundleImport((source) => source.replace(
    'const rateExhausted = activeWindows.some((window) => windowSeverity(window.status) === 2 || finiteNonNegative(window.usedPct) >= 1);',
    'const rateExhausted = false;',
  ));
  const rateMutationResult = rateMutated.buildOrchestratorHeadroom({
    nowMs: fixture.nowMs,
    workerSlotTotals: fixture.workerSlotTotals,
    rateLimitWindows: fixture.rateLimitWindows,
  }).find((row) => row.provider === 'claude');
  expect(rateMutationResult?.status !== 'exhausted', 'negative mutation changes rate-only exhaustion status');

  const main = readFileSync(join(root, 'electron/main.ts'), 'utf8');
  const preload = readFileSync(join(root, 'electron/preload.ts'), 'utf8');
  const types = readFileSync(join(root, 'src/types.ts'), 'utf8');
  const ui = readFileSync(join(root, 'src/components/UsageStatsPanel.tsx'), 'utf8');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  expect(main.includes("ipcMain.handle('orchestrator:headroom'"), 'main registers orchestrator:headroom IPC');
  expect(main.includes('buildOrchestratorHeadroom({'), 'IPC assembles headroom through the pure builder');
  expect(main.includes('getTokenStats().byProvider'), 'IPC reuses the token usage ledger');
  expect(main.includes('orchestratorRunningWorkerCounts(sessionId)'), 'IPC reuses live worker counts');
  for (const parser of ['parseAnthropicRateLimitWindows', 'parseOpenAIRateLimitWindows', 'parseXaiRateLimitWindows', 'parseMoonshotRateLimitWindows']) {
    expect(main.includes(`${parser}(`), `IPC source includes ${parser}`);
  }
  expect(preload.includes("headroom: (sessionId?: string) => ipcRenderer.invoke('orchestrator:headroom', sessionId)"), 'preload exposes orchestrator.headroom');
  expect(types.includes('export interface ProviderHeadroom'), 'types export ProviderHeadroom');
  expect(types.includes('headroom: (sessionId?: string) => Promise<ProviderHeadroom[]>'), 'window API types the headroom bridge');
  expect(ui.includes('Delegation headroom'), 'UsageStatsPanel visibly labels delegation headroom');
  expect(ui.includes('workerSlotsFree') && ui.includes('rateLimitResetMs'), 'UsageStatsPanel renders slots and reset state');
  expect(pkg.scripts?.['check:orchestrator-headroom'] === 'node scripts/check-orchestrator-headroom.mjs', 'package.json registers the focused guard');

  if (failures) throw new Error(`${failures} assertion(s) failed`);
  console.log('check:orchestrator-headroom OK');
} catch (error) {
  console.error('check:orchestrator-headroom FAILED:', error.message);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
