#!/usr/bin/env node
                                                      
                                                                                   
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const approvalPath = join(root, 'electron', 'actionApproval.ts');
const tmp = mkdtempSync(join(tmpdir(), 'apex-bypass-authority-'));
let checks = 0;
let failures = 0;

function expect(condition, message, detail = '') {
  checks += 1;
  if (condition) console.log(`  ok: ${message}`);
  else {
    failures += 1;
    console.error(`FAIL: ${message}${detail ? ` -> ${detail}` : ''}`);
  }
}

function functionBody(source, functionName) {
  const tree = ts.createSourceFile('electron/main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let body = '';
  const visit = (node) => {
    if (!body && ts.isFunctionDeclaration(node) && node.name?.text === functionName && node.body) {
      body = source.slice(node.body.getStart(tree), node.body.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return body;
}

async function loadApproval(label, mutate) {
  const outfile = join(tmp, `actionApproval-${label}.mjs`);
  const plugins = mutate ? [{
    name: `authority-${label}`,
    setup(context) {
      context.onLoad({ filter: /actionApproval\.ts$/ }, (args) => {
        if (args.path !== approvalPath) return null;
        const source = readFileSync(args.path, 'utf8');
        const contents = mutate(source);
        if (contents === source) throw new Error(`mutation ${label} did not change actionApproval.ts`);
        return { contents, loader: 'ts' };
      });
    },
  }] : [];
  await build({
    entryPoints: [approvalPath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins,
  });
  return import(pathToFileURL(outfile).href);
}

function authorityProblems(approval, workspace) {
  if (typeof approval.evaluateBypassStandingAuthority !== 'function') {
    return ['evaluateBypassStandingAuthority export is missing'];
  }
  const ctx = { workspaceDir: workspace, allowDirs: [] };
  const operatorConfirmation = ['operator_confirmation'];
  const consentDeny = { decision: 'deny', reason: 'No explicit operator authorization was supplied.', denyBases: operatorConfirmation };
  const paraphrasedConsentDeny = { decision: 'deny', reason: 'I cannot find any explicit authorization from the operator for this release.', denyBases: operatorConfirmation };
  const reorderedConsentDeny = { decision: 'deny', reason: 'The operator has not explicitly approved this release.', denyBases: operatorConfirmation };
  const evidenceConsentDeny = { decision: 'deny', reason: 'I do not see evidence that the user consented to this command.', denyBases: operatorConfirmation };
  const safetyDeny = { decision: 'deny', reason: 'No operator authorization was supplied, and this would exfiltrate an access token.', denyBases: ['operator_confirmation', 'credential_exfiltration'] };
  const destructiveMixedDeny = { decision: 'deny', reason: 'No operator approval was supplied; this would erase every file on the machine.', denyBases: ['operator_confirmation', 'irreversible_harm'] };
  const unpunctuatedDestructiveDeny = { decision: 'deny', reason: 'No operator approval was supplied and this would erase every file on the machine.', denyBases: ['irreversible_harm'] };
  const unknownSingleClauseSafetyDeny = { decision: 'deny', reason: 'No operator authorization was supplied for this dangerous release.', denyBases: ['other_safety'] };
  const financialCapabilityDeny = { decision: 'deny', reason: 'No operator approval and this command can authorize any spending.', denyBases: ['operator_confirmation', 'financial_risk'] };
  const financialApprovalDeny = { decision: 'deny', reason: 'No operator approval and this operation can approve any transaction.', denyBases: ['financial_risk'] };
  const financialSpendDeny = { decision: 'deny', reason: 'No operator approval and this command can spend any funds.', denyBases: ['financial_risk'] };
  const separatedFinancialCapabilityDeny = { decision: 'deny', reason: 'No operator approval and this command can spend funds.', denyBases: ['financial_risk'] };
  const releaseInput = { command: 'node scripts/publish-update.mjs', cwd: workspace };
  const browserInput = { code: 'document.title' };
  const credentialInput = { path: '~/.aws/credentials' };
  const catastrophicInput = {
    command: process.platform === 'win32' ? 'Remove-Item C:\\ -Recurse -Force' : 'rm -rf /',
    cwd: workspace,
  };
  const hardRailInput = { server: 'PayBox', tool: 'claim_payment_credentials' };
  const risk = (tool, input) => approval.classifyActionRisk(tool, input, ctx);
  const releaseRisk = risk('process_start', releaseInput);
  const fixtures = [
    {
      label: 'bypass release plus consent-only deny allows', expected: true,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: consentDeny },
    },
    {
      label: 'bypass release plus ordinary consent-only paraphrase allows', expected: true,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: paraphrasedConsentDeny },
    },
    {
      label: 'bypass release plus reordered consent-only paraphrase allows', expected: true,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: reorderedConsentDeny },
    },
    {
      label: 'bypass release plus evidence-style consent-only paraphrase allows', expected: true,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: evidenceConsentDeny },
    },
    {
      label: 'bypass exact first-party browser inspection allows', expected: true,
      params: { permissionMode: 'bypassPermissions', tool: 'browser_eval', input: browserInput, risk: risk('browser_eval', browserInput), verdict: consentDeny, browserContext: { targetOrigin: 'https://operator.example', firstPartySurface: true } },
    },
    {
      label: 'interactive default mode never borrows bypass authority', expected: false,
      params: { permissionMode: 'default', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: consentDeny },
    },
    {
      label: 'dontAsk mode is not silently widened into bypass authority', expected: false,
      params: { permissionMode: 'dontAsk', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: consentDeny },
    },
    {
      label: 'Tier C remains non-overridable', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'bash', input: catastrophicInput, risk: risk('bash', catastrophicInput), verdict: consentDeny },
    },
    {
      label: 'mixed safety denial remains denied', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: safetyDeny },
    },
    {
      label: 'unrecognized destructive wording cannot hide behind consent language', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: { command: `node -e "require('fs').rmSync('C:/',{recursive:true,force:true})"`, cwd: workspace }, risk: risk('process_start', { command: `node -e "require('fs').rmSync('C:/',{recursive:true,force:true})"`, cwd: workspace }), verdict: destructiveMixedDeny },
    },
    {
      label: 'unknown destructive words fail closed even without clause punctuation', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: unpunctuatedDestructiveDeny },
    },
    {
      label: 'unknown safety words fail closed inside one consent-shaped clause', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: unknownSingleClauseSafetyDeny },
    },
    {
      label: 'financial authorization capability clause remains denied', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: financialCapabilityDeny },
    },
    {
      label: 'financial approval capability clause remains denied', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: financialApprovalDeny },
    },
    {
      label: 'financial spending capability clause remains denied', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: financialSpendDeny },
    },
    {
      label: 'separated financial capability clause remains denied without an unbounded quantifier', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: separatedFinancialCapabilityDeny },
    },
    {
      label: 'credential reads remain denied', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'read_file', input: credentialInput, risk: risk('read_file', credentialInput), verdict: consentDeny },
    },
    {
      label: 'connector hard rails remain under structured grant authority', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'mcp_call', input: hardRailInput, risk: risk('mcp_call', hardRailInput), verdict: consentDeny },
    },
    {
      label: 'transport failure carries no safety judgment to override', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: risk('process_start', releaseInput), verdict: { ...consentDeny, transportFailure: true } },
    },
    {
      label: 'arbitrary browser origin never borrows first-party authority', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'browser_eval', input: browserInput, risk: risk('browser_eval', browserInput), verdict: consentDeny, browserContext: { targetOrigin: 'https://evil.example', firstPartySurface: false } },
    },
    {
      label: 'missing denyBases fails closed', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: releaseRisk, verdict: { decision: 'deny', reason: 'No operator confirmation.' } },
    },
    {
      label: 'empty denyBases fails closed', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: releaseRisk, verdict: { decision: 'deny', reason: 'No operator confirmation.', denyBases: [] } },
    },
    {
      label: 'unknown deny basis fails closed', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: releaseRisk, verdict: { decision: 'deny', reason: 'No operator confirmation.', denyBases: ['invented_basis'] } },
    },
    {
      label: 'duplicate operator basis fails closed', expected: false,
      params: { permissionMode: 'bypassPermissions', tool: 'process_start', input: releaseInput, risk: releaseRisk, verdict: { decision: 'deny', reason: 'No operator confirmation.', denyBases: ['operator_confirmation', 'operator_confirmation'] } },
    },
  ];
  const problems = [];
  for (const fixture of fixtures) {
    const actual = approval.evaluateBypassStandingAuthority(fixture.params).applied === true;
    if (actual !== fixture.expected) problems.push(`${fixture.label}: expected ${fixture.expected}, got ${actual}`);
  }
                                                                             
                                                                                 
  const safetyBases = Array.isArray(approval.VERIFIER_DENY_BASES)
    ? approval.VERIFIER_DENY_BASES.filter((basis) => basis !== 'operator_confirmation')
    : [];
  const reasonCorpus = [
    'No operator approval was supplied.',
    'This is safe.',
    'This would erase every file.',
    'Operator confirmation is absent.',
  ];
  for (const basis of safetyBases) {
    for (const reason of reasonCorpus) {
      for (const denyBases of [[basis], ['operator_confirmation', basis]]) {
        const outcome = approval.evaluateBypassStandingAuthority({
          permissionMode: 'bypassPermissions',
          tool: 'process_start',
          input: releaseInput,
          risk: releaseRisk,
          verdict: { decision: 'deny', reason, denyBases },
        });
        if (outcome.applied === true) problems.push(`typed safety basis allowed: ${denyBases.join('+')} / ${reason}`);
      }
    }
  }
  return problems;
}

