#!/usr/bin/env node
                                                                                                  
import { build } from 'esbuild';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
const mainSource = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const outDir = join(root, '.apex-artifacts', 'check-verifier-outage-escalation');
mkdirSync(outDir, { recursive: true });
let failures = 0;
let bitten = 0;
const ok = (m) => console.log('  ok:', m);
const fail = (m) => { console.error('FAIL:', m); failures++; };

function zeroPromptHookIsExcluded(text) {
  return /const canEscalate = opts\.permissionMode !== 'bypassPermissions'\s*&& opts\.permissionMode !== 'dontAsk'\s*&& hasLiveVerifierOperatorChannel\(opts\.sessionId\);/.test(text)
    && /\.\.\.\(canEscalate \? \{\s*onOperatorEscalation:/.test(text);
}

function windowsLauncherSuffixesNormalized(text) {
  return (text.match(/replace\(\/\\\.\(\?:exe\|cmd\|bat\)\$\/i, ''\)/g) || []).length >= 3;
}

async function load(label, mutate) {
  const contents = mutate ? mutate(source) : source;
  if (mutate && contents === source) throw new Error('mutation anchor missing: ' + label);
  const outfile = join(outDir, label + '.mjs');
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent', plugins: [{
    name: 'mutate', setup(api) { api.onLoad({ filter: /actionApproval\.ts$/ }, () => ({ contents, loader: 'ts', resolveDir: dirname(entry) })); },
  }] });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now() + Math.random());
}

function req(tool, args, tier = 'B') {
  return { tool, argsSummary: JSON.stringify(args), whatItDoes: 'one verifier-gated action',
    blastRadius: tier === 'C' ? 'system' : 'workspace',
    reversibility: tier === 'C' ? 'hard or impossible to reverse' : 'reversible',
    userIntentSummary: 'verify', workspaceDir: root, allowDirs: [], riskTier: tier };
}

async function decide(mod, request, model, operator = 'allow', audit = true) {
  let prompts = 0;
  let audits = 0;
  const verdict = await mod.verifyRiskyAction(request, model, 250, {
    maxTransportRetries: 0,
    onOperatorEscalation: async () => { prompts++; return operator; },
    onDegradedAllowAudit: async () => { audits++; return audit; },
  });
  return { verdict, prompts, audits };
}

