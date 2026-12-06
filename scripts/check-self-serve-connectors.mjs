                                                                                
                                                                               
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (message) => {
  console.error(`check:self-serve-connectors FAIL: ${message}`);
  process.exit(1);
};
const assert = (condition, message) => { if (!condition) fail(message); };
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

for (const relative of ['electron/main.ts', 'electron/connectorRegistry.ts', 'electron/connectorServer.ts', 'package.json']) {
  if (!fs.existsSync(path.join(root, relative))) fail(`missing ${relative}`);
}

const main = read('electron/main.ts');
const registrySource = read('electron/connectorRegistry.ts');
const connectorServerSource = read('electron/connectorServer.ts');
const pkg = JSON.parse(read('package.json'));

assert(pkg.scripts?.['check:self-serve-connectors'] === 'node scripts/check-self-serve-connectors.mjs', 'package.json must register the focused guard');
assert(/from '\.\/connectorRegistry\.js'/.test(main), 'main.ts must import connectorRegistry');
for (const tool of ['connector_register', 'connector_set_secret', 'apex_todo']) {
  assert(new RegExp(`name:\\s*'${tool}'`).test(main), `missing ${tool} tool definition`);
  assert(new RegExp(`if \\(name === '${tool}'\\)`).test(main), `missing ${tool} dispatcher`);
}
assert(/transport\?:\s*ConnectorTransport/.test(registrySource), 'ConnectorConfig must accept the stdio/http/sse transport union');
assert(/export type ConnectorTransport\s*=\s*'stdio'\s*\|\s*'http'\s*\|\s*'sse'/.test(registrySource), 'ConnectorTransport must accept stdio, http, and sse');
assert(/headers\?:\s*Record<string, string>/.test(registrySource), 'ConnectorConfig must carry remote headers');
assert(/srv\.transport === 'sse'/.test(main), 'sse connector must use the native remote lifecycle');
assert(/headers:\s*srv\.headers\s*\?\s*\{\s*\.\.\.srv\.headers\s*\}/.test(main), 'remote start must copy configured headers');
assert(/\.\.\.\(conn\.headers \|\| \{\}\)/.test(main), 'remote requests must merge configured headers');
assert(/s\.headers === undefined && prior\?\.headers && s\.url === prior\.url/.test(main), 'settings saves must retain hidden headers only when the endpoint is unchanged');
assert(/new ApexTodoInbox\(/.test(main), 'main.ts must create the ApexToDo inbox');
assert(/export class ApexTodoInbox/.test(connectorServerSource), 'connectorServer.ts must export ApexTodoInbox');
for (const symbol of ['registerConnector', 'setConnectorSecret', 'redactConnector']) {
  assert(new RegExp(`export function ${symbol}`).test(registrySource), `connectorRegistry.ts missing ${symbol}`);
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-self-serve-'));
async function importTranspiled(relative, outName) {
  const source = read(relative);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      esModuleInterop: true,
    },
    fileName: relative,
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) fail(`${relative} transpile diagnostics: ${errors.map((d) => d.code).join(', ')}`);
  const out = path.join(tempRoot, outName);
  fs.writeFileSync(out, output.outputText, 'utf8');
  return import(pathToFileURL(out).href + `?t=${Date.now()}`);
}

