#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const types = read('src/types.ts');
const store = read('src/stores/artifacts.ts');
const artifacts = read('src/components/ArtifactsModal.tsx');
const settings = read('src/components/SettingsPage.tsx');
const spaces = read('src/components/SpacesModal.tsx');
const mission = read('src/components/MissionControlPanel.tsx');
const capabilityContract = read('electron/capabilityContracts.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');

let passed = 0;
let failed = 0;

function check(name, ok, hint = '') {
  if (ok) {
    passed += 1;
    console.log('  ok  ' + name);
    return;
  }
  failed += 1;
  console.error('FAIL  ' + name + (hint ? '\n      ' + hint : ''));
}

function hasAll(source, needles) {
  return needles.every((needle) => source.includes(needle));
}

function pauseResumeShippedContract(sources) {
  return hasAll(sources.types, [
    'pauseSubagent: (agentId: string)',
    'resumeSubagent: (agentId: string)',
  ])
    && !/pauseSubagent\?\s*:|resumeSubagent\?\s*:/.test(sources.types)
    && hasAll(sources.main, [
      "ipcMain.handle('workflow:pause-subagent'",
      'setSubagentWorkerPaused(agentId, true)',
      "ipcMain.handle('workflow:resume-subagent'",
      'setSubagentWorkerPaused(agentId, false)',
    ])
    && hasAll(sources.preload, [
      'pauseSubagent: (agentId: string) =>',
      "ipcRenderer.invoke('workflow:pause-subagent', agentId)",
      'resumeSubagent: (agentId: string) =>',
      "ipcRenderer.invoke('workflow:resume-subagent', agentId)",
    ])
    && hasAll(sources.mission, [
      "typeof window.api.workflow.pauseSubagent === 'function'",
      "typeof window.api.workflow.resumeSubagent === 'function'",
      'async function togglePauseSelected()',
      'if (!selected || !supportsPause) return;',
      'if (!action) return;',
      'supportsPause &&',
    ]);
}

check(
  'artifact contract is versioned and additive',
  hasAll(types, [
    'export interface ArtifactStageVersion',
    'version: number;',
    "export type ArtifactStageFormat = 'html' | 'markdown' | 'chart';",
    'versions: ArtifactStageVersion[];',
    'versionId?: string;',
  ]),
);
check(
  'artifact history persists with bounded entries and versions',
  hasAll(store, [
    "ARTIFACT_STAGE_STORAGE_KEY = 'apex.artifact-stage.v1'",
    'ARTIFACT_HISTORY_CAP = 60',
    'VERSION_HISTORY_CAP = 12',
    'MAX_PERSISTED_CHARS',
    'window.localStorage.setItem',
    'loadHistory()',
  ]),
);
check(
  'identical renderer replays do not create fake versions',
  hasAll(store, ['contentSignature', 'sameAsLatest', 'existing!.versions']),
);
check(
  'Artifact Stage exposes exact version reopen',
  hasAll(artifacts, [
    'title="Artifact Stage"',
    'selected.versions.map',
    'reopenVersion(selected, version)',
    "new CustomEvent('cab:reshow-panel'",
    'versionId: version.id',
    'v{version.version}',
  ]),
);
check(
  'Artifact Stage keeps loading, empty, and dashboard-error states',
  hasAll(artifacts, ['dashLoading', '<Skeleton', '<EmptyState', 'Dashboard index unavailable:', 'Retry']),
);

const coworkStart = settings.indexOf('function CoworkTab()');
const coworkEnd = settings.indexOf('function ClaudeInChromeTab()', coworkStart);
const cowork = coworkStart >= 0 && coworkEnd > coworkStart ? settings.slice(coworkStart, coworkEnd) : '';
check(
  'Cowork dead-end copy is removed',
  !settings.includes('Not enabled in Apex') && !settings.includes('not enabled in Apex'),
);
check(
  'Cowork controls a real local workspace and existing session fields',
  hasAll(cowork, [
    'window.api.workspace.pick()',
    'workspaceDir: folder',
    'cwd: folder',
    'originCwd: folder',
    'toolsEnabled',
    'permissionMode',
  ]),
);
check(
  'Cowork links to live activity and workspace organization',
  hasAll(cowork, [
    'openMissionControlWindow',
    "detail: 'projects'",
    "detail: 'spaces'",
    'openInExplorer',
  ]),
);

const connectorStart = settings.indexOf('function connectorState(');
const connectorEnd = settings.indexOf('function ClaudeCodeTab()', connectorStart);
const connectors = connectorStart >= 0 && connectorEnd > connectorStart ? settings.slice(connectorStart, connectorEnd) : '';
check(
  'connector health unifies config, runtime, and plugins',
  hasAll(connectors, [
    'listConfig?.()',
    'status?.()',
    'pluginApi?.list?.()',
    'Connector health summary',
    'MCP runtimes',
    'Plugin health',
  ]),
);
check(
  'connector status stays live and actionable',
  hasAll(connectors, [
    'onStatusChanged',
    'window.api.mcp.start(name)',
    'window.api.mcp.stop(name)',
    "label: 'Ready'",
    "label: 'Needs attention'",
  ]),
);
check(
  'connector health has loading, empty, error, and retry states',
  hasAll(connectors, [
    'statuses == null',
    'No MCP connectors configured.',
    'loadErr',
    'Retry',
  ]),
);

