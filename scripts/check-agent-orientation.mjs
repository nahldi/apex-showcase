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

const modal = read('src/components/AgentOrientationModal.tsx');
const app = read('src/App.tsx');
const commands = read('src/components/CommandPalette.tsx');
const slash = read('src/lib/slashCommands.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/export function AgentOrientationModal/.test(modal), 'orientation modal must export AgentOrientationModal');
assert(/window\.api\.agentTools\.list/.test(modal), 'orientation must show available app tools');
assert(/window\.api\.mcp\.status/.test(modal), 'orientation must show MCP status');
assert(/window\.api\.memory\.list/.test(modal), 'orientation must show memory scope/files');
assert(/window\.api\.git\.summary/.test(modal), 'orientation must show git status');
assert(/window\.api\.app\.channelInfo/.test(modal), 'orientation must show prod/dev build channel');
assert(/window\.api\.routine\.stats/.test(modal), 'orientation must show running routine budget');
assert(/window\.api\.autonomous\.list/.test(modal), 'orientation must show currently running autonomous tasks');
assert(/window\.api\.auth\.status/.test(modal) && /window\.api\.openai\.status/.test(modal), 'orientation must show both provider auth states');
assert(/providerState\?\.openai/.test(modal) && /codexThreadId/.test(modal), 'orientation must expose persistent Codex thread continuity');
assert(/previewUrl/.test(modal) && /previewTabs/.test(modal), 'orientation must show browser page state');
assert(/contextWindowFor/.test(modal) && /conic-gradient/.test(modal), 'orientation must show live context ring math');

assert(/AgentOrientationModal/.test(app), 'app shell must lazy-load the orientation modal');
assert(/const \[orientationOpen, setOrientationOpen\]/.test(app), 'app shell must own orientation modal state');
assert(/orientation: \(\) => setOrientationOpen\(true\)/.test(app), 'cab:open-modal route must include orientation');
assert(/orient: \(\) => setOrientationOpen\(true\)/.test(app), 'cab:open-modal route must include orient alias');
assert(/openOrientation: \(\) => setOrientationOpen\(true\)/.test(app), 'command handlers must expose orientation');
assert(/<AgentOrientationModal open=\{orientationOpen\}/.test(app), 'app shell must render the orientation modal');

assert(/openOrientation: \(\) => void/.test(commands), 'command palette handler type must include orientation');
assert(/id: 'orientation'/.test(commands) && /label: 'Agent orientation'/.test(commands), 'command palette must include Agent orientation');

assert(/\| 'orientation'/.test(slash), 'slash modal union must include orientation');
assert(/name: '\/orient'/.test(slash) && /ctx\.openModal\('orientation'\)/.test(slash), 'slash commands must include /orient');
assert(/name: '\/orientation'/.test(slash), 'slash commands must include /orientation alias');
assert(/name: '\/usage'[\s\S]*?ctx\.openModal\('usage'\)/.test(slash), '/usage must open the Usage modal, not the profile dashboard');

assert(!/\[ \] \*\*Self-orientation dashboard\*\*/.test(roadmap), 'self-orientation dashboard must be removed from live roadmap when shipped');
assert(/Self-orientation dashboard/.test(done) && /AgentOrientationModal/.test(done), 'done ledger must record orientation dashboard evidence');
assert(/Agent orientation dashboard/.test(memory), 'Codex memory must retain the orientation dashboard resume fact');

if (!process.exitCode) {
  console.log('agent orientation contract OK');
}
