#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const script = path.resolve('scripts/deploy-mobile-portal.mjs');
const source = fs.readFileSync(script, 'utf8');

function run(extraEnv = {}) {
  return spawnSync(process.execPath, [script, '--check-shell'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
    env: { ...process.env, ...extraEnv },
  });
}

assert.ok(/function resolveGitBashExecutable\(\)/.test(source), 'deployment script must own executable discovery');
assert.ok(/spawnSync\(\s*resolveGitBashExecutable\(\)/.test(source), 'deployment must execute the resolved Git Bash path');
assert.ok(!/spawnSync\(\s*['"]bash['"]/.test(source), 'deployment must not resolve bare bash through WSL or PATH');

const normal = run();
assert.equal(normal.status, 0, normal.stderr || normal.stdout || 'Git Bash discovery failed');
const resolved = String(normal.stdout || '').trim().replace(/^.*SHELL OK\s+/, '');
if (process.platform === 'win32') {
  assert.equal(path.isAbsolute(resolved), true, 'resolved Git Bash path must be absolute');
  assert.equal(path.basename(resolved).toLowerCase(), 'bash.exe', 'resolved executable must be bash.exe');
  assert.equal(/\\Windows\\System32\\bash\.exe$/i.test(resolved), false, 'WSL bash launcher must be rejected');
  assert.equal(/\\Git\\(?:bin|usr\\bin)\\bash\.exe$/i.test(resolved), true, 'resolved shell must belong to Git for Windows');

  const poisoned = run({ APEX_GIT_BASH: 'C:\\Windows\\System32\\bash.exe' });
  assert.equal(poisoned.status, 0, poisoned.stderr || poisoned.stdout || 'poisoned shell fallback failed');
  assert.equal(/Windows\\System32\\bash\.exe/i.test(poisoned.stdout || ''), false, 'configured WSL bash must not win discovery');
}

console.log(`check-mobile-deploy-shell: PASS (${resolved})`);
