                                                                      
  
                                                                               
                                                                                
                                                                               
                                                                              
                                                                            
                                                    

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const modulePath = join(root, 'electron', 'boundedContracts.ts');
const source = readFileSync(modulePath, 'utf8');

                                                                                 
const importStatements = [...source.matchAll(/^import\s+(type\s+)?[\s\S]*?from\s+['"]([^'"]+)['"]/gm)]
  .concat([...source.matchAll(/^import\s+()['"]([^'"]+)['"]/gm)]);
if (importStatements.length === 0) fail('no imports parsed; the scan anchor drifted');
for (const [, typeOnly, specifier] of importStatements) {
  if (typeOnly) continue;                                                       
  if (specifier !== 'node:crypto') fail(`value import '${specifier}' is forbidden; only node:crypto is allowed`);
}
ok(`import allowlist holds (${importStatements.length} import(s); values restricted to node:crypto)`);

if (/\brequire\s*\(/.test(source)) fail('require() call found; the module must stay static-ESM pure');
if (/\bimport\s*\(/.test(source)) fail('dynamic import() found; the module must stay static-ESM pure');

                                                                               
const forbidden = [
  [/\/bin\/sh/, '/bin/sh'],
  [/\bunshare\b/i, 'unshare'],
  [/\bkillpg\b/i, 'killpg'],
  [/\bchild_process\b/i, 'child_process'],
  [/['"]node:fs['"]|['"]fs['"]/, 'fs import'],
  [/['"]node:net['"]|['"]net['"]/, 'net import'],
  [/['"]node:https?['"]|['"]https?['"]/, 'http/https import'],
  [/\bpython\b/i, 'python'],
  [/\bdocker\b/i, 'docker'],
  [/\bzipapp\b/i, 'zipapp'],
  [/['"]electron['"]/, 'electron import'],
  [/\bprocess\.(spawn|exec|kill)\b/, 'process control'],
  [/\bDate\.now\b/, 'Date.now (time must be caller-supplied nowMs)'],
  [/\bMath\.random\b/, 'Math.random (receipts must be deterministic)'],
  [/\bsetTimeout\b|\bsetInterval\b/, 'timers'],
  [/\bfetch\s*\(/, 'network fetch'],
  [/\bWebSocket\b/, 'network socket'],
];
for (const [re, label] of forbidden) {
  if (re.test(source)) fail(`forbidden reference in boundedContracts.ts: ${label}`);
}
ok(`no shell/subprocess/filesystem/network/clock/randomness references (${forbidden.length} patterns scanned)`);

                                                                               
const tmp = mkdtempSync(join(tmpdir(), 'apex-bcwin-'));
try {
  const outfile = join(tmp, 'boundedContracts.mjs');
  await build({
    entryPoints: [modulePath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const B = await import(pathToFileURL(outfile).href);
  const enc = new TextEncoder();
  const NOW = 1_700_000_000_000;
  const body = {
    id: 'win1', version: 1, origin: 'preexisting_test',
    checks: [
      { kind: 'format_json', checkId: 'k1' },
      { kind: 'json_field_equals', checkId: 'k2', fieldPath: 'result.code', expected: '0' },
      { kind: 'trusted_oracle_receipt', checkId: 'k3', receiptId: 'tool-receipt-9' },
    ],
    maxInputBytes: 4096, maxChecks: 8, deadlineMs: NOW + 60_000,
  };
  const contract = { ...body, contractHash: B.computeContractHash(body) };
  const bytes = enc.encode(JSON.stringify({ result: { code: 0 } }));
  const candidate = {
    candidateId: 'candW', providerAttemptId: 'attemptW', provider: 'claude',
    model: 'claude-opus-4-8', responseHash: B.computeResponseHash(bytes),
    terminalReceiptIds: ['tool-receipt-9'],
    usage: { inputTokens: 1, outputTokens: 1, transportAttempts: 1 },
  };
  const receipt = B.evaluateContract(contract, candidate, bytes, { nowMs: NOW });
  if (receipt.status !== 'pass') fail(`evaluator run on ${process.platform} expected pass, got '${receipt.status}' (${receipt.invalidReason || ''})`);
  if (!/^[0-9a-f]{64}$/.test(receipt.decisionHash)) fail('decisionHash is not a sha256 hex digest');
  const selection = B.selectWithBaseline({
    baseline: { candidateId: 'candW', decision: receipt, score: 1 },
    candidates: [],
    contractHash: contract.contractHash,
  });
  if (selection.status !== 'pass' || selection.baselinePreserved !== true) fail('baseline-only selection failed on this host');
  const step = B.planCascade({
    plan: [{ routeId: 'A', provider: 'claude', model: 'claude-opus-4-8' }],
    outcomes: [{ routeId: 'A', kind: 'decision', status: 'pass' }],
    budget: { maxCalls: 2, maxTokens: 100, maxWallMs: 1000 },
    usage: { calls: 1, tokens: 10, wallMs: 10 },
    aborted: false,
  });
  if (step.proceed || step.reason !== 'pass') fail('cascade planning failed on this host');
  ok(`pure evaluator + selection + cascade ran clean on ${process.platform} (no POSIX surface required)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) { console.error(`check-bounded-contract-windows: ${failures} failure(s)`); process.exit(1); }
console.log('check-bounded-contract-windows: OK (node:crypto-only imports, zero shell/subprocess/network/clock surface, runs on this host)');
