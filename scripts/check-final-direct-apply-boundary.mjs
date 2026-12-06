import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const publisher = read('scripts/publish-update.mjs');
const packager = read('scripts/publish-package.mjs');
const packageJson = JSON.parse(read('package.json'));
const memory = ['AGENTS.md', 'CODEX.md', 'CLAUDE.md'].map((name) => ({ name, text: read(name) }));
const { resolveLowImpactCommand } = await import(`${new URL('./run-low-impact.mjs', import.meta.url).href}?boundary=${Date.now()}`);

function aliasedLiveInstallMutations(source) {
  const sourceFile = ts.createSourceFile('publish-update.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const initializers = new Map();
  const destructiveAliases = new Set();
  const destructiveNames = new Set(['rmSync', 'renameSync', 'cpSync', 'copyFileSync', 'writeFileSync', 'mkdirSync']);
  const calls = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      initializers.set(node.name.text, node.initializer);
      if (ts.isPropertyAccessExpression(node.initializer) && destructiveNames.has(node.initializer.name.text)) {
        destructiveAliases.add(node.name.text);
      }
    }
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  const literal = (node) => ts.isStringLiteralLike(node) ? node.text.toLowerCase() : '';
  const resolvedLiteral = (node, seen = new Set()) => {
    const direct = literal(node);
    if (direct) return direct;
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return '';
      seen.add(node.text);
      return resolvedLiteral(initializers.get(node.text), seen);
    }
    if (ts.isParenthesizedExpression(node)) return resolvedLiteral(node.expression, seen);
    return '';
  };
  const hasProdRoot = (node, seen = new Set()) => {
    if (!node) return false;
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return false;
      seen.add(node.text);
      return hasProdRoot(initializers.get(node.text), seen);
    }
    if (resolvedLiteral(node, new Set(seen)) === 'prod') return true;
    if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.getText(sourceFile).toLowerCase().includes('prod');
    if (ts.isBinaryExpression(node)) return hasProdRoot(node.left, seen) || hasProdRoot(node.right, seen);
    if (ts.isCallExpression(node)) return node.arguments.some((argument) => hasProdRoot(argument, new Set(seen)));
    return false;
  };
  const hasLiveInstall = (node, seen = new Set()) => {
    if (!node) return false;
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return false;
      seen.add(node.text);
      return hasLiveInstall(initializers.get(node.text), seen);
    }
    const text = literal(node);
    if (text.includes('prod') && text.includes('apex-win32-x64')) return true;
    if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const template = node.getText(sourceFile).toLowerCase();
      return template.includes('prod') && template.includes('apex-win32-x64');
    }
    if (ts.isBinaryExpression(node)) {
      return hasLiveInstall(node.left, new Set(seen)) || hasLiveInstall(node.right, new Set(seen))
        || ((hasProdRoot(node.left) || hasProdRoot(node.right))
          && `${node.left.getText(sourceFile)}${node.right.getText(sourceFile)}`.toLowerCase().includes('apex-win32-x64'));
    }
    if (ts.isCallExpression(node)) {
      if (node.arguments.some((argument) => hasLiveInstall(argument, new Set(seen)))) return true;
      const hasInstallSegment = node.arguments.some((argument) => resolvedLiteral(argument) === 'apex-win32-x64');
      return hasInstallSegment && node.arguments.some((argument) => hasProdRoot(argument));
    }
    return false;
  };

  const failures = [];
  for (const call of calls) {
    const callee = call.expression;
    const destructive = ts.isPropertyAccessExpression(callee)
      ? destructiveNames.has(callee.name.text)
      : ts.isIdentifier(callee) && destructiveAliases.has(callee.text);
    if (destructive && call.arguments.some((argument) => hasLiveInstall(argument))) {
      failures.push(`publisher contains an aliased live-install mutation: ${call.getText(sourceFile).slice(0, 180)}`);
    }
  }
  return failures;
}

