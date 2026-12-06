#!/usr/bin/env node
                                                                            
                                                                             

import { build } from 'esbuild';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path, { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pathScopeFile = join(root, 'electron', 'pathScope.ts');
const mainFile = join(root, 'electron', 'main.ts');
const tmp = mkdtempSync(join(tmpdir(), 'apex-skill-script-trust-'));
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}${detail ? ` -> ${JSON.stringify(detail)}` : ''}`);
    failures++;
  }
};

async function bundle(entryPoint, outfile) {
  await build({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function evaluate(mod, workspace, skillsRoot) {
  const withSkills = mod.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
    skillsRoots: [join(skillsRoot, 'not-installed'), skillsRoot],
  });
  const withoutSkills = mod.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
  });
  const q = (value) => `"${value}"`;
  const positives = [
    ['python skill helper', `python ${q(join(skillsRoot, 'root-cause-debug', 'scripts', 'check_debug.py'))}`],
    ['node skill helper', `node ${q(join(skillsRoot, 'x', 'scripts', 'y.mjs'))}`],
  ];
  const pythonHelper = join(skillsRoot, 'root-cause-debug', 'scripts', 'check_debug.py');
  const negatives = [
    ['redirect into skills root', `echo x > ${q(join(skillsRoot, 'a.txt'))}`, 'bash'],
    ['source reused as redirect target', `python ${q(pythonHelper)} > ${q(pythonHelper)}`, 'bash'],
    ['copy write operand into skills root', `cp ${q(join(workspace, 'input.txt'))} ${q(join(skillsRoot, 'copy.txt'))}`, 'bash'],
    ['rm skills root', `rm -rf ${q(skillsRoot)}`, 'bash'],
    ['del skills glob', `del ${q(join(skillsRoot, '*'))}`, 'cmd'],
    ['traversal outside skills root', `python ${q(`${skillsRoot}${path.sep}..${path.sep}..${path.sep}evil.py`)}`, 'bash'],
    [
      'arbitrary external Windows path',
      `python ${q(process.platform === 'win32' ? String.raw`C:\\Users\\you\\evil.py` : '/Users/you/evil.py')}`,
      'bash',
    ],
    ['POSIX system path', 'cat /etc/passwd', 'bash'],
  ];

  return {
    positives: positives.map(([name, command]) => ({
      name,
      result: mod.validateHostShellExplicitPaths(command, workspace, withSkills, 'bash'),
    })),
    negatives: negatives.map(([name, command, shellKind]) => ({
      name,
      result: mod.validateHostShellExplicitPaths(command, workspace, withSkills, shellKind),
    })),
    absent: mod.validateHostShellExplicitPaths(positives[0][1], workspace, withoutSkills, 'bash'),
    mutationTarget: mod.resolveCanonicalMutationTarget(join(skillsRoot, 'must-stay-denied.txt'), withSkills),
  };
}

try {
  const workspace = join(tmp, 'workspace');
  const skillsRoot = join(tmp, 'user-data', 'skills');
  const outside = join(tmp, 'outside');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(join(skillsRoot, 'root-cause-debug', 'scripts'), { recursive: true });
  mkdirSync(join(skillsRoot, 'x', 'scripts'), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(workspace, 'input.txt'), 'input');
  writeFileSync(join(skillsRoot, 'root-cause-debug', 'scripts', 'check_debug.py'), 'print("ok")');
  writeFileSync(join(skillsRoot, 'x', 'scripts', 'y.mjs'), 'console.log("ok")');
  writeFileSync(join(outside, 'evil.mjs'), 'console.log("outside")');

  const realOut = join(tmp, 'pathScope.mjs');
  const real = await bundle(pathScopeFile, realOut);
  const results = evaluate(real, workspace, skillsRoot);
  const mainSource = readFileSync(mainFile, 'utf8');
  expect(
    /path\.join\(os\.homedir\(\), '\.agents', 'skills'\)/.test(mainSource),
    'standard ~/.agents/skills helpers are wired as read/execute-only sources',
  );
  expect(
    /path\.join\(apexCodexHome, 'skills'\)/.test(mainSource) && /path\.join\(apexCodexHome, 'plugins'\)/.test(mainSource),
    'Apex Codex-home skills and plugin helpers are wired as read/execute-only sources',
  );
  for (const test of results.positives) {
    expect(test.result.ok, `${test.name} is allowed only as an execute-source operand`, test.result);
  }
  for (const test of results.negatives) {
    expect(!test.result.ok, `${test.name} remains denied`, test.result);
  }
  expect(
    !results.absent.ok
      && results.absent.reason === 'operator-owned-root fence: path is outside the OS user profile, session workspace, and configured trusted folders',
    'skillsRoots absent preserves the prior fail-closed denial',
    results.absent,
  );
  expect(
    !results.mutationTarget.ok,
    'skillsRoots never become canonical mutation roots',
    results.mutationTarget,
  );

  const link = join(skillsRoot, 'escape-link');
  try {
    symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    const policy = real.freezeCanonicalMutationPolicy({
      trustedRoots: [workspace],
      protectedRoots: [],
      skillsRoots: [join(skillsRoot, 'not-installed'), skillsRoot],
    });
    const escaped = real.validateHostShellExplicitPaths(
      `node "${join(link, 'evil.mjs')}"`,
      workspace,
      policy,
      'bash',
    );
    expect(!escaped.ok, 'a link escaping the skills root remains denied', escaped);
  } catch (error) {
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'UNKNOWN'].includes(error?.code || '')) {
      console.log(`  skip: link-escape fixture unavailable (${error.code})`);
    } else {
      throw error;
    }
  }

                                                                                
                                                                                    
  const source = readFileSync(pathScopeFile, 'utf8');
  const marker = 'const allowedSkillSource = /* SKILL_READ_EXECUTE_SOURCE_ALLOWANCE */';
  expect(source.includes(marker), 'production allowance exposes the mutation-test marker');
  if (source.includes(marker)) {
    const mutantFile = join(tmp, 'pathScope-mutant.ts');
    writeFileSync(mutantFile, source.replace(
      marker,
      'const allowedSkillSource = false && /* SKILL_READ_EXECUTE_SOURCE_ALLOWANCE */',
    ));
    const mutant = await bundle(mutantFile, join(tmp, 'pathScope-mutant.mjs'));
    const mutantResults = evaluate(mutant, workspace, skillsRoot);
    const caughtPositives = mutantResults.positives.filter((test) => !test.result.ok);
    expect(
      caughtPositives.length === mutantResults.positives.length,
      'neutering the allowance makes the positive guard fail',
      caughtPositives.map((test) => test.name),
    );
    expect(
      mutantResults.negatives.every((test) => !test.result.ok),
      'neutering the allowance does not weaken negative teeth',
      mutantResults.negatives,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:skill-script-trust FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:skill-script-trust passed (${checks} checks)`);
