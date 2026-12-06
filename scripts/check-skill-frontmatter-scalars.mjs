#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'skillInstall.ts');
const source = readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-skill-install-'));

async function loadModule(text) {
  const outfile = join(buildDir, `skill-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'skillInstall.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

async function contract(mod) {
  const failures = [];
  const cases = [
    ['>-', 'first line second line', '  first line\n  second line'],
    ['>', 'first line second line', '  first line\n  second line'],
    ['|-', 'first line\nsecond line', '  first line\n  second line'],
    ['|', 'first line\nsecond line', '  first line\n  second line'],
  ];
  for (const [marker, expected, body] of cases) {
    const parsed = mod.parseSkillFrontmatter(`---\nname: scalar-test\ndescription: ${marker}\n${body}\n---\n# body\n`);
    if (!parsed.ok || parsed.description !== expected) {
      failures.push(`description ${marker} parsed as ${JSON.stringify(parsed.description)}`);
    }
  }
  for (const name of ['con', 'PRN', 'aux', 'nul', 'com1', 'LPT9']) {
    if (!/-skill$/.test(mod.sanitizeSkillDirName(name))) failures.push(`reserved name was not neutralized: ${name}`);
  }

  const testRoot = mkdtempSync(join(tmpdir(), 'apex-readme-skill-'));
  try {
    const sourceDir = join(testRoot, 'source');
    const userDir = join(testRoot, 'installed');
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(join(sourceDir, 'README.md'), '---\nname: readme-only\ndescription: README body accepted by the loader.\n---\n# Readme skill\n', 'utf8');
    const result = mod.installSkill({ from_path: sourceDir, name: 'readme-only' }, { userSkillsDir: userDir });
    if (!result.ok) failures.push(`README-only install failed: ${result.error || 'unknown'}`);
    if (!existsSync(join(userDir, 'readme-only', 'README.md'))) failures.push('README-only body was not copied');
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  const live = await loadModule(source);
  failures.push(...await contract(live));

  const mutations = [
    ['block scalars disabled', (text) => text.replace("const scalar = /^([>|])([+-])?\\s*(?:#.*)?$/.exec(inline);", "const scalar = /^NEVER$/.exec(inline);")],
    ['README body removed', (text) => text.replace("['SKILL.md', 'README.md', 'readme.md', 'skill.md']", "['SKILL.md', 'skill.md']")],
    ['reserved names reopened', (text) => text.replace("/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i", "/^NEVER$/i")],
  ];
  for (const [label, mutate] of mutations) {
    const changed = mutate(source);
    if (changed === source) {
      failures.push(`mutation setup failed: ${label}`);
      continue;
    }
    const mutant = await loadModule(changed);
    if ((await contract(mutant)).length === 0) failures.push(`mutation survived: ${label}`);
  }
  if (failures.length) {
    console.error('skill install compatibility guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('skill install compatibility guard passed (4 scalar forms + README loader parity + reserved names; 3/3 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
