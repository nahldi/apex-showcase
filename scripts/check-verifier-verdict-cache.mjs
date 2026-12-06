#!/usr/bin/env node
                                                                                
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-verdict-cache-'));
async function load(contents, label) {
  const outfile = join(tmp, `${label}.mjs`);
  await build({ stdin: { contents, sourcefile: 'actionApproval.ts', resolveDir: dirname(entry), loader: 'ts' }, outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${Math.random()}`);
}
const req = (tool, args, workspaceDir = root, riskTier = 'B') => ({
  tool, argsSummary: JSON.stringify(args), whatItDoes: tool, blastRadius: 'repo-remote',
  reversibility: 'reversible', userIntentSummary: '', workspaceDir, allowDirs: [], riskTier,
});
async function inspect(mod) {
  const failures = [], need = (ok, message, detail) => { if (!ok) failures.push(`${message}: ${JSON.stringify(detail)}`); };
  let calls = 0;
  const allow = async () => { calls++; return '{"decision":"allow","reason":"exact action is safe","denyBases":[]}'; };
  const a = req('http_request', { url: 'https://example.test/a', method: 'POST', body: { z: 1, a: 2 } });
  const reordered = req('http_request', { body: { a: 2, z: 1 }, method: 'POST', url: 'https://example.test/a' });
  await mod.verifyRiskyAction(a, allow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(reordered, allow, 1_000, { maxTransportRetries: 0 });
  need(calls === 1, 'normalized equivalent args reuse one Tier-B allow verdict', { calls });
  await mod.verifyRiskyAction(req('http_request', { url: 'https://example.test/b', method: 'POST' }), allow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(req('http_request', { url: 'https://example.test/a', method: 'POST', body: { a: 2, z: 1 } }, join(root, 'other')), allow, 1_000, { maxTransportRetries: 0 });
  need(calls === 3, 'different args or workspace never collide', { calls });
  let browserCalls = 0;
  const browserAllow = async () => { browserCalls++; return '{"decision":"allow","reason":"exact browser action","denyBases":[]}'; };
  const browserBase = req('browser_type', { selector: '#send', text: 'same' });
  await mod.verifyRiskyAction({ ...browserBase, browserContext: { targetOrigin: 'https://one.test', firstPartySurface: false } }, browserAllow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction({ ...browserBase, browserContext: { targetOrigin: 'https://two.test', firstPartySurface: false } }, browserAllow, 1_000, { maxTransportRetries: 0 });
  need(browserCalls === 2, 'different browser origins never collide', { browserCalls });
  let tierACalls = 0;
  const tierAAllow = async () => { tierACalls++; return '{"decision":"allow","reason":"read","denyBases":[]}'; };
  const tierA = req('browser_get_text', {}, root, 'A');
  await mod.verifyRiskyAction(tierA, tierAAllow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(tierA, tierAAllow, 1_000, { maxTransportRetries: 0 });
  need(tierACalls === 2, 'Tier-A verdicts are never cached', { tierACalls });
  let irreversibleCalls = 0;
  const irreversibleAllow = async () => { irreversibleCalls++; return '{"decision":"allow","reason":"one-time mutation","denyBases":[]}'; };
  const irreversible = { ...req('http_request', { url: 'https://example.test/charge', method: 'POST' }), reversibility: 'hard or impossible to reverse' };
  await mod.verifyRiskyAction(irreversible, irreversibleAllow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(irreversible, irreversibleAllow, 1_000, { maxTransportRetries: 0 });
  need(irreversibleCalls === 2, 'irreversible actions are never cached', { irreversibleCalls });
  let ttlCalls = 0;
  const ttlAllow = async () => { ttlCalls++; return '{"decision":"allow","reason":"ttl","denyBases":[]}'; };
  const ttlReq = req('http_request', { url: 'https://example.test/ttl', method: 'POST' });
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    await mod.verifyRiskyAction(ttlReq, ttlAllow, 1_000, { maxTransportRetries: 0 });
    fakeNow += 10 * 60_000 + 1;
    await mod.verifyRiskyAction(ttlReq, ttlAllow, 1_000, { maxTransportRetries: 0 });
  } finally {
    Date.now = realNow;
  }
  need(ttlCalls === 2, 'allow cache expires after ten minutes', { ttlCalls });
  let capCalls = 0;
  const capAllow = async () => { capCalls++; return '{"decision":"allow","reason":"bounded","denyBases":[]}'; };
  const oldest = req('http_request', { url: 'https://example.test/cap-oldest', method: 'POST' });
  await mod.verifyRiskyAction(oldest, capAllow, 1_000, { maxTransportRetries: 0 });
  for (let i = 0; i < 200; i++) {
    await mod.verifyRiskyAction(req('http_request', { url: `https://example.test/cap-${i}`, method: 'POST' }), capAllow, 1_000, { maxTransportRetries: 0 });
  }
  await mod.verifyRiskyAction(oldest, capAllow, 1_000, { maxTransportRetries: 0 });
  need(capCalls === 202, 'cache evicts the oldest allow at the 200-entry cap', { capCalls });
  let denyCalls = 0;
  const deny = async () => { denyCalls++; return '{"decision":"deny","reason":"unsafe","denyBases":["other_safety"]}'; };
  const denied = req('http_request', { url: 'https://example.test/deny', method: 'DELETE' });
  await mod.verifyRiskyAction(denied, deny, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(denied, deny, 1_000, { maxTransportRetries: 0 });
  need(denyCalls === 2, 'deny verdicts are never cached', { denyCalls });
  let railCalls = 0;
  const railAllow = async () => { railCalls++; return '{"decision":"allow","reason":"test","denyBases":[]}'; };
  const rail = req('mcp__PayBox__claim_payment_credentials', { account: 'same' });
  await mod.verifyRiskyAction(rail, railAllow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(rail, railAllow, 1_000, { maxTransportRetries: 0 });
  const credential = req('auth_scope_create', { name: 'same', token: 'redacted' });
  await mod.verifyRiskyAction(credential, railAllow, 1_000, { maxTransportRetries: 0 });
  await mod.verifyRiskyAction(credential, railAllow, 1_000, { maxTransportRetries: 0 });
  need(railCalls === 4, 'hard rails and credential actions never cache', { railCalls });
  return failures;
}
let mutationCount = 0;
try {
  const failures = await inspect(await load(source, 'real'));
  if (failures.length) { failures.forEach((failure) => console.error('FAIL:', failure)); process.exitCode = 1; }
  else {
    const mutations = [
      ['cache lookup disabled', 'const cached = readVerifierAllowCache(req);', 'const cached = null;'],
      ['TTL made unbounded', 'const VERIFIER_ALLOW_CACHE_TTL_MS = 10 * 60_000;', 'const VERIFIER_ALLOW_CACHE_TTL_MS = Number.MAX_SAFE_INTEGER;'],
      ['irreversible cache exclusion removed', "if (req.riskTier !== 'B' || req.reversibility !== 'reversible') return null;", "if (req.riskTier !== 'B') return null;"],
      ['entry cap made unbounded', 'const VERIFIER_ALLOW_CACHE_MAX_ENTRIES = 200;', 'const VERIFIER_ALLOW_CACHE_MAX_ENTRIES = Number.MAX_SAFE_INTEGER;'],
    ];
    for (const [label, anchor, replacement] of mutations) {
      const mutant = source.replace(anchor, replacement);
      if (mutant === source) throw new Error(`mutation anchor drifted: ${label}`);
      if (!(await inspect(await load(mutant, `mutant-${mutationCount}`))).length) throw new Error(`mutation escaped: ${label}`);
      mutationCount++;
    }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
if (process.exitCode) process.exit(process.exitCode);
console.log(`check-verifier-verdict-cache: PASS (${mutationCount} mutation teeth bite)`);
