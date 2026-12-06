#!/usr/bin/env node
                                                                               
                                                                            
                                                                             

import ts from 'typescript';
import { build } from 'esbuild';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-tool-capability-'));
const approvalFile = join(root, 'electron', 'actionApproval.ts');
const OPAQUE = 'unknown/opaque tool: no capability metadata (fail-closed default)';
const CTX = { workspaceDir: root, allowDirs: [] };
const RAW_METADATA_REPAIRS = Object.freeze({
  apex_request: 'external-mutation',
  apex_todo: 'external-mutation',
  brain: 'process-launch',
  error_log: 'external-mutation',
  message_subagent: 'readonly',
  skill_install: 'external-mutation',
  spawn_subagent: 'readonly',
  spawn_subagents: 'readonly',
});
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

const sourceCache = new Map();
const parsed = (file) => {
  if (sourceCache.has(file)) return sourceCache.get(file);
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  sourceCache.set(file, sf);
  return sf;
};
const resolveModule = (fromFile, specifier) => {
  const base = resolve(dirname(fromFile), specifier.replace(/\.js$/, ''));
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`cannot resolve ${specifier} from ${fromFile}`);
};
const findDeclaration = (sf, symbol) => {
  let found;
  const walk = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === symbol) {
      found = node.initializer;
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return found;
};
const findImport = (sf, symbol) => {
  for (const node of sf.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const bindings = node.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const specifier of bindings.elements) {
      if (specifier.name.text === symbol) {
        return {
          module: node.moduleSpecifier.text,
          imported: specifier.propertyName?.text || specifier.name.text,
        };
      }
    }
  }
  return null;
};

function registeredToolNames() {
  const names = [];
  const unresolved = [];
  const visit = (expression, file, symbol) => {
    const sf = parsed(file);
    if (
      ts.isParenthesizedExpression(expression)
      || ts.isAsExpression(expression)
      || ts.isTypeAssertionExpression(expression)
      || ts.isSatisfiesExpression(expression)
    ) {
      visit(expression.expression, file, symbol);
      return;
    }
    if (!ts.isArrayLiteralExpression(expression)) {
      unresolved.push(`${file}:${symbol} is ${ts.SyntaxKind[expression.kind]}`);
      return;
    }
    for (const element of expression.elements) {
      if (ts.isObjectLiteralExpression(element)) {
        const property = element.properties.find((candidate) =>
          ts.isPropertyAssignment(candidate)
          && ((ts.isIdentifier(candidate.name) && candidate.name.text === 'name')
            || (ts.isStringLiteral(candidate.name) && candidate.name.text === 'name')));
        if (!property || !ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer)) {
          unresolved.push(`${file}:${symbol} has a tool object without a literal name`);
        } else {
          names.push(property.initializer.text);
        }
        continue;
      }
      if (ts.isSpreadElement(element) && ts.isIdentifier(element.expression)) {
        const spread = element.expression.text;
        const local = findDeclaration(sf, spread);
        if (local) {
          visit(local, file, spread);
          continue;
        }
        const imported = findImport(sf, spread);
        if (!imported) {
          unresolved.push(`${file}:${symbol} has unresolved spread ${spread}`);
          continue;
        }
        const target = resolveModule(file, imported.module);
        const initializer = findDeclaration(parsed(target), imported.imported);
        if (!initializer) unresolved.push(`${target} does not declare ${imported.imported}`);
        else visit(initializer, target, imported.imported);
        continue;
      }
      unresolved.push(`${file}:${symbol} has unsupported ${ts.SyntaxKind[element.kind]}`);
    }
  };

  const main = join(root, 'electron', 'main.ts');
  const initializer = findDeclaration(parsed(main), 'TOOL_DEFS');
  if (!initializer) unresolved.push('electron/main.ts does not declare TOOL_DEFS');
  else visit(initializer, main, 'TOOL_DEFS');
  return { names, unresolved };
}

