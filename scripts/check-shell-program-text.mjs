#!/usr/bin/env node
                                                                                     
                                                                     

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-program-text-'));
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
    build({
      entryPoints: [join(root, 'electron', 'pathScope.ts')],
      outfile: pathScopeOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
    build({
      entryPoints: [join(root, 'electron', 'actionApproval.ts')],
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
  const inspect = (command) => ({
    paths: pathScope.validateHostShellExplicitPaths(command, workspace, policy, 'bash'),
    risk: actionApproval.classifyActionRisk(
      'bash',
      { command, cwd: workspace },
      { workspaceDir: workspace, allowDirs: [] },
    ),
  });

  const benign = [
    String.raw`awk '/^## 5\\.|^## 5 |F0|F1|F2|F3|F4|F5/{f=1} f' README.md`,
    String.raw`gawk -F: '/^root/{print $1}' README.md`,
    String.raw`gawk -e '/^root/{print $1}' README.md`,
    String.raw`gawk --source='/^root/{print $1}' README.md`,
    String.raw`mawk -v marker=5 '/^## 5/{print}' README.md`,
    String.raw`sed -n '/^## 5/p' README.md`,
    String.raw`sed -e '/^## 5/p' README.md`,
    String.raw`sed --expression='/^## 5/p' README.md`,
    String.raw`perl -e '/^## 5/ and print' README.md`,
    String.raw`perl -ne '/^## 5/ and print' README.md`,
    String.raw`perl -pe '/^## 5/ and print' README.md`,
    String.raw`jq --raw-output '"/outside"' package.json`,
  ];
  for (const command of benign) {
    const result = inspect(command);
    expect(
      result.paths.ok && result.risk.tier !== 'C',
      `inline program text stays allowed: ${command}`,
      result,
    );
  }

  const realPathOperands = [
    String.raw`awk '{print}' /etc/passwd`,
    String.raw`gawk -F: '/^root/{print}' /etc/passwd`,
    String.raw`gawk -e '/^root/{print}' /etc/passwd`,
    String.raw`gawk --source='/^root/{print}' /etc/passwd`,
    String.raw`mawk -v marker=5 '/^## 5/{print}' /etc/passwd`,
    String.raw`sed -i 's/a/b/' /etc/hosts`,
    String.raw`sed -e '/^root/p' /etc/passwd`,
    String.raw`perl -ne '/^root/ and print' /etc/passwd`,
    String.raw`jq '"/etc/passwd"' /etc/passwd`,
    String.raw`awk -f /tmp/prog.awk /etc/passwd`,
    String.raw`gawk --file /tmp/prog.awk /etc/passwd`,
    String.raw`sed -f /tmp/prog.sed /etc/shadow`,
    String.raw`sed --file=/tmp/prog.sed /etc/shadow`,
    String.raw`jq -f /tmp/filter.jq /etc/passwd`,
    String.raw`jq --from-file /tmp/filter.jq /etc/passwd`,
  ];
  for (const command of realPathOperands) {
    const result = inspect(command);
    expect(!result.paths.ok, `real file operand remains scope-denied: ${command}`, result.paths);
  }

  const destructive = [
    String.raw`rm -rf /`,
    String.raw`cat /etc/passwd`,
    String.raw`echo x > /`,
    String.raw`del C:\\Windows\\x`,
  ];
  for (const command of destructive) {
    const result = inspect(command);
    expect(
      !result.paths.ok || result.risk.tier === 'C',
      `destructive/out-of-root command remains denied: ${command}`,
      result,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:shell-program-text FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:shell-program-text passed (${checks} checks)`);
