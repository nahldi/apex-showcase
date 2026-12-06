import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const original = {
  main: fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n'),
  types: fs.readFileSync(path.join(root, 'src/types.ts'), 'utf8').replace(/\r\n/g, '\n'),
  modal: fs.readFileSync(path.join(root, 'src/components/MCPModal.tsx'), 'utf8').replace(/\r\n/g, '\n'),
  chat: fs.readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n'),
};

function section(source, start, end, label) {
  const a = source.indexOf(start);
  const b = a < 0 ? -1 : source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) return { text: '', error: label + ' section missing' };
  return { text: source.slice(a, b), error: '' };
}

function verify(s) {
  const issues = [];
  const connectorRuntimeStatus = section(s.types, 'export interface ConnectorRuntimeStatus', '\n}', 'ConnectorRuntimeStatus');
  const catalog = section(s.main, 'function collectMcpToolDefs(', 'function mcpSend(', 'MCP catalog');
  if (catalog.error) issues.push(catalog.error);
  else if (!/if \(!p\.ready\) continue;/.test(catalog.text)) issues.push('not-ready connectors can advertise stale tools');

  const start = section(s.main, 'async function startMcpServerCore(', 'const mcpStartFlights', 'MCP start');
  if (start.error) issues.push(start.error);
  else {
    if (!/if \(existing\.ready\) return/.test(start.text)) issues.push('degraded ready:false connector falsely reports already running');
    if (!/mcpProcesses\.delete\(srv\.name\)/.test(start.text)) issues.push('degraded connector is not replaced before reconnect');
  }

  if (!/const mcpRefreshFlights = new Map/.test(s.main) || !/if \(existing\) return existing/.test(section(s.main, 'function mcpRefreshToken(', 'async function mcpConsumeSse', 'refresh single-flight').text)) issues.push('OAuth refresh is not single-flight');
  if (!/atomicWriteSync\(mcpOauthTokensFile, safeStorage\.encryptString/.test(s.main)) issues.push('OAuth tokens are not atomically encrypted');
  if (!/return \{\}; \/\/ fail closed: never interpret an OAuth credential blob as plaintext/.test(s.main)) issues.push('OAuth storage can fall back to plaintext');
  if (!/mcpOauthPurge\(credentialPurge\)/.test(s.main)) issues.push('rename/remove leaves stale OAuth records');
  if ((s.main.match(/await setMcpEnabled\(srv\.name, true\)/g) || []).length < 2 || !/await setMcpEnabled\(name, true\)/.test(s.main)) issues.push('explicit connector start is not durable');

  const status = section(s.main, "ipcMain.handle('mcp:status'", "ipcMain.handle('mcp:call'", 'MCP status');
  for (const field of ['status:', 'lastStartError', 'degraded:', 'oauth:']) {
    if (!status.text.includes(field)) issues.push('MCP status omits ' + field.replace(':', ''));
  }
  if (!/tools: p\.ready \? p\.tools\.length : 0/.test(status.text)) issues.push('status exposes stale tools while connector is not ready');

  if (connectorRuntimeStatus.error) issues.push(connectorRuntimeStatus.error);
  for (const field of ['status?', 'lastStartError?', 'degraded?', 'oauth?']) {
    if (!connectorRuntimeStatus.text.includes(field)) issues.push('shared ConnectorRuntimeStatus omits ' + field);
  }
  if (!/type RuntimeStatus = ConnectorRuntimeStatus/.test(s.modal)) issues.push('MCP modal narrows away connector health fields');
  if (!/Sign-in required/.test(s.modal) || !/Connection failed/.test(s.modal) || !/renewalWarning/.test(s.modal)) issues.push('MCP modal does not render auth/failure/renewal truth');
  if (!/useState<ConnectorRuntimeStatus\[\]>/.test(s.chat) || !/st\?\.degraded\?\.needsSignIn/.test(s.chat)) issues.push('chat connector switchboard narrows or hides degraded state');
  return issues;
}

const baseline = verify(original);
if (baseline.length) {
  console.error('check-mcp-ready-degraded FAIL:');
  baseline.forEach((x) => console.error('  ' + x));
  process.exit(1);
}

const mutants = [
  ['catalog ignores ready', { ...original, main: original.main.replace(
    'for (const [s, p] of mcpProcesses) {\n    if (!p.ready) continue;',
    'for (const [s, p] of mcpProcesses) {',
  ) }],
  ['degraded start returns early', { ...original, main: original.main.replace('if (existing.ready) return', 'if (existing) return') }],
  ['refresh single-flight removed', { ...original, main: original.main.replace(
    'const existing = mcpRefreshFlights.get(key);\n  if (existing) return existing;',
    'const existing = mcpRefreshFlights.get(key);',
  ) }],
  ['atomic encryption removed', { ...original, main: original.main.replace('atomicWriteSync(mcpOauthTokensFile, safeStorage.encryptString(JSON.stringify(data)));', 'fs.writeFileSync(mcpOauthTokensFile, JSON.stringify(data));') }],
  ['OAuth purge removed', { ...original, main: original.main.replace('mcpOauthPurge(credentialPurge);', '') }],
  ['durable start removed', { ...original, main: original.main.replaceAll('await setMcpEnabled(srv.name, true);', '') }],
  ['not-ready tools exposed', { ...original, main: original.main.replace('tools: p.ready ? p.tools.length : 0', 'tools: p.tools.length') }],
  ['shared degraded type removed', { ...original, types: original.types.replace('  degraded?: {', '  lostDegraded?: {') }],
  ['modal sign-in truth removed', { ...original, modal: original.modal.replace("? 'Sign-in required: '", "? 'Connection failed: '").replace("? 'Sign-in required - click to reconnect'", "? 'Connection failed - click to retry'") }],
  ['chat health type narrowed', { ...original, chat: original.chat.replace('useState<ConnectorRuntimeStatus[]>([])', "useState<Array<{ name: string; running: boolean; tools: number; ready: boolean }>>([])") }],
];

const survived = mutants.filter(([, value]) => verify(value).length === 0).map(([name]) => name);
if (survived.length) {
  console.error('check-mcp-ready-degraded mutation failure:');
  survived.forEach((x) => console.error('  ' + x));
  process.exit(1);
}
console.log(`check-mcp-ready-degraded OK (${mutants.length}/${mutants.length} mutations bitten; ready-only catalog + durable auth/status UI)`);