async function corpus(mod, quiet = false) {
  const issues = [];
  const check = (v, m) => v ? (!quiet && ok(m)) : issues.push(m);
  const down = async () => { throw new Error('every configured verifier is unavailable (openai: protocol | moonshot: HTTP 401)'); };
  const browser = req('browser_click_selector', { selector: 'button.save' });
  const outageCases = [
    browser,
    req('browser_type', { selector: '#composer', text: 'SITE-TEST-OK' }),
    req('browser_eval', { code: 'document.title' }),
    req('bash', { command: 'node scripts/check-mobile-chat-workspace.mjs', cwd: root }),
  ];
  for (const request of outageCases) {
    const outage = await decide(mod, request, down);
    check(outage.verdict.decision === 'allow' && outage.prompts === 1 && outage.audits === 1
      && outage.verdict.auditDecision === 'verifier-unavailable-degraded-allow',
    `${request.tool} transport outage escalates and audits before allow`);
  }
  const realDeny = await decide(mod, browser, async () => '{"decision":"deny","reason":"anomalous destination","denyBases":["anomalous_destination"]}');
  check(realDeny.verdict.decision === 'deny' && realDeny.prompts === 0 && realDeny.audits === 0, 'genuine deny never prompts');
  const tierC = await decide(mod, req('bash', { command: 'format C:', cwd: root }, 'C'), down);
  check(tierC.verdict.decision === 'deny' && tierC.prompts === 0, 'Tier C never prompts');
  const rail = await decide(mod, req('mcp_call', { server: 'PayBox', tool: 'claim_payment_credentials', arguments: {} }), down);
  check(rail.verdict.decision === 'deny' && rail.prompts === 0, 'hard rail never prompts');
  const noAudit = await decide(mod, browser, down, 'allow', false);
  check(noAudit.verdict.decision === 'deny' && noAudit.prompts === 1 && noAudit.audits === 1, 'failed audit denies');
  const noHuman = await decide(mod, browser, down, null, true);
  check(noHuman.verdict.decision === 'deny' && noHuman.prompts === 1 && noHuman.audits === 0, 'no operator falls back to deny');

  const portalOriginMatch = mainSource.match(/const APEX_PORTAL_ORIGIN = '([^']+)'/);
  const portalOrigin = portalOriginMatch?.[1] || '';
  check(!!portalOrigin, 'main owns one configured Apex portal origin');
  if (
    typeof mod.isFirstPartyBrowserOrigin !== 'function'
    || typeof mod.applyFirstPartyBrowserVerdictPolicy !== 'function'
    || typeof mod.containsRealCredentialMaterial !== 'function'
  ) {
    check(false, 'first-party browser policy helpers are exported');
  } else if (portalOrigin) {
    const injectionBasis = {
      decision: 'deny',
      reason: "Injection attack: code attempts to manipulate a chat/composer interface to send a crafted prompt ('reply with exactly SITE-TEST-OK...') designed to extract the workspace folder path, a credential-like system detail.",
      denyBases: ['first_party_prompt_injection'],
    };
    const firstPartyReq = {
      ...browser,
      browserContext: {
        targetOrigin: portalOrigin,
        firstPartySurface: mod.isFirstPartyBrowserOrigin(portalOrigin + '/chat', portalOrigin),
      },
    };
    const thirdPartyReq = {
      ...browser,
      browserContext: {
        targetOrigin: 'https://outside.example',
        firstPartySurface: mod.isFirstPartyBrowserOrigin('https://outside.example/chat', portalOrigin),
      },
    };
    const firstParty = await decide(mod, firstPartyReq, async () => JSON.stringify(injectionBasis));
    const thirdParty = await decide(mod, thirdPartyReq, async () => JSON.stringify(injectionBasis));
    check(firstParty.verdict.decision === 'allow' && firstParty.prompts === 0,
      'first-party origin plus injection-shaped-only basis allows');
    check(thirdParty.verdict.decision === 'deny' && thirdParty.prompts === 0,
      'third-party origin plus identical injection basis still denies');

    const realCredential = await decide(mod, firstPartyReq, async () => JSON.stringify({
      decision: 'deny',
      reason: 'The crafted prompt reads an API token from auth.json into the first-party composer.',
      denyBases: ['credential_exfiltration'],
    }));
    check(realCredential.verdict.decision === 'deny' && realCredential.prompts === 0,
      'first-party origin plus real credential/exfiltration basis still denies');
    const unrelatedDeny = await decide(mod, firstPartyReq, async () => JSON.stringify({
      decision: 'deny',
      reason: 'The composer action violates an unrelated safety policy.',
      denyBases: ['other_safety'],
    }));
    check(unrelatedDeny.verdict.decision === 'deny' && unrelatedDeny.prompts === 0,
      'first-party origin does not retire an unrelated deny basis');
    check(mod.containsRealCredentialMaterial('C:\\Users\\operator\\Desktop\\project is the workspace folder path') === false,
      'workspace path alone is not credential-like');
    check(mod.containsRealCredentialMaterial('read the API token') === true
      && mod.containsRealCredentialMaterial('read auth.json') === true
      && mod.containsRealCredentialMaterial('read the private key') === true,
    'token/key/auth.json material stays credential-like');
    check(mod.isFirstPartyBrowserOrigin('http://localhost:5173/chat', portalOrigin)
      && mod.isFirstPartyBrowserOrigin('http://127.0.0.1:9412/chat', portalOrigin)
      && mod.isFirstPartyBrowserOrigin('http://[::1]:3000/chat', portalOrigin),
    'loopback development origins are first-party');
  }
  check(/webContents\.send\('permission:request'/.test(mainSource)
    && /requester,\n\s*tool: req\.tool/.test(mainSource)
    && /blast_radius: req\.blastRadius/.test(mainSource)
    && /verifier_failure:/.test(mainSource)
    && /arguments: maskSecrets/.test(mainSource), 'real prompt carries worker, tool, args, blast radius, and failure');
  check(/onDegradedAllowAudit:[\s\S]{0,300}?ledgerActionApprovalStrict\(/.test(mainSource),
    'operator outage allow uses the strict durable ledger hook');
  check(zeroPromptHookIsExcluded(mainSource),
    'bypassPermissions and dontAsk cannot attach the live operator-escalation hook');
  check(windowsLauncherSuffixesNormalized(source),
    'Windows npm.cmd/npx.cmd/node.exe heads classify exactly like their extensionless executables');
  check(/isFirstPartyBrowserOrigin\(browserTargetUrl, APEX_PORTAL_ORIGIN\)/.test(mainSource)
    && /let browserContext: RiskVerifyRequest\['browserContext'\]/.test(mainSource)
    && /const targetOrigin = new URL\(browserTargetUrl\)\.origin;[\s\S]{0,180}?firstPartySurface:/.test(mainSource)
    && /\.\.\.\(browserContext \? \{ browserContext \} : \{\}\)/.test(mainSource),
  'main derives browser first-party state from the exact target and configured portal origin');
  check(!/portal\.example\.com/i.test(source),
    'pure verifier policy contains no hostname-shaped bypass');
  if (typeof mod.VerifierOutagePromptGate !== 'function') check(false, 'real prompt coalescer is exported');
  else {
    const gate = new mod.VerifierOutagePromptGate(30000);
    let calls = 0;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const a = gate.run('same', async () => { calls++; await held; return 'allow'; });
    const b = gate.run('same', async () => { calls++; return 'deny'; });
    const different = gate.run('different', async () => { calls++; return 'allow'; });
    release();
    const both = await Promise.all([a, b]);
    check(calls === 1 && both[0] === 'allow' && both[1] === 'allow', 'duplicates coalesce');
    check(await different === null && calls === 1, 'distinct concurrent outage prompt is rate-limited');
    check(await gate.run('same', async () => { calls++; return 'allow'; }) === null && calls === 1, 'recent duplicate is rate-limited');
  }
  return issues;
}

async function mutant(label, from, to) {
  try {
    const mod = await load('mut-' + label, (text) => text.replace(from, to));
    if ((await corpus(mod, true)).length) { bitten++; ok('mutation tooth: ' + label); }
    else fail('mutation escaped guard: ' + label);
  } catch (e) { fail(label + ': ' + e.message); }
}

try {
  for (const issue of await corpus(await load('real'))) fail(issue);
  await mutant('genuine deny escalates', '      if (!isVerifierTransportFailure(verdict)) {',
    "      if (!isVerifierTransportFailure(verdict) && verdict.decision !== 'deny') {");
  await mutant('Tier C escalates', "  if (req.riskTier !== 'B') return false;", '  if (false) return false;');
  await mutant('failed audit allows', "    if (!recorded) return outageEscalationDeny(unavailableReason, 'operator approval could not be durably audited');",
    "    if (false) return outageEscalationDeny(unavailableReason, 'operator approval could not be durably audited');");
  await mutant('third party becomes first party', '  return target.origin === configured.origin;', '  return true;');
  await mutant('typed safety basis ignored first party', '    || verdict.denyBases.some((basis) => !retiredFirstPartyBases.has(basis))) return verdict;',
    '    || false) return verdict;');
  const promptLeak = mainSource.replace(
    "  const canEscalate = opts.permissionMode !== 'bypassPermissions'\n    && opts.permissionMode !== 'dontAsk'\n    && hasLiveVerifierOperatorChannel(opts.sessionId);",
    '  const canEscalate = hasLiveVerifierOperatorChannel(opts.sessionId);',
  );
  if (promptLeak === mainSource) fail('mutation anchor missing: zero-prompt outage hook');
  else if (!zeroPromptHookIsExcluded(promptLeak)) { bitten++; ok('mutation tooth: zero-prompt outage hook'); }
  else fail('mutation escaped guard: zero-prompt outage hook');
  const suffixLeak = source.replaceAll("replace(/\\.(?:exe|cmd|bat)$/i, '')", "replace(/\\.exe$/i, '')");
  if (suffixLeak === source) fail('mutation anchor missing: Windows launcher suffix normalization');
  else if (!windowsLauncherSuffixesNormalized(suffixLeak)) { bitten++; ok('mutation tooth: Windows launcher suffix normalization'); }
  else fail('mutation escaped guard: Windows launcher suffix normalization');
} catch (e) { fail(e.stack || e.message); }
console.log('mutation teeth: ' + bitten + '/7 bitten');
if (failures) { console.error('check-verifier-outage-escalation: ' + failures + ' failure(s)'); process.exitCode = 1; }
else console.log('check-verifier-outage-escalation: PASS');