check(
  'Spaces supports real folder pinning',
  hasAll(spaces, [
    'async function addFolder()',
    'window.api.workspace.pick()',
    'folders: [...(editing.folders ?? []), folder]',
    'openInExplorer(folder)',
  ]),
);
check(
  'Spaces supports validated reference links',
  hasAll(spaces, [
    'function normalizeLink',
    "url.protocol !== 'http:'",
    "url.protocol !== 'https:'",
    'function addLink()',
    'window.api.browser.openExternal(link.url)',
  ]),
);
check(
  'Spaces preserves and exposes unresolved membership truth',
  hasAll(spaces, [
    'const missing = editing.sessionIds.filter',
    'Missing session',
    'saved member',
    'space.sessionIds.length',
    'missingCount',
  ]),
);
check(
  'Space contract names folders, links, and authoritative members',
  hasAll(types, [
    'export interface SpaceLink',
    'sessionIds: string[];',
    'folders?: string[];',
    'links?: SpaceLink[];',
  ]),
);

check(
  'Work Swarm sends a shared goal through real steer calls',
  hasAll(mission, [
    'async function sendGoal()',
    'running.map((lane) => window.api.workflow.steerSubagent',
    'Swarm goal:',
    'Send goal',
  ]),
);
check(
  'Work Swarm supports lane selection, steer, and terminal Stop',
  hasAll(mission, [
    'selectedAgentId',
    'async function steerSelected()',
    'async function stopSelected()',
    'window.api.workflow.killSubagent',
    'Steer the selected lane',
  ]),
);
check(
  'pause and resume are shipped end-to-end and runtime-safe',
  pauseResumeShippedContract({ main, preload, types, mission }),
);
check(
  'finished worker handoffs merge into versioned Artifact Stage',
  hasAll(mission, [
    'function mergeToStage',
    "source: 'worker-merge'",
    'addArtifact({',
    'Merge into Artifact Stage',
  ]),
);
check(
  'typing surfaces contain no decorative radar or pulse loop',
  !/radar|animate-pulse|particle-field/i.test([artifacts, settings, spaces, mission].join('\n')),
);
check(
  'new product controls carry explicit accessible names or visible labels',
  hasAll(artifacts, ['aria-label="Search artifact history"', 'aria-label="Artifact version history"'])
    && hasAll(spaces, ['aria-label="Filter sessions"', 'aria-label="Link URL"'])
    && hasAll(mission, ['aria-label="Work Swarm goal"', 'aria-label="Steer selected worker"']),
);

const rowRemovalMutants = [
  ['artifact-stage', artifacts, 'reopenVersion(selected, version)', (source) => hasAll(source, ['selected.versions.map', 'reopenVersion(selected, version)'])],
  ['cowork', cowork, 'window.api.workspace.pick()', (source) => hasAll(source, ['window.api.workspace.pick()', 'workspaceDir: folder'])],
  ['spaces-2', spaces, 'folders: [...(editing.folders ?? []), folder]', (source) => hasAll(source, ['folders: [...(editing.folders ?? []), folder]', 'openInExplorer(folder)'])],
  ['work-swarm', mission, 'running.map((lane) => window.api.workflow.steerSubagent', (source) => hasAll(source, ['running.map((lane) => window.api.workflow.steerSubagent', 'async function stopSelected()'])],
  ['connector-health', connectors, 'return onStatusChanged(() => void refreshHealth());', (source) => hasAll(source, ['return onStatusChanged(() => void refreshHealth());', 'Connector health summary'])],
  ['gpt-filechange', main, "const ok = status === 'completed';", (source) => hasAll(source, ["item?.type === 'fileChange'", "const ok = status === 'completed';", 'Codex applied ${count} native file change']) && !/routeNativeFileChange/.test(source)],
];

for (const [row, source, marker, validates] of rowRemovalMutants) {
  const mutant = source.replace(marker, '');
  check(
    row + ' removal mutant is rejected',
    mutant !== source && !validates(mutant),
    'guard must fail when the load-bearing ' + row + ' marker is removed',
  );
}

const pauseResumeMutants = [
  ['required renderer type', { main, preload, types: types.replace('pauseSubagent:', 'pauseSubagent?:'), mission }],
  ['main pause IPC', { main: main.replace("workflow:pause-subagent", 'workflow:pause-detached'), preload, types, mission }],
  ['preload resume IPC', { main, preload: preload.replace("workflow:resume-subagent", 'workflow:resume-detached'), types, mission }],
  ['runtime availability guard', { main, preload, types, mission: mission.replace('if (!selected || !supportsPause) return;', 'if (!selected) return;') }],
  ['resolved action guard', { main, preload, types, mission: mission.replace('if (!action) return;', '') }],
];

for (const [name, sources] of pauseResumeMutants) {
  const changed = sources.main !== main || sources.preload !== preload || sources.types !== types || sources.mission !== mission;
  check(
    'pause/resume ' + name + ' mutation is rejected',
    changed && !pauseResumeShippedContract(sources),
    'guard must fail when the shipped pause/resume ' + name + ' is removed',
  );
}

if (failed > 0) {
  console.error(`\nroadmap active surfaces: FAIL (${failed} failed, ${passed} passed)`);
  process.exit(1);
}

console.log(`\nroadmap active surfaces: PASS (${passed}/${passed}; ${rowRemovalMutants.length + pauseResumeMutants.length} mutation teeth)`);
