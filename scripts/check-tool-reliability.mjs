import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const modal = read('src/components/ToolReliabilityModal.tsx');
const app = read('src/App.tsx');
const commands = read('src/components/CommandPalette.tsx');
const slash = read('src/lib/slashCommands.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/interface ToolRunTelemetry/.test(main), 'main process must define tool run telemetry');
assert(/const toolHealth = new Map/.test(main), 'main process must keep bounded in-memory tool health');
assert(/const recentToolRuns/.test(main) && /MAX_RECENT_TOOL_RUNS = 200/.test(main), 'main process must cap recent tool runs');
assert(/function recordToolTelemetry/.test(main), 'runTool telemetry recorder must exist');
assert(/function riskForTool/.test(main) && /name\.startsWith\('mcp__'\)/.test(main), 'dynamic MCP tools must be classified as high risk');
assert(/if \(REGISTERED_TOOL_NAMES\.has\(name\)\) return 'low';[\s\S]{0,160}return 'high';/.test(main), 'unregistered and dynamic tools must default to high risk');
assert(/const hasShellControl = \/\[\\r\\n;&\|<>`\^\(\)\{\}\]\//.test(main), 'auto-mode shell exemption must reject chaining, redirection, and substitutions');
assert(/invokesGitExternal/.test(main) && /--\(\?:ext-diff\|textconv\|show-signature\)/.test(main), 'auto-mode git reads must reject options that invoke configured external programs');
assert(/safePrefix\.test\(cmd\) && !hasShellControl && !invokesGitExternal/.test(main), 'auto-mode bash exemption must require an allowed command with no shell-control or external-program syntax');
assert(/async function runTool\(/.test(main) && /runToolInner/.test(main), 'runTool must wrap the existing implementation');
assert(/recordToolTelemetry\(name, input/.test(main), 'runTool wrapper must record every tool result');
assert(/permissionDenied/.test(main) && /lastPermissionMode/.test(main), 'tool telemetry must include permission information');
assert(/lastInputPreview/.test(main) && /lastResultPreview/.test(main), 'tool telemetry must include replayable input/output previews');
assert(/ipcMain\.handle\('tools:health'/.test(main), 'tools:health IPC must be exposed');
assert(/ipcMain\.handle\('tools:clearHealth'/.test(main), 'tools:clearHealth IPC must be exposed');

assert(/health: \(\) => ipcRenderer\.invoke\('tools:health'\)/.test(preload), 'preload must expose agentTools.health');
assert(/clearHealth: \(\) => ipcRenderer\.invoke\('tools:clearHealth'\)/.test(preload), 'preload must expose agentTools.clearHealth');
assert(/export interface ToolHealthEntry/.test(types), 'renderer types must include ToolHealthEntry');
assert(/export interface ToolRunEntry/.test(types), 'renderer types must include ToolRunEntry');
assert(/health: \(\) => Promise<ToolHealthSnapshot>/.test(types), 'agentTools API type must include health');
assert(/clearHealth: \(\) => Promise<boolean>/.test(types), 'agentTools API type must include clearHealth');

assert(/export function ToolReliabilityModal/.test(modal), 'ToolReliabilityModal must exist');
assert(/window\.api\.agentTools\.health/.test(modal), 'cockpit must load real tool health');
assert(/window\.api\.agentTools\.clearHealth/.test(modal), 'cockpit must clear in-memory telemetry');
assert(/lastFailure/.test(modal) && /avgLatencyMs/.test(modal), 'cockpit must show failures and latency');
assert(/lastInputPreview/.test(modal) && /lastResultPreview/.test(modal), 'cockpit must show replayable input/output previews');
assert(/permissionMode/.test(modal) && /risk/.test(modal), 'cockpit must show permissions/risk');
assert(/clipboard\.writeText/.test(modal), 'cockpit must copy replay/debug payloads');

assert(/ToolReliabilityModal/.test(app), 'app shell must lazy-load tool reliability modal');
assert(/toolReliabilityOpen/.test(app), 'app shell must own tool reliability state');
assert(/'tool-reliability': \(\) => setToolReliabilityOpen\(true\)/.test(app), 'cab route must include tool-reliability');
assert(/'tools-health': \(\) => setToolReliabilityOpen\(true\)/.test(app), 'cab route must include tools-health alias');
assert(/openToolReliability/.test(app), 'command handlers must expose tool reliability');
assert(/label: 'Tool reliability'/.test(commands), 'command palette must include Tool reliability');
assert(/name: '\/tools-health'/.test(slash) && /ctx\.openModal\('tool-reliability'\)/.test(slash), 'slash commands must include /tools-health');
assert(/name: '\/tool-cockpit'/.test(slash), 'slash commands must include /tool-cockpit alias');

assert(!/\[ \] \*\*Tool reliability cockpit\*\*/.test(roadmap), 'tool reliability cockpit must be removed from live roadmap when shipped');
assert(/Tool reliability cockpit/.test(done) && /ToolReliabilityModal/.test(done), 'done ledger must record cockpit evidence');
assert(/Tool reliability cockpit/.test(memory), 'Codex memory must retain cockpit resume fact');

if (!process.exitCode) {
  console.log('tool reliability contract OK');
}
