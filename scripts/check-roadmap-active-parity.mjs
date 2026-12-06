#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptsDir, '..');
const guards = [
  'check-roadmap-backend-contracts.mjs',
  'check-roadmap-active-surfaces.mjs',
];

const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const pauseSources = {
  main: read('electron/main.ts'),
  preload: read('electron/preload.ts'),
  types: read('src/types.ts'),
  mission: read('src/components/MissionControlPanel.tsx'),
};

function pauseResumeParityContract(sources) {
  return sources.types.includes('pauseSubagent: (agentId: string)')
    && sources.types.includes('resumeSubagent: (agentId: string)')
    && !/pauseSubagent\?\s*:|resumeSubagent\?\s*:/.test(sources.types)
    && sources.main.includes("ipcMain.handle('workflow:pause-subagent'")
    && sources.main.includes('setSubagentWorkerPaused(agentId, true)')
    && sources.main.includes("ipcMain.handle('workflow:resume-subagent'")
    && sources.main.includes('setSubagentWorkerPaused(agentId, false)')
    && sources.preload.includes("ipcRenderer.invoke('workflow:pause-subagent', agentId)")
    && sources.preload.includes("ipcRenderer.invoke('workflow:resume-subagent', agentId)")
    && sources.mission.includes("typeof window.api.workflow.pauseSubagent === 'function'")
    && sources.mission.includes("typeof window.api.workflow.resumeSubagent === 'function'")
    && sources.mission.includes('if (!selected || !supportsPause) return;')
    && sources.mission.includes('if (!action) return;')
    && sources.mission.includes('supportsPause &&');
}

let exitCode = 0;
for (const guard of guards) {
  const result = spawnSync(process.execPath, [path.join(scriptsDir, guard)], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(`failed to execute ${guard}: ${result.error.message}`);
    exitCode = 1;
  } else if (result.signal) {
    console.error(`${guard} terminated by signal ${result.signal}`);
    exitCode = 1;
  } else if (result.status !== 0) {
    exitCode = result.status ?? 1;
  }
}

if (!pauseResumeParityContract(pauseSources)) {
  console.error('roadmap active parity: shipped pause/resume contract is incomplete');
  exitCode = 1;
}

const pauseMutants = [
  ['required type', { ...pauseSources, types: pauseSources.types.replace('resumeSubagent:', 'resumeSubagent?:') }],
  ['main IPC', { ...pauseSources, main: pauseSources.main.replace("workflow:resume-subagent", 'workflow:resume-detached') }],
  ['preload IPC', { ...pauseSources, preload: pauseSources.preload.replace("workflow:pause-subagent", 'workflow:pause-detached') }],
  ['runtime guard', { ...pauseSources, mission: pauseSources.mission.replace('if (!selected || !supportsPause) return;', 'if (!selected) return;') }],
  ['UI control gate', { ...pauseSources, mission: pauseSources.mission.replace('supportsPause &&', 'true &&') }],
];
for (const [name, mutant] of pauseMutants) {
  const changed = Object.keys(pauseSources).some((key) => mutant[key] !== pauseSources[key]);
  if (!changed || pauseResumeParityContract(mutant)) {
    console.error('roadmap active parity: pause/resume mutation escaped: ' + name);
    exitCode = 1;
  }
}

if (exitCode !== 0) process.exit(1);
console.log(`roadmap active parity: PASS (${pauseMutants.length} pause/resume mutation teeth)`);
