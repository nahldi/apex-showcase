#!/usr/bin/env node
                                                                                   

import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = join(root, '.apex-artifacts', 'check-recon-read-tier');
mkdirSync(artifactDir, { recursive: true });
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8');

let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);
const expect = (condition, message) => condition ? ok(message) : fail(message);

async function bundleImport(label, mutate) {
  const contents = mutate ? mutate(source) : source;
  if (mutate && contents === source) throw new Error(`mutation ${label} did not change actionApproval.ts`);
  const outfile = join(artifactDir, `${label}.mjs`);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins: [{
      name: 'action-approval-mutation',
      setup(buildApi) {
        buildApi.onLoad({ filter: /actionApproval\.ts$/ }, () => ({ contents, loader: 'ts', resolveDir: dirname(entry) }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href + `?v=${Date.now()}-${Math.random()}`);
}

function corpus(mod, quiet = false) {
  const local = [];
  const note = (message) => { if (!quiet) ok(message); };
  const check = (condition, message) => condition ? note(message) : local.push(message);
  const ctx = { workspaceDir: root, allowDirs: [], homeDir: join(root, '.apex-artifacts', 'fake-home') };
  const classify = (command) => mod.classifyActionRisk('bash', { command, cwd: root }, ctx);

  const reads = [
    "sed -n '55,90p' src/components/NotificationsModal.tsx",
    "sed -n '55,60p;70,75p' src/components/NotificationsModal.tsx",
    "sed -n '55,60p' src/components/NotificationsModal.tsx; head -n 8 package.json",
    "head -n 8 package.json && tail -n 8 package.json",
    "cat package.json; grep -n 'Apex' package.json && stat package.json",
    "echo 'literal verifier-free read'",
    'head -n 8 package.json',
    'tail -n 8 package.json',
    'wc -l package.json',
    'cat package.json',
    'grep -n "Apex" package.json',
    'ls src/components',
    'file package.json',
    'stat package.json',
    'git status --short',
    'git log -n 2 --oneline',
    'git diff -- package.json',
    'git show --stat HEAD',
  ];
  let verifierCalls = 0;
  for (const command of reads) {
    const risk = classify(command);
    if (risk.tier !== 'A') verifierCalls++;
    check(
      risk.tier === 'A' && risk.blastRadius === 'none' && risk.reversible === true,
      `Tier A local read: ${command} (got ${JSON.stringify(risk)})`,
    );
  }
  check(verifierCalls === 0, `local read corpus makes zero verifier round trips (got ${verifierCalls})`);

  const gated = [
    'cat package.json > .apex-artifacts/read-copy.txt',
    'cat package.json | rm .apex-artifacts/read-copy.txt',
    'cat $(pwd)/package.json',
    `cat "${join(dirname(root), 'outside-workspace.txt')}"`,
    'curl https://example.com',
    "sed -i 's/Apex/Other/' package.json",
    'git diff --output=.apex-artifacts/diff.txt',
    'git show --ext-diff HEAD',
    'echo $APPDATA',
    'echo *.json',
    'npm run check:attachment-contract',
    'npm test',
  ];
  for (const command of gated) {
    const risk = classify(command);
    check(risk.tier !== 'A', `mutating/network/dynamic/out-of-workspace variant stays gated: ${command} -> ${risk.tier}`);
  }

  const artifactCleanup = classify('rm -f .apex-artifacts/scratch.txt');
  check(
    artifactCleanup.tier === 'A' && artifactCleanup.blastRadius === 'workspace' && artifactCleanup.reversible === true,
    `single disposable artifact cleanup is Tier A (got ${JSON.stringify(artifactCleanup)})`,
  );
  for (const command of [
    'rm -rf .apex-artifacts/check-recon-read-tier',
    'rm -f .apex-artifacts/*.txt',
    'rm -f .apex-artifacts/a.txt .apex-artifacts/b.txt',
    'rm -f package.json',
    'rm -f .apex-artifacts/check-recon-read-tier',
    'rm -f .apex-artifacts/scratch.txt && echo cleaned',
  ]) {
    const risk = classify(command);
    check(risk.tier !== 'A', `recursive/glob/multi/durable/directory/chained cleanup stays gated: ${command} -> ${risk.tier}`);
  }

  const artifactUndo = mod.classifyActionRisk(
    'undo_file_edit',
    { path: join(root, '.apex-artifacts', 'scratch.txt') },
    ctx,
  );
  check(
    artifactUndo.tier === 'A' && artifactUndo.blastRadius === 'workspace' && artifactUndo.reversible === true,
    `explicit disposable artifact undo is Tier A (got ${JSON.stringify(artifactUndo)})`,
  );
  for (const path of [
    join(root, 'src', 'components', 'NotificationsModal.tsx'),
    join(root, '.agent', 'STATE.md'),
    join(root, 'release', 'prod', 'Apex-win32-x64', 'Apex.exe'),
  ]) {
    const risk = mod.classifyActionRisk('undo_file_edit', { path }, ctx);
    check(risk.tier === 'B', `undo of durable/tracked file remains Tier B: ${path} -> ${risk.tier}`);
  }
  const implicitUndo = mod.classifyActionRisk('undo_file_edit', {}, ctx);
  check(implicitUndo.tier === 'B', `implicit undo remains Tier B (got ${implicitUndo.tier})`);

  return local;
}

try {
  const real = await bundleImport('real');
  for (const message of corpus(real)) fail(message);

  const noNumericSed = await bundleImport('mut-no-numeric-sed', (text) =>
    text.replace(
      'if (!isProvablyReadOnlySedPrintProgram(program)) return null;',
      'if (true) return null;',
    ));
  const sedMutationFailures = corpus(noNumericSed, true);
  expect(sedMutationFailures.length > 0, 'mutation tooth: removing numeric sed recognition breaks the oracle');

  const noScope = await bundleImport('mut-no-read-scope', (text) =>
    text.replace(
      'if (!explicitReadPathsInsideScope(cmd, cwd, ctx)) return { safe: false, writes: false };',
      'if (false) return { safe: false, writes: false };',
    ));
  const scopeMutationFailures = corpus(noScope, true);
  expect(scopeMutationFailures.length > 0, 'mutation tooth: bypassing read containment breaks the oracle');

  if (failures) {
    console.error(`check-recon-read-tier: ${failures} failure(s)`);
    process.exitCode = 1;
  } else {
    console.log('check-recon-read-tier: PASS');
  }
} finally {
  rmSync(artifactDir, { recursive: true, force: true });
}
