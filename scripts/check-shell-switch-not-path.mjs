#!/usr/bin/env node
                                                                              
                                                                     

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path, { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pathScopeFile = join(root, 'electron', 'pathScope.ts');
const actionApprovalFile = join(root, 'electron', 'actionApproval.ts');
const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-switch-not-path-'));

let failures = 0;
let checks = 0;
const expect = (condition, message) => {
  checks++;
  if (condition) {
    console.log('  ok:', message);
  } else {
    failures++;
    console.error('FAIL:', message);
  }
};

try {
  const pathScopeOut = join(tmp, 'pathScope.mjs');
  const actionApprovalOut = join(tmp, 'actionApproval.mjs');
  await Promise.all([
    build({
      entryPoints: [pathScopeFile],
      outfile: pathScopeOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
    build({
      entryPoints: [actionApprovalFile],
      outfile: actionApprovalOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
  ]);

  const [pathScope, actionApproval] = await Promise.all([
    import(pathToFileURL(pathScopeOut).href),
    import(pathToFileURL(actionApprovalOut).href),
  ]);

  const workspace = join(tmp, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const policy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
  });
  const validate = (command) =>
    pathScope.validateHostShellExplicitPaths(command, workspace, policy, 'bash');

  for (const command of [
    'taskkill /F /IM x.exe',
    'reg query "K" /s',
    'robocopy a b /MIR',
    'tool /D:value',
    'dir /o-d',
    'dir /o:-d',
    'dir /a:h /t:w /q',
    'cmd /d /c dir',
    'cmd /d /c dir /o-d',
    'sort /r',
  ]) {
    const result = validate(command);
    expect(result.ok, `Windows slash switch is not an explicit path: ${command}`);
  }

  const slashCandidates = pathScope.explicitHostShellPathCandidates('echo /', 'bash');
  const backslashCandidates = pathScope.explicitHostShellPathCandidates('echo \\', 'bash');
  expect(!slashCandidates.includes('/'), 'bare / is not an explicit path candidate');
  expect(!backslashCandidates.includes('\\'), 'bare \\ is not an explicit path candidate');

  const risk = actionApproval.classifyActionRisk(
    'bash',
    { command: 'rm -rf /', cwd: workspace },
    { workspaceDir: workspace, allowDirs: [] },
  );
  expect(risk.tier === 'C', 'rm -rf / remains hard-denied by the approval classifier');

  for (const command of [
    'echo x > /etc/x',
    'echo x > /F',
    'cat /etc',
    'cat /etc/passwd',
    'cat /ABCDE',
    'cat /AB/file',
    String.raw`del C:\Windows\x`,
    'dir /etc/passwd',
    'cmd /d /c dir /etc/passwd',
    'sort /r /etc/passwd',
  ]) {
    const result = validate(command);
    expect(!result.ok, `real out-of-root/system path remains denied: ${command}`);
  }

  const badDirSwitch = validate('dir /o-zz');
  expect(!badDirSwitch.ok, 'invalid dir slash switch remains denied');
  expect(
    badDirSwitch.reason === 'unrecognized slash switch for dir: /o-zz',
    `invalid dir switch names its owning command: ${badDirSwitch.reason}`,
  );

  const truePathFailure = validate('cat /definitely-not-an-apex-path');
  expect(!truePathFailure.ok, 'true non-Windows absolute path remains denied');
  expect(
    truePathFailure.reason === 'path-resolution fence: explicit path could not be canonicalized',
    `true path failure keeps canonicalization reason: ${truePathFailure.reason}`,
  );

  if (failures) {
    throw new Error(`${failures} of ${checks} shell switch/path checks failed`);
  }
  console.log(`PASS: shell switches are not paths; real path teeth remain (${checks} checks)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
