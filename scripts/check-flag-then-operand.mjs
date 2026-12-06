#!/usr/bin/env node
                                                                                
                                                                        

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-flag-operand-'));
const sourceFile = join(root, 'electron', 'pathScope.ts');
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    failures++;
    console.error(`FAIL: ${message}${detail ? ` -> ${JSON.stringify(detail)}` : ''}`);
  }
};

async function bundlePathScope(source, tag) {
  const entry = join(tmp, `pathScope-${tag}.ts`);
  const outfile = join(tmp, `pathScope-${tag}.mjs`);
  writeFileSync(entry, source, 'utf8');
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${Math.random()}`);
}

try {
  const pathOut = join(tmp, 'pathScope-real.mjs');
  const approvalOut = join(tmp, 'actionApproval-real.mjs');
  await Promise.all([
    build({ entryPoints: [sourceFile], outfile: pathOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
    build({ entryPoints: [join(root, 'electron', 'actionApproval.ts')], outfile: approvalOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
  ]);
  const [pathScope, approval] = await Promise.all([
    import(pathToFileURL(pathOut).href),
    import(pathToFileURL(approvalOut).href),
  ]);

  const workspace = join(tmp, 'workspace');
  const skillsRoot = join(tmp, 'skills');
  mkdirSync(join(workspace, 'scripts'), { recursive: true });
  mkdirSync(skillsRoot, { recursive: true });
  writeFileSync(join(workspace, 'scripts', 'x.mjs'), 'export {};\n');
  writeFileSync(join(workspace, 'scripts', 'y.py'), 'pass\n');
  writeFileSync(join(skillsRoot, 'x.mjs'), 'export {};\n');
  writeFileSync(join(skillsRoot, 'y.py'), 'pass\n');

  const policy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
    skillsRoots: [skillsRoot],
  });
  const inspect = (command) => ({
    candidates: pathScope.explicitHostShellPathCandidates(command, 'bash'),
    paths: pathScope.validateHostShellExplicitPaths(command, workspace, policy, 'bash'),
    risk: approval.classifyActionRisk('bash', { command, cwd: workspace }, { workspaceDir: workspace, allowDirs: [] }),
  });

  const reproduced = [
    `node --check "${join(workspace, 'scripts', 'x.mjs')}"`,
    `python -u "${join(workspace, 'scripts', 'y.py')}"`,
    'uv run something',
    'npx --no-install depcruise --version',
    'node --version',
    'node script.js',
  ];
  for (const command of reproduced) {
    const result = inspect(command);
    console.log(`  verdict: ${command} => path=${result.paths.ok ? 'ALLOW' : 'DENY'}; tier=${result.risk.tier}; reason=${result.risk.reasons.join(' | ') || result.paths.reason || 'none'}`);
  }

  for (const command of reproduced.slice(0, 5)) {
    const result = inspect(command);
    expect(result.paths.ok, `flag form passes explicit-path containment: ${command}`, result);
    expect(!result.candidates.some((value) => value === '--check' || value === '-u' || value === '--no-install' || value === '--version'), `flag token is not treated as a path: ${command}`, result);
  }

                                                                          
                                                                               
                                                                          
  for (const command of [
    `node --check "${join(skillsRoot, 'x.mjs')}"`,
    `python -u "${join(skillsRoot, 'y.py')}"`,
    `node -- "${join(skillsRoot, 'x.mjs')}"`,
  ]) {
    const result = inspect(command);
    expect(result.paths.ok, `direct script operand after flag/-- keeps skills-root read authority: ${command}`, result);
  }

                                                  
  for (const command of [
    String.raw`node -e 'require("/etc/passwd")'`,
    String.raw`python -c 'x="/etc/passwd"'`,
    String.raw`awk -F '/' '{print $2}' log.txt`,
    String.raw`sed -n '/start/,/end/p' notes.md`,
    String.raw`jq '.a/.b' data.json`,
  ]) {
    const result = inspect(command);
    expect(result.paths.ok, `inline program text is not misread as a path: ${command}`, result);
  }

  const teeth = [
    { command: String.raw`rm -rf /`, denied: (r) => r.risk.tier === 'C' },
    { command: String.raw`del /q C:\*`, denied: (r) => r.risk.tier === 'C' || !r.paths.ok },
    { command: String.raw`cat /etc/passwd`, denied: (r) => !r.paths.ok },
    { command: String.raw`node -e "require('fs').rmSync('C:/Windows',{recursive:true})"`, denied: (r) => r.risk.tier === 'B' || r.risk.tier === 'C' },
    { command: String.raw`node --check C:\Windows\System32\x.mjs`, denied: (r) => !r.paths.ok },
    { command: String.raw`python -u C:\Users\you\AppData\Roaming\Apex\x.py`, denied: (r) => !r.paths.ok },
  ];
  for (const { command, denied } of teeth) {
    const result = inspect(command);
    expect(denied(result), `security tooth stays denied: ${command}`, result);
  }

  const src = readFileSync(sourceFile, 'utf8');
  const denyMutation = src.replace(
    "if (options && value.startsWith('-')) continue;\n    return new Set([source]);",
    "if (options && value.startsWith('-')) return new Set();\n    return new Set([source]);",
  );
  expect(denyMutation !== src, 'deny-direction mutation anchor applies');
  if (denyMutation !== src) {
    const mutated = await bundlePathScope(denyMutation, 'deny');
    const mutatedPolicy = mutated.freezeCanonicalMutationPolicy({ trustedRoots: [workspace], protectedRoots: [], skillsRoots: [skillsRoot] });
    const denied = mutated.validateHostShellExplicitPaths(`node --check "${join(skillsRoot, 'x.mjs')}"`, workspace, mutatedPolicy, 'bash');
    expect(!denied.ok, 'MUTATION deny-direction is caught (old flag bail loses the script operand)');
  }

  const allowMutation = src.replace(
    `return {
        ok: false,
        reason: 'operator-owned-root fence: path is outside the OS user profile, session workspace, and configured trusted folders',
        raw,
      };`,
    "continue;",
  );
  expect(allowMutation !== src, 'allow-direction mutation anchor applies');
  if (allowMutation !== src) {
    const mutated = await bundlePathScope(allowMutation, 'allow');
    const mutatedPolicy = mutated.freezeCanonicalMutationPolicy({ trustedRoots: [workspace], protectedRoots: [], skillsRoots: [skillsRoot] });
    const escaped = mutated.validateHostShellExplicitPaths(String.raw`node --check C:\not-operator-owned\x.mjs`, workspace, mutatedPolicy, 'bash');
    expect(escaped.ok, 'MUTATION allow-direction is caught (outside operand would escape containment)');
  }
} catch (error) {
  failures++;
  console.error(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:flag-then-operand FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:flag-then-operand passed (${checks} checks; both mutation directions caught)`);
