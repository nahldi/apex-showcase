#!/usr/bin/env node
                                                                            
                                                                                  

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brain = readFileSync(join(root, 'electron', 'brainTool.ts'), 'utf8');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const aggregate = readFileSync(join(root, 'scripts', '_run-all-guards.mjs'), 'utf8');

const detectStart = brain.indexOf('function detectObsidian');
assert.notEqual(detectStart, -1, 'detectObsidian function missing');

const registerStart = brain.indexOf('function registerVaultInObsidianJson');
assert.notEqual(registerStart, -1, 'registerVaultInObsidianJson function missing');
const detectBody = brain.slice(detectStart, registerStart);
assert.match(detectBody, /APEX_TEST_OBSIDIAN/, 'detectObsidian test override missing');
const registerEnd = brain.indexOf('\nfunction ', registerStart + 1);
const registerBody = brain.slice(registerStart, registerEnd === -1 ? brain.length : registerEnd);
assert.match(registerBody, /open:\s*true/, 'vault registration does not mark the selected vault open');
assert.match(registerBody, /writeFileSync\(tmp, next, \{ encoding: 'utf8', flag: 'wx' \}\)/, 'vault registration does not stage obsidian.json atomically');
assert.match(registerBody, /renameSync\(tmp, jsonPath\)/, 'vault registration does not publish the staged obsidian.json');
assert.match(registerBody, /obsidian\.json changed during merge/, 'vault registration does not reject a concurrent Obsidian rewrite');

const openStart = brain.indexOf("if (action === 'open')");
assert.notEqual(openStart, -1, 'brain open action missing');
const openEnd = brain.indexOf("if (action === 'status')", openStart);
assert.notEqual(openEnd, -1, 'brain open action boundary missing');
const openBody = brain.slice(openStart, openEnd);
assert.match(openBody, /detectObsidian\(/, 'brain open action does not detect Obsidian first');
assert.match(openBody, /if\s*\(\s*!det\.installed\s*\)/, 'brain open action has no not-installed branch');
assert.match(openBody, /obsidianInstalled:\s*false/, 'not-installed result is not explicit');
assert.match(openBody, /downloadUrl:\s*['"]https:\/\/obsidian\.md\/download['"]/, 'not-installed result has no download URL');
assert.match(openBody, /shell\.openPath\(vault\.vaultPath\)/, 'not-installed branch does not open the brain folder');
assert.doesNotMatch(
  brain,
  /await shell\.openExternal\(obsidianUri\);\r?\n\s*opened = true;/,
  'openExternal resolution is still treated as proof without an installed gate',
);

assert.equal(
  pkg.scripts?.['check:brain-open-detect'],
  'node scripts/check-brain-open-detect.mjs',
  'package check registration missing',
);
assert.match(aggregate, /startsWith\(['"]check:['"]\)/, 'aggregate no longer auto-discovers check:* scripts');

console.log('check:brain-open-detect OK');
