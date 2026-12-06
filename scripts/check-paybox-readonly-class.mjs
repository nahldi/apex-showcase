#!/usr/bin/env node
                                                                         
                                                                             
                                                                            
                                                                                  

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'actionApproval.ts');
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const tempDir = mkdtempSync(join(tmpdir(), 'apex-paybox-readonly-'));
const generatedEntries = [];
const CTX = {
  workspaceDir: process.platform === 'win32' ? 'C:\\Users\\tester\\ws' : '/home/tester/ws',
  allowDirs: [],
  homeDir: process.platform === 'win32' ? 'C:\\Users\\tester' : '/home/tester',
};

const READ_ONLY = [
  'list_credentials',
  'get_portfolio',
  'list_requests',
  'get_request',
  'discover_services',
  'verify_solana_balance',
  'world_find_markets',
  'world_get_market',
  'world_orderbook',
  'world_market_prices',
  'world_positions',
  'world_filter_outcome_mints',
];

const FORBIDDEN = [
  'request_payment',
  'request_transfer',
  'request_swap',
  'request_wallet_sign',
  'request_secret',
  'request_account_change',
  'pay_x402',
  'use_service',
  'claim_payment_credentials',
  'submit_signature',
  'submit_envelopes',
  'moonx_resolve_binding',
  'moonx_sign',
  'world_buy_outcome',
  'world_change_position',
  'world_redeem',
  'get_buy_link',
];

async function bundleImport(mutate) {
  let entry = sourcePath;
  if (mutate) {
    const source = read(sourcePath);
    const patched = mutate(source);
    if (patched === source) throw new Error('mutation did not change actionApproval.ts');
    entry = join(root, 'electron', `__actionApproval_paybox_neg_${Math.random().toString(36).slice(2)}.ts`);
    generatedEntries.push(entry);
    writeFileSync(entry, patched, 'utf8');
  }

  const outfile = join(tempDir, `mod_${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

function runCorpus(mod, { quiet = false } = {}) {
  const failures = [];
  const expect = (condition, message) => {
    if (!condition) failures.push(message);
    else if (!quiet) console.log('  ok:', message);
  };
  const classify = (name, input) => mod.classifyActionRisk(name, input, CTX);
  const shapes = (tool) => [
    [`mcp__PayBox__${tool}`, {}],
    ['mcp_call', { server: 'PayBox', tool }],
  ];

  for (const tool of READ_ONLY) {
    for (const [name, input] of shapes(tool)) {
      const risk = classify(name, input);
      const label = `${name} ${JSON.stringify(input)}`;
      expect(risk.tier === 'A', `read-only PayBox tool is Tier A: ${label}`);
      expect(risk.reversible === true, `read-only PayBox tool is reversible: ${label}`);
      expect(risk.blastRadius === 'none', `read-only PayBox tool has no blast radius: ${label}`);
    }
  }

  for (const tool of FORBIDDEN) {
    for (const [name, input] of shapes(tool)) {
      const risk = classify(name, input);
      const label = `${name} ${JSON.stringify(input)}`;
      expect(risk.tier === 'B', `forbidden PayBox tool stays Tier B: ${label}`);
      expect(risk.reversible === false, `forbidden PayBox tool stays irreversible: ${label}`);
    }
  }

  const unknown = classify('mcp__PayBox__totally_made_up', {});
  expect(unknown.tier === 'B', 'unknown PayBox tool stays fail-closed Tier B');
  expect(unknown.reversible === false, 'unknown PayBox tool stays irreversible');

  return failures;
}

let failures = 0;
const fail = (message) => {
  console.error('FAIL:', message);
  failures++;
};

try {
  const mod = await bundleImport();
  if (typeof mod.classifyActionRisk !== 'function') {
    fail('classifyActionRisk export missing from bundled actionApproval.ts');
  } else {
    const corpusFailures = runCorpus(mod);
    for (const message of corpusFailures) fail(message);
    if (!corpusFailures.length) {
      console.log('  ok: PayBox read-only/forbidden/unknown behavioral corpus passed');
    }
  }

                                                                          
                                                                               
  const mutated = await bundleImport((source) => {
    const anchor = "  // gmail — read-only inbox queries (send/draft/trash/modify/attachment stay gated)";
    if (!source.includes(anchor)) throw new Error('PayBox mutation anchor missing');
    return source.replace(anchor, "  'PayBox/request_transfer',\n" + anchor);
  });
  const mutationFailures = runCorpus(mutated, { quiet: true });
  const caughtFirstClass = mutationFailures.some((message) =>
    message.includes('mcp__PayBox__request_transfer') && message.includes('stays Tier B'));
  const caughtGeneric = mutationFailures.some((message) =>
    message.includes('mcp_call') && message.includes('request_transfer') && message.includes('stays Tier B'));
  if (caughtFirstClass && caughtGeneric) {
    console.log('  ok: mutation test catches forbidden request_transfer allowlisting through both call shapes');
  } else {
    fail('mutation test is toothless: forbidden request_transfer allowlisting was not caught through both call shapes');
  }
} catch (error) {
  fail(`guard crashed: ${error && error.stack ? error.stack : error}`);
} finally {
  for (const entry of generatedEntries) {
    try { rmSync(entry, { force: true }); } catch {}
  }
  try { rmSync(tempDir, { recursive: true, force: true }); } catch {}
}

if (failures) {
  console.error(`\ncheck-paybox-readonly-class: ${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\ncheck-paybox-readonly-class: all checks passed');
