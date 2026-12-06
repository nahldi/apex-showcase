import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

function parse(src) { return ts.createSourceFile('main.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS); }
function findFunction(src, name) {
  const sf = parse(src); let found;
  const visit = (node) => { if (!found && ts.isFunctionDeclaration(node) && node.name?.text === name) found = node; if (!found) ts.forEachChild(node, visit); };
  visit(sf);
  if (!found) throw new Error('missing function ' + name);
  return src.slice(found.getStart(sf), found.end);
}
function findToolBranch(src, tool) {
  const sf = parse(src); let found;
  const visit = (node) => {
    if (!found && ts.isIfStatement(node) && node.expression.getText(sf).replace(/\s+/g, '') === "name==='" + tool + "'") found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!found) throw new Error('missing branch ' + tool);
  return src.slice(found.getStart(sf), found.end);
}

function check(src) {
  const ua = findToolBranch(src, 'browser_set_user_agent');
  const gif = findToolBranch(src, 'gif_creator');
  const scoped = findFunction(src, 'runScopedAgentKitTool');
  if (!/browserUserAgentOriginals = new WeakMap/.test(src)) throw new Error('original browser UA store missing');
  if (!/input\.reset \|\| !ua/.test(ua) || !/browserUserAgentOriginals\.get\(wc\)/.test(ua)) throw new Error('browser UA restore path missing');
  if (!/finally \{[\s\S]*?fs\.rmSync\(dir/.test(gif)) throw new Error('gif temp dir must be cleaned in finally');
  if (!/classifyPathScope\(target, workspace/.test(scoped) || !/runAgentKitTool\(name, \{ \.\.\.input, path: target \}/.test(scoped)) throw new Error('watch path must be resolved, checked, and passed through as the canonical workspace path');
  if (!/const agentKitWatcherOwners =/.test(src) || !/agentKitWatcherOwners\.get\(requested\) !== ownerKey/.test(scoped) || !/owner === ownerKey/.test(scoped)) throw new Error('watcher stop/drain must enforce caller ownership');
  if (!/pruneCompletedSharedTasks\(\)/.test(scoped) || !/const SHARED_TASK_DONE_TTL_MS =/.test(src)) throw new Error('completed task TTL reaper missing');
  if (!/task\.owner !== ownerKey/.test(scoped)) throw new Error('complete/drop owner enforcement missing');
  if (!/return await runScopedAgentKitTool\(name, input, sessionId\)/.test(src)) throw new Error('agent-kit dispatch bypasses scope wrapper');
}

check(source);
const mutations = [
  ['const browserUserAgentOriginals = new WeakMap', 'const browserUserAgentOriginals = new Map'],
  ['input.reset || !ua', 'false'],
  ['} finally {\n        try { fs.rmSync(dir', '} catch {\n        try { fs.rmSync(dir'],
  ['classifyPathScope(target, workspace', 'classifyPathScope(workspace, target'],
  ['runAgentKitTool(name, { ...input, path: target }', 'runAgentKitTool(name, input'],
  ['const agentKitWatcherOwners =', 'const agentKitWatcherOwners_REMOVED ='],
  ['const SHARED_TASK_DONE_TTL_MS =', 'const SHARED_TASK_TTL_REMOVED ='],
  ['task.owner !== ownerKey', 'false'],
];
let caught = 0;
for (const [from, to] of mutations) {
  const changed = source.replace(from, to);
  if (changed === source) throw new Error('useless mutation anchor: ' + from);
  try { check(changed); } catch { caught++; }
}
if (caught !== mutations.length) throw new Error('mutation teeth failed: ' + caught + '/' + mutations.length);
console.log('check-tool-lifecycle-scope: PASS (' + caught + ' mutations caught)');
