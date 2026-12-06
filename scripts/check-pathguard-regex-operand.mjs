#!/usr/bin/env node
                                                                                
                                                                             

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'pathScope.ts');
const source = readFileSync(sourcePath, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-pathguard-regex-'));

let failures = 0;
const expect = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}`);
    failures++;
  }
};

try {
  const loadModule = async (contents, label) => {
    const outfile = join(tmp, `${label}.mjs`);
    await build({
      stdin: { contents, resolveDir: join(root, 'electron'), sourcefile: 'pathScope.ts', loader: 'ts' },
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  };

  const mod = await loadModule(source, 'path-scope');
  const workspace = join(tmp, 'workspace');
  const outside = join(tmp, 'outside');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const policy = mod.freezeCanonicalMutationPolicy({ trustedRoots: [workspace] });
  const check = (command) => mod.validateHostShellExplicitPaths(command, workspace, policy, 'bash');

  const regexCommand = 'grep -E "/dev/null|foo" file.txt';
  for (const command of [
    regexCommand,
    'grep -e "/dev/null[[:space:]]|foo" file.txt',
    'rg --regexp="/dev/stderr|warning" .',
    'sed -e "s|/dev/null|sink|" file.txt',
    'awk -e "/dev/null|foo/ { print }" file.txt',
  ]) {
    expect(check(command).ok, `text-tool regex operand with embedded device spelling is allowed: ${command}`);
  }

  for (const command of [
    'cat /etc/passwd',
    `cat "${join(outside, 'secrets.txt')}"`,
    'cat ../../outside.txt',
    'grep -E "foo" /etc/passwd',
    'grep -f /etc/passwd file.txt',
    'grep foo "/dev/null|outside"',
    'grep -E > "/dev/null|outside"',
  ]) {
    expect(!check(command).ok, `real outside path stays denied: ${command}`);
  }

  expect(check('echo hi 2>/dev/null').ok, 'whole-token /dev/null redirect stays allowed');

                                                                                
                                                                                  
  const fixAnchor = '    if (regexOperand && hasEmbeddedHostShellDeviceToken(value)) return;';
  const reverted = source.replace(fixAnchor, '');
  expect(reverted !== source, 'teeth: regex-operand exemption anchor exists in pathScope.ts');
  if (reverted !== source) {
    const mutated = await loadModule(reverted, 'path-scope-reverted');
    const mutatedPolicy = mutated.freezeCanonicalMutationPolicy({ trustedRoots: [workspace] });
    const mutatedResult = mutated.validateHostShellExplicitPaths(regexCommand, workspace, mutatedPolicy, 'bash');
    expect(!mutatedResult.ok, 'teeth: reverting the exemption makes the original grep regex fail');
  }
} catch (error) {
  console.error(`FAIL: guard crashed: ${error?.stack || error}`);
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-pathguard-regex-operand: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-pathguard-regex-operand: all assertions passed');
