                                                                            
                                                                         
                                                                         
import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

let failures = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures += 1;
  }
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const pkg = read('package.json');

const grIdx = main.indexOf("if (name === 'get_runtime')");
assert(grIdx > 0, 'get_runtime handler must exist');
const grBody = main.slice(grIdx, grIdx + 18000);

for (const field of [
  'host',
  'time',
  'session',
  'budgets',
  'scopes',
  'capabilities',
  'recent_degraded_capabilities',
  'human_handoff',
]) {
  assert(grBody.includes(`${field}:`), `get_runtime must report ${field}`);
}

for (const field of [
  'current_working_directory',
  'workspace_roots',
  'timezone',
  'locale',
  'user_estimated_location',
  'filesystem',
  'network',
  'browser',
  'destructive_actions',
  'tools_sent',
  'mcp_servers',
  'connectors',
]) {
  assert(grBody.includes(`${field}:`), `get_runtime must include ${field}`);
}

assert(/name:\s*'capability_registry'/.test(main), 'TOOL_DEFS must expose capability_registry');
assert(/if \(name === 'capability_registry'\)/.test(main), 'runTool must dispatch capability_registry');
assert(/buildCapabilityRegistry\(/.test(main), 'capability_registry must use the shared registry builder');
assert(/input_schema/.test(main) && /permission_requirement/.test(main), 'capability entries must include schema and permission requirement');
assert(/blocked_reason/.test(main) && /failure_modes/.test(main), 'capability entries must include blocked state and failure modes');
assert(/example_input/.test(main), 'capability entries must include examples');
assert(/capability_registry:\s*'low'/.test(main), 'capability_registry must be low risk');

const toolsListIdx = main.indexOf("ipcMain.handle('tools:list'");
assert(toolsListIdx > 0, 'tools:list IPC must exist');
const toolsListBody = main.slice(toolsListIdx, toolsListIdx + 1400);
assert(/buildCapabilityRegistry/.test(toolsListBody), 'tools:list must use the same capability registry data');
assert(/input_schema/.test(toolsListBody) && /risk/.test(toolsListBody), 'tools:list must expose schema and risk to the renderer');

assert(/agentTools:\s*\{[\s\S]*list:\s*\([^)]*\).*input_schema/.test(preload), 'preload agentTools.list type must include schema');
assert(/interface AgentToolCapability[\s\S]*input_schema\?: unknown/.test(types), 'AgentToolCapability must include input_schema');
assert(/list:\s*\(\) => Promise<AgentToolCapability\[\]>/.test(types), 'window.api agentTools.list must return AgentToolCapability[]');
assert(/"check:agent-runtime-context":\s*"node scripts\/check-agent-runtime-context\.mjs"/.test(pkg), 'package.json must register check:agent-runtime-context');

if (failures) {
  console.error(`\ncheck:agent-runtime-context FAILED (${failures})`);
  process.exit(1);
}

console.log('agent runtime context contract OK');
