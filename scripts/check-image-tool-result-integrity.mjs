#!/usr/bin/env node
                                                                               
                                                                              
                                                                             

import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-image-tool-result-'));
const SENTINEL = '\0CAB_IMG\0';
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);

async function bundleAndLoad(source, outputName) {
  const outfile = join(tmp, outputName);
  await build({
    entryPoints: [join(root, source)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href + `?guard=${Date.now()}-${outputName}`);
}

function parseEnvelope(value, label) {
  if (!value.startsWith(SENTINEL)) {
    fail(`${label} lost the image sentinel`);
    return null;
  }
  try {
    return JSON.parse(value.slice(SENTINEL.length));
  } catch (error) {
    fail(`${label} no longer parses: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

try {
  const [runtime, budgetModule, secretMask] = await Promise.all([
    bundleAndLoad('electron/contextFabricRuntime.ts', 'contextFabricRuntime.mjs'),
    bundleAndLoad('electron/toolResultBudget.ts', 'toolResultBudget.mjs'),
    bundleAndLoad('src/lib/secretMask.ts', 'secretMask.mjs'),
  ]);
  const { normalizeContextFabricReceiptResult } = runtime;
  const { budgetToolResult, TOOL_IMAGE_SENTINEL } = budgetModule;
  const { maskSecrets } = secretMask;
  assert.equal(typeof normalizeContextFabricReceiptResult, 'function');
  assert.equal(typeof budgetToolResult, 'function');
  assert.equal(typeof maskSecrets, 'function');

  TOOL_IMAGE_SENTINEL === SENTINEL
    ? ok('ITR-01 one canonical image sentinel is exported')
    : fail('ITR-01 toolResultBudget must export the canonical image sentinel');

  const imageData = 'QUJD'.repeat(560_000);                                           
  const fakeSecret = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
  const humanText = `capture complete\napi_key: ${fakeSecret}\n${'detail '.repeat(8_000)}`;
  const raw = SENTINEL + JSON.stringify({
    text: humanText,
    images: [{ media_type: 'image/png', data: imageData }],
  });
  assert.ok(imageData.length > 2 * 1024 * 1024, 'fixture payload must exceed 2 MiB');

  const spillDir = join(tmp, 'spill');
  const normalized = normalizeContextFabricReceiptResult(
    raw,
    (text) => maskSecrets(text),
    (maskedText) => budgetToolResult(maskedText, {
      maxChars: 16_000,
      toolName: 'image-integrity-context-fabric',
      spillDir,
    }).text,
  );
  const normalizedEnvelope = parseEnvelope(normalized, 'ITR-02 Context Fabric normalize+budget path');
  if (normalizedEnvelope) {
    normalizedEnvelope.images?.[0]?.data === imageData
      ? ok('ITR-02a Context Fabric keeps images[0].data byte-identical')
      : fail('ITR-02a Context Fabric changed images[0].data');
    typeof normalizedEnvelope.text === 'string'
      && !normalizedEnvelope.text.includes(fakeSecret)
      && normalizedEnvelope.text.length <= 16_000
      ? ok('ITR-02b only human-readable text is masked and budgeted')
      : fail('ITR-02b human-readable text was not safely masked and budgeted');
  }

  const directlyBudgeted = budgetToolResult(raw, {
    maxChars: 16_000,
    toolName: 'image-integrity-direct-budget',
    spillDir,
  }).text;
  const budgetEnvelope = parseEnvelope(directlyBudgeted, 'ITR-03 direct budgetToolResult path');
  if (budgetEnvelope?.images?.[0]?.data === imageData) {
    ok('ITR-03 budgetToolResult keeps image data byte-identical');
  } else if (budgetEnvelope) {
    fail('ITR-03 budgetToolResult changed image data');
  }

  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  main.includes("TOOL_IMAGE_SENTINEL,\n") && !main.includes("const TOOL_IMAGE_SENTINEL = '\\0CAB_IMG\\0';")
    ? ok('ITR-04 main uses the shared sentinel contract')
    : fail('ITR-04 main must import, not redeclare, the image sentinel');
  /const decoded = decodeToolImageResult\(result\);[\s\S]*truncate\(String\(env\.text\)\)/.test(main)
    ? ok('ITR-05 Claude expansion parses first and budgets only envelope text')
    : fail('ITR-05 Claude expansion must parse first and budget only envelope text');
  /image result envelope (?:truncated|was changed by secret masking|malformed)/.test(main)
    || /decoded\.error/.test(main)
    ? ok('ITR-06 malformed image envelopes surface a diagnostic reason')
    : fail('ITR-06 expandToolResultForClaude still hides the decode reason');
  pkg.scripts?.['check:image-tool-result-integrity'] === 'node scripts/check-image-tool-result-integrity.mjs'
    ? ok('ITR-07 package script is registered')
    : fail('ITR-07 package script check:image-tool-result-integrity is missing');

} catch (error) {
  fail(error && error.stack ? error.stack : String(error));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures === 0) console.log('check-image-tool-result-integrity: all checks passed');
process.exit(failures === 0 ? 0 : 1);
