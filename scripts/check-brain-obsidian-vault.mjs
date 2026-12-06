#!/usr/bin/env node
                                                                             
                                                                             
                                                                        

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brainPath = join(root, 'electron', 'brainTool.ts');
const mainPath = join(root, 'electron', 'main.ts');
const packagePath = join(root, 'package.json');
const aggregatePath = join(root, 'scripts', '_run-all-guards.mjs');
const preloadPath = join(root, 'electron', 'preload.ts');
const typesPath = join(root, 'src', 'types.ts');
const sessionsBarPath = join(root, 'src', 'components', 'SessionsBar.tsx');

const brain = readFileSync(brainPath, 'utf8');
const main = readFileSync(mainPath, 'utf8');
const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
const aggregate = readFileSync(aggregatePath, 'utf8');
const preload = readFileSync(preloadPath, 'utf8');
const types = readFileSync(typesPath, 'utf8');
const sessionsBar = readFileSync(sessionsBarPath, 'utf8');

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `missing function ${name}`);
  const next = source.indexOf('\nfunction ', start + name.length + 9);
  return source.slice(start, next === -1 ? source.length : next);
}

function vaultContractReady(source) {
  const vault = functionBody(source, 'ensureObsidianVault');
  const requiredFiles = [
    'app.json',
    'appearance.json',
    'core-plugins.json',
    'graph.json',
    'templates.json',
    'community-plugins.json',
    '.gitignore',
  ];
  return (
    requiredFiles.every((name) => vault.includes(name)) &&
    /useMarkdownLinks\s*:\s*false/.test(vault) &&
    /newLinkFormat\s*:\s*['"]relative['"]/.test(vault) &&
    /theme\s*:\s*['"]obsidian['"]/.test(vault) &&
    /['"]graph['"]\s*:\s*true/.test(vault) &&
    /['"]backlink['"]\s*:\s*true/.test(vault) &&
    /if\s*\(\s*!fs\.existsSync\(file\)\s*\)\s*\{[\s\S]{0,500}?fs\.writeFileSync\(file,/.test(vault)
  );
}

assert.equal(vaultContractReady(brain), true, 'Obsidian config + idempotent write contract missing');

const overwriteMutant = brain.replace(
  /if\s*\(\s*!fs\.existsSync\(file\)\s*\)/,
  'if (true)',
);
assert.notEqual(overwriteMutant, brain, 'idempotency mutant did not reach the write guard');
assert.equal(vaultContractReady(overwriteMutant), false, 'always-overwrite mutant survived');

const runner = functionBody(brain, 'runBrainTool');
assert.match(runner, /ensureObsidianVault\(root\)/, 'runBrainTool must bootstrap every action');
assert.match(runner, /action\s*===\s*['"]open['"]/, 'brain open action missing');
assert.match(runner, /obsidian:\/\/open\?path=/, 'Obsidian deep link missing');
assert.match(runner, /shell\.openExternal\(/, 'Obsidian URI is not launched through Electron shell');
assert.match(runner, /shell\.(?:openPath|showItemInFolder)\(/, 'folder fallback missing');
assert.match(runner, /vaultPath/, 'open result must expose the vault folder');

const brainSchemaStart = main.indexOf("name: 'brain'");
assert.notEqual(brainSchemaStart, -1, 'brain tool schema missing');
const brainSchema = main.slice(brainSchemaStart, main.indexOf("name: 'connector_control'", brainSchemaStart));
assert.match(brainSchema, /enum:\s*\[[^\]]*['"]open['"]/, 'brain schema action enum omits open');
assert.match(brainSchema, /action:[\s\S]*?['"]open['"]/, 'brain description omits open');

assert.equal(
  pkg.scripts?.['check:brain-obsidian-vault'],
  'node scripts/check-brain-obsidian-vault.mjs',
  'package check registration missing',
);
assert.match(aggregate, /startsWith\(['"]check:['"]\)/, 'aggregate no longer discovers check:* scripts');

assert.match(main, /ipcMain\.handle\(['"]brain:open['"]/, 'brain:open IPC handler missing');
assert.match(main, /brain:open[\s\S]{0,800}?runBrainTool\(\{\s*action:\s*['"]open['"]\s*\}/, 'brain:open IPC must reuse runBrainTool open logic');
assert.match(preload, /brain:\s*\{[\s\S]{0,300}?ipcRenderer\.invoke\(['"]brain:open['"],\s*workspaceDir\)/, 'preload brain.open bridge missing');
assert.match(types, /brain:\s*\{[\s\S]{0,300}?open:\s*\(workspaceDir:\s*string\)/, 'window.api brain.open type missing');
assert.match(sessionsBar, /window\.api\.brain\.open\(activeWorkspace\)/, 'Apps menu does not invoke brain.open for the active workspace');
assert.match(sessionsBar, /aria-label=['"]Open Brain in Obsidian['"]/, 'accessible Open Brain menu item missing');
assert.match(sessionsBar, />Open Brain in Obsidian</, 'operator-facing Open Brain menu label missing');

console.log('check:brain-obsidian-vault OK');
