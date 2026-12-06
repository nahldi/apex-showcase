#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const denyPath = path.join(root, 'electron', 'codexDenyBasis.ts');
const psPath = path.join(root, 'electron', 'psReadonlyClass.ts');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'apex-codex-deny-basis-'));
let sequence = 0;

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `missing ${start}`);
  assert.ok(to > from, `missing ${end}`);
  return source.slice(from, to);
}

function validateMain(source) {
  const approval = section(source, 'private async handleCodexApprovalRequest(', '/** item/tool/requestUserInput');
  assert.doesNotMatch(approval, /rejected by user/i,
    'approval branch must not hard-code a human rejection without the formatter marker');
  assert.match(approval, /type CodexDenialBasis = import\('\.\/codexDenyBasis\.js'\)\.CodexDenialBasis/,
    'approval path must carry the typed denial basis');
  for (const basis of ['policy-deny', 'verifier-deny', 'timeout', 'operator-deny']) {
    assert.ok(approval.includes(`basis: '${basis}'`) || approval.includes('basis,'), `approval path is missing ${basis}`);
  }
  assert.equal((approval.match(/operatorDecisionObserved:\s*true/g) || []).length, 1,
    'only the observed permission callback may mark an operator decision');
  assert.match(approval, /cb:\s*\(verdict\)[\s\S]*operatorDecisionObserved:\s*true/,
    'operator marker is not bound to the real permission response callback');
  assert.match(approval, /outcome\.reason\s*=\s*formatCodexDenial\(denialContext\)/,
    'decline receipt is not mapped through the basis-aware formatter');
  assert.match(approval, /classifyBoundedReadonlyPowerShell/,
    'bounded PowerShell reads are not classified deterministically');
  const psClassification = approval.indexOf('const psRead = classifyBoundedReadonlyPowerShell');
  assert.ok(psClassification >= 0, 'PowerShell read-only classifier call is missing');
  assert.ok(psClassification < approval.indexOf('gateCodexApproval(method'),
    'PowerShell read-only classification must run before model verification');
  assert.match(approval, /psRead\.kind === 'protected-read'[\s\S]*psRead\.remedy/,
    'protected reads must preserve the error_log remedy');
  assert.doesNotMatch(approval, /requestPermission\(/,
    'generic permission result erases whether deny came from a human, timeout, or abort');
}

async function loadSource(source, sourcefile) {
  const out = path.join(scratch, `${path.basename(sourcefile, '.ts')}-${sequence++}.mjs`);
  await build({
    stdin: { contents: source, resolveDir: path.dirname(sourcefile), sourcefile: path.basename(sourcefile), loader: 'ts' },
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(out).href}?v=${sequence}`);
}

function validateBasis(api) {
  const contexts = [
    { basis: 'policy-deny', reason: 'policy fixture', operatorDecisionObserved: false },
    { basis: 'verifier-deny', reason: 'verifier fixture', operatorDecisionObserved: false },
    { basis: 'timeout', reason: 'timeout fixture', operatorDecisionObserved: false },
    { basis: 'operator-deny', reason: 'operator fixture', operatorDecisionObserved: true },
  ];
  const visible = contexts.map((context) => api.formatCodexDenial(context));
  assert.equal(new Set(visible).size, 4, 'four denial bases must have distinct user-visible strings');
  assert.match(visible[0], /denied by safety policy \(no operator involved\)/);
  assert.match(visible[1], /denied by safety verifier \(no operator involved\)/);
  assert.match(visible[2], /approval timed out \(no operator decision observed\)/);
  assert.match(visible[3], /rejected by user/);
  const unobserved = api.formatCodexDenial({
    basis: 'operator-deny',
    reason: 'fabricated operator fixture',
    operatorDecisionObserved: false,
  });
  assert.doesNotMatch(unobserved, /rejected by user/,
    'unobserved denial must never claim the user rejected it');
  const encoded = api.encodeCodexDenial(contexts[3]);
  assert.deepEqual(api.decodeCodexDenial(encoded), contexts[3], 'observed operator marker must survive the approval core');
  assert.equal(api.gateDenialBasis('Tier C (hard-deny): fixture'), 'policy-deny');
  assert.equal(api.gateDenialBasis('verifier found ambiguous intent'), 'verifier-deny');
  assert.equal(api.gateDenialBasis('verifier call failed (fail-closed)'), 'verifier-deny');
}

function validatePowerShell(api, workspace, protectedRoot) {
  const options = { cwd: workspace, workspaceDir: workspace, protectedRoots: [protectedRoot] };
  for (const command of [
    'Get-ChildItem -Path . -Recurse | Measure-Object',
    'Get-Content .\\electron\\main.ts | Select-String -Pattern treeKill | Measure-Object',
    'Select-String -Path .\\electron\\main.ts -Pattern rejected',
    'Get-ChildItem | Measure-Object',
  ]) {
    assert.equal(api.classifyBoundedReadonlyPowerShell(command, options).kind, 'readonly', command);
  }
  for (const command of [
    'Set-Content .\\owned.txt x',
    'Invoke-WebRequest https://example.com',
    'Get-Content .\\electron\\main.ts > .\\copy.txt',
    'Get-Content ..\\outside.txt',
    'Get-ChildItem Env:',
    'Measure-Object; cmd /c whoami',
  ]) {
    assert.equal(api.classifyBoundedReadonlyPowerShell(command, options).kind, 'not-readonly', command);
  }
  const protectedRead = api.classifyBoundedReadonlyPowerShell(`Get-Content "${path.join(protectedRoot, 'error-log.jsonl')}"`, options);
  assert.equal(protectedRead.kind, 'protected-read');
  assert.equal(protectedRead.remedy, 'use error_log tool');
}

try {
  const main = readFileSync(mainPath, 'utf8');
  const mainSyntax = ts.transpileModule(main, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    reportDiagnostics: true,
  });
  const syntaxErrors = (mainSyntax.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  assert.equal(syntaxErrors.length, 0, `main.ts syntax diagnostics: ${syntaxErrors.map((diagnostic) => diagnostic.messageText).join('; ')}`);
  validateMain(main);
  const mainMutations = [
    ['formatter removed', (source) => source.replace('outcome.reason = formatCodexDenial(denialContext);', 'void denialContext;')],
    ['PowerShell ordering reversed', (source) => source.replace('const psRead = classifyBoundedReadonlyPowerShell', 'const psRead = (await gateCodexApproval(method, approvalParams, authority.mode, sessionId, active.actingAgent), classifyBoundedReadonlyPowerShell')],
    ['generic ambiguous prompt restored', (source) => source.replace('return await requestObservedOperatorDecision(authority, approvalSignal);', 'return await requestPermission(promptName, input, authority.mode, approvalSignal);')],
  ];
  for (const [name, mutate] of mainMutations) {
    assert.throws(() => validateMain(mutate(main)), undefined, `main mutation tooth failed: ${name}`);
  }

  const denySource = readFileSync(denyPath, 'utf8');
  const psSource = readFileSync(psPath, 'utf8');
  const deny = await loadSource(denySource, denyPath);
  const ps = await loadSource(psSource, psPath);
  validateBasis(deny);
  validatePowerShell(ps, root, path.join(root, '.protected-fixture'));

  const basisMutants = [
    ['unobserved operator leaks user blame', (source) => source.replaceAll("input.basis === 'operator-deny' && input.operatorDecisionObserved === true", "input.basis === 'operator-deny'")],
    ['verifier basis loses distinct label', (source) => source.replace('denied by safety verifier (no operator involved)', 'denied by safety policy (no operator involved)')],
  ];
  for (const [name, mutate] of basisMutants) {
    const changed = mutate(denySource);
    assert.notEqual(changed, denySource, `basis mutation did not apply: ${name}`);
    const mutant = await loadSource(changed, denyPath);
    assert.throws(() => validateBasis(mutant), undefined, `basis mutation tooth failed: ${name}`);
  }
  const psMutantSource = psSource
    .replace("'get-content', 'gc',", "'get-content', 'gc', 'set-content',")
    .replace('if (MUTATION_OR_NETWORK.test(source)', 'if (false && MUTATION_OR_NETWORK.test(source)');
  assert.notEqual(psMutantSource, psSource, 'PowerShell mutation did not apply');
  const psMutant = await loadSource(psMutantSource, psPath);
  assert.throws(
    () => validatePowerShell(psMutant, root, path.join(root, '.protected-fixture')),
    undefined,
    'PowerShell mutation tooth failed',
  );

  console.log(`check-codex-deny-basis: PASS (${mainMutations.length + basisMutants.length + 1}/${mainMutations.length + basisMutants.length + 1} mutation teeth; 4 denial bases; 4 read-only PowerShell fixtures)`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
