                                                                              
                                               
  
                                                                                
                                                                               
                                                                                
                                                                   
  
                                                                               
                                                 
  
                            
// https://docs.anthropic.com/en/docs/claude-code/mcp
// https://modelcontextprotocol.io/docs/develop/connect-local-servers




















import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import ts from 'typescript';

const label = 'check:mcp-config-import';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = path.join(root, 'electron', 'tools', 'mcpConfigImport.ts');
const mainPath = path.join(root, 'electron', 'main.ts');
const actionApprovalPath = path.join(root, 'electron', 'actionApproval.ts');
const packagePath = path.join(root, 'package.json');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mcp-config-import-'));
const failures = [];
let checks = 0;
let mutationCaught = 0;

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
async function compileAndLoad(source, tag) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      esModuleInterop: true,
    },
    fileName: 'mcpConfigImport.ts',
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((row) => row.category === ts.DiagnosticCategory.Error);
  assert(errors.length === 0, 'transpile diagnostics: ' + errors.map((row) => row.code).join(', '));
  const outFile = path.join(tempRoot, 'mcpConfigImport-' + tag + '.mjs');
  fs.writeFileSync(outFile, output.outputText, 'utf8');
  return import(pathToFileURL(outFile).href + '?t=' + Date.now() + '-' + Math.random());
}

const secrets = {
  env: 'ENV_VALUE_7f8d_DO_NOT_ECHO',
  header: 'HEADER_VALUE_93ae_DO_NOT_ECHO',
  arg: 'ARG_VALUE_d1bc_DO_NOT_ECHO',
};
const fixture = {
  mcpServers: {
    local_tools: {
      command: 'npx',
      args: ['-y', '@fixture/local', '--api-key', secrets.arg, secrets.env],
      env: { API_TOKEN: secrets.env, MODE: 'mode-value-do-not-echo' },
    },
    remote_http: {
      type: 'http',
      url: 'https://mcp.example.test/rpc?bearer=' + secrets.header,
      headers: { Authorization: secrets.header, 'X-Workspace': 'workspace-value-do-not-echo' },
    },
    remote_sse: {
      type: 'sse',
      url: 'https://mcp.example.test/events',
      headers: { 'X-Api-Key': 'sse-value-do-not-echo' },
    },
    ambiguous_remote: { url: 'https://mcp.example.test/ambiguous' },
  },
};
const fixturePath = path.join(tempRoot, 'claude_desktop_config.json');
fs.writeFileSync(fixturePath, JSON.stringify(fixture), 'utf8');

function context() {
  return { candidatePaths: [fixturePath], existingConnectorNames: ['REMOTE_HTTP'] };
}
const forbiddenValues = [
  secrets.env, secrets.header, secrets.arg, 'mode-value-do-not-echo',
  'workspace-value-do-not-echo', 'sse-value-do-not-echo',
];
function assertNoSecrets(value, where) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const secret of forbiddenValues) {
    assert(!serialized.includes(secret), where + ' echoed a secret value');
  }
}

