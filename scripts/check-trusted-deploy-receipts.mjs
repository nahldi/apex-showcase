#!/usr/bin/env node
                                                   
                                                                                   
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-deploy-receipt-'));

let failures = 0;
let bitten = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const ws = join(tmp, 'ws');
mkdirSync(join(ws, 'dist'), { recursive: true });
writeFileSync(join(ws, 'package.json'), JSON.stringify({ name: 'fx', scripts: { 'deploy:prod': 'wrangler deploy' } }), 'utf8');

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generated = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generated = join(root, 'electron', `__aa_deploy_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generated;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generated) { try { rmSync(generated, { force: true }); } catch {} }
  }
}

const NOW = 1_800_000_000_000;
const ctx = { workspaceDir: ws, allowDirs: [] };

function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };
  const candidate = (command) => mod.trustedDeployCandidate(command, ws, ctx);

                                     
  check(!!candidate('wrangler deploy'), 'a plain wrangler deploy is a candidate');
  check(!!candidate('npm run deploy:prod'), 'a deploy-named package script is a candidate');
  check(!candidate('npm run build'), 'a non-deploy script is NOT a candidate');
  check(!candidate('ls -la'), 'an ordinary command is NOT a candidate');
  check(!candidate('wrangler deploy && rm -rf dist'), 'a chained deploy is NOT a candidate');
  check(!candidate('wrangler deploy $(cat args)'), 'a substituted deploy is NOT a candidate');
  check(!mod.trustedDeployCandidate('wrangler deploy', tmp, ctx), 'a deploy outside the workspace is NOT a candidate');

                                                   
  const target = candidate('wrangler deploy --env production');
  const receipt = mod.mintTrustedDeployReceipt(target, ws, NOW, 60 * 60 * 1000, 'prod');
  const store = [receipt];
  check(!!mod.matchTrustedDeployReceipt(target, store, ws, NOW + 1000), 'the minted receipt matches its own shape');
  check(!!mod.matchTrustedDeployReceipt(candidate('wrangler deploy --env staging'), store, ws, NOW + 1000),
    'the same SHAPE with a different value still matches (shape hash, not literal)');
  check(!mod.matchTrustedDeployReceipt(candidate('wrangler deploy --env production --force'), store, ws, NOW + 1000),
    'an EXTRA flag changes the shape and does not match');
  check(!mod.matchTrustedDeployReceipt(candidate('wrangler publish --env production'), store, ws, NOW + 1000),
    'a different canonical command does not match');
  check(!mod.matchTrustedDeployReceipt(target, store, tmp, NOW + 1000), 'another workspace does not match');
  check(!mod.matchTrustedDeployReceipt(null, store, ws, NOW + 1000), 'a null candidate never matches');

                       
  check(!mod.matchTrustedDeployReceipt(target, store, ws, receipt.expiresAt + 1), 'an expired receipt does not match');
  check(mod.pruneTrustedDeployReceipts(store, receipt.expiresAt + 1).length === 0, 'expired receipts are pruned');
  const overlong = mod.mintTrustedDeployReceipt(target, ws, NOW, 365 * 24 * 60 * 60 * 1000);
  check(overlong.expiresAt - overlong.createdAt <= mod.TRUSTED_DEPLOY_MAX_TTL_MS, 'the TTL ceiling is enforced on mint');

                                    
  const rehydrated = mod.readTrustedDeployReceipts(JSON.parse(JSON.stringify(store)));
  check(rehydrated.length === 1, 'a well-formed receipt survives a settings round-trip');
  check(mod.readTrustedDeployReceipts([{ ...receipt, createdBy: 'agent' }]).length === 0,
    'a receipt claiming any other provenance is DROPPED');
  check(mod.readTrustedDeployReceipts([{ ...receipt, expiresAt: NOW + 365 * 24 * 60 * 60 * 1000 }]).length === 0,
    'a receipt exceeding the TTL ceiling is DROPPED');
  check(mod.readTrustedDeployReceipts([{ ...receipt, argShapeHash: 'nope' }]).length === 0,
    'a malformed shape hash is DROPPED');
  check(mod.readTrustedDeployReceipts('not-an-array').length === 0, 'a non-array store reads as empty');
  check(!mod.matchTrustedDeployReceipt(target, [{ ...receipt, createdBy: 'agent' }], ws, NOW + 1000),
    'a forged-provenance receipt never matches even if it reaches the matcher');

                                
  check(mod.revokeTrustedDeployReceipt(store, receipt.id).length === 0, 'revoke removes the receipt');
  check(mod.revokeTrustedDeployReceipt(store, 'other').length === 1, 'revoke leaves other receipts alone');

                              
  const notice = mod.trustedDeployGrantNotice(target, ws);
  check(/Settings > Permissions > Trusted deploys/.test(notice), 'the notice names the Settings grant path');
  check(/prompting permission mode/.test(notice), 'the notice names the native-confirmation path');
  check(notice.includes(target.shape), 'the notice states the exact shape being authorized');
  return problems;
}

try {
  const real = await bundleImport();
  const problems = runCorpus(real);
  if (problems.length) fail(`${problems.length} corpus expectation(s) failed`);

                    
  const main = read(join(root, 'electron', 'main.ts'));
  /delete \(data as any\)\.trustedDeployReceipts;/.test(main)
    ? ok('bulk settings writes cannot forge a receipt')
    : fail('trustedDeployReceipts is NOT stripped from settings:set - a bulk write could forge deploy authority');
  /ipcMain\.handle\('deployReceipt:set'[\s\S]{0,3000}?dialog\.showMessageBox\(/.test(main)
    ? ok('minting goes through a native confirmation dialog')
    : fail('deployReceipt:set does not require a native confirmation');
  /ipcMain\.handle\('deployReceipt:revoke'/.test(main)
    ? ok('a revoke IPC exists')
    : fail('there is no way to revoke a receipt');
  /matchTrustedDeployReceipt\(\s*deployCandidate,/.test(main)
    ? ok('the native approval gate checks receipts')
    : fail('the approval gate never checks a receipt');
  /ledgerActionApprovalStrict\(name, 'B', 'operator-deploy-receipt'/.test(main)
    ? ok('an honored receipt writes a strict durable ledger row')
    : fail('an honored receipt is not durably recorded');
  /deployNotice = '\\n' \+ trustedDeployGrantNotice\(/.test(main)
    ? ok('a blocked deploy carries the actionable grant notice')
    : fail('a blocked deploy still has no stated path forward');
                                                                           
  const writers = (main.match(/writeTrustedDeployReceipts\(/g) || []).length;
  writers === 3
    ? ok('the receipt store has one writer with exactly two call sites (revoke + mint)')
    : fail(`unexpected receipt-store writer reference count: ${writers} (expected 3: definition + revoke + mint)`);
  /trustedDeployReceipts/.test(read(join(root, 'electron', 'preload.ts'))) || /deployReceipt: \{/.test(read(join(root, 'electron', 'preload.ts')))
    ? ok('the renderer bridge exposes list/set/revoke')
    : fail('the renderer has no deploy-receipt bridge');
  /function TrustedDeployReceiptsCard\(/.test(read(join(root, 'src', 'components', 'SettingsPage.tsx')))
    ? ok('Settings renders the read/revoke list')
    : fail('Settings has no trusted-deploy list');

  const teeth = [
    ['provenance no longer checked on read',
      (s) => s.replace("    if (value.createdBy !== 'operator-native-confirm') continue;", '')],
    ['expiry ignored when matching',
      (s) => s.replace('    if (receipt.expiresAt <= now) continue;', '')],
    ['workspace binding ignored when matching',
      (s) => s.replace('    if (receipt.workspaceDir !== workspace) continue;', '')],
    ['argument shape ignored when matching',
      (s) => s.replace('    if (receipt.argShapeHash !== candidate.argShapeHash) continue;', '')],
    ['chained deploys accepted as candidates',
      (s) => s.replace('  if (segments.length !== 1) return null;\n  const tokens = safetyTokens(segments[0]);\n  const headIndex = peelToHead(tokens);\n  if (headIndex !== 0 || !tokens.length) return null;\n  const rawHead = tokens[0]',
        '  const tokens = safetyTokens(segments[0]);\n  const headIndex = peelToHead(tokens);\n  if (headIndex !== 0 || !tokens.length) return null;\n  const rawHead = tokens[0]')],
  ];
  for (const [label, mutate] of teeth) {
    let mutant;
    try { mutant = await bundleImport(mutate); } catch (err) { fail(`mutation "${label}" failed to build: ${err && err.message}`); continue; }
    const escaped = runCorpus(mutant, { quiet: true });
    if (escaped.length) { bitten++; ok(`mutation tooth: ${label}`); }
    else fail(`mutation escaped the guard: ${label}`);
  }
  console.log(`mutation teeth: ${bitten}/${teeth.length} bitten`);
  if (bitten !== teeth.length) fail('not every mutation was caught');
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-trusted-deploy-receipts: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-trusted-deploy-receipts: all checks passed');
