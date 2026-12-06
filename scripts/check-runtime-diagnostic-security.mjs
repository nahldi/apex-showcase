#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-runtime-diagnostic-security-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
}

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

async function bundleImport(relative, mutations = {}) {
  const absoluteEntry = path.join(root, relative);
  const mutationMap = new Map(Object.entries(mutations).map(([file, mutate]) => [path.join(root, file), mutate]));
  const hits = new Set();
  const result = await build({
    entryPoints: [absoluteEntry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    external: ['electron'],
    plugins: mutationMap.size ? [{
      name: 'runtime-diagnostic-security-mutants',
      setup(api) {
        api.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, (args) => {
          const mutate = mutationMap.get(path.resolve(args.path));
          if (!mutate) return undefined;
          const source = fs.readFileSync(args.path, 'utf8');
          const changed = mutate(source);
          assert.notEqual(changed, source, `mutation did not alter ${path.relative(root, args.path)}`);
          hits.add(path.resolve(args.path));
          return { contents: changed, loader: args.path.endsWith('x') ? 'tsx' : 'ts' };
        });
      },
    }] : [],
  });
  assert.equal(hits.size, mutationMap.size, 'every requested mutation must run');
  const outfile = path.join(scratch, `module-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(outfile, result.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function verifierPayloadFailures(parsed, expectedArgs, expectIncomplete) {
  const result = [];
  if (parsed.argsSummary !== expectedArgs) result.push('argsSummary was truncated or changed');
  if (expectIncomplete && parsed.evidence_incomplete !== true) result.push('incomplete evidence was not declared');
  if (!expectIncomplete && parsed.evidence_incomplete === true) result.push('complete evidence was marked incomplete');
  return result;
}

async function checkVerifierEvidence() {
  const approval = await bundleImport('electron/actionApproval.ts');
  const longInput = Array.from({ length: 96 }, (_, index) => `field-${index}:${'x'.repeat(31)}`).join('|');
  const base = {
    tool: 'bash',
    argsSummary: longInput,
    whatItDoes: longInput,
    blastRadius: 'workspace',
    reversibility: 'reversible',
    userIntentSummary: '',
  };
  const complete = JSON.parse(approval.buildVerifierPrompt({ ...base, evidenceIncomplete: false }).user);
  for (const issue of verifierPayloadFailures(complete, longInput, false)) failures.push(`verifier complete evidence: ${issue}`);
  checks += 3;
  const incomplete = JSON.parse(approval.buildVerifierPrompt({ ...base, evidenceIncomplete: true }).user);
  for (const issue of verifierPayloadFailures(incomplete, longInput, true)) failures.push(`verifier incomplete evidence: ${issue}`);
  checks += 3;

  const approvalSource = read('electron/actionApproval.ts');
  const mainSource = read('electron/main.ts');
  check(/evidenceIncomplete\??:\s*boolean/.test(approvalSource), 'RiskVerifyRequest lacks evidenceIncomplete:boolean');
  check(/evidence_incomplete\s*:\s*req\.evidenceIncomplete\s*===\s*true/.test(approvalSource), 'verifier JSON does not serialize evidence_incomplete truthfully');
  check(!/argsSummary:\s*JSON\.stringify\(input\)\.slice\(0,\s*1200\)/.test(mainSource), 'main still truncates verifier input to 1200 characters');
  check((mainSource.match(/evidenceIncomplete\s*:/g) || []).length >= 2, 'both native and Codex verifier callers must pass evidence completeness');

  for (const [label, field] of [['args truncation', 'argsSummary'], ['description truncation', 'whatItDoes']]) {
    const mutant = await bundleImport('electron/actionApproval.ts', {
      'electron/actionApproval.ts': (source) => source.replace(
        `${field}: req.${field} ?? '',`,
        `${field}: (req.${field} ?? '').slice(0, 64),`,
      ),
    });
    const parsed = JSON.parse(mutant.buildVerifierPrompt(base).user);
    const escaped = field === 'argsSummary'
      ? verifierPayloadFailures(parsed, longInput, false).length === 0
      : parsed.whatItDoes === longInput;
    check(!escaped, `${label} production mutant escaped`);
    if (!escaped) mutantsKilled += 1;
  }
}

function gpgContractFailures(source) {
  const result = [];
  const start = source.indexOf('function resolveGpgExecutable');
  const end = source.indexOf('\nfunction runGpg', start);
  const block = start >= 0 && end > start ? source.slice(start, end) : '';
  if (!block) return ['verified GPG resolver is missing'];
  if (/process\.env\.APEX_GPG_PATH/.test(block)) result.push('environment-selected GPG is trusted');
  if (/(?:^|[\s[,]?)['"]gpg(?:\.exe)?['"]/.test(block)) result.push('PATH-selected GPG is trusted');
  if (!/path\.isAbsolute/.test(block)) result.push('GPG candidate is not required to be absolute');
  if (!/realpath/i.test(block)) result.push('GPG executable canonical identity is not checked');
  if (!/(?:sha256|digest)/i.test(block)) result.push('GPG executable digest is not verified');
  return result;
}

async function checkGpgProvenance() {
  const source = read('scripts/package-runtime-acquire.mjs');
  const baseline = gpgContractFailures(source);
  for (const issue of baseline) failures.push(`GPG provenance: ${issue}`);
  checks += 5;
  if (!baseline.some((issue) => issue.includes('absolute'))) {
    const start = source.indexOf('function resolveGpgExecutable');
    const end = source.indexOf('\nfunction runGpg', start);
    const block = source.slice(start, end);
    const changed = block.replace('path.isAbsolute', 'path.notAbsolute');
    if (changed === block) {
      failures.push('GPG absolute-path mutation anchor is missing');
    } else {
      const fixture = source.slice(0, start) + changed + source.slice(end);
      const caught = gpgContractFailures(fixture).some((issue) => issue.includes('absolute'));
      check(caught, 'GPG absolute-path production mutant escaped');
      if (caught) mutantsKilled += 1;
    }
  }
}

function checkCredentiallessDiagnostic() {
  const source = read('scripts/diag-fable.mjs');
  check(!/for \(const name of \['Local State', 'tokens\.bin'\]\)/.test(source), 'Fable diagnostic still enumerates live credential files');
  check(!/copyFileSync\([^\n]*(?:Local State|tokens\.bin|liveUserData)/.test(source), 'Fable diagnostic still copies live credential material');
  check(!/safeStorage\.decryptString/.test(source), 'Fable diagnostic still decrypts a copied live token');
  check(/APEX_DIAG_(?:ACCESS_TOKEN|AUTH_BROKER|TOKEN_FILE)/.test(source), 'Fable diagnostic lacks an explicit isolated credential input');
  check(/path\.isAbsolute\(explicitTokenFile\)/.test(source), 'Fable diagnostic does not require an absolute isolated credential path');
  check(/fs\.realpathSync\(explicitTokenFile\)/.test(source) && /path\.relative\(liveRoot, file\)/.test(source), 'Fable diagnostic does not reject a credential path resolving inside live userData');
  check(/stat\.size\s*>\s*64\s*\*\s*1024/.test(source), 'Fable diagnostic credential input is not size-bounded');
}

async function checkOwnedProcessCleanup() {
  const mod = await bundleImport('scripts/lib/owned-process.mjs');
  const identity = { pid: 4242, ownerStart: 'start-a', executable: 'c:/apex dev.exe' };
  const invocations = [];
  const result = mod.killOwnedProcessTree(identity, {
    platform: 'win32',
    captureProcessIdentity: () => identity,
    spawnSync: (exe, args) => {
      invocations.push([exe, args]);
      return { status: 0 };
    },
  });
  check(result.killed === true, 'owned process helper did not report a successful tree reap');
  check(invocations.length === 1 && invocations[0][1].includes('/T') && invocations[0][1].includes('/F'), 'owned process helper did not request a full Windows tree reap');

  const ownerToken = 'ab'.repeat(24);
  const tokenIdentity = mod.createCommandTokenIdentity(5252, ownerToken, 'c:/node.exe');
  const tokenLive = {
    pid: 5252,
    ownerStart: 'irrelevant-for-token-identity',
    executable: 'C:\\node.exe',
    commandLine: `"C:\\node.exe" wrapper.mjs --apex-owner-token=${ownerToken} guard.mjs`,
  };
  check(mod.sameProcessIdentity(tokenIdentity, tokenLive), 'command-token identity did not match its exact live process');
  check(mod.sameProcessIdentity(tokenIdentity, { ...tokenLive, commandLine: `"C:\\node.exe" wrapper.mjs "--apex-owner-token=${ownerToken}" guard.mjs` }),
    'quoted Windows owner token did not match');
  check(!mod.sameProcessIdentity(tokenIdentity, { ...tokenLive, commandLine: tokenLive.commandLine.replace(ownerToken, `${ownerToken}ff`) }),
    'owner token prefix matched a different longer argument');
  const tokenCalls = [];
  const tokenKilled = mod.killOwnedProcessTree(tokenIdentity, {
    platform: 'win32',
    captureProcessIdentity: () => tokenLive,
    spawnSync: (exe, args) => { tokenCalls.push([exe, args]); return { status: 0 }; },
  });
  check(tokenKilled.killed === true && tokenCalls.length === 1, 'matching command-token identity did not permit one tree reap');
  const wrongLive = { ...tokenLive, commandLine: tokenLive.commandLine.replace(ownerToken, 'cd'.repeat(24)) };
  const wrongCalls = [];
  const refused = mod.killOwnedProcessTree(tokenIdentity, {
    platform: 'win32',
    captureProcessIdentity: () => wrongLive,
    spawnSync: (...args) => { wrongCalls.push(args); return { status: 0 }; },
  });
  check(refused.killed === false && wrongCalls.length === 0, 'token mismatch could target an unrelated or reused PID');

  let asyncCaptures = 0;
  const asyncCalls = [];
  const asyncKilled = await mod.killOwnedProcessTreeAsync(tokenIdentity, {
    platform: 'win32',
    captureProcessIdentityAsync: async () => {
      asyncCaptures += 1;
      return asyncCaptures === 1 ? null : tokenLive;
    },
    runKill: async (exe, args) => { asyncCalls.push([exe, args]); return { error: null }; },
  });
  check(asyncKilled.killed === true && asyncCaptures === 2 && asyncCalls.length === 1,
    'async owned teardown did not retry one failed identity probe before one tree reap');
  const asyncWrongCalls = [];
  const asyncRefused = await mod.killOwnedProcessTreeAsync(tokenIdentity, {
    platform: 'win32',
    captureProcessIdentityAsync: async () => wrongLive,
    runKill: async (...args) => { asyncWrongCalls.push(args); return { error: null }; },
  });
  check(asyncRefused.killed === false && asyncWrongCalls.length === 0,
    'async token mismatch could target an unrelated or reused PID');
  let postFailureProbe = 0;
  const unverifiable = await mod.killOwnedProcessTreeAsync(tokenIdentity, {
    platform: 'win32',
    captureProcessIdentityAsync: async () => {
      postFailureProbe += 1;
      return postFailureProbe === 1 ? tokenLive : null;
    },
    runKill: async () => ({ error: new Error('fixture kill timeout') }),
  });
  check(unverifiable.killed === false && /could not be verified/.test(unverifiable.reason || ''),
    'failed kill plus unavailable identity probe was misreported as successful teardown');

  const mutant = await bundleImport('scripts/lib/owned-process.mjs', {
    'scripts/lib/owned-process.mjs': (source) => source.replace("['/PID', String(identity.pid), '/T', '/F']", "['/PID', String(identity.pid), '/F']"),
  });
  const mutantCalls = [];
  mutant.killOwnedProcessTree(identity, {
    platform: 'win32',
    captureProcessIdentity: () => identity,
    spawnSync: (exe, args) => { mutantCalls.push([exe, args]); return { status: 0 }; },
  });
  const caught = !mutantCalls[0]?.[1]?.includes('/T');
  check(caught, 'owned process tree mutant fixture did not remove /T');
  if (caught) mutantsKilled += 1;

  for (const relative of ['scripts/verify-video-frames-data.mjs', 'scripts/verify-pinned-tabs.mjs', 'scripts/inspect-composer-focus.mjs']) {
    const source = read(relative);
    check(/killOwnedProcessTree/.test(source) && /captureProcessIdentity/.test(source), `${relative} does not use identity-bound process-tree cleanup`);
    check(/Browser\.close|\/json\/close|closeTarget/.test(source), `${relative} does not attempt clean CDP shutdown first`);
    check(!/finally\s*\{[\s\S]{0,500}?child\.kill\(/.test(source), `${relative} still kills only the immediate child in finally`);
  }
}

async function checkRejectedBootstrapQuarantine() {
  const mod = await import(`${pathToFileURL(path.join(root, 'scripts/lib/external-update-bootstrap.mjs')).href}?v=${Date.now()}`);
  const installDir = path.join(scratch, 'install', 'Apex-win32-x64');
  const updatesDir = path.join(scratch, 'userdata', 'updates');
  const launcherRoot = path.join(scratch, 'launcher');
  fs.mkdirSync(path.join(installDir, 'resources'), { recursive: true });
  fs.mkdirSync(updatesDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, 'Apex.exe'), 'fixture');
  fs.writeFileSync(path.join(installDir, 'resources', 'app.asar'), 'fixture');
  fs.writeFileSync(path.join(installDir, 'resources', 'channel.json'), '{"channel":"prod"}');
  const bootstrap = mod.installExternalUpdateBootstrap({
    launcherRoot,
    installDir,
    updatesDir,
    executableName: 'Apex.exe',
    displayName: 'Apex',
    channel: 'prod',
    launchExecutable: false,
  });
  fs.writeFileSync(bootstrap.transactionPath, '{"schemaVersion":999,"transactionId":"rejected-fixture"}');
  const ran = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', bootstrap.scriptPath, '-ConfigPath', bootstrap.configPath,
  ], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  check(!ran.error && ran.status === 0, `rejected bootstrap fixture did not settle: ${ran.error?.message || ran.stderr || ran.status}`);
  const receipt = fs.existsSync(bootstrap.receiptPath) ? JSON.parse(fs.readFileSync(bootstrap.receiptPath, 'utf8')) : null;
  check(String(receipt?.outcome || '').startsWith('rejected'), 'rejected bootstrap did not write a diagnostic receipt');
  check(!fs.existsSync(bootstrap.transactionPath), 'rejected bootstrap transaction remains armed');
  const quarantines = fs.existsSync(updatesDir)
    ? fs.readdirSync(updatesDir).filter((name) => /quarantine|rejected/i.test(name))
    : [];
  check(quarantines.length >= 1, 'rejected bootstrap did not preserve transaction evidence in quarantine');
  const quarantineName = quarantines.find((name) => /^bootstrap-rejected-.*\.json$/i.test(name));
  check(receipt?.quarantine?.fileName === quarantineName, 'rejected bootstrap receipt does not bind the quarantine evidence file');
  const quarantined = quarantineName ? fs.readFileSync(path.join(updatesDir, quarantineName), 'utf8') : '';
  check(quarantined === '{"schemaVersion":999,"transactionId":"rejected-fixture"}', 'rejected bootstrap quarantine did not preserve exact bounded transaction evidence');
  check(/^[0-9a-f]{64}$/.test(String(receipt?.quarantine?.originalSha256 || '')), 'rejected bootstrap receipt lacks the original transaction digest');
}

try {
  await checkVerifierEvidence();
  await checkGpgProvenance();
  checkCredentiallessDiagnostic();
  await checkOwnedProcessCleanup();
  await checkRejectedBootstrapQuarantine();
} catch (error) {
  failures.push(`oracle crashed: ${error?.stack || error}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-runtime-diagnostic-security: RED ${failures.length}/${checks} checks failed; ${mutantsKilled} mutants killed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-runtime-diagnostic-security: PASS ${checks}/${checks}; ${mutantsKilled} mutants killed`);