async function bundleApproval(source, tag) {
  const outfile = join(tmp, `actionApproval-${tag}.mjs`);
  await build({
    stdin: {
      contents: source,
      sourcefile: 'actionApproval.ts',
      resolveDir: join(root, 'electron'),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${Math.random()}`);
}

const risk = (mod, name, input = {}) => mod.classifyActionRisk(name, input, CTX);
const isRead = (value) => value.tier === 'A' && value.blastRadius === 'none' && value.reversible === true;
const isGated = (value) => value.tier === 'B' || value.tier === 'C';

try {
  const registry = registeredToolNames();
  expect(registry.unresolved.length === 0, 'real TOOL_DEFS registry resolves every imported spread', registry.unresolved);
  const unique = [...new Set(registry.names)].sort();
  expect(unique.length >= 250, `registry scrape has full scale (${unique.length} unique tools)`);
  expect(unique.length === registry.names.length, 'registered native tool names are unique');

  const source = readFileSync(approvalFile, 'utf8');
  const mod = await bundleApproval(source, 'real');
  const rawCapabilityNames = new Set(Object.keys(mod.TOOL_CAPABILITY));
  const rawGaps = unique.filter((name) => !rawCapabilityNames.has(name));
  console.log(`  raw capability metadata gaps: ${rawGaps.length}`);
  if (rawGaps.length) console.log(`  raw gap list: ${JSON.stringify(rawGaps)}`);
  expect(rawGaps.length === 0, 'every registered tool has a top-level TOOL_CAPABILITY entry', rawGaps);
  for (const [name, capability] of Object.entries(RAW_METADATA_REPAIRS)) {
    expect(
      mod.TOOL_CAPABILITY[name] === capability,
      `${name} has its narrow explicit base capability (${capability})`,
      mod.TOOL_CAPABILITY[name],
    );
  }
  const gaps = [];
  for (const name of unique) {
    const value = risk(mod, name);
    if (value.reasons.includes(OPAQUE)) gaps.push(name);
  }
  console.log(`  registry: ${unique.length} tools; opaque capability gaps: ${gaps.length}`);
  if (gaps.length) console.log(`  actual gap list: ${JSON.stringify(gaps)}`);
  expect(gaps.length === 0, 'every registered tool avoids the unknown/opaque branch', gaps);

  const synthetic = risk(mod, '__synthetic_unregistered_tool__');
  expect(
    synthetic.tier === 'B' && synthetic.blastRadius === 'unknown' && synthetic.reasons.includes(OPAQUE),
    'synthetic unknown tool still fails closed at B/unknown',
    synthetic,
  );

  const readonlyCases = [
    ['bounty_finding_list', {}], ['lab_list', {}], ['spillage_scan', {}],
    ['scope_guard_get', {}], ['scope_check', {}], ['cloud_audit', {}],
    ['scope_lint', {}], ['secrets_scan', {}],
    ['elxr_analytics', {}], ['elxr_dashboard', {}], ['elxr_ev_rank', {}],
    ['elxr_lint', {}], ['elxr_gate', {}], ['elxr_labspec', {}], ['elxr_vendor', {}],
    ['elxr_db', { action: 'get' }], ['elxr_db', { action: 'query' }], ['elxr_db', { action: 'view' }],
    ['elxr_ledger', { action: 'list' }], ['elxr_ledger', { action: 'reconcile' }],
    ['elxr_panel', { action: 'get' }],
    ['elxr_audit', { action: 'query' }], ['elxr_audit', { action: 'export' }], ['elxr_audit', { action: 'stats' }],
    ['elxr_cloud_lab', { action: 'status' }],
    ['elxr_cost', { action: 'report' }], ['elxr_cost', { action: 'by_finding' }],
    ['elxr_email', { action: 'status' }], ['elxr_email', { action: 'list' }], ['elxr_email', { action: 'read' }],
    ['elxr_firehose', { action: 'seen' }], ['elxr_inbox', { action: 'parse' }],
    ['elxr_intel', { action: 'get' }], ['elxr_intel', { action: 'list' }],
    ['elxr_learn', { action: 'get_priors' }], ['elxr_learn', { action: 'report' }],
    ['elxr_orchestrate', { action: 'status' }], ['elxr_payability', { action: 'list' }],
    ['elxr_payments', { action: 'landed_feed' }], ['elxr_payments', { action: 'reconcile' }],
    ['elxr_pgp', { action: 'status' }],
    ['elxr_platform', { action: 'status' }], ['elxr_platform', { action: 'programs' }],
    ['elxr_platform', { action: 'submissions' }], ['elxr_platform', { action: 'get' }],
    ['elxr_session_health', { action: 'status' }], ['elxr_shadow', { action: 'report' }],
    ['elxr_verify', { action: 'status' }],
    ['trading_portfolio', {}], ['trading_market', {}], ['trading_screener', {}],
    ['trading_backtest', { action: 'strategies' }], ['trading_health', {}],
    ['trading_watchlist', { action: 'list' }], ['trading_watchlist', { action: 'quotes' }],
    ['trading_signals', { action: 'feed' }], ['trading_signals', { action: 'hot' }],
    ['trading_alerts', { action: 'list' }], ['trading_alerts', { action: 'notifications' }],
    ['trading_scoreboard', { action: 'get' }], ['trading_desk', { action: 'get' }],
  ];
  for (const [name, input] of readonlyCases) {
    const value = risk(mod, name, input);
    expect(isRead(value), `read-only ${name} ${JSON.stringify(input)} -> A/none/reversible`, value);
  }

  const highRiskCases = [
    ['trading_trade', { side: 'buy', symbol: 'AAPL', quantity: 1 }],
    ['sandbox_run', {}], ['lab_exec', { lab_id: 'x', command: 'true' }],
    ['runtime_deps', { image: 'node:22' }], ['trading_backtest', { action: 'run_custom', code: 'buy()' }],
    ['race', { method: 'POST' }],
    ['scope_guard_clear', {}], ['elxr_daemon', { action: 'tick' }],
    ['elxr_cloud_lab', { action: 'run' }], ['elxr_email', { action: 'send' }],
    ['elxr_platform', { action: 'submit' }], ['elxr_pgp', { action: 'keygen' }],
    ['elxr_payments', { action: 'record_receipt' }],
    ['trading_watchlist', { action: 'add' }], ['trading_signals', { action: 'refresh' }],
    ['trading_alerts', { action: 'create' }], ['trading_scoreboard', { action: 'record_prediction' }],
    ['trading_desk', { action: 'set' }],
  ];
  for (const [name, input] of highRiskCases) {
    const value = risk(mod, name, input);
    expect(isGated(value), `money/exec/credential/mutating ${name} stays Tier B-or-C`, value);
  }

  const downgraded = source.replace("trading_trade: 'external-mutation'", "trading_trade: 'readonly'");
  expect(downgraded !== source, 'money-moving mutation anchor applies');
  if (downgraded !== source) {
    const bad = await bundleApproval(downgraded, 'money-downgrade');
    const value = risk(bad, 'trading_trade', { side: 'buy', symbol: 'AAPL', quantity: 1 });
    expect(!isGated(value), 'MUTATION caught: downgrading trading_trade would fail the high-risk corpus', value);
  }

  const uncovered = source.replace("secrets_scan: 'readonly'", "secrets_scan_removed: 'readonly'");
  expect(uncovered !== source, 'coverage mutation anchor applies');
  if (uncovered !== source) {
    const bad = await bundleApproval(uncovered, 'coverage-gap');
    const value = risk(bad, 'secrets_scan', {});
    expect(value.reasons.includes(OPAQUE), 'MUTATION caught: removing one capability reopens the opaque gap', value);
  }

  for (const [name, capability] of Object.entries(RAW_METADATA_REPAIRS)) {
    const anchor = `${name}: '${capability}'`;
    const removed = source.replace(anchor, `${name}_metadata_removed: '${capability}'`);
    expect(removed !== source, `raw metadata mutation anchor applies for ${name}`);
    if (removed === source) continue;
    const bad = await bundleApproval(removed, `raw-gap-${name}`);
    const mutationRawGaps = unique.filter((registered) => !Object.hasOwn(bad.TOOL_CAPABILITY, registered));
    expect(
      mutationRawGaps.length === 1 && mutationRawGaps[0] === name,
      `MUTATION caught: removing ${name} creates exactly its raw metadata gap`,
      mutationRawGaps,
    );
    const value = risk(bad, name);
    expect(
      !value.reasons.includes(OPAQUE),
      `${name} keeps its dedicated functional classification when raw metadata is mutation-killed`,
      value,
    );
  }
} catch (error) {
  failures++;
  console.error(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:tool-capability-coverage FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:tool-capability-coverage passed (${checks} checks; mutation teeth caught)`);
