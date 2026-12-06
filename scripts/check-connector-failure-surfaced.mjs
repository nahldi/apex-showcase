                                                                               
                                                                               
                                                 
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => {
  console.error(`check:connector-failure-surfaced FAIL: ${message}`);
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
function section(text, start, end) {
  const from = text.indexOf(start), to = text.indexOf(end, from + start.length);
  return from >= 0 && to > from ? text.slice(from, to) : '';
}
function replaceLast(text, search, replacement) {
  const at = text.lastIndexOf(search);
  return at < 0 ? text : text.slice(0, at) + replacement + text.slice(at + search.length);
}
function executePureFunction(text, name) {
  const fn = extractFunction(text, name);
  if (!fn) throw new Error(`${name} must exist`);
  const js = transformSync(`${fn}\nglobalThis.__fn = ${name};`, {
    loader: 'ts', format: 'cjs', target: 'node20',
  }).code;
  const sandbox = { globalThis: {} };
  vm.runInNewContext(js, sandbox);
  return sandbox.globalThis.__fn;
}

function inspect(text) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  let renewal, disposition;
  try { renewal = executePureFunction(text, 'mcpOauthRenewalInfo'); } catch (error) { errors.push(error.message); }
  try { disposition = executePureFunction(text, 'mcpAuthFailureDisposition'); } catch (error) { errors.push(error.message); }

  if (renewal) {
    need(renewal(undefined) === undefined, 'no record must not invent renewal state');
    const renewable = renewal({ refresh: 'present' });
    const accessOnly = renewal({ refreshUnavailable: true });
    need(renewable?.refreshable === true && !renewable?.warning, 'stored refresh token must report renewable');
    need(accessOnly?.refreshable === false && /cannot self-renew/i.test(accessOnly?.warning || ''), 'missing refresh token must report non-renewable with warning');
  }
  if (disposition) {
    const transient = disposition(true), hard = disposition(false);
    need(transient?.needsSignIn === false && transient?.retry === true, 'transient auth failure must retry without claiming sign-in');
    need(hard?.needsSignIn === true && hard?.retry === false, 'hard auth failure must require sign-in without retry');
  }

  const record = section(text, 'interface McpOauthRecord {', 'function mcpOauthLoad(');
  need(/refreshUnavailable\?: boolean/.test(record), 'encrypted record must persist missing refresh token');

  const oauth = extractFunction(text, 'mcpRunOAuth');
  need(/refreshUnavailable: !data\.refresh_token/.test(oauth), 'token exchange must record missing refresh token');
  need(/if \(!data\.refresh_token\)[\s\S]*?console\.warn\(\`\[mcp:\$\{serverName\}\][^\`]*cannot self-renew/.test(oauth), 'token exchange must safely log non-renewable state');
  need(!/console\.(?:log|warn|error)\([^\n]*(?:data\.access_token|data\.refresh_token)/.test(oauth), 'token values must never reach logs');

  const connector = section(text, "if (action === 'list') {", "if (!serverName) return");
  need(/oauth: mcpOauthRenewalInfo\(oauthStore\[s\.name\]\)/.test(connector), 'connector_control must expose renewal state');
                                                                            
                                                                               
  const status = section(text, "ipcMain.handle('mcp:status'", "ipcMain.handle('mcp:call'");
  need(/oauth\?: ReturnType<typeof mcpOauthRenewalInfo>/.test(status), 'mcp status must type renewal state');
  need(/oauth: mcpOauthRenewalInfo\(oauthStore\[name\]\)/.test(status), 'mcp status live rows must expose renewal state');
  need(/oauth: mcpOauthRenewalInfo\(oauthStore\[s\.name\]\)/.test(status), 'mcp status stopped rows must expose renewal state');

  const send = extractFunction(text, 'httpMcpSend');
  need(/if \(authError\.transient === true && mcpProcesses\.get\(name\) === p\) mcpProcesses\.delete\(name\)/.test(send), 'transient mid-session auth failure must release the dead proc');
  need(/const scheduled = scheduleMcpRespawn\(conn\.server\)/.test(send), 'transient mid-session auth failure must use bounded retry');
  need(/needsSignIn: false, retrying: scheduled/.test(send), 'transient mid-session auth state must report retrying');
  need(/needsSignIn: true, retrying: false/.test(send), 'hard mid-session auth state must require sign-in');

  const start = extractFunction(text, 'startHttpMcpServer');
  need((start.match(/mcpAuthFailureDisposition\(/g) || []).length >= 2, 'background and outer auth catches must use shared disposition');
  need(/const scheduled = scheduleMcpRespawn\(srv\);[\s\S]*?needsSignIn: false, retrying: scheduled/.test(start), 'transient boot auth failure must use bounded recovery');
  need(/needsSignIn: true, retrying: false/.test(start), 'hard boot auth failure must stop after one attempt');

  const recordFailure = extractFunction(text, 'recordMcpStartFailure');
  need(/o\.needsSignIn \?\? prior\?\.needsSignIn \?\? false/.test(recordFailure), 'outer record must preserve existing needsSignIn');
  const boot = section(text, 'startMcpServer(srv).then(', '// Mark the scan dispatched');
  need(/const degraded = mcpDegradedInfo\(srv\.name\)/.test(boot) && /needsSignIn: degraded\?\.needsSignIn/.test(boot), 'boot wrapper must propagate auth state');
  return errors;
}

const errors = inspect(source);
if (errors.length) fail(errors.join('; '));

const mutations = [
  ['missing refresh not stored', (s) => s.replace('token: data.access_token, refresh: data.refresh_token, refreshUnavailable: !data.refresh_token, scope: data.scope, ts: Date.now(),', 'token: data.access_token, refresh: data.refresh_token, refreshUnavailable: false, scope: data.scope, ts: Date.now(),')],
  ['missing refresh not logged', (s) => s.replace("      if (!data.refresh_token) {\n        console.warn(`[mcp:${serverName}] OAuth login returned no refresh token; this connection cannot self-renew`);\n      }", '      // mutation: silent')],
  ['renewal falsely healthy', (s) => s.replace('const refreshable = !!rec.refresh && rec.refreshUnavailable !== true;', 'const refreshable = true;')],
  ['hard auth treated transient', (s) => s.replace("return transient ? { needsSignIn: false, retry: true } : { needsSignIn: true, retry: false };", "return { needsSignIn: false, retry: true };")],
  ['connector hides renewal', (s) => s.replace(', oauth: mcpOauthRenewalInfo(oauthStore[s.name])', '')],
  ['status hides live renewal', (s) => s.replace(', oauth: mcpOauthRenewalInfo(oauthStore[name])', '')],
  ['status hides stopped renewal', (s) => replaceLast(s, ', oauth: mcpOauthRenewalInfo(oauthStore[s.name])', '')],
  ['mid-session transient cannot respawn', (s) => s.replace('const scheduled = scheduleMcpRespawn(conn.server);', 'const scheduled = false;')],
  ['mid-session hard auth claims no sign-in', (s) => s.replace('markMcpDegraded(name, { reason: authError.message, needsSignIn: true, retrying: false });', 'markMcpDegraded(name, { reason: authError.message, needsSignIn: false, retrying: false });')],
  ['boot wrapper erases needsSignIn', (s) => s.replace(', needsSignIn: degraded?.needsSignIn', '')],
];
for (const [name, mutate] of mutations) {
  const mutant = mutate(source);
  if (mutant === source) fail(`mutation fixture did not alter source: ${name}`);
  if (inspect(mutant).length === 0) fail(`mutation escaped guard: ${name}`);
}
console.log(`check:connector-failure-surfaced OK (${mutations.length} source mutations rejected)`);
