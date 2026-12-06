#!/usr/bin/env node
                                                                              
                                                                                
                                                                           
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const pkgUrl = new URL('../package.json', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'));

function functionText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function executePolicy(source) {
  const fn = functionText(source, 'shouldEnforceRoeScope');
  if (!fn) return null;
  const js = ts.transpileModule(fn, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return Function('"use strict";\n' + js + '\nreturn shouldEnforceRoeScope;')();
}

function inspect(source, packageJson = pkg) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const policyText = functionText(source, 'shouldEnforceRoeScope');
  const verdictHelper = functionText(source, 'roeUrlScopeVerdictForSession');
  const budgetHelper = functionText(source, 'reserveRoeRequestBudget');
  let policy = null;
  try { policy = executePolicy(source); } catch {}
  need(!!policyText && typeof policy === 'function', 'session ROE activation policy must exist and execute');
  if (typeof policy === 'function') {
    need(policy('normal') === false, 'normal session must bypass workspace ROE state');
    need(policy('vantage') === false, 'vantage session must bypass workspace ROE state');
    need(policy('elxr') === true, 'ELXR-scoped session must enforce workspace ROE state');
  }
  const scopeAt = verdictHelper.indexOf('shouldEnforceRoeScope');
  const checkAt = verdictHelper.indexOf('isUrlInScope');
  need(scopeAt >= 0 && checkAt > scopeAt, 'URL verdict must gate isUrlInScope behind session scope');
  need(/configured:\s*false[\s\S]*?inScope:\s*true/.test(verdictHelper),
    'non-ROE sessions must receive an unconfigured/allowed verdict');
  need(/shouldEnforceRoeScope/.test(budgetHelper) && /return null/.test(budgetHelper) &&
       budgetHelper.indexOf('shouldEnforceRoeScope') < budgetHelper.indexOf('consumeScopeRequests'),
    'ROE request budget must bypass non-ROE sessions before consuming workspace state');

  const scopedCalls = source.match(/roeUrlScopeVerdictForSession\(sessionScope,\s*sessionId,/g) || [];
  need(scopedCalls.length >= 5,
    'http_request, replay, compare base+variants, and ghost_tab_create must use the session-bound verdict');
  const dispatchWithoutVerdictHelper = source.replace(verdictHelper, '');
  need(!/isUrlInScope\(readSessionWorkspaceDir\(sessionId\)/.test(dispatchWithoutVerdictHelper),
    'network dispatch must not read workspace ROE state directly');
  const ghostSchemaStart = source.indexOf("name: 'ghost_tab_create'");
  const ghostSchemaEnd = source.indexOf("name: 'x_search'", ghostSchemaStart);
  const ghostSchema = ghostSchemaStart >= 0 && ghostSchemaEnd > ghostSchemaStart
    ? source.slice(ghostSchemaStart, ghostSchemaEnd)
    : '';
  need(/allow_out_of_scope/.test(ghostSchema), 'ghost_tab_create must expose the scoped override used by its verdict gate');
  need(packageJson.scripts?.['check:roe-scope-session-bound'] === 'node scripts/check-roe-scope-session-bound.mjs',
    'package script check:roe-scope-session-bound must be registered');
  return failures;
}

const positive = inspect(main);
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive session-bound ROE contract');

const policySource = functionText(main, 'shouldEnforceRoeScope');
const mutations = [
  {
    name: 'normal sessions inherit ROE',
    source: main.replace(policySource, policySource.replace("return scope === 'elxr';", "return scope !== 'vantage';")),
    catches: (failures) => failures.some((f) => f.includes('normal session must bypass')),
  },
  {
    name: 'scoped sessions bypass ROE',
    source: main.replace(policySource, policySource.replace("return scope === 'elxr';", 'return false;')),
    catches: (failures) => failures.some((f) => f.includes('ELXR-scoped session must enforce')),
  },
  {
    name: 'http_request bypasses session verdict',
    source: main.replace('roeUrlScopeVerdictForSession(sessionScope, sessionId, url)', 'isUrlInScope(readSessionWorkspaceDir(sessionId) || undefined, url)'),
    catches: (failures) => failures.some((f) => f.includes('must not read workspace ROE state directly')),
  },
];

for (const mutation of mutations) {
  if (mutation.source === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = inspect(mutation.source);
  if (!mutation.catches(failures)) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

console.log('check-roe-scope-session-bound: PASS');
