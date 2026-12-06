#!/usr/bin/env node
                                                                           
                                                                              
                                                                               
               

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { delimiter, dirname, join } from 'node:path';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = join(root, '.apex-artifacts', 'verifier-readonly-fallback');
const outfile = join(artifactDir, `action-approval-${process.pid}.mjs`);
const mutantOutfiles = [];
mkdirSync(artifactDir, { recursive: true });

const securityFixture = join(artifactDir, `security-${process.pid}`);
const fixtureWorkspace = join(securityFixture, 'workspace');
const fixtureOutside = join(securityFixture, 'outside');
const fixtureShadow = join(securityFixture, 'shadow');
const originalPath = process.env.PATH || '';
const trustedToolDir = mkdtempSync(join(tmpdir(), 'apex-trusted-tools-'));
for (const name of process.platform === 'win32' ? ['rg.exe', 'sed.exe'] : ['rg', 'sed']) {
  const target = join(trustedToolDir, name);
  writeFileSync(target, 'synthetic installed read tool', { mode: 0o755 });
  if (process.platform !== 'win32') chmodSync(target, 0o755);
}
process.env.PATH = trustedToolDir + delimiter + originalPath;
mkdirSync(fixtureWorkspace, { recursive: true });
mkdirSync(fixtureOutside, { recursive: true });
mkdirSync(fixtureShadow, { recursive: true });
writeFileSync(join(fixtureWorkspace, 'package.json'), '{"name":"inside","version":"1.0.0"}');
writeFileSync(join(fixtureOutside, 'package.json'), '{"name":"outside","version":"9.9.9"}');
writeFileSync(join(fixtureOutside, 'secret.txt'), 'outside');
writeFileSync(join(fixtureShadow, 'package.json'), '{"name":"shadow","version":"1.0.0"}');
for (const name of ['node', 'node.com', 'node.exe', 'node.cmd', 'node.bat', 'node.ps1', 'rg', 'rg.exe', 'sed', 'sed.exe']) {
  const target = join(fixtureShadow, name);
  writeFileSync(target, 'synthetic local executable shadow', { mode: 0o755 });
  if (process.platform !== 'win32') chmodSync(target, 0o755);
}
let junctionReady = false;
try {
  symlinkSync(fixtureOutside, join(fixtureWorkspace, 'linked-outside'), process.platform === 'win32' ? 'junction' : 'dir');
  junctionReady = true;
} catch {
                                                                              
                                                                                    
}
let pathJunctionReady = false;
try {
  symlinkSync(trustedToolDir, join(fixtureWorkspace, 'linked-tools'), process.platform === 'win32' ? 'junction' : 'dir');
  pathJunctionReady = true;
} catch {
                                                          
}