function boundaryFailures({ publisherSource = publisher, packagerSource = packager } = {}) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };

  need(
    /const transactionsRoot = releaseLayout\.transactionsRoot;[\s\S]{0,500}path\.join\(transactionsRoot, transactionId\)/.test(publisherSource),
    'publisher artifact must stay inside the immutable staged transaction root',
  );
  need(
    /CAB_PACKAGE_OUT:\s*stagingOut/.test(publisherSource),
    'publisher must pass only the staged transaction root to the packager',
  );
  need(
    /In the PROD app: About \/ Settings -> Check now -> Stage update -> Restart to update\./.test(publisherSource),
    'publisher must stop at the operator one-click handoff',
  );
  need(
    !/prepareExternalFirstHop\s*\(|launchExternalUpdateBootstrap\s*\(|writeExternalUpdateTransaction\s*\(/.test(publisherSource),
    'publisher must not arm or launch the production apply bootstrap',
  );
  need(
    !/path\.join\(releaseRoot,\s*['"]prod['"],\s*['"]Apex-win32-x64['"]\)/.test(publisherSource),
    'publisher must not address the live production install directory',
  );
  need(
    /const transactionRoot = path\.join\(releaseRoot, ['"]staged['"], ['"]transactions['"]\);/.test(packagerSource)
      && /stagingOut !== path\.resolve\(expectedOut\)/.test(packagerSource),
    'packager must fail closed outside the exact staged transaction directory',
  );
  failures.push(...aliasedLiveInstallMutations(publisherSource));
  return failures;
}

assert.deepEqual(boundaryFailures(), [], 'current publisher violates the updater-only boundary');
assert.equal(
  packageJson.scripts['publish:prod'],
  'node scripts/run-low-impact.mjs -- npm run internal:publish-prod',
  'publish:prod must route only to the transactional publisher',
);
assert.throws(
  () => resolveLowImpactCommand(
    ['npm', 'run', 'internal:package-dev'],
    { lifecycleEvent: 'package:prod', execPath: process.execPath, scriptsDir: path.join(root, 'scripts') },
  ),
  /package:prod.*disabled[\s\S]*publish:prod/i,
  'package:prod must fail closed and direct the operator to publish:prod',
);

for (const { name, text } of memory) {
  assert.match(text, /Check now\s*(?:->|→)\s*Stage update\s*(?:->|→)\s*Restart/i,
    `${name} must preserve the one-click update sequence`);
  assert.match(text, /Never (?:kill|stop|touch)[^\n]*(?:prod|bare)[^\n]*(?:Apex|process)|Never (?:kill|stop|touch)[^\n]*Apex[^\n]*(?:prod|bare)/i,
    `${name} must forbid direct production process handling`);
}

const mutants = [
  publisher.replace('path.join(transactionsRoot, transactionId)', "path.join(releaseRoot, 'prod', 'Apex-win32-x64')"),
  publisher.replace("console.log('In the PROD app: About / Settings -> Check now -> Stage update -> Restart to update.');", ''),
  `${publisher}\nprepareExternalFirstHop({});\n`,
  packager.replace("path.join(releaseRoot, 'staged', 'transactions')", "path.join(releaseRoot, 'prod')"),
  `${publisher}\nconst liveProdRoot = path.join(releaseRoot, 'prod');\n` +
    `fs.rmSync(path.join(liveProdRoot, 'Apex-win32-x64'), { recursive: true, force: true });\n`,
  `${publisher}\nconst prodSegment = 'prod';\nconst installSegment = 'Apex-win32-x64';\n` +
    `fs.rmSync(path.join(releaseRoot, prodSegment, installSegment), { recursive: true, force: true });\n`,
];
for (const [index, mutant] of mutants.entries()) {
  const result = index === 3
    ? boundaryFailures({ packagerSource: mutant })
    : boundaryFailures({ publisherSource: mutant });
  assert.ok(result.length > 0, `boundary mutant ${index + 1} survived`);
}

console.log(`check-final-direct-apply-boundary: PASS (publisher stages only, operator applies; ${mutants.length}/${mutants.length} mutants killed)`);
