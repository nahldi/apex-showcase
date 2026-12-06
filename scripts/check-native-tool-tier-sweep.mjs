#!/usr/bin/env node
                                                                                       
import ts from 'typescript';
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-native-tier-sweep-'));
const cache = new Map();
const parsed = (file) => cache.get(file) || (cache.set(file, ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)), cache.get(file));
const declaration = (sf, name) => { let found; const walk = (node) => { if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) found = node.initializer; ts.forEachChild(node, walk); }; walk(sf); return found; };
const imported = (sf, name) => { for (const node of sf.statements) { if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue; const bindings = node.importClause?.namedBindings; if (!bindings || !ts.isNamedImports(bindings)) continue; for (const item of bindings.elements) if (item.name.text === name) return { specifier: node.moduleSpecifier.text, name: item.propertyName?.text || item.name.text }; } return null; };
const resolveModule = (file, specifier) => { const base = resolve(dirname(file), specifier.replace(/\.js$/, '')); for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) if (existsSync(candidate)) return candidate; throw new Error(`cannot resolve ${specifier}`); };

function registeredNames() {
  const names = [], unresolved = [];
  const visit = (expr, file, symbol) => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) return visit(expr.expression, file, symbol);
    if (!ts.isArrayLiteralExpression(expr)) return unresolved.push(`${symbol} not array`);
    for (const element of expr.elements) {
      if (ts.isObjectLiteralExpression(element)) {
        const prop = element.properties.find((p) => ts.isPropertyAssignment(p) && ((ts.isIdentifier(p.name) && p.name.text === 'name') || ts.isStringLiteral(p.name)));
        if (prop && ts.isPropertyAssignment(prop) && ts.isStringLiteralLike(prop.initializer)) names.push(prop.initializer.text); else unresolved.push(`${symbol} nonliteral name`);
      } else if (ts.isSpreadElement(element) && ts.isIdentifier(element.expression)) {
        const sf = parsed(file), local = declaration(sf, element.expression.text);
        if (local) visit(local, file, element.expression.text);
        else {
          const imp = imported(sf, element.expression.text);
          if (!imp) unresolved.push(`${symbol} unresolved spread`);
          else { const target = resolveModule(file, imp.specifier), init = declaration(parsed(target), imp.name); if (init) visit(init, target, imp.name); else unresolved.push(`${imp.name} missing`); }
        }
      } else unresolved.push(`${symbol} unsupported element`);
    }
  };
  const main = join(root, 'electron', 'main.ts');
  visit(declaration(parsed(main), 'TOOL_DEFS'), main, 'TOOL_DEFS');
  return { names, unresolved };
}

async function load(contents, label) {
  const outfile = join(tmp, `${label}.mjs`);
  await build({ stdin: { contents, sourcefile: 'actionApproval.ts', resolveDir: dirname(entry), loader: 'ts' }, outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${Math.random()}`);
}

function inspect(mod) {
  const failures = [], registry = registeredNames(), ctx = { workspaceDir: root, allowDirs: [] };
  const need = (ok, message, detail) => { if (!ok) failures.push(`${message}: ${JSON.stringify(detail)}`); };
  need(registry.unresolved.length === 0, 'TOOL_DEFS graph fully resolves', registry.unresolved);
  const unique = [...new Set(registry.names)];
                                                                            
  need(unique.length === 280 && unique.length === registry.names.length, 'all 280 native tools are enumerated once', { unique: unique.length, total: registry.names.length });
  const opaque = unique.filter((name) => mod.classifyActionRisk(name, {}, ctx).reasons.includes('unknown/opaque tool: no capability metadata (fail-closed default)'));
  need(opaque.length === 0, 'no native tool reaches opaque default', opaque);
  const risk = (name, args) => mod.classifyActionRisk(name, args, ctx);
  const isRead = (value) => value.tier === 'A' && value.blastRadius === 'none' && value.reversible === true;
  need(isRead(risk('app_diagnostics', {})), 'app_diagnostics is pure read', risk('app_diagnostics', {}));
  need(isRead(risk('context_receipt_read', {})), 'context_receipt_read is pure read', risk('context_receipt_read', {}));
  const sandboxReset = risk('sandbox_reset', {});
  need(sandboxReset.tier === 'B' && sandboxReset.blastRadius === 'repo-remote' && sandboxReset.reversible === false,
    'sandbox_reset is a gated external mutation', sandboxReset);
  need(isRead(risk('mobile_mirror', { action: 'status' })), 'mobile_mirror status is pure read', risk('mobile_mirror', { action: 'status' }));
  need(isRead(risk('request_capture', { action: 'status' })), 'request_capture status is pure read', risk('request_capture', { action: 'status' }));
  need(isRead(risk('request_capture', { action: 'list' })), 'request_capture list is pure read', risk('request_capture', { action: 'list' }));
  for (const action of ['start', 'stop']) need(risk('request_capture', { action }).tier === 'B', `request_capture ${action} mutates capture state`, risk('request_capture', { action }));
  const har = risk('request_capture', { action: 'har' });
  need(har.tier === 'A' && har.blastRadius === 'workspace' && har.reversible === true, 'request_capture har is workspace write', har);
  return failures;
}

let mutationCount = 0;
try {
  const failures = inspect(await load(source, 'real'));
  if (failures.length) { failures.forEach((failure) => console.error('FAIL:', failure)); process.exitCode = 1; }
  else {
    const mutations = [
      ['native capability removed', "sandbox_status: 'readonly'", "sandbox_status_removed: 'readonly'"],
      ['receipt read mislabeled mutating', "context_receipt_read: 'readonly'", "context_receipt_read: 'external-mutation'"],
      ['sandbox reset mislabeled read', "sandbox_reset: 'external-mutation'", "sandbox_reset: 'readonly'"],
      ['mobile status read removed', "mobile_mirror: { arg: 'action', reads: ['status'] }", "mobile_mirror: { arg: 'action', reads: [] }"],
      ['capture mutation mislabeled', "return mk('B', 'local', true, `request_capture: ${act}`);", "return mk('A', 'none', true, `request_capture: ${act}`);"],
    ];
    for (const [label, anchor, replacement] of mutations) {
      const mutant = source.replace(anchor, replacement);
      if (mutant === source) throw new Error(`mutation anchor drifted: ${label}`);
      if (!inspect(await load(mutant, `mutant-${mutationCount}`)).length) throw new Error(`mutation escaped: ${label}`);
      mutationCount++;
    }
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
if (process.exitCode) process.exit(process.exitCode);
console.log(`check-native-tool-tier-sweep: PASS (${mutationCount} mutation teeth bite)`);