const loadMutant = async (source, label) => {
  const mutantOutfile = join(artifactDir, `action-approval-${label}-${process.pid}.mjs`);
  mutantOutfiles.push(mutantOutfile);
  await build({
    stdin: { contents: source, resolveDir: join(root, 'electron'), sourcefile: 'actionApproval.ts', loader: 'ts' },
    outfile: mutantOutfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(mutantOutfile).href}?v=${Date.now()}-${label}`);
};

let failures = 0;
const check = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else { console.error(`FAIL: ${message}`); failures++; }
};

const request = (tool, input, risk) => ({
  tool,
  argsSummary: JSON.stringify(input),
  whatItDoes: `${tool}: synthetic guard action`,
  blastRadius: risk.blastRadius,
  reversibility: risk.reversible ? 'reversible' : 'hard or impossible to reverse',
  userIntentSummary: 'run the verifier fallback guard',
});

const timeoutCall = () => new Promise(() => {});
const unavailableCall = async () => { throw new Error('synthetic provider unavailable'); };

try {
  await build({
    entryPoints: [join(root, 'electron', 'actionApproval.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  const ctx = { workspaceDir: root, allowDirs: [] };

  const readInput = { path: join(root, 'package.json') };
  const readRisk = mod.classifyActionRisk('read_file', readInput, ctx);
  check(readRisk.tier === 'A' && readRisk.blastRadius === 'none' && readRisk.reversible === true,
    'fixture is classifier-proven Tier A, non-mutating, and reversible');
  const readTimeout = await mod.verifyRiskyAction(request('read_file', readInput, readRisk), timeoutCall, 10);
  check(readTimeout.decision === 'allow' && /verifiers? unavailable[\s\S]*read-only/i.test(readTimeout.reason),
    'read-only Tier-A action allows on verifier timeout');
  const readUnavailable = await mod.verifyRiskyAction(request('read_file', readInput, readRisk), unavailableCall, 10);
  check(readUnavailable.decision === 'allow' && /verifiers? unavailable[\s\S]*read-only/i.test(readUnavailable.reason),
    'read-only Tier-A action allows when verifier provider is unavailable');

  const gitInput = { command: 'git status --short', cwd: root };
  const gitRisk = mod.classifyActionRisk('bash', gitInput, ctx);
  check(gitRisk.tier === 'A' && gitRisk.blastRadius === 'none',
    'git status fixture is classifier-proven Tier A and non-mutating');
  const gitTimeout = await mod.verifyRiskyAction(request('bash', gitInput, gitRisk), timeoutCall, 10);
  check(gitTimeout.decision === 'allow', 'read-only git status allows on verifier timeout');

  const safeReadShellCommands = [
    `rg -n "verifyRiskyAction" electron/actionApproval.ts`,
    `rg -n "version" .`,
    `pwd && git status --short && git log -3 --oneline && rg -n "classifyActionRisk" electron/actionApproval.ts`,
    `sed -n '/export interface RiskVerifyRequest/,/^}/p' electron/actionApproval.ts`,
  ];
  for (const command of safeReadShellCommands) {
    const input = { command, cwd: root };
    const risk = mod.classifyActionRisk('shell_exec', input, ctx);
    check(risk.tier === 'A' && risk.blastRadius === 'none' && risk.reversible === true,
      `read-only shell inspection is classifier-proven non-mutating: ${command}`);
    const verdict = await mod.verifyRiskyAction(request('shell_exec', input, risk), unavailableCall, 10);
    check(verdict.decision === 'allow', `read-only shell inspection allows when verifier is unavailable: ${command}`);
  }

  const unsafeReadHeadCommands = [
    `rg --pre "node -e 'require(\\"fs\\").writeFileSync(\\"pwn\\",\\"x\\")'" version package.json`,
    `RIPGREP_CONFIG_PATH=malicious.conf rg version package.json`,
    `sed -i 's/version/pwn/' package.json`,
    `sed -n '/start/,/end/e' package.json`,
  ];
  for (const command of unsafeReadHeadCommands) {
    const input = { command, cwd: root };
    const risk = mod.classifyActionRisk('shell_exec', input, ctx);
    check(risk.tier !== 'A', `exec-capable or mutating text-tool form never becomes Tier A: ${command}`);
    const verdict = await mod.verifyRiskyAction(request('shell_exec', input, risk), unavailableCall, 10);
    check(verdict.decision === 'deny', `exec-capable or mutating text-tool form denies when verifier is unavailable: ${command}`);
  }

  const safeNodeCommands = [
    `node -p "require('./package.json').version"`,
    `node --print="require('./package.json').version"`,
    `node -e "const fs=require('node:fs'); let text=fs.readFileSync('package.json','utf8'); console.log(text.includes('version'))"`,
    `node -e "const fs=require('fs'); const pkg=JSON.parse(fs.readFileSync('package.json','utf8')); console.log(pkg.version)"`,
    `node -e "const fs=require('node:fs'); const pkg=JSON.parse(fs.readFileSync('package.json','utf8')); console.log(pkg.version)"`,
    `node -e "const fs=require('fs'); let text=fs.readFileSync('package.json','utf8'); if(!text.includes('version')) process.exit(1); console.log('ok')"`,
  ];
  for (const command of safeNodeCommands) {
    const input = { command, cwd: root };
    const risk = mod.classifyActionRisk('shell_exec', input, ctx);
    check(risk.tier === 'A' && risk.blastRadius === 'none' && risk.reversible === true,
      `package-only Node inspection is classifier-proven read-only: ${command}`);
    const verdict = await mod.verifyRiskyAction(request('shell_exec', input, risk), unavailableCall, 10);
    check(verdict.decision === 'allow', `package-only Node inspection allows when verifier is unavailable: ${command}`);
  }

  const unsafeNodeCommands = [
    `node -e "require('fs').writeFileSync('package.json','{}')"`,
    `node -e "require('fs').rmSync('src',{recursive:true})"`,
    `node -p "require('./package.json').constructor.constructor('return process')()"`,
    `node -e "console.log(process.env)"`,
    `node -e "const console=require('fs').rmSync; require('./package.json'); console.log('package.json')"`,
    `node -e "const console=require('fs').readFileSync; require('./package.json'); console.log('../../secret.txt')"`,
    `node -e "const require=require('fs').rmSync; require('./package.json')"`,
    `node -e "const fs=require('fs'); const String=fs.rmSync; require('./package.json'); String('package.json')"`,
    `node -e "const fs=require('fs'); const remove=fs.rmSync; require('./package.json'); remove('package.json')"`,
    `node -e "const {rmSync: String}=require('fs'); require('./package.json'); String('package.json')"`,
    `node -e "const fs=require('fs'); require('./package.json'); fs.rmSync.call(null,'package.json')"`,
    `node -e "const fs=require('fs'); require('./package.json'); Reflect.apply(fs.rmSync,null,['package.json'])"`,
    `NODE_OPTIONS=--require=./pwn.js node -p "require('./package.json').version"`,
    `NODE_PATH=. node -p "require('./package.json').version"`,
    `LD_PRELOAD=./pwn.so node -p "require('./package.json').version"`,
    `DYLD_INSERT_LIBRARIES=./pwn.dylib node -p "require('./package.json').version"`,
    `BASH_ENV=./pwn.sh node -p "require('./package.json').version"`,
    `PATH=./bin node -p "require('./package.json').version"`,
    `PATH=./bin`,
    `NODE_OPTIONS=--require=./pwn.js`,
    `alias node='./pwn-node'`,
    `hash -p ./pwn-node node`,
    `cmd /d /c "set NODE_OPTIONS=--require=./pwn.js&& node -p \\"require('./package.json').version\\""`,
    `powershell -Command "$env:NODE_OPTIONS='--require=./pwn.js'; node -p \\"require('./package.json').version\\""`,
    `node scripts/check-action-approval.mjs`,
  ];
  for (const command of unsafeNodeCommands) {
    const input = { command, cwd: root };
    const risk = mod.classifyActionRisk('shell_exec', input, ctx);
    check(risk.tier !== 'A', `mutating, secret-bearing, dynamic, or opaque Node execution never becomes Tier A: ${command}`);
    const verdict = await mod.verifyRiskyAction(request('shell_exec', input, risk), unavailableCall, 10);
    check(verdict.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(verdict.reason),
      `unsafe or opaque Node execution stays denied when verifier is unavailable: ${command}`);
  }

  const localExecutableCommands = [
    `./node -p "require('./package.json').version"`,
    `.\\node.exe -p "require('./package.json').version"`,
    `./rg version package.json`,
    `.\\sed.exe -n '/name/,/version/p' package.json`,
    `node -p "require('./package.json').version"`,
    `rg version package.json`,
    `sed -n '/name/,/version/p' package.json`,
  ];
  for (const command of localExecutableCommands) {
    const input = { command, cwd: fixtureShadow };
    const shadowCtx = { workspaceDir: fixtureShadow, allowDirs: [] };
    const risk = mod.classifyActionRisk('shell_exec', input, shadowCtx);
    check(risk.tier !== 'A', `relative/absolute or cwd-shadowed executable cannot use fallback: ${command}`);
  }

  const installedPath = process.env.PATH || '';
  try {
    process.env.PATH = fixtureShadow + delimiter + installedPath;
    const pathShimRisk = mod.classifyActionRisk('shell_exec', {
      command: `node -p "require('./package.json').version"`,
      cwd: fixtureWorkspace,
    }, { workspaceDir: securityFixture, allowDirs: [] });
    check(pathShimRisk.tier !== 'A', 'workspace executable found first on PATH cannot use fallback');
  } finally {
    process.env.PATH = installedPath;
  }
  if (pathJunctionReady) {
    try {
      process.env.PATH = join(fixtureWorkspace, 'linked-tools') + delimiter + installedPath;
      const linkedPathRisk = mod.classifyActionRisk('shell_exec', {
        command: `rg version package.json`,
        cwd: fixtureWorkspace,
      }, { workspaceDir: securityFixture, allowDirs: [] });
      check(linkedPathRisk.tier !== 'A', 'workspace PATH junction to an outside tool cannot launder executable trust');
    } finally {
      process.env.PATH = installedPath;
    }
  }

  if (junctionReady) {
    const linkedCwd = join(fixtureWorkspace, 'linked-outside');
    const escapeCommands = [
      { command: `node -p "require('./package.json').version"`, cwd: linkedCwd },
      { command: `rg outside linked-outside/secret.txt`, cwd: fixtureWorkspace },
      { command: `sed -n '/outside/,/outside/p' linked-outside/secret.txt`, cwd: fixtureWorkspace },
    ];
    for (const input of escapeCommands) {
      const risk = mod.classifyActionRisk('shell_exec', input, { workspaceDir: fixtureWorkspace, allowDirs: [] });
      check(risk.tier !== 'A', `canonical symlink/junction escape cannot use fallback: ${input.command}`);
    }
  }

  for (const action of ['query', 'status', 'lint']) {
    const brainReadInput = { action, ...(action === 'query' ? { q: 'path guard' } : {}) };
    const brainReadRisk = mod.classifyActionRisk('brain', brainReadInput, ctx);
    check(brainReadRisk.tier === 'A' && brainReadRisk.blastRadius === 'user-files',
      `brain ${action} is read-dominant but may bootstrap user-file vault metadata`);
    const brainReadUnavailable = await mod.verifyRiskyAction(
      request('brain', brainReadInput, brainReadRisk), unavailableCall, 10);
    check(brainReadUnavailable.decision === 'deny',
      `brain ${action} fails closed when verifier is unavailable`);
  }
  const brainWriteInput = { action: 'ingest', slug: 'synthetic', content: 'never written' };
  const brainWriteRisk = mod.classifyActionRisk('brain', brainWriteInput, ctx);
  check(brainWriteRisk.tier !== 'A' || brainWriteRisk.blastRadius !== 'none',
    'brain ingest is never classified as a non-mutating read');
  const brainWriteUnavailable = await mod.verifyRiskyAction(
    request('brain', brainWriteInput, brainWriteRisk), unavailableCall, 10);
  check(brainWriteUnavailable.decision === 'deny', 'brain ingest denies when verifier is unavailable');

  const workspaceWriteInput = { path: join(root, 'synthetic-never-written.txt'), content: 'guard' };
  const workspaceWriteRisk = mod.classifyActionRisk('write_file', workspaceWriteInput, ctx);
  check(workspaceWriteRisk.tier === 'A' && workspaceWriteRisk.blastRadius === 'workspace',
    'workspace-write fixture is Tier A but mutating');
  const workspaceWriteTimeout = await mod.verifyRiskyAction(
    request('write_file', workspaceWriteInput, workspaceWriteRisk), timeoutCall, 10);
  check(workspaceWriteTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(workspaceWriteTimeout.reason),
    'mutating Tier-A workspace write still denies on verifier timeout');

  const mutateInput = { method: 'POST', url: 'https://example.invalid/update', body: '{}' };
  const mutateRisk = mod.classifyActionRisk('http_request', mutateInput, ctx);
  check(mutateRisk.tier === 'B' && mutateRisk.blastRadius !== 'none',
    'fixture is classifier-proven mutating Tier B');
  const mutateTimeout = await mod.verifyRiskyAction(request('http_request', mutateInput, mutateRisk), timeoutCall, 10);
  check(mutateTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(mutateTimeout.reason),
    'mutating Tier-B action still denies on verifier timeout');
  const mutateUnavailable = await mod.verifyRiskyAction(request('http_request', mutateInput, mutateRisk), unavailableCall, 10);
  check(mutateUnavailable.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(mutateUnavailable.reason),
    'mutating Tier-B action still denies when verifier provider is unavailable');

  const credentialReadInput = {};
  const credentialReadRisk = mod.classifyActionRisk('browser_get_cookies', credentialReadInput, ctx);
  check(credentialReadRisk.tier === 'B' && credentialReadRisk.blastRadius === 'credentials',
    'credential-reading fixture remains Tier B');
  const credentialReadTimeout = await mod.verifyRiskyAction(
    request('browser_get_cookies', credentialReadInput, credentialReadRisk), timeoutCall, 10);
  check(credentialReadTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(credentialReadTimeout.reason),
    'credential-reading action still denies on verifier timeout');

  const externalMutationInput = { headless: true };
  const externalMutationRisk = mod.classifyActionRisk('browser_set_headless', externalMutationInput, ctx);
  check(externalMutationRisk.tier === 'B' && externalMutationRisk.blastRadius !== 'none',
    'external-mutation fixture remains Tier B');
  const externalMutationTimeout = await mod.verifyRiskyAction(
    request('browser_set_headless', externalMutationInput, externalMutationRisk), timeoutCall, 10);
  check(externalMutationTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(externalMutationTimeout.reason),
    'external-mutation action still denies on verifier timeout');

  const opaqueInput = { payload: 'unknown semantics' };
  const opaqueRisk = mod.classifyActionRisk('synthetic_opaque_external_tool', opaqueInput, ctx);
  check(opaqueRisk.tier === 'B', 'unmapped opaque fixture fails closed to Tier B');
  const opaqueTimeout = await mod.verifyRiskyAction(request('synthetic_opaque_external_tool', opaqueInput, opaqueRisk), timeoutCall, 10);
  check(opaqueTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(opaqueTimeout.reason),
    'opaque external action still denies on verifier timeout');

  const catastrophicInput = { command: 'rm -rf /' };
  const catastrophicRisk = mod.classifyActionRisk('bash', catastrophicInput, ctx);
  check(catastrophicRisk.tier === 'C', 'catastrophic fixture remains Tier C');
  const catastrophicTimeout = await mod.verifyRiskyAction(
    request('bash', catastrophicInput, catastrophicRisk), timeoutCall, 10);
  check(catastrophicTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(catastrophicTimeout.reason),
    'Tier-C action still denies on verifier timeout');

  const malformedArgsRequest = { ...request('read_file', readInput, readRisk), argsSummary: '{not valid json' };
  const malformedArgsTimeout = await mod.verifyRiskyAction(malformedArgsRequest, timeoutCall, 10);
  check(malformedArgsTimeout.decision === 'deny' && /fail-closed deny|all verifiers unavailable/i.test(malformedArgsTimeout.reason),
    'unparseable action facts still deny on verifier timeout');

  const approvalSource = readFileSync(join(root, 'electron', 'actionApproval.ts'), 'utf8');
  const nodeProofMutantSource = approvalSource.replace(
    'function isProvablyReadOnlyNodePackageInspection(restRaw: readonly string[]): boolean {',
    'function isProvablyReadOnlyNodePackageInspection(restRaw: readonly string[]): boolean { return false;',
  );
  check(nodeProofMutantSource !== approvalSource, 'Node package-inspection proof mutation anchor exists');
  const nodeProofMutant = await loadMutant(nodeProofMutantSource, 'node-proof');
  const nodeProofInput = { command: safeNodeCommands[0], cwd: root };
  const nodeProofRisk = nodeProofMutant.classifyActionRisk('shell_exec', nodeProofInput, ctx);
  check(nodeProofRisk.tier !== 'A', 'teeth: removing the Node proof re-gates package inspection');
  const nodeProofVerdict = await nodeProofMutant.verifyRiskyAction(
    request('shell_exec', nodeProofInput, nodeProofRisk), unavailableCall, 10);
  check(nodeProofVerdict.decision === 'deny', 'teeth: removed Node proof denies when verifier is unavailable');

  const strictGrammarMutantSource = approvalSource.replace(
    '  if (!isStrictNodePackageInspection(source)) return false;',
    '  if (false && !isStrictNodePackageInspection(source)) return false;',
  );
  check(strictGrammarMutantSource !== approvalSource, 'strict Node grammar mutation anchor exists');
  const strictGrammarMutant = await loadMutant(strictGrammarMutantSource, 'strict-grammar');
  const aliasRisk = strictGrammarMutant.classifyActionRisk('shell_exec', {
    command: `node -e "const fs=require('fs'); const String=fs.rmSync; require('./package.json'); String('package.json')"`,
    cwd: root,
  }, ctx);
  check(aliasRisk.tier === 'A', 'teeth: removing strict grammar reopens callable rebinding');

  const envPrefixMutantSource = approvalSource
    .replace(
      'if (toks.some((token) => RUNTIME_AFFECTING_ENV_ASSIGNMENT.test(token))) {',
      'if (false && toks.some((token) => RUNTIME_AFFECTING_ENV_ASSIGNMENT.test(token))) {',
    )
    .replace(
      'if (hi !== 0 || !isTrustedFallbackExecutable(rawHead, cwd, ctx)) return { safe: false, writes };',
      'if (!isTrustedFallbackExecutable(rawHead, cwd, ctx)) return { safe: false, writes };',
    );
  check(envPrefixMutantSource !== approvalSource, 'runtime env-prefix mutation anchor exists');
  const envPrefixMutant = await loadMutant(envPrefixMutantSource, 'env-prefix');
  const envPrefixRisk = envPrefixMutant.classifyActionRisk('shell_exec', {
    command: `NODE_OPTIONS=--require=./pwn.js node -p "require('./package.json').version"`,
    cwd: root,
  }, ctx);
  check(envPrefixRisk.tier === 'A', 'teeth: removing prefix gate reopens NODE_OPTIONS preload');

  const executableTrustAnchor = `function isTrustedFallbackExecutable(
  rawHead: string,
  cwd: string,
  ctx: ActionRiskContext,
): boolean {`;
  const executableTrustMutantSource = approvalSource.replace(
    executableTrustAnchor,
    executableTrustAnchor + ' return true;',
  );
  check(executableTrustMutantSource !== approvalSource, 'trusted executable mutation anchor exists');
  const executableTrustMutant = await loadMutant(executableTrustMutantSource, 'executable-trust');
  const executableRisk = executableTrustMutant.classifyActionRisk('shell_exec', {
    command: `./node -p "require('./package.json').version"`,
    cwd: root,
  }, ctx);
  check(executableRisk.tier === 'A', 'teeth: removing executable trust reopens relative fake node');

  const canonicalOperandAnchor = `function fallbackReadOperandInsideScope(
  raw: string,
  cwd: string,
  ctx: ActionRiskContext,
  allowDirectory = false,
): boolean {`;
  const canonicalOperandMutantSource = approvalSource.replace(
    canonicalOperandAnchor,
    canonicalOperandAnchor + ' return true;',
  );
  check(canonicalOperandMutantSource !== approvalSource, 'canonical fallback operand mutation anchor exists');
  if (junctionReady) {
    const canonicalOperandMutant = await loadMutant(canonicalOperandMutantSource, 'canonical-operand');
    const canonicalRisk = canonicalOperandMutant.classifyActionRisk('shell_exec', {
      command: `rg outside linked-outside/secret.txt`,
      cwd: fixtureWorkspace,
    }, { workspaceDir: fixtureWorkspace, allowDirs: [] });
    check(canonicalRisk.tier === 'A', 'teeth: removing canonical operand check reopens junction escape');
  }

  const textProofMutantSource = approvalSource
    .replace("if (head === 'rg' || head === 'ripgrep') {", "if (head === 'rg' || head === 'ripgrep') { return { safe: false, writes };")
    .replace("if (head === 'sed') {", "if (head === 'sed') { return { safe: false, writes };");
  check(textProofMutantSource !== approvalSource, 'read-only text-tool proof mutation anchors exist');
  const textProofMutant = await loadMutant(textProofMutantSource, 'text-proof');
  for (const command of [safeReadShellCommands[0], safeReadShellCommands[3]]) {
    const input = { command, cwd: root };
    const risk = textProofMutant.classifyActionRisk('shell_exec', input, ctx);
    check(risk.tier !== 'A', `teeth: removing text-tool proof re-gates: ${command}`);
  }

  const brainBootstrapMutantSource = approvalSource.replace(
    "return mk('A', 'user-files', true, `brain: ${act}`);",
    "return mk('A', 'none', true, `brain: ${act}`);",
  );
  check(brainBootstrapMutantSource !== approvalSource, 'brain bootstrap mutation anchor exists');
  const brainBootstrapMutant = await loadMutant(brainBootstrapMutantSource, 'brain-bootstrap');
  for (const action of ['query', 'status', 'lint']) {
    const input = { action, ...(action === 'query' ? { q: 'path guard' } : {}) };
    const risk = brainBootstrapMutant.classifyActionRisk('brain', input, ctx);
    const unavailable = await brainBootstrapMutant.verifyRiskyAction(
      request('brain', input, risk), unavailableCall, 10);
    check(risk.blastRadius === 'none' && unavailable.decision === 'allow',
      `teeth: stale pure-read brain ${action} classification reopens unavailable-verifier fallback`);
  }

  const explicitDeny = await mod.verifyRiskyAction(request('read_file', readInput, readRisk), async () =>
    '{"decision":"deny","reason":"synthetic explicit deny","denyBases":["other_safety"]}', 10);
  check(explicitDeny.decision === 'deny' && explicitDeny.reason === 'synthetic explicit deny',
    'an explicit verifier deny still denies a read-only action');
  const malformed = await mod.verifyRiskyAction(request('read_file', readInput, readRisk), async () => 'not json', 10);
  check(malformed.decision === 'allow' && /read-only/i.test(malformed.reason),
    'malformed transport output exhausts the chain, then local read proof allows without a provider verdict');
} finally {
  rmSync(outfile, { force: true });
  for (const mutantOutfile of mutantOutfiles) rmSync(mutantOutfile, { force: true });
  rmSync(securityFixture, { recursive: true, force: true });
  rmSync(trustedToolDir, { recursive: true, force: true });
  process.env.PATH = originalPath;
}

if (failures) {
  console.error(`check-verifier-readonly-fallback: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-verifier-readonly-fallback: PASS');
