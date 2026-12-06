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

const types = read('src/types.ts');
const preload = read('electron/preload.ts');
const main = read('electron/main.ts');
const routines = read('src/components/RoutinesModal.tsx');
const chat = read('src/components/ChatPane.tsx');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/RoutineTriggerType = 'schedule' \| 'command' \| 'prompt' \| 'agent' \| 'http' \| 'mcp_tool'/.test(types), 'types must define all routine trigger types');
assert(/triggerType\?: RoutineTriggerType/.test(types), 'Routine must persist triggerType');
assert(/triggerPattern\?: string/.test(types), 'Routine must persist command/prompt trigger pattern');
assert(/httpPath\?: string/.test(types), 'Routine must persist HTTP trigger path');
assert(/mcpToolName\?: string/.test(types), 'Routine must persist MCP/tool trigger name');

assert(/trigger:\s*\(payload: \{ id\?: string; name\?: string; source\?: string; input\?: string \}\)/.test(types), 'renderer types must expose routine.trigger');
assert(/trigger: \(payload: \{ id\?: string; name\?: string; source\?: string; input\?: string \}\) => ipcRenderer\.invoke\('routine:trigger'/.test(preload), 'preload must expose routine.trigger IPC');

assert(/TRIGGER_TYPES/.test(routines), 'Routines modal must render trigger type choices');
assert(/Trigger/.test(routines) && /triggerType/.test(routines), 'Routines modal must edit triggerType');
assert(/Trigger value/.test(routines), 'Routines modal must edit trigger pattern/value');
assert(/triggerTypeOf\(editing\) === 'schedule'/.test(routines), 'Routines modal must keep schedule validation conditional on schedule triggers');
assert(/httpPath/.test(routines) && /mcpToolName/.test(routines), 'Routines modal must expose HTTP and MCP/tool trigger fields');

assert(/findRoutineCommandTrigger/.test(chat), 'ChatPane must resolve command-triggered routines');
assert(/findRoutinePromptTrigger/.test(chat), 'ChatPane must resolve prompt-triggered routines');
assert(/window\.api\.routine\.trigger/.test(chat), 'ChatPane must call routine.trigger for command/prompt triggers');

assert(/routine:trigger/.test(main), 'main must handle routine:trigger IPC');
assert(/RoutineTriggerType/.test(main), 'main must model routine trigger types');
assert(/startRoutineTriggerServer/.test(main), 'main must start a loopback routine HTTP trigger server');
assert(/trigger_type/.test(main) && /trigger_pattern/.test(main), 'schedule_task schema must accept trigger metadata');
assert(/name: 'routine_trigger'/.test(main), 'agent tool surface must include routine_trigger');
assert(/routine_trigger: 'high'/.test(main), 'routine_trigger must be high risk');
assert(/source: 'agent'/.test(main) && /source: 'mcp_tool'/.test(main), 'agent/tool trigger sources must be represented');

assert(!/- \[ \] \*\*Routine trigger types from real Claude/.test(roadmap), 'completed routine trigger item must move out of ROADMAP');
assert(/routine trigger types/i.test(done), 'ROADMAP-DONE must record routine trigger evidence');
assert(/routine trigger types/i.test(memory), 'CODEX memory must retain routine trigger resume facts');

if (!process.exitCode) {
  console.log('routine trigger type contract OK');
}