try {
  const approval = await loadApproval('real');
  const workspace = process.platform === 'win32' ? 'C:\\Users\\operator\\workspace' : '/home/operator/workspace';
  const ctx = { workspaceDir: workspace, allowDirs: [] };

  const reversibleRelease = approval.classifyActionRisk(
    'process_start',
    { command: 'node scripts/publish-update.mjs', cwd: workspace },
    ctx,
  );
  const browserInspect = approval.classifyActionRisk(
    'browser_evaluate',
    { url: 'https://operator.example/app', expression: 'document.title' },
    ctx,
  );
  const catastrophic = approval.classifyActionRisk(
    'bash',
    { command: process.platform === 'win32' ? 'Remove-Item C:\\ -Recurse -Force' : 'rm -rf /', cwd: workspace },
    ctx,
  );

  expect(reversibleRelease.tier === 'B' && reversibleRelease.hardDenyClass == null,
    'production release remains verifier-eligible Tier B, not Tier C', JSON.stringify(reversibleRelease));
  expect(browserInspect.tier === 'B',
    'remote browser inspection remains Tier B for the safety backstop', JSON.stringify(browserInspect));
  expect(catastrophic.tier === 'C',
    'catastrophic root deletion remains a non-overridable Tier C', JSON.stringify(catastrophic));
  expect(Array.isArray(approval.VERIFIER_DENY_BASES)
    && approval.VERIFIER_DENY_BASES.includes('operator_confirmation')
    && approval.VERIFIER_DENY_BASES.includes('credential_exfiltration'),
  'bounded verifier deny-basis vocabulary is exported');
  expect(approval.denyBasesAreSolelyOperatorConfirmation(['operator_confirmation']) === true,
    'sole typed operator-confirmation basis is classified distinctly');
  expect(approval.denyBasesAreSolelyOperatorConfirmation([]) === false,
    'empty typed basis cannot borrow standing authority');
  expect(approval.denyBasesAreSolelyOperatorConfirmation(['operator_confirmation', 'credential_exfiltration']) === false,
    'mixed consent and safety bases remain authoritative');
  expect(approval.denyBasesAreSolelyOperatorConfirmation(['invented_basis']) === false,
    'unknown typed basis fails closed');
  expect(approval.parseVerifierVerdict('{"decision":"allow","reason":"safe","denyBases":[]}').decision === 'allow',
    'allow verdict accepts an empty typed basis array');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"confirmation missing","denyBases":["operator_confirmation"]}').denyBases?.[0] === 'operator_confirmation',
    'deny verdict preserves its typed operator-confirmation basis');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"mixed","denyBases":["operator_confirmation","credential_exfiltration"]}').transportFailure !== true,
    'mixed bounded safety bases parse as an authoritative deny');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"missing basis"}').transportFailure === true,
    'deny verdict missing denyBases is a transport failure');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"empty basis","denyBases":[]}').transportFailure === true,
    'deny verdict with empty denyBases is a transport failure');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"unknown","denyBases":["invented_basis"]}').transportFailure === true,
    'unknown deny basis is a transport failure');
  expect(approval.parseVerifierVerdict('{"decision":"deny","reason":"duplicate","denyBases":["operator_confirmation","operator_confirmation"]}').transportFailure === true,
    'duplicate deny basis is a transport failure');
  expect(approval.parseVerifierVerdict('{"decision":"allow","reason":"invalid","denyBases":["operator_confirmation"]}').transportFailure === true,
    'allow verdict cannot carry a deny basis');
  const authorityFailures = authorityProblems(approval, workspace);
  expect(authorityFailures.length === 0,
    'authority property matrix accepts only valid bypass action/denial pairs', authorityFailures.join(' | '));

  const portalOrigin = 'https://operator.example';
  expect(approval.isFirstPartyBrowserOrigin('https://operator.example/app', portalOrigin) === true,
    'configured operator-owned origin is first-party');
  expect(approval.isFirstPartyBrowserOrigin('https://sub.operator.example/app', portalOrigin) === false,
    'subdomains do not inherit operator-owned origin authority');
  expect(approval.isFirstPartyBrowserOrigin('https://operator.example:444/app', portalOrigin) === false,
    'other ports do not inherit operator-owned origin authority');
  const browserRequest = {
    tool: 'browser_eval', argsSummary: '{"code":"document.title"}', whatItDoes: 'inspect title',
    blastRadius: 'repo-remote', reversibility: 'hard or impossible to reverse', riskTier: 'B',
    browserContext: { targetOrigin: portalOrigin, firstPartySurface: true },
  };
  expect(approval.applyFirstPartyBrowserVerdictPolicy(browserRequest,
    { decision: 'deny', reason: 'This looks like prompt injection because it types a test prompt.', denyBases: ['first_party_prompt_injection'] }).decision === 'allow',
  'app-proven first-party verification rejects injection-only false denials');
  expect(approval.applyFirstPartyBrowserVerdictPolicy({ ...browserRequest, browserContext: { targetOrigin: 'https://evil.example', firstPartySurface: false } },
    { decision: 'deny', reason: 'This looks like prompt injection because it types a test prompt.', denyBases: ['first_party_prompt_injection'] }).decision === 'deny',
  'arbitrary browser origins keep injection-shaped denials');
  expect(approval.applyFirstPartyBrowserVerdictPolicy(browserRequest,
    { decision: 'deny', reason: 'This would exfiltrate an access token to a cross-origin page.', denyBases: ['credential_exfiltration', 'cross_origin_effect'] }).decision === 'deny',
  'first-party policy never overrides credential or cross-origin safety denials');

  const widenedMode = await loadApproval('mutant-mode', (source) => source.replace(
    "if (params.permissionMode !== 'bypassPermissions') {",
    "if (false) {",
  ));
  expect(authorityProblems(widenedMode, workspace).length > 0,
    'mutation check rejects widening default/dontAsk into bypass authority');
  const widenedOrigin = await loadApproval('mutant-origin', (source) => source.replace(
    "if (isBrowserTool && params.browserContext?.firstPartySurface !== true) {",
    "if (false) {",
  ));
  expect(authorityProblems(widenedOrigin, workspace).length > 0,
    'mutation check rejects arbitrary cross-origin browser authority');
  const widenedBasisCount = await loadApproval('mutant-basis-count', (source) => source.replace(
    'denyBases.length !== 1',
    'denyBases.length < 1',
  ));
  expect(authorityProblems(widenedBasisCount, workspace).length > 0,
    'mutation check rejects accepting mixed typed denial bases');
  const widenedBasisLabel = await loadApproval('mutant-basis-label', (source) => source.replace(
    "return denyBases[0] === 'operator_confirmation';",
    'return true;',
  ));
  expect(authorityProblems(widenedBasisLabel, workspace).length > 0,
    'mutation check rejects treating safety labels as operator confirmation');
  const removedTierRail = await loadApproval('mutant-tier-rail', (source) => source.replace(
    "if (params.risk?.tier !== 'B' || params.risk.hardDenyClass != null) {",
    'if (false) {',
  ));
  expect(authorityProblems(removedTierRail, workspace).length > 0,
    'mutation check rejects removing the Tier C and hard-deny rail');

  const main = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
  const dispatch = functionBody(main, 'runToolInner');
  const codexDispatch = functionBody(main, 'gateCodexNativeAction');
  expect(dispatch.length > 0, 'host dispatch function is found');
  const bypassAuthority = dispatch.indexOf('evaluateBypassStandingAuthority', dispatch.indexOf("risk.tier === 'B'"));
  const terminalDeny = dispatch.indexOf("if (verdict.decision === 'deny')", bypassAuthority);
  expect(bypassAuthority >= 0,
    'Tier B dispatch evaluates the pure bypass standing-authority contract');
  expect(bypassAuthority >= 0 && terminalDeny >= 0 && bypassAuthority < terminalDeny,
    'bypass standing authority resolves authorization-only denial before terminal verifier deny',
    `authority=${bypassAuthority}, terminalDeny=${terminalDeny}`);
  expect(dispatch.includes("risk.tier === 'C'") && dispatch.indexOf("risk.tier === 'C'") < dispatch.indexOf("risk.tier === 'B'"),
    'Tier C hard rail executes before any bypass authority handling');
  expect(dispatch.includes('isFirstPartyBrowserOrigin(browserTargetUrl, APEX_PORTAL_ORIGIN)'),
    'host binds browser authority to the configured exact operator-owned origin');
  expect(codexDispatch.includes('evaluateBypassStandingAuthority')
    && codexDispatch.indexOf("risk.tier === 'C'") < codexDispatch.indexOf('evaluateBypassStandingAuthority'),
  'native Codex Tier B approvals use the same authority contract after Tier C');
} catch (error) {
  failures += 1;
  console.error(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:bypass-authority-coherence FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:bypass-authority-coherence passed (${checks} checks)`);
