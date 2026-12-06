#!/usr/bin/env node
                                                                                                
import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const main = readFileSync(mainPath, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-node-eval-readonly-'));
let failures = 0;

const expect = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}`);
    failures++;
  }
};

try {
  const helperStart = main.indexOf('function hostShellCommandForPathAnalysis(');
  const helperEnd = main.indexOf('\n// end hostShellCommandForPathAnalysis', helperStart);
  expect(helperStart >= 0 && helperEnd > helperStart, 'path-analysis helper exists in electron/main.ts');

  const boundaryStart = main.indexOf('function hostShellExecutionBoundaryError(');
  const boundaryEnd = main.indexOf('\nfunction hostShellTrustedRootsForSession(', boundaryStart);
  const boundary = boundaryStart >= 0 && boundaryEnd > boundaryStart
    ? main.slice(boundaryStart, boundaryEnd)
    : '';
  expect(
    /const pathAnalysisCommand = hostShellCommandForPathAnalysis\(command\)/.test(boundary)
      && /analyzeShellMutation\(pathAnalysisCommand\)/.test(boundary)
      && /validateHostShellExplicitPaths\(pathAnalysisCommand,/.test(boundary),
    'host boundary uses the sanitized command for mutation and explicit-path extraction',
  );

  if (helperStart >= 0 && helperEnd > helperStart) {
    const helperSource = main.slice(helperStart, helperEnd);
    const helperOut = join(tmp, 'helper.mjs');
    await build({
      stdin: {
        contents: `${helperSource}\nexport { hostShellCommandForPathAnalysis };\n`,
        resolveDir: join(root, 'electron'),
        sourcefile: 'host-shell-path-analysis.ts',
        loader: 'ts',
      },
      outfile: helperOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    const pathScopeOut = join(tmp, 'path-scope.mjs');
    await build({
      entryPoints: [join(root, 'electron', 'pathScope.ts')],
      outfile: pathScopeOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });

    const { hostShellCommandForPathAnalysis } = await import(pathToFileURL(helperOut).href);
    const {
      analyzeShellMutation,
      freezeCanonicalMutationPolicy,
      validateHostShellExplicitPaths,
    } = await import(pathToFileURL(pathScopeOut).href);

    const workspace = join(tmp, 'workspace');
    const outside = join(tmp, 'outside');
    mkdirSync(workspace, { recursive: true });
    mkdirSync(outside, { recursive: true });
    const outsideFile = join(outside, 'x');
    const policy = freezeCanonicalMutationPolicy({ trustedRoots: [workspace] });
    const inspect = (command) => {
      const sanitized = hostShellCommandForPathAnalysis(command);
      return {
        sanitized,
        mutation: analyzeShellMutation(sanitized),
        paths: validateHostShellExplicitPaths(sanitized, workspace, policy, 'bash'),
      };
    };

    for (const command of [
      `node -e "const p=require('./package.json'); console.log(p.version)"`,
      `node -p "require('./package.json').version"`,
      `node --eval "require('/etc/passwd')"`,
      `node --print "require('C:\\\\Windows\\\\System32\\\\x')"`,
      `node -r "${outsideFile}" -e "1"`,
      `node --require "${outsideFile}" --print "1"`,
      `node --import "${outsideFile}" --eval "1"`,
      `node --loader "${outsideFile}" --eval "1"`,
    ]) {
      const result = inspect(command);
      expect(!result.mutation.destructive, `read-only Node inline/module command has no mutation target: ${command}`);
      expect(result.paths.ok, `read-only Node inline/module command has no explicit-path denial: ${command}`);
    }

    const redirect = inspect(`node -e "1" > "${outsideFile}"`);
    expect(redirect.mutation.destructive, 'real redirection remains a destructive mutation');
    expect(
      redirect.mutation.targets.some((target) => target === outsideFile),
      'real redirection target survives sanitization',
    );
    expect(!redirect.paths.ok, 'real outside redirection remains denied by explicit-path validation');

    const scriptOperand = inspect(`node "${outsideFile}"`);
    expect(!scriptOperand.paths.ok, 'real Node script path operand remains scope-checked');

    const trailingOperand = inspect(`node -e "1" -- "${outsideFile}"`);
    expect(!trailingOperand.paths.ok, 'real path operand after inline source remains scope-checked');
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck:node-eval-readonly FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:node-eval-readonly passed');
