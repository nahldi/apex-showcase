#!/usr/bin/env node
                                                                         
                                                                             
                                                                                

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-usage-grok-kimi-'));
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);
const expect = (condition, message) => (condition ? ok(message) : fail(message));
const near = (actual, expected) => Math.abs(actual - expected) < 1e-9;

async function bundleImport(relativePath, mutate) {
  const entry = join(root, relativePath);
  const outfile = join(tmp, `mod-${Math.random().toString(36).slice(2)}.mjs`);
  const options = {
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  };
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

try {
  const windows = await bundleImport('src/lib/usageWindows.ts');
  const forecast = await bundleImport('src/lib/usageForecast.ts');
  expect(typeof windows.parseXaiRateLimitWindows === 'function', 'exports parseXaiRateLimitWindows');
  expect(typeof windows.parseMoonshotRateLimitWindows === 'function', 'exports parseMoonshotRateLimitWindows');
  expect(typeof forecast.formatHitEta === 'function', 'exports formatHitEta');

  const xaiResetSeconds = 1_900_000_000;
  const xai = windows.parseXaiRateLimitWindows({
    at: 1_800_000_000_000,
    headers: {
      'x-ratelimit-limit-requests': '1000',
      'x-ratelimit-remaining-requests': '250',
      'x-ratelimit-reset-requests': String(xaiResetSeconds),
      'x-ratelimit-limit-tokens': '80000',
      'x-ratelimit-remaining-tokens': '20000',
      'x-ratelimit-reset-tokens': String(xaiResetSeconds + 60),
    },
  });
  const xaiRequests = xai.find((window) => window.key === 'requests');
  expect(near(xaiRequests?.usedPct ?? -1, 0.75), 'xAI requests usedPct is (limit - remaining) / limit');
  expect(xaiRequests?.resetAt === xaiResetSeconds * 1000, 'xAI requests reset uses parseReset epoch seconds');

  const moonshotDailyReset = 1_910_000_000;
  const moonshotWeeklyReset = 1_920_000_000;
  const moonshot = windows.parseMoonshotRateLimitWindows({
    at: 1_800_000_000_000,
    headers: {
      'x-ratelimit-limit-tokens-day': '200000',
      'x-ratelimit-remaining-tokens-day': '50000',
      'x-ratelimit-reset-tokens-day': String(moonshotDailyReset),
      'x-ratelimit-limit-requests-weekly': '700',
      'x-ratelimit-remaining-requests-weekly': '70',
      'x-ratelimit-reset-requests-weekly': String(moonshotWeeklyReset),
    },
  });
  const moonshotDaily = moonshot.find((window) => window.key === 'tokens-day');
  const moonshotWeekly = moonshot.find((window) => window.key === 'requests-week');
  expect(near(moonshotDaily?.usedPct ?? -1, 0.75), 'Moonshot daily tokens usedPct is correct');
  expect(moonshotDaily?.resetAt === moonshotDailyReset * 1000, 'Moonshot daily reset uses parseReset');
  expect(near(moonshotWeekly?.usedPct ?? -1, 0.9), 'Moonshot weekly requests variant is surfaced');
  expect(moonshotWeekly?.resetAt === moonshotWeeklyReset * 1000, 'Moonshot weekly reset is correct');

  const now = new Date(2026, 6, 21, 10, 0, 0, 0).getTime();
  expect(forecast.formatHitEta(null, now) === '', 'null hit time formats as empty');
  expect(forecast.formatHitEta(now + 40 * 60_000, now) === '~in 40m', 'sub-hour hit time formats as minutes');
  expect(forecast.formatHitEta(new Date(2026, 6, 21, 16, 5).getTime(), now) === '~today 4:05 PM', 'same-day hit time uses today and local 12-hour time');
  expect(forecast.formatHitEta(new Date(2026, 6, 23, 15, 10).getTime(), now) === '~Thu 3:10 PM', 'future-day hit time uses short weekday');

  const formula = 'usedPct = (limit - remaining) / limit;';
  const mutated = await bundleImport('src/lib/usageWindows.ts', (source) => {
    if (!source.includes(formula)) throw new Error(`negative-test anchor missing: ${formula}`);
    return source.replaceAll(formula, 'usedPct = remaining / limit;');
  });
  const mutatedRequests = mutated.parseXaiRateLimitWindows({
    at: 1_800_000_000_000,
    headers: {
      'x-ratelimit-limit-requests': '1000',
      'x-ratelimit-remaining-requests': '250',
    },
  }).find((window) => window.key === 'requests');
  expect(!near(mutatedRequests?.usedPct ?? -1, xaiRequests?.usedPct ?? -2), 'negative mutation changes observed usedPct');

  if (failures) throw new Error(`${failures} assertion(s) failed`);
  console.log('check:usage-grok-kimi OK');
} catch (error) {
  console.error('check:usage-grok-kimi FAILED:', error.message);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