async function exercise(api) {
  const before = fs.statSync(fixturePath);
  const previewExecution = await api.runMcpConfigImportTool('claude_config_import', {}, context());
  assert(typeof previewExecution.output === 'string', 'preview did not return JSON output');
  assert(previewExecution.takeRegistrations === undefined, 'default action was not read-only');
  assertNoSecrets(previewExecution, 'preview');
  const preview = JSON.parse(previewExecution.output);
  assert(preview.ok === true && preview.action === 'preview', 'default action is not preview');
  assert(preview.detected === true && preview.serverCount === 4, 'fixture was not fully read');
  const byName = Object.fromEntries(preview.servers.map((row) => [row.sourceName, row]));
  assert(byName.local_tools.transport === 'stdio', 'command entry was not stdio');
  assert(byName.remote_http.transport === 'http', 'http entry was misclassified');
  assert(byName.remote_sse.transport === 'sse', 'sse entry was misclassified');
  assert(byName.ambiguous_remote.importable === false && byName.ambiguous_remote.transport === null,
    'bare url was guessed');
  assert(byName.remote_http.alreadyExists === true, 'existing-name check is not case-insensitive');
  assert(JSON.stringify(byName.local_tools.envKeys) === JSON.stringify(['API_TOKEN', 'MODE']),
    'env preview does not return sorted keys only');
  assert(JSON.stringify(byName.remote_http.headerKeys) === JSON.stringify(['Authorization', 'X-Workspace']),
    'header preview does not return sorted keys only');
  assert(byName.local_tools.args.count === 5 && byName.local_tools.args.values.every((value) => value === '[redacted:argument]'),
    'argument values were not uniformly redacted');
  assert(byName.remote_http.url === 'https://mcp.example.test/rpc',
    'remote preview did not strip the query string');
  const candidateCtx = {
    env: { APPDATA: 'C:\\FixtureAppData', XDG_CONFIG_HOME: 'C:\\FixtureXdg' },
    homeDir: 'C:\\FixtureHome',
  };
  const windowsCandidates = api.claudeDesktopConfigCandidates({ ...candidateCtx, platform: 'win32' });
  const macCandidates = api.claudeDesktopConfigCandidates({ ...candidateCtx, platform: 'darwin' });
  const linuxCandidates = api.claudeDesktopConfigCandidates({ ...candidateCtx, platform: 'linux' });
  assert(windowsCandidates.length === 1
    && /FixtureAppData[\\\\/]Claude[\\\\/]claude_desktop_config\.json$/.test(windowsCandidates[0]),
    'Windows candidate path is not platform-scoped');
  assert(macCandidates.length === 1
    && /Library[\\\\/]Application Support[\\\\/]Claude/.test(macCandidates[0]),
    'macOS candidate path is not platform-scoped');
  assert(linuxCandidates.length === 2
    && linuxCandidates.some((file) => /FixtureXdg[\\\\/]Claude[\\\\/]claude_desktop_config\.json$/.test(file))
    && linuxCandidates.some((file) => /\.config[\\\\/]Claude[\\\\/]claude_desktop_config\.json$/.test(file)),
    'Linux XDG/HOME candidates are not platform-scoped');

  const importExecution = await api.runMcpConfigImportTool(
    'claude_config_import', { action: 'import' }, context());
  assert(typeof importExecution.takeRegistrations === 'function', 'import lacks write-only batch');
  assertNoSecrets(importExecution, 'import result');
  const publicImport = JSON.parse(importExecution.output);
  assert(publicImport.action === 'import' && publicImport.readyToRegister === 2,
    'import count did not exclude ambiguous/existing entries');
  const registrations = importExecution.takeRegistrations();
  assert(registrations.length === 3, 'batch did not carry every importable row');
  const rows = Object.fromEntries(registrations.map((row) => [row.record.name, row]));
  assert(rows.local_tools.record.env.API_TOKEN === secrets.env, 'exact env value was not carried privately');
  assert(rows.remote_http.record.headers.Authorization === secrets.header,
    'exact header value was not carried privately');
  assert(rows.remote_http.alreadyExists === true, 'batch lost alreadyExists');
  assert(importExecution.takeRegistrations().length === 0, 'batch is not one-shot');

  const after = fs.statSync(fixturePath);
  assert(before.size === after.size && before.mtimeMs === after.mtimeMs, 'source config was changed');
}

async function mutationMustFail(source, find, replacement, tag, probe) {
  assert(source.includes(find), 'mutation anchor missing: ' + tag);
  const mutated = source.replace(find, replacement);
  try {
    const api = await compileAndLoad(mutated, 'mutant-' + tag);
    await probe(api);
    failures.push('mutation survived: ' + tag);
  } catch {
    mutationCaught += 1;
  }
}

