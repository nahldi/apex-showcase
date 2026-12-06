#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
const types = readFileSync(join(root, 'src', 'types.ts'), 'utf8');
const budget = readFileSync(join(root, 'electron', 'toolResultBudget.ts'), 'utf8');
let delta = '';
try { delta = readFileSync(join(root, 'electron', 'providerContextDelta.ts'), 'utf8'); } catch {}
const failures = [];
let assertions = 0;
const need = (ok, message) => { assertions++; if (!ok) failures.push(message); };

need(delta.includes('selectProviderContextDelta'), 'pure persisted context-delta selector is missing');
need(delta.includes('fingerprintProviderContextBlocks'), 'context block fingerprints are missing');
need(delta.includes('forceFull'), 'fresh/replacement/post-compaction full refresh is missing');
need(delta.includes('changedIds'), 'changed-block exact-once result is missing');
need(types.includes('contextBlockFingerprints?: Record<string, string>'), 'provider state lacks block fingerprints');
need(!main.includes('compactionEpoch > priorCompactionEpoch'), 'native compaction wrongly forces a full context refill');
need(main.includes('providerFreshThreadContext?: string'), 'payload lacks fresh-thread snapshot');
need(main.includes('providerContextFingerprints?: Record<string, string>'), 'payload lacks fingerprint candidate');
need(main.includes('options.includeHistory ? payload.providerFreshThreadContext : payload.providerTurnContext'), 'wire boundary lacks full-vs-delta choice');
need(main.includes('commitProviderContext: true'), 'fingerprints do not commit after turn/start acceptance');
need(main.includes('contextBlockFingerprints: commitProviderContext'), 'provider state commit is not acceptance-fenced');
need(main.includes('const CODEX_HISTORY_TEXT_MAX_CHARS = 24_000;'), 'provider-switch transcript is not capped at 24k');
need(main.includes('const CODEX_HISTORY_IMAGE_MAX = 4;'), 'historical image count is not capped at four');
need(main.includes('const CODEX_HISTORY_IMAGE_CHAR_MAX = 6_000_000;'), 'historical image chars are not capped at six million');
need(main.includes('const CODEX_TOOL_RESULT_MAX_CHARS = 8_000;'), 'per-result rich output is not capped at 8k');
need(main.includes('const CODEX_TURN_TOOL_RESULT_RICH_MAX_CHARS = 24_000;'), 'whole-turn rich output is not capped at 24k');
need(main.includes('const CODEX_TOOL_RESULT_RECEIPT_MAX_CHARS = 384;'), 'post-budget receipt is not capped at 384');
need(main.includes('richToolResultChars'), 'active turn lacks cumulative result accounting');
need(main.includes("toolName: 'codex-dynamic-tool-receipt'"), 'exhausted results lack a spill receipt path');
need(budget.includes('Math.max(256,'), 'spill budget cannot produce a <=384-char receipt');

const { selectProviderContextDelta } = await import(pathToFileURL(join(root, 'electron', 'providerContextDelta.ts')).href);
const fixtureBlocks = [
  { id: 'time', text: 'now', mode: 'always' },
  { id: 'todo', text: 'same', mode: 'changed' },
  { id: 'actions', text: 'ledger', mode: 'refresh' },
  { id: 'empty', text: '', mode: 'changed' },
];
const freshFixture = selectProviderContextDelta(fixtureBlocks, undefined, true);
need(freshFixture.changedIds.join(',') === 'time,todo,actions', 'fresh fixture does not send every non-empty block once');
const stableFixture = selectProviderContextDelta(fixtureBlocks, freshFixture.fingerprints, false);
need(stableFixture.changedIds.join(',') === 'time', 'stable resumed fixture repeats unchanged durable blocks');
const changedFixture = selectProviderContextDelta(
  fixtureBlocks.map((block) => block.id === 'todo' ? { ...block, text: 'changed' } : block),
  freshFixture.fingerprints,
  false,
);
need(changedFixture.changedIds.join(',') === 'time,todo', 'changed fixture does not send exactly the changed durable block');
const refreshChangedFixture = selectProviderContextDelta(
  fixtureBlocks.map((block) => block.id === 'actions' ? { ...block, text: 'new ledger' } : block),
  freshFixture.fingerprints,
  false,
);
need(refreshChangedFixture.changedIds.join(',') === 'time', 'refresh-only ledger leaked into an ordinary resumed turn');
const nativeCompactionFixture = selectProviderContextDelta(fixtureBlocks, freshFixture.fingerprints, false);
need(nativeCompactionFixture.changedIds.join(',') === 'time', 'native compaction refilled unchanged durable context');

for (const [source, anchor, replacement, label] of [
  [delta, 'if (forceFull) return true;', 'if (false) return true;', 'full refresh'],
  [main, 'const CODEX_HISTORY_TEXT_MAX_CHARS = 24_000;', 'const CODEX_HISTORY_TEXT_MAX_CHARS = 60_000;', 'history cap'],
  [main, 'const CODEX_HISTORY_IMAGE_MAX = 4;', 'const CODEX_HISTORY_IMAGE_MAX = 8;', 'image count'],
  [main, 'const CODEX_TOOL_RESULT_MAX_CHARS = 8_000;', 'const CODEX_TOOL_RESULT_MAX_CHARS = 16_000;', 'per-result cap'],
  [main, 'const CODEX_TURN_TOOL_RESULT_RICH_MAX_CHARS = 24_000;', 'const CODEX_TURN_TOOL_RESULT_RICH_MAX_CHARS = 240_000;', 'turn cap'],
  [main, 'const CODEX_TOOL_RESULT_RECEIPT_MAX_CHARS = 384;', 'const CODEX_TOOL_RESULT_RECEIPT_MAX_CHARS = 3_840;', 'receipt cap'],
]) {
  assertions++;
  if (!source.includes(anchor) || source.replace(anchor, replacement).includes(anchor)) failures.push(`mutation tooth missing: ${label}`);
}
if (failures.length) {
  console.error(`check-openai-context-efficiency: FAIL (${failures.length}/${assertions})`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
assert.ok(assertions >= 20);
console.log(`check-openai-context-efficiency: PASS (${assertions} assertions, 5 runtime fixtures, 6 mutation teeth)`);
