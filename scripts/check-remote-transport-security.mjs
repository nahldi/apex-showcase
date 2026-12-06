                                                                      
                                                                           
                                                                    
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => {
  console.error(`check:remote-transport-security FAIL: ${message}`);
  process.exit(1);
};

function extractFunction(text, name) {
  const tree = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = text.slice(node.getStart(tree), node.end);
    if (!found) ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function executeScopeBuilder(text) {
  const fn = extractFunction(text, 'buildMcpRequestedScopes');
  if (!fn) throw new Error('buildMcpRequestedScopes must exist');
  const js = transformSync(`${fn}\nglobalThis.__scopeBuilder = buildMcpRequestedScopes;`, {
    loader: 'ts', format: 'cjs', target: 'node20',
  }).code;
  const sandbox = { globalThis: {} };
  vm.runInNewContext(js, sandbox);
  return sandbox.globalThis.__scopeBuilder;
}

const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
function inspect(text) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  let build;
  try { build = executeScopeBuilder(text); } catch (error) { errors.push(error.message); }
  if (build) {
    const fixtures = [
      { name: 'PayBox split metadata', resource: ['mcp'], authorization: ['mcp', 'offline_access'], expected: ['mcp', 'offline_access'] },
      { name: 'no offline_access advertisement', resource: ['mcp'], authorization: ['mcp'], expected: ['mcp'] },
      { name: 'no scopes anywhere', resource: undefined, authorization: undefined, expected: undefined },
      { name: 'authorization scopes remain fallback', resource: undefined, authorization: ['openid'], expected: ['openid'] },
      { name: 'explicit empty resource scopes stay empty', resource: [], authorization: ['mcp'], expected: [] },
    ];
    for (const fixture of fixtures) {
      let actual;
      try { actual = build(fixture.resource, fixture.authorization); }
      catch (error) { errors.push(`${fixture.name} threw: ${error.message}`); continue; }
      need(same(actual, fixture.expected), `${fixture.name}: expected ${JSON.stringify(fixture.expected)}, got ${JSON.stringify(actual)}`);
    }
  }

  const discovery = extractFunction(text, 'mcpDiscoverAuth');
  need(!!discovery, 'mcpDiscoverAuth must exist');
  need(/let resourceScopes: string\[\] \| undefined/.test(discovery), 'collect protected-resource scopes separately');
  need(/let authorizationScopes: string\[\] \| undefined/.test(discovery), 'collect authorization-server scopes separately');
  need(/resourceScopes = prm\.scopes_supported\.map\(String\)/.test(discovery), 'protected-resource scopes must be retained');
  need(/authorizationScopes = meta\.scopes_supported\.map\(String\)/.test(discovery), 'authorization-server scopes must always be collected');
  need(/scopesSupported: buildMcpRequestedScopes\(resourceScopes, authorizationScopes\)/.test(discovery), 'build requested scopes from both documents');
  need(!/&& !scopesSupported/.test(discovery) && !/if \(!resourceScopes\) authorizationScopes/.test(discovery), 'authorization-server scopes must not be shadowed');

  const oauth = extractFunction(text, 'mcpRunOAuth');
  need(/disc\.scopesSupported\.join\(' '\)/.test(oauth), 'authorize must use the discovered requested scopes');
  return errors;
}

const errors = inspect(source);
if (errors.length) fail(errors.join('; '));

const mutations = [
  ['offline_access omitted', (s) => s.replace("  out.push('offline_access');", '  // mutation: omit')],
  ['offline_access requested without advertisement', (s) => s.replace("authorizationScopes?.includes('offline_access')", 'true')],
  ['resource scopes discarded', (s) => s.replace('const requested = resourceScopes ?? authorizationScopes;', 'const requested = authorizationScopes;')],
  ['authorization scopes shadowed again', (s) => s.replace('authorizationScopes = meta.scopes_supported.map(String);', 'if (!resourceScopes) authorizationScopes = meta.scopes_supported.map(String);')],
  ['authorize ignores discovery', (s) => s.replace("disc.scopesSupported.join(' ')", "'mcp'")],
];
for (const [name, mutate] of mutations) {
  const mutant = mutate(source);
  if (mutant === source) fail(`mutation fixture did not alter source: ${name}`);
  if (inspect(mutant).length === 0) fail(`mutation escaped guard: ${name}`);
}
console.log(`check:remote-transport-security OK (${mutations.length} source mutations rejected)`);
