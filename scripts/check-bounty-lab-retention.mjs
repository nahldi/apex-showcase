                                                                                           
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'tools', 'bounty.ts');
const source = readFileSync(sourcePath, 'utf8');
const require = createRequire(import.meta.url);

function loadBounty(text) {
  const output = ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: sourcePath,
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, 'bounty.ts must transpile for the runtime fixture');
  const module = { exports: {} };
  Function('require', 'module', 'exports', output.outputText)(require, module, module.exports);
  return module.exports;
}

function inspect(text) {
  const failures = [];
  const sandboxStart = text.indexOf('export async function sandboxRun');
  const staticScanStart = text.indexOf('// static_scan', sandboxStart);
  const sandbox = sandboxStart >= 0 && staticScanStart > sandboxStart
    ? text.slice(sandboxStart, staticScanStart)
    : '';
  if (!sandbox) failures.push('sandboxRun body missing');
  if (!/const cleanup: SandboxLabCleanup\s*=\s*\{ status: 'not-created', attempted: false \}/.test(sandbox)) failures.push('returned cleanup status missing');
  if ((sandbox.match(/reproDurable\s*=\s*true/g) || []).length !== 2) failures.push('both inline and repo repro durability gates are required');
  if (!/runLogDurable\s*=\s*await log\.flush\(\)/.test(sandbox)) failures.push('run-log durability gate missing');
  if (!/inputSnapshotDurable\s*=\s*snapshot\.durable/.test(sandbox)) failures.push('inline input snapshot durability gate missing');
  if (!/runCapture\('git',\s*\['-C',\s*srcDir,\s*'rev-parse',\s*'HEAD'\][\s\S]{0,700}timeoutMs/.test(sandbox)) failures.push('successful clone must resolve HEAD with a bounded lookup');
  if (!/\/\^\[a-f0-9\]\{40,64\}\$\/i/.test(sandbox)) failures.push('clone HEAD must be an exact hexadecimal commit');
  if (!/repoHead[\s\S]{0,900}sandboxReproText\([\s\S]{0,500}repoHead[\s\S]{0,500}reproDurable\s*=\s*true[\s\S]{0,300}inputSnapshotDurable\s*=\s*!Array\.isArray\(input\.files\)\s*\|\|\s*inputSnapshotDurable/.test(sandbox)) failures.push('pinned clone replay must become durable only after HEAD-backed repro write');
  if (!/snapshotSandboxInlineFiles\(dir, input\.files\)[\s\S]{0,1200}fsp\.mkdir\(srcDir/.test(sandbox)) failures.push('inline inputs must be snapshotted before lab creation');
  if (!/repro-inputs\/\.\" \"\$LAB_DIR\/src/.test(text)) failures.push('repro must restore snapshotted inline inputs');
  const snapshotStart = text.indexOf('export async function snapshotSandboxInlineFiles');
  const snapshotEnd = text.indexOf('function shQuote', snapshotStart);
  const snapshot = snapshotStart >= 0 && snapshotEnd > snapshotStart ? text.slice(snapshotStart, snapshotEnd) : '';
  if (!snapshot) failures.push('inline snapshot body missing');
  if (!/fsp\.lstat\(snapshotDir\)[\s\S]{0,300}!existingSnapshot\.isDirectory\(\)\s*\|\|\s*existingSnapshot\.isSymbolicLink\(\)/.test(snapshot)) failures.push('existing repro-inputs type and symlink refusal missing');
  if (!/fsp\.realpath\(snapshotDir\)[\s\S]{0,180}fsp\.realpath\(findingDir\)[\s\S]{0,450}path\.basename\(resolvedSnapshot\)\s*!==\s*'repro-inputs'[\s\S]{0,180}path\.dirname\(resolvedSnapshot\)\s*!==\s*resolvedFindingDir/.test(snapshot)) failures.push('existing repro-inputs real-parent validation missing');
  if (!(snapshot.indexOf('fsp.lstat(snapshotDir)') < snapshot.indexOf('fsp.rm(snapshotDir'))) failures.push('repro-inputs validation must precede recursive removal');
  if (!/terminalOutcome\s*=\s*res\.timedOut\s*\?\s*'timeout'/.test(sandbox)) failures.push('success/failure/timeout terminal classification missing');
  if (!/finalizeSandboxLab\(labDir, dir, \{[\s\S]{0,300}terminalOutcome,[\s\S]{0,300}reproDurable,[\s\S]{0,300}runLogDurable,[\s\S]{0,300}inputSnapshotDurable/.test(sandbox)) failures.push('sandboxRun finalizer wiring missing');
  if (!/ctx\.dryRun[\s\S]{0,700}cleanup/.test(sandbox)) failures.push('dry-run cleanup status missing');
  if ((text.match(/finalizeSandboxLab\(/g) || []).length !== 2) failures.push('cleanup finalizer must have one definition and one sandboxRun call');
  if (!/path\.resolve\(labDir\) !== expectedLab/.test(text)) failures.push('exact lab target check missing');
  if (!/bountyStat\.isSymbolicLink\(\)[\s\S]{0,180}findingStat\.isSymbolicLink\(\)/.test(text)) failures.push('symlinked containment directory checks missing');
  const labCreateStart = text.indexOf('async function labCreate');
  const labExecStart = text.indexOf('async function labExec', labCreateStart);
  const longLived = labCreateStart >= 0 && labExecStart > labCreateStart ? text.slice(labCreateStart, labExecStart) : '';
  if (!longLived || /cleanupSandboxLab|finalizeSandboxLab|fsp\.rm\(labDir/.test(longLived)) failures.push('long-lived lab_create lifecycle was changed');
  return failures;
}

const staticFailures = inspect(source);
assert.deepEqual(staticFailures, [], staticFailures.join('; '));

const mutations = [
  ['repro durability', 'reproDurable = true;', 'reproDurable = false;'],
  ['run-log durability', 'runLogDurable = await log.flush();', 'runLogDurable = true;'],
  ['input snapshot durability', 'inputSnapshotDurable = !Array.isArray(input.files) || inputSnapshotDurable;', 'inputSnapshotDurable = true;'],
  ['clone HEAD lookup', "'rev-parse', 'HEAD'", "'status', '--short'"],
  ['clone HEAD validation', '/^[a-f0-9]{40,64}$/i', '/^[a-f0-9]{1,64}$/i'],
  ["timeout terminal", "terminalOutcome = res.timedOut ? 'timeout'", "terminalOutcome = res.timedOut ? 'failure'"],
  ['finalizer wiring', 'Object.assign(cleanup, await finalizeSandboxLab(', 'Object.assign(cleanup, await Promise.resolve({ status: \'removed\', attempted: true } as SandboxLabCleanup) /* '],
  ['exact target', 'path.resolve(labDir) !== expectedLab', 'false'],
  ['snapshot symlink refusal', 'existingSnapshot.isSymbolicLink()', 'false'],
  ['bounty symlink', '|| bountyStat.isSymbolicLink()', '|| false'],
  ['finding symlink', '|| findingStat.isSymbolicLink()', '|| false'],
];
for (const [label, from, to] of mutations) {
  assert.ok(source.includes(from), 'mutation anchor missing: ' + label);
  const mutant = source.replace(from, to);
  assert.notDeepEqual(inspect(mutant), [], 'mutation survived: ' + label);
}

const bounty = loadBounty(source);
assert.equal(typeof bounty.cleanupSandboxLab, 'function');
assert.equal(typeof bounty.finalizeSandboxLab, 'function');
assert.equal(typeof bounty.snapshotSandboxInlineFiles, 'function');

const temp = mkdtempSync(join(tmpdir(), 'apex-bounty-retention-'));
let assertions = 0;
const fixture = (label) => {
  const finding = join(temp, label);
  const lab = join(finding, 'lab');
  mkdirSync(lab, { recursive: true });
  writeFileSync(join(lab, 'payload.bin'), Buffer.alloc(1024, 7));
  return { finding, lab };
};
const expect = (value, message) => { assert.ok(value, message); assertions++; };

try {
  const dryRunApi = await bounty.sandboxRun(
    { files: [{ path: 'poc.txt', content: 'no write in dry run' }] },
    { workspaceDir: temp, findingId: 'dry-run-api', dryRun: true },
  );
  expect(
    dryRunApi.ok
      && dryRunApi.data.lab_cleanup?.status === 'not-created'
      && !existsSync(join(temp, '.apexbounty', 'dry-run-api', 'lab')),
    'sandboxRun dry-run must return cleanup status without creating a lab',
  );
  expect(
    readFileSync(dryRunApi.runLogPath, 'utf8').includes('repro-inputs/.')
      && readFileSync(dryRunApi.runLogPath, 'utf8').includes('mkdir -p "$LAB_DIR/src"'),
    'generated repro must recreate lab/src and restore repro-inputs',
  );

  const inlineFinding = join(temp, 'inline-snapshot');
  const inlineLab = join(inlineFinding, 'lab');
  mkdirSync(inlineFinding, { recursive: true });
  const inlineSnapshot = await bounty.snapshotSandboxInlineFiles(inlineFinding, [
    { path: 'nested/poc.txt', content: 'exact replay payload' },
  ]);
  expect(
    inlineSnapshot.durable
      && !existsSync(inlineLab)
      && readFileSync(join(inlineFinding, 'repro-inputs', 'nested', 'poc.txt'), 'utf8') === 'exact replay payload',
    'inline input must be durable outside lab before lab creation',
  );
  mkdirSync(inlineLab, { recursive: true });
  writeFileSync(join(inlineLab, 'payload.bin'), Buffer.alloc(1024, 7));
  const inlineCleanup = await bounty.finalizeSandboxLab(inlineLab, inlineFinding, {
    terminalOutcome: 'success', reproDurable: true, runLogDurable: true, inputSnapshotDurable: inlineSnapshot.durable, dryRun: false,
  });
  expect(
    inlineCleanup.status === 'removed'
      && !existsSync(inlineLab)
      && readFileSync(join(inlineFinding, 'repro-inputs', 'nested', 'poc.txt'), 'utf8') === 'exact replay payload',
    'lab removal must retain the durable inline input snapshot',
  );

  const unsafeSnapshotFinding = join(temp, 'unsafe-snapshot');
  const unsafeSnapshotTarget = join(temp, 'unsafe-snapshot-target');
  const unsafeSnapshotLab = join(unsafeSnapshotFinding, 'lab');
  mkdirSync(unsafeSnapshotFinding, { recursive: true });
  mkdirSync(unsafeSnapshotTarget, { recursive: true });
  mkdirSync(unsafeSnapshotLab, { recursive: true });
  writeFileSync(join(unsafeSnapshotTarget, 'sentinel.txt'), 'preserve me');
  writeFileSync(join(unsafeSnapshotLab, 'payload.bin'), Buffer.alloc(1024, 7));
  symlinkSync(unsafeSnapshotTarget, join(unsafeSnapshotFinding, 'repro-inputs'), process.platform === 'win32' ? 'junction' : 'dir');
  const refusedSnapshot = await bounty.snapshotSandboxInlineFiles(unsafeSnapshotFinding, [
    { path: 'nested/replacement.txt', content: 'must not reach junction target' },
  ]);
  expect(
    !refusedSnapshot.durable
      && /refus/i.test(refusedSnapshot.warning || '')
      && existsSync(join(unsafeSnapshotFinding, 'repro-inputs'))
      && readFileSync(join(unsafeSnapshotTarget, 'sentinel.txt'), 'utf8') === 'preserve me'
      && !existsSync(join(unsafeSnapshotTarget, 'nested', 'replacement.txt'))
      && existsSync(join(unsafeSnapshotLab, 'payload.bin')),
    'symlink/junction repro-inputs replacement must be refused without touching the snapshot target or disposable lab',
  );

  const blockedSnapshotParent = join(temp, 'blocked-snapshot-parent');
  writeFileSync(blockedSnapshotParent, 'not a directory');
  const failedSnapshot = await bounty.snapshotSandboxInlineFiles(join(blockedSnapshotParent, 'finding'), [
    { path: 'poc.txt', content: 'must not be lost' },
  ]);
  const failedSnapshotLab = fixture('failed-snapshot-preserve');
  const failedSnapshotCleanup = await bounty.finalizeSandboxLab(failedSnapshotLab.lab, failedSnapshotLab.finding, {
    terminalOutcome: 'setup-failure', reproDurable: true, runLogDurable: true, inputSnapshotDurable: failedSnapshot.durable, dryRun: false,
  });
  expect(
    !failedSnapshot.durable
      && failedSnapshotCleanup.status === 'preserved'
      && !failedSnapshotCleanup.attempted
      && existsSync(failedSnapshotLab.lab),
    'failed input snapshot must preserve the lab with no cleanup attempt',
  );

  const success = fixture('success');
  const successResult = await bounty.finalizeSandboxLab(success.lab, success.finding, {
    terminalOutcome: 'success', reproDurable: true, runLogDurable: true, inputSnapshotDurable: true, dryRun: false,
  });
  expect(successResult.status === 'removed' && !existsSync(success.lab), 'success terminal lab must be removed');

  const failure = fixture('failure');
  const failureResult = await bounty.finalizeSandboxLab(failure.lab, failure.finding, {
    terminalOutcome: 'failure', reproDurable: true, runLogDurable: true, inputSnapshotDurable: true, dryRun: false,
  });
  expect(failureResult.status === 'removed' && !existsSync(failure.lab), 'failure terminal lab must be removed');

  const timeout = fixture('timeout');
  const timeoutResult = await bounty.finalizeSandboxLab(timeout.lab, timeout.finding, {
    terminalOutcome: 'timeout', reproDurable: true, runLogDurable: true, inputSnapshotDurable: true, dryRun: false,
  });
  expect(timeoutResult.status === 'removed' && !existsSync(timeout.lab), 'timeout terminal lab must be removed');

  const dryRun = fixture('dry-run');
  const dryRunResult = await bounty.finalizeSandboxLab(dryRun.lab, dryRun.finding, {
    terminalOutcome: null, reproDurable: false, runLogDurable: true, inputSnapshotDurable: true, dryRun: true,
  });
  expect(dryRunResult.status === 'preserved' && !dryRunResult.attempted && existsSync(dryRun.lab), 'dry-run must not touch a lab');

  for (const [label, durable] of [['repro-failure', { reproDurable: false, runLogDurable: true }], ['log-failure', { reproDurable: true, runLogDurable: false }]]) {
    const item = fixture(label);
    const result = await bounty.finalizeSandboxLab(item.lab, item.finding, {
      terminalOutcome: 'failure', ...durable, inputSnapshotDurable: true, dryRun: false,
    });
    expect(result.status === 'preserved' && !result.attempted && existsSync(item.lab) && /durable/i.test(result.warning || ''), label + ' must preserve with warning');
  }

  const escapeFinding = join(temp, 'escape-finding');
  const escapeLab = join(temp, 'outside-lab');
  mkdirSync(escapeFinding, { recursive: true });
  mkdirSync(escapeLab, { recursive: true });
  const escapeResult = await bounty.cleanupSandboxLab(escapeLab, escapeFinding);
  expect(escapeResult.status === 'preserved' && !escapeResult.attempted && existsSync(escapeLab), 'escape target must be refused');

  const linkFinding = join(temp, 'link-finding');
  const linkTarget = join(temp, 'link-target');
  mkdirSync(linkFinding, { recursive: true });
  mkdirSync(linkTarget, { recursive: true });
  const linkLab = join(linkFinding, 'lab');
  symlinkSync(linkTarget, linkLab, process.platform === 'win32' ? 'junction' : 'dir');
  const linkResult = await bounty.cleanupSandboxLab(linkLab, linkFinding);
  expect(linkResult.status === 'preserved' && !linkResult.attempted && existsSync(linkTarget), 'symlink/junction lab must be refused');

  const linkedFindingTarget = join(temp, 'linked-finding-target');
  const linkedFinding = join(temp, 'linked-finding');
  mkdirSync(join(linkedFindingTarget, 'lab'), { recursive: true });
  symlinkSync(linkedFindingTarget, linkedFinding, process.platform === 'win32' ? 'junction' : 'dir');
  const linkedFindingResult = await bounty.cleanupSandboxLab(join(linkedFinding, 'lab'), linkedFinding);
  expect(
    linkedFindingResult.status === 'preserved'
      && !linkedFindingResult.attempted
      && existsSync(join(linkedFindingTarget, 'lab')),
    'symlink/junction finding directory must be refused',
  );

  const linkedBountyTarget = join(temp, 'linked-bounty-target');
  const linkedBounty = join(temp, 'linked-bounty');
  mkdirSync(join(linkedBountyTarget, 'finding', 'lab'), { recursive: true });
  symlinkSync(linkedBountyTarget, linkedBounty, process.platform === 'win32' ? 'junction' : 'dir');
  const linkedBountyResult = await bounty.cleanupSandboxLab(
    join(linkedBounty, 'finding', 'lab'),
    join(linkedBounty, 'finding'),
  );
  expect(
    linkedBountyResult.status === 'preserved'
      && !linkedBountyResult.attempted
      && existsSync(join(linkedBountyTarget, 'finding', 'lab')),
    'symlink/junction bounty root must be refused',
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}

console.log(`check-bounty-lab-retention: OK (${assertions} runtime assertions, ${mutations.length} mutations killed)`);