try {
  if (!fs.existsSync(modulePath)) {
    failures.push('electron/tools/mcpConfigImport.ts is missing (expected RED before implementation)');
  } else {
    const source = fs.readFileSync(modulePath, 'utf8').replace(/\r\n/g, '\n');
    const mainSource = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
    const actionApprovalSource = fs.readFileSync(actionApprovalPath, 'utf8').replace(/\r\n/g, '\n');
    const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    check(mainSource.includes("from './tools/mcpConfigImport.js'"), 'main import wiring missing');
    check(mainSource.includes('...MCP_CONFIG_IMPORT_TOOL_DEFS'), 'tool catalog wiring missing');
    check(mainSource.includes('MCP_CONFIG_IMPORT_TOOL_NAMES.has(name)'), 'tool dispatch wiring missing');
    check(mainSource.includes('importMcpConnectorBatch(execution.takeRegistrations())'),
      'import batch is not consumed by main');
    check(mainSource.includes('{ ...registration.record, autostart: false, replace: false }'),
      'import does not force stopped, no-replacement registration');
    check(actionApprovalSource.includes("claude_config_import: 'credential-mutation'"),
      'import action is not credential-mutation gated');
    check(actionApprovalSource.includes("claude_config_import: { arg: 'action', reads: ['preview'] }"),
      'explicit preview is not classified read-only');
    check(packageJson.scripts?.['check:mcp-config-import'] === 'node scripts/check-mcp-config-import.mjs',
      'package guard registration missing');
    const api = await compileAndLoad(source, 'baseline');
    await exercise(api);
    check(Array.isArray(api.MCP_CONFIG_IMPORT_TOOL_DEFS), 'TOOL_DEFS export missing');
    check(api.MCP_CONFIG_IMPORT_TOOL_NAMES instanceof Set, 'TOOL_NAMES export missing');
    check(api.MCP_CONFIG_IMPORT_TOOL_NAMES.has('claude_config_import'), 'tool name missing');

    await mutationMustFail(
      source,
      'return redactAndSerialize(publicResult, secretValues); // SECRET_OUTPUT_BACKSTOP',
      'return JSON.stringify(publicResult); // MUTANT_REMOVED_SECRET_OUTPUT_BACKSTOP',
      'redaction-removal',
      async (mutant) => { await exercise(mutant); },
    );
    await mutationMustFail(
      source,
      'const output = redactAndSerialize(publicResult, secretValues); // IMPORT_OUTPUT_REDACTION',
      'const output = JSON.stringify({ ...publicResult, registrations }); // MUTANT_ECHOES_IMPORT_VALUES',
      'import-secret-echo',
      async (mutant) => {
        const result = await mutant.runMcpConfigImportTool(
          'claude_config_import', { action: 'import' }, context());
        assertNoSecrets(result, 'mutated import');
      },
    );
    await mutationMustFail(
      source,
      'alreadyExists: existingNames.has(row.record.name.toLowerCase()), // COLLISION_GUARD',
      'alreadyExists: false, // MUTANT_REMOVED_COLLISION_GUARD',
      'already-exists-removal',
      async (mutant) => {
        const result = await mutant.runMcpConfigImportTool(
          'claude_config_import', { action: 'import' }, context());
        const rows = result.takeRegistrations();
        assert(rows.find((row) => row.record.name === 'remote_http')?.alreadyExists === true,
          'collision mutation was not caught');
      },
    );
    await mutationMustFail(
      source,
      "if (declaredType === 'sse') return 'sse'; // EXPLICIT_REMOTE_TRANSPORT",
      "if (declaredType === 'sse') return 'http'; // MUTANT_SSE_AS_HTTP",
      'transport-misclassification',
      async (mutant) => {
        const result = await mutant.runMcpConfigImportTool('claude_config_import', {}, context());
        const parsed = JSON.parse(result.output);
        assert(parsed.servers.find((row) => row.sourceName === 'remote_sse')?.transport === 'sse',
          'transport mutation was not caught');
      },
    );
    check(mutationCaught === 4, 'expected 4 mutation teeth, caught ' + mutationCaught);
  }
} catch (error) {
  failures.push(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

if (failures.length) {
  console.error(label + ': FAIL (' + checks + ' checks; ' + mutationCaught + '/4 mutations caught)');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log(label + ': OK (' + checks + ' checks; ' + mutationCaught + '/4 mutations caught)');
