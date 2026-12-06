#!/usr/bin/env node
                                                                               
                                                                       

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-readroot-skills-'));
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

try {
  const pathScopeOut = join(tmp, 'pathScope.mjs');
  const actionApprovalOut = join(tmp, 'actionApproval.mjs');
  await Promise.all([
    build({ entryPoints: [join(root, 'electron', 'pathScope.ts')], outfile: pathScopeOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
    build({ entryPoints: [join(root, 'electron', 'actionApproval.ts')], outfile: actionApprovalOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
  ]);
  const [pathScope, actionApproval] = await Promise.all([
    import(pathToFileURL(pathScopeOut).href),
    import(pathToFileURL(actionApprovalOut).href),
  ]);

  const workspace = join(tmp, 'workspace');
  const agentsSkills = join(tmp, 'home', '.agents', 'skills');
  const codexSkills = join(tmp, 'appdata', 'Apex', 'codex-home', 'skills');
  const apexSkills = join(tmp, 'appdata', 'Apex', 'skills');
  for (const dir of [workspace, agentsSkills, codexSkills, apexSkills]) mkdirSync(dir, { recursive: true });
  for (const dir of [agentsSkills, codexSkills, apexSkills]) writeFileSync(join(dir, 'SKILL.md'), '# fixture\n');
  const policy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
    skillsRoots: [agentsSkills, codexSkills, apexSkills],
  });
  const inspect = (command, shellKind = 'bash') => ({
    paths: pathScope.validateHostShellExplicitPaths(command, workspace, policy, shellKind),
    risk: actionApproval.classifyActionRisk('bash', { command, cwd: workspace }, { workspaceDir: workspace, allowDirs: [] }),
  });

  for (const [name, command, shellKind] of [
    ['~/.agents/skills list', `ls "${agentsSkills}"`, 'bash'],
    ['Codex-home skills list', `ls "${codexSkills}"`, 'bash'],
    ['Apex skills list', `Get-ChildItem -LiteralPath "${apexSkills}"`, 'powershell'],
    ['skill file read', `cat "${join(agentsSkills, 'SKILL.md')}"`, 'bash'],
  ]) {
    const result = inspect(command, shellKind);
    expect(result.paths.ok && result.risk.tier !== 'C', `${name} is read-only allowed`, result);
  }

  const actualAgentsSkills = join(homedir(), '.agents', 'skills');
  const actualCodexSkills = join(process.env.APPDATA || '', 'Apex', 'codex-home', 'skills');
  const actualApexSkills = join(process.env.APPDATA || '', 'Apex', 'skills');
  const actualPolicy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [root],
    protectedRoots: [],
    skillsRoots: [actualAgentsSkills, actualCodexSkills, actualApexSkills],
  });
  for (const [name, command, shellKind] of [
    ['exact ~/.agents/skills command', `ls "${actualAgentsSkills.replace(/\\/g, '/')}"`, 'bash'],
    ['exact Codex-home skills command', `ls "${actualCodexSkills}"`, 'bash'],
    ['exact Apex skills command', `Get-ChildItem -LiteralPath "${actualApexSkills}"`, 'powershell'],
  ]) {
    const paths = pathScope.validateHostShellExplicitPaths(command, root, actualPolicy, shellKind);
    const risk = actionApproval.classifyActionRisk('bash', { command, cwd: root }, { workspaceDir: root, allowDirs: [] });
    expect(paths.ok && risk.tier !== 'C', `${name} is read-only allowed`, { paths, risk });
  }

  for (const [name, command, shellKind] of [
    ['redirect write into ~/.agents/skills', `echo x > "${join(agentsSkills, 'owned.txt')}"`, 'bash'],
    ['heredoc write into Codex-home skills', `cat > "${join(codexSkills, 'owned.txt')}" <<'EOF'\nx\nEOF`, 'bash'],
    ['append into Apex skills', `echo x >> "${join(apexSkills, 'SKILL.md')}"`, 'bash'],
    ['delete from ~/.agents/skills', `rm -rf "${agentsSkills}"`, 'bash'],
  ]) {
    const result = inspect(command, shellKind);
    expect(!result.paths.ok, `${name} remains path-denied`, result);
  }
  const directMutation = pathScope.resolveCanonicalMutationTarget(join(agentsSkills, 'owned.txt'), policy);
  expect(!directMutation.ok, 'skillsRoots never become direct mutation roots', directMutation);
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:shell-readroot-skills FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:shell-readroot-skills passed (${checks} checks)`);