try {
  const registry = await importTranspiled('electron/connectorRegistry.ts', 'connectorRegistry.mjs');
  const secret = 'huntr-secret-value';
  const first = registry.registerConnector([], {
    name: 'huntr',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@example/huntr-mcp'],
    env: { HUNTR_TOKEN: secret },
  }, new Set());
  assert(first.servers.length === 1, 'stdio registration must append one connector');
  assert(first.servers[0].env.HUNTR_TOKEN === secret, 'stdio registration must persist env values');
  assert(first.servers[0].autostart === false, 'agent-registered connectors must default on-demand');
  assert(!JSON.stringify(first.summary).includes(secret), 'registration summary leaked an env secret');
  assert(first.summary.env_keys.includes('HUNTR_TOKEN'), 'registration summary must name configured env keys');
  const alwaysOn = registry.registerConnector([], { name: 'always-on', command: 'node', autostart: true }, new Set());
  assert(alwaysOn.servers[0].autostart === undefined, 'explicit autostart true must preserve the legacy always-on representation');

  const remoteSecret = 'remote-header-secret';
  const second = registry.registerConnector(first.servers, {
    name: 'remote-service',
    transport: 'sse',
    url: 'https://example.com/mcp?private=1',
    headers: { Authorization: `Bearer ${remoteSecret}` },
  }, new Set());
  assert(second.servers[1].transport === 'sse', 'sse registration must preserve transport');
  assert(second.servers[1].headers.Authorization.includes(remoteSecret), 'remote registration must persist header values');
  assert(!JSON.stringify(second.summary).includes(remoteSecret), 'registration summary leaked a header secret');
  assert(!JSON.stringify(second.summary).includes('private=1'), 'registration summary leaked a URL query');
  const rotatedHeader = registry.setConnectorSecret(second.servers, { server: 'remote-service', target: 'header', key: 'authorization', value: 'new-header-secret' }, new Set());
  assert(rotatedHeader.servers[1].headers.authorization === 'new-header-secret', 'header secret update must store the new value');
  assert(!('Authorization' in rotatedHeader.servers[1].headers), 'header secret update must replace case-insensitive prior spellings');

  const updated = registry.setConnectorSecret(second.servers, {
    server: 'huntr',
    target: 'env',
    key: 'HUNTR_TOKEN',
    value: 'replacement-secret',
  }, new Set());
  assert(updated.servers[0].env.HUNTR_TOKEN === 'replacement-secret', 'secret update must replace the stored value');
  assert(!JSON.stringify(updated.summary).includes('replacement-secret'), 'secret update summary leaked the value');
  assert(second.servers[0].env.HUNTR_TOKEN === secret, 'secret update must not mutate the input array');

  const expectCode = (fn, code) => {
    try { fn(); } catch (error) {
      assert(error?.code === code, `expected ${code}, got ${error?.code || error}`);
      return;
    }
    fail(`expected ${code} rejection`);
  };
  expectCode(() => registry.registerConnector(second.servers, { name: 'huntr', transport: 'stdio', command: 'node' }, new Set()), 'duplicate');
  expectCode(() => registry.registerConnector(second.servers, { name: 'huntr', transport: 'stdio', command: 'node', replace: true }, new Set(['HUNTR'])), 'running_config');
  expectCode(() => registry.setConnectorSecret(second.servers, { server: 'huntr', target: 'env', key: 'HUNTR_TOKEN', value: 'x' }, new Set(['huntr'])), 'running_config');
  expectCode(() => registry.registerConnector([], { name: '../bad', transport: 'stdio', command: 'node' }, new Set()), 'invalid_name');
  expectCode(() => registry.registerConnector([], { name: 'public-http', transport: 'http', url: 'http://example.com/mcp' }, new Set()), 'invalid_url');
  expectCode(() => registry.registerConnector([], { name: 'bad-shape', transport: 'stdio', command: '', url: 'https://example.com/mcp' }, new Set()), 'invalid_shape');
  expectCode(() => registry.registerConnector([], { name: 'header-injection', transport: 'http', url: 'https://example.com/mcp', headers: { 'X-Api-Key': 'secret\r\nInjected: yes' } }, new Set()), 'invalid_secret');
  expectCode(() => registry.registerConnector([], { name: 'reserved-header', transport: 'http', url: 'https://example.com/mcp', headers: { Host: 'other.example' } }, new Set()), 'invalid_secret_key');

  const serverModule = await importTranspiled('electron/connectorServer.ts', 'connectorServer.mjs');
  const todoFile = path.join(tempRoot, 'ApexToDo.md');
  const inbox = new serverModule.ApexTodoInbox(todoFile);
  const added = inbox.add('ship self-serve connectors');
  fs.appendFileSync(todoFile, '- [ ] task written from phone\n', 'utf8');
  const listed = inbox.list();
  assert(added.index === 1 && listed.open.length === 2, 'ApexToDo list must include generated and manual tasks');
  assert(listed.open[1].text === 'task written from phone', 'ApexToDo parser must preserve manual task text');
  const completed = inbox.complete(2);
  assert(completed.completed && inbox.list().open.length === 1, 'ApexToDo complete must check one open task');
  assert(fs.readFileSync(todoFile, 'utf8').includes('- [x] task written from phone'), 'ApexToDo complete must persist Markdown checkbox state');
  expectCode(() => inbox.add('bad\nsecond line'), 'invalid_task');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

const dashPattern = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
assert(!dashPattern.test(read('scripts/check-self-serve-connectors.mjs')), 'guard contains an em or en dash');
console.log('check:self-serve-connectors OK');
