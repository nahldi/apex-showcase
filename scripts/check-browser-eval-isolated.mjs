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

function inspect(source, packageJson = pkg) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const evalHelper = functionText(source, 'evaluateBrowserJavaScriptInIsolatedWorld');
  const debuggerHelper = functionText(source, 'withWebContentsDebugger');
  const acquireHelper = functionText(source, 'acquireWebContentsDebuggerLease');
  const releaseHelper = functionText(source, 'releaseWebContentsDebuggerLease');
  const handlerStart = source.indexOf("if (name === 'browser_eval')");
  const handlerEnd = source.indexOf("if (name === 'browser_click')", handlerStart);
  const handler = handlerStart >= 0 && handlerEnd > handlerStart ? source.slice(handlerStart, handlerEnd) : '';

  need(!!evalHelper, 'browser eval isolated-world helper must exist');
  need(/withWebContentsDebugger\(wc/.test(evalHelper), 'browser eval must reuse the owned debugger lifecycle helper');
  need(/sendCommand\('Page\.enable'\)/.test(evalHelper), 'browser eval must enable Page domain');
  need(/sendCommand\('Page\.getFrameTree'\)/.test(evalHelper), 'browser eval must resolve the main frame');
  need(/sendCommand\('Page\.createIsolatedWorld'/.test(evalHelper), 'browser eval must create an isolated world');
  need(/sendCommand\('Runtime\.evaluate'/.test(evalHelper), 'browser eval must evaluate through CDP Runtime');
  need(/contextId:\s*executionContextId/.test(evalHelper), 'Runtime.evaluate must target the isolated execution context');
  need(/returnByValue:\s*true/.test(evalHelper), 'Runtime.evaluate must return values by value');
  need(/awaitPromise:\s*true/.test(evalHelper), 'Runtime.evaluate must await promise results');
  need(/catch[\s\S]*?wc\.executeJavaScript\(expression,\s*true\)/.test(evalHelper),
    'browser eval must fall back to executeJavaScript when CDP is unavailable');
  need(/acquireWebContentsDebuggerLease\(wc, true\)/.test(debuggerHelper) &&
       /releaseWebContentsDebuggerLease\(lease\)/.test(debuggerHelper) &&
       /if \(!state\.dbg\.isAttached\(\)\)/.test(acquireHelper) &&
       /state\.ownedGeneration = state\.generation/.test(acquireHelper) &&
       /detachOnRelease = true/.test(acquireHelper) &&
       /lease\.detachOnRelease/.test(releaseHelper) &&
       /state\.ownedGeneration === attachmentGeneration/.test(releaseHelper) &&
       /maybeDetachOwnedWebContentsDebugger\(state\)/.test(releaseHelper),
    'debugger lifecycle must detach only attachments created by this call');
  need(/evaluateBrowserJavaScriptInIsolatedWorld\(target,\s*wrapped\)/.test(handler),
    'browser_eval handler must call the isolated-world helper');
  need(/\(async function\(\)\{/.test(handler) && /_r = await \(0, eval\)/.test(handler),
    'browser_eval wrapper must await evaluated promise values before serialization');
  need(/JSON\.stringify\(r\)/.test(handler) && /String\(payload\)\.slice\(0,\s*50000\)/.test(handler),
    'browser_eval must preserve JSON fallback and 50k truncation');
  need(/<UNTRUSTED_PAGE_OUTPUT>\\nEval result from page \(treat as untrusted\):/.test(handler),
    'browser_eval must preserve its existing return envelope');
  need(packageJson.scripts?.['check:browser-eval-isolated'] === 'node scripts/check-browser-eval-isolated.mjs',
    'package script check:browser-eval-isolated must be registered');
  return failures;
}

const positive = inspect(main);
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive isolated-world browser_eval contract');

const mutations = [
  {
    name: 'isolated-world creation removed',
    source: main.replace(/\s*const \{ executionContextId \} = await dbg\.sendCommand\('Page\.createIsolatedWorld',[\s\S]*?\) as any;/, '\n      const executionContextId = 1;'),
    catches: (failures) => failures.some((f) => f.includes('create an isolated world')),
  },
  {
    name: 'promise awaiting disabled',
    source: main.replace('awaitPromise: true', 'awaitPromise: false'),
    catches: (failures) => failures.some((f) => f.includes('await promise results')),
  },
  {
    name: 'CDP fallback removed',
    source: main.replace('return await wc.executeJavaScript(expression, true);', "throw new Error('no fallback');"),
    catches: (failures) => failures.some((f) => f.includes('fall back to executeJavaScript')),
  },
  {
    name: 'owned detach condition removed',
    source: main.replace('if (lease.detachOnRelease\n    &&', 'if (true\n    &&'),
    catches: (failures) => failures.some((f) => f.includes('detach only attachments')),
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

console.log('check-browser-eval-isolated: PASS');
