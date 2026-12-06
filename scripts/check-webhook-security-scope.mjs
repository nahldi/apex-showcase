import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');

function branch(src, tool) {
  const sf = ts.createSourceFile('main.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found;
  const visit = (node) => {
    if (!found && ts.isIfStatement(node) && node.expression.getText(sf).replace(/\s+/g, '') === "name==='" + tool + "'") found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!found) throw new Error('missing ' + tool + ' tool branch');
  return src.slice(found.getStart(sf), found.end);
}

function check(src) {
  const body = branch(src, 'webhook_listen');
  const authAt = body.indexOf('webhookRequestAuthorized');
  const dataAt = body.indexOf("req.on('data'");
  if (!/let webhookSecret = ''/.test(src)) throw new Error('listener secret state missing');
  if (!/crypto\.randomBytes\(32\)\.toString\('base64url'\)/.test(body)) throw new Error('high-entropy listener secret missing');
  if (!/timingSafeEqual/.test(src) || authAt < 0 || dataAt < 0 || authAt > dataAt) throw new Error('request auth must run before reading a body');
  if (!/writeHead\(401/.test(body)) throw new Error('unauthorized requests must return 401');
  if (!/\/hook\/\$\{webhookSecret\}/.test(body)) throw new Error('returned URL must carry the secret path');
  if (!/setTimeout\(15_000/.test(body) || !/requestTimeout = 15_000/.test(body)) throw new Error('held sockets/requests must be bounded');
  if (!/<UNTRUSTED_TOOL_OUTPUT>/.test(body)) throw new Error('webhook events must be fenced as untrusted data');
  if (!/path: '\/hook\/<redacted>'/.test(body)) throw new Error('recorded events must not echo the secret URL path');
  if ((body.match(/webhookOwnerSessionId !== owner/g) || []).length < 3 || !/webhookSessionOwner/.test(src)) throw new Error('listener and destructive event drain must be session-owned');
  if (/console\.[a-z]+\([^)]*webhookSecret|recordAppError\([^)]*webhookSecret/.test(body)) throw new Error('listener secret must not enter logs');
  if (/webhookOpenConnections === 0 && webhookLastActivityAt/.test(src)) throw new Error('an open socket must not defeat idle teardown');
}

check(source);
const mutations = [
  ["crypto.randomBytes(32).toString('base64url')", "'predictable'"],
  ['if (!webhookRequestAuthorized(req.url))', 'if (false)'], 
  ['res.writeHead(401', 'res.writeHead(200'],
  ['<UNTRUSTED_TOOL_OUTPUT>', '<TRUSTED_OUTPUT>', true],
  ["path: '/hook/<redacted>'", 'path: u.pathname'],
  ['server.requestTimeout = 15_000', 'server.requestTimeout = 0'],
  ['webhookOwnerSessionId !== owner', 'false', true],
];
let caught = 0;
const survivors = [];
for (const [from, to, replaceAll] of mutations) {
  const changed = replaceAll ? source.split(from).join(to) : source.replace(from, to);
  if (changed === source) throw new Error('useless mutation anchor: ' + from);
  try { check(changed); survivors.push(from); } catch { caught++; }
}
if (caught !== mutations.length) throw new Error('mutation teeth failed: ' + caught + '/' + mutations.length + '; survived: ' + survivors.join(', '));
console.log('check-webhook-security-scope: PASS (' + caught + ' mutations caught)');
