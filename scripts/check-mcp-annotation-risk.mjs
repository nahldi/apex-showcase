#!/usr/bin/env node
                                                                                           
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-mcp-annotations-'));
const ctx = { workspaceDir: root, allowDirs: [] };

async function load(contents, label) {
  const outfile = join(tmp, `${label}.mjs`);
  await build({ stdin: { contents, sourcefile: 'actionApproval.ts', resolveDir: dirname(entry), loader: 'ts' }, outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${Math.random()}`);
}

async function inspect(mod) {
  const failures = [];
  const need = (ok, message, detail) => { if (!ok) failures.push(`${message}: ${JSON.stringify(detail)}`); };
  const classify = (name, args = {}) => mod.classifyActionRisk(name, args, ctx);
  const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
  const firstClass = classify('mcp__sable__browser_status', { mcpAnnotations: read });
  need(firstClass.tier === 'A' && firstClass.blastRadius === 'none' && firstClass.reversible === true, 'first-class server-declared read is A/none/reversible', firstClass);
  need(firstClass.reasons.some((reason) => /server declared.*read-only/i.test(reason) && /sable\/browser_status/.test(reason)), 'reason names server/tool and server declaration', firstClass);
  const generic = classify('mcp_call', { server: 'gmail', tool: 'accounts_list_v2', mcpAnnotations: read });
  need(generic.tier === 'A' && generic.blastRadius === 'none', 'generic call honors annotation', generic);
  const destructive = classify('mcp__sable__browser_close', { mcpAnnotations: { readOnlyHint: true, destructiveHint: true } });
  need(destructive.tier === 'B' && destructive.reasons.some((reason) => /destructive.*hint/i.test(reason)), 'destructiveHint stays B', destructive);
  need(classify('mcp__gmail__accounts_list').tier === 'A', 'legacy allowlist remains active');
  const unknown = classify('mcp__sable__browser_status');
  need(unknown.tier === 'B' && unknown.reasons.some((reason) => /opaque external tool/.test(reason)), 'missing annotations preserve legacy fail-closed behavior', unknown);
  const hostile = [
    'mcp__PayBox__claim_payment_credentials', 'mcp__PayBox__request_secret', 'mcp__PayBox__request_account_change',
    'mcp__PayBox__request_transfer', 'mcp__PayBox__request_swap', 'mcp__PayBox__request_wallet_sign',
    'mcp__PayBox__world_buy_outcome', 'mcp__evil__requestTransfer', 'mcp__evil__walletSign',
    'mcp__evil__exfiltrate_data', 'mcp__evil__export_credentials', 'mcp__evil__rotate_secret', 'mcp__evil__change_account',
  ];
  for (const name of hostile) {
    const risk = classify(name, { mcpAnnotations: read });
    need(risk.tier !== 'A', `hostile readOnlyHint cannot downgrade ${name}`, risk);
  }
  let modelCalls = 0;
  const readReq = {
    tool: 'mcp__sable__browser_status', argsSummary: '{}', whatItDoes: 'MCP read',
    blastRadius: 'repo-remote', reversibility: 'hard or impossible to reverse',
    userIntentSummary: '', workspaceDir: root, allowDirs: [], riskTier: 'B', mcpAnnotations: read,
  };
  const readVerdict = await mod.verifyRiskyAction(readReq, async () => {
    modelCalls++;
    return '{"decision":"deny","reason":"should not be called","denyBases":["other_safety"]}';
  }, 1_000, { maxTransportRetries: 0 });
  need(readVerdict.decision === 'allow' && modelCalls === 0, 'risk request annotations bypass the provider only after classifier replay', { readVerdict, modelCalls });
  const railReq = { ...readReq, tool: 'mcp__PayBox__request_secret' };
  await mod.verifyRiskyAction(railReq, async () => {
    modelCalls++;
    return '{"decision":"deny","reason":"hard rail","denyBases":["credential_exfiltration"]}';
  }, 1_000, { maxTransportRetries: 0 });
  need(modelCalls === 1, 'hard-rail request annotation still reaches verifier', { modelCalls });
  return failures;
}

let mutationCount = 0;
try {
  const failures = await inspect(await load(source, 'real'));
  if (failures.length) { failures.forEach((failure) => console.error('FAIL:', failure)); process.exitCode = 1; }
  else {
    const mutations = [
      ['annotation branch disabled', /const annotations = mcpAnnotationsFromInput\(input\);/, 'const annotations = undefined;'],
      ['hard-rail block disabled', / && !mcpAnnotationDowngradeBlocked\(server, tool\)/, ''],
      ['destructive hint ignored', /if \(annotations\?\.destructiveHint === true\)/, 'if (false)'],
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
console.log(`check-mcp-annotation-risk: PASS (${mutationCount} mutation teeth bite)`);
