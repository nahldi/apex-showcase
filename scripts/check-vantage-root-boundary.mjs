import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SOURCE_FILES = {
  app: 'src/App.tsx',
  main: 'electron/main.ts',
  vantage: 'electron/vantage.ts',
};

const snapshot = Object.fromEntries(
  Object.entries(SOURCE_FILES).map(([key, file]) => [key, fs.readFileSync(file, 'utf8')]),
);

function runtimeSources(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...runtimeSources(file));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) found.push([file, fs.readFileSync(file, 'utf8')]);
  }
  return found;
}
snapshot.runtime = [...runtimeSources('src'), ...runtimeSources('electron')];

function failures(source) {
  const errors = [];
  const siblingBinding = /appView === 'vantage'[\s\S]{0,180}?joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'tradingterm'\)[\s\S]{0,180}?joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'ElxrSolutions'\)/;

  for (const [file, text] of source.runtime) {
    if (/claudeappbeter[^\n;]{0,240}tradingterm/i.test(text)
        || /joinWorkspacePath\((?:apexWorkspace|DEVELOP_APEX_CWD), ['"]tradingterm['"]\)/.test(text)) {
      errors.push(`${file} joins the Apex workspace to tradingterm`);
    }
  }
  if (!siblingBinding.test(source.app)) {
    errors.push('src/App.tsx must bind VANTAGE to the sibling of the Apex workspace');
  }
  if (/joinWorkspacePath\(apexWorkspace, ['"]tradingterm['"]\)/.test(source.app)) {
    errors.push('src/App.tsx reintroduced tradingterm inside the Apex workspace');
  }
  if (/path\.join\([^;\n]*['"]claudeappbeter['"][^;\n]*['"]tradingterm['"]/.test(source.main)) {
    errors.push('electron/main.ts reintroduced the claudeappbeter/tradingterm nesting');
  }
  if (!/VANTAGE_DEFAULT_WORKSPACE_DIR\s*=\s*path\.join\(os\.homedir\(\), ['"]Desktop['"], ['"]projects['"], ['"]tradingterm['"]\)/.test(source.main)) {
    errors.push('electron/main.ts must default VANTAGE to the home-relative sibling project');
  }
  if (!/\bsetVantageRoot\b[\s\S]*?from ['"]\.\/vantage\.js['"]/.test(source.main)
      || !/setVantageRoot\(VANTAGE_DEFAULT_WORKSPACE_DIR\)/.test(source.main)) {
    errors.push('electron/main.ts must configure the sibling root through setVantageRoot');
  }
  if (/path\.join\(resolveRoot\(\), ['"]tradingterm['"]/.test(source.vantage)) {
    errors.push('electron/vantage.ts treats the configured project root as Apex instead of VANTAGE');
  }
  if (!/export function setVantageRoot\(dir: string\): void/.test(source.vantage)) {
    errors.push('electron/vantage.ts must export setVantageRoot(dir: string): void');
  }
  if (!/function hasBackend\(dir: string\): boolean[\s\S]{0,180}?path\.join\(dir, ['"]backend['"]\)/.test(source.vantage)) {
    errors.push('electron/vantage.ts must validate backend/ under the configured VANTAGE root');
  }
  if (!/function backendDir\(\): string[\s\S]{0,100}?path\.join\(resolveRoot\(\), ['"]backend['"]\)/.test(source.vantage)) {
    errors.push('electron/vantage.ts must launch from <configured VANTAGE root>/backend');
  }

  const resolverStart = source.vantage.indexOf('function resolveRoot(): string');
  const resolverEnd = source.vantage.indexOf('\nfunction backendDir()', resolverStart);
  if (resolverStart === -1 || resolverEnd === -1) {
    errors.push('electron/vantage.ts resolveRoot region is missing');
  } else {
    const resolver = source.vantage.slice(resolverStart, resolverEnd);
    const configuredBranch = resolver.match(/if \(rootOverride\) \{([\s\S]*?)\n  \}/)?.[1] ?? '';
    if (!/hasBackend\(rootOverride\)[\s\S]*return rootOverride/.test(configuredBranch)) {
      errors.push('resolveRoot must prefer a valid configured root');
    }
    if (!/throw new Error\([\s\S]*configured[\s\S]*backend\//i.test(configuredBranch)) {
      errors.push('resolveRoot must fail actionably when the configured root lacks backend/');
    }
    if (resolver.indexOf('const starts =') < resolver.indexOf('if (rootOverride)')) {
      errors.push('walk-up discovery must run only after the configured-root branch');
    }
  }

  return errors;
}

const errors = failures(snapshot);
if (errors.length) {
  for (const error of errors) console.error(`check-vantage-root-boundary: FAIL — ${error}`);
  process.exit(1);
}

const mutants = [
  [
    'renderer child binding',
    'app',
    "joinWorkspacePath(parentWorkspacePath(apexWorkspace), 'tradingterm')",
    "joinWorkspacePath(apexWorkspace, 'tradingterm')",
  ],
  [
    'backend nested under configured root',
    'vantage',
    "path.join(resolveRoot(), 'backend')",
    "path.join(resolveRoot(), 'tradingterm', 'backend')",
  ],
  [
    'configured-root export removed',
    'vantage',
    'export function setVantageRoot(dir: string): void',
    'function setVantageRoot(dir: string): void',
  ],
  [
    'configured-root priority removed',
    'vantage',
    'if (rootOverride) {',
    'if (false && rootOverride) {',
  ],
];

for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (failures(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
const mainNestingMutant = {
  ...snapshot,
  main: snapshot.main + "\nconst boundaryMutant = path.join(os.homedir(), 'Desktop', 'projects', 'claudeappbeter', 'tradingterm');\n",
};
if (failures(mainNestingMutant).length === 0) throw new Error('mutation survived: main nested default');

const missingRoot = path.join(os.tmpdir(), `apex-vantage-project-absent-${process.pid}-${Date.now()}`);
if (fs.existsSync(missingRoot)) throw new Error(`absence probe unexpectedly exists: ${missingRoot}`);
const dependentGuards = [
  'scripts/check-python-dependencies.mjs',
  'scripts/check-vantage-frontend-dependencies.mjs',
  'scripts/check-vantage-backend-ownership.mjs',
];
for (const guard of dependentGuards) {
  const result = spawnSync(process.execPath, [guard], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, VANTAGE_PROJECT_ROOT: missingRoot },
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.status !== 0 || !output.includes(`skipped: VANTAGE project not present at ${missingRoot}`)) {
    throw new Error(`${guard} did not skip a missing VANTAGE root cleanly (exit ${result.status}): ${output.trim()}`);
  }
}

console.log(`check-vantage-root-boundary: OK (${mutants.length + 1} boundary mutants killed; missing-project skips verified)`);
