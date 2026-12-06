#!/usr/bin/env node
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const disk = {
  main: read('electron/main.ts'),
  approval: read('electron/actionApproval.ts'),
  collab: read('src/components/CollabSessionModal.tsx'),
  elxr: read('src/components/ElxrControlPanel.tsx'),
};

function section(text, start, end) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  return a >= 0 && b > a ? text.slice(a, b) : '';
}

function violations(s) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  const routine = section(s.main, 'function validateSchedule(', 'let routineTriggerServer');
  const fire = section(s.main, 'async function fireRoutineNow(', 'async function handleRoutineHttpTrigger(');
  const dashboard = section(s.main, "if (name === 'dashboard')", "if (name === 'connector_control')");
  const mcpCollect = section(s.main, 'function collectMcpToolDefs(', 'function mcpSend(');
  const remote = section(s.main, "if (name === 'remote_control')", "if (name === 'ask_codex')");
  const skillCatalog = section(s.main, 'function buildSkillCatalogBlockForSession(', 'function listSkillBundledFilesForEntry');
  const gif = section(s.main, "if (name === 'gif_creator')", "if (name === 'dom_trace')");
  const ocr = section(s.main, "if (name === 'ocr_read')", "if (name === 'remember')");

  need(/370 \* 24 \* 3600 \* 1000/.test(routine), 'monthly/yearly cron horizon is not supported');
  need(/routineRunStatsMutation = new Promise/.test(routine) && /await predecessor/.test(routine), 'routine quota mutation is not serialized');
  need(fire.indexOf('Validate the delivery target') >= 0 && fire.indexOf('Validate the delivery target') < fire.indexOf('consumeRoutineDailyRun'), 'routine target must be validated before quota');
  need(/isSafeSkillTriggerPattern\(r\.stopCondition\)/.test(fire), 'routine stop regex must be safety-gated');

  need(/'id' is required for action:rename/.test(dashboard), 'dashboard rename must require an explicit target');
  need(/exact 'name' is required for action:remove/.test(dashboard), 'dashboard remove must require an explicit target');
  need(/dashboardMirrorRemoveFromWorkspace\(target\.workspaceDir, target\.id\)/.test(dashboard), 'dashboard removal must delete its workspace mirror');

  const runToolEntry = section(s.main, 'async function runTool(', 'async function runToolInner(');
  const ghostTool = section(s.main, "if (name === 'ghost_tab_create')", "if (name === 'x_search'");
  need(/allowedToolNames && !allowedToolNames\.has\(name\)/.test(runToolEntry) && runToolEntry.indexOf('allowedToolNames && !allowedToolNames.has(name)') < runToolEntry.indexOf('runToolInner('), 'per-run allowlist must fail closed before every tool dispatch, including ghost targets');
  need(/runTool\(op\.name, op\.input, permissionMode, sessionId, signal, allowedToolNames\)/.test(s.main),
    'recorded browser workflow replay must preserve the caller allowlist');
  need(/runTool\(op, ops\[i\]\?\.input \|\| \{\}, permissionMode, sessionId, signal, allowedToolNames\)/.test(s.main),
    'batch tool dispatch must preserve the caller allowlist');
  need(/\['get_html', 'screenshot'\]\.includes/.test(ghostTool) && !/executeJavaScript\(String\(input\./.test(ghostTool), 'ghost tabs may execute only fixed read/capture actions, never caller-supplied script');

  need(/if \(!p\.ready\) continue;/.test(mcpCollect), 'degraded MCP tools must not remain advertised');
  for (const reason of ['remote-auth-lost','remote-login-failed','remote-ready','remote-start-failed','stdio-exit','stdio-ready','remote-stop']) {
    need(s.main.includes("bumpMcpToolCatalogEpoch('" + reason + "')"), 'MCP catalog epoch missing: ' + reason);
  }
  need(/nowMcpEpoch !== lastMcpCatalogEpoch/.test(s.main) && /collectMcpToolDefs\(sessionId\)/.test(s.main), 'in-flight turns must observe MCP catalog changes');

  need(/const browserWorkflowRecordings = new Map<string, string>/.test(s.main), 'browser workflow recording must be per session');
  need((s.main.match(/pageSnapshots\.delete/g) || []).length >= 3 && /browserWorkflowRecordings\.delete\(id\)/.test(s.main), 'browser session caches must be pruned on session deletion');
  need(/const HAR_EXPORT_MAX_BYTES = 16 \* 1024 \* 1024/.test(s.main), 'HAR export needs an explicit byte cap');
  need(/if \(!wc \|\| wc\.isDestroyed\(\)/.test(gif) && /img\.isEmpty\(\)/.test(gif), 'GIF capture must reject destroyed/empty sources');
  need(/!pick \|\| pick\.thumbnail\.isEmpty\(\)/.test(ocr), 'OCR capture must reject an empty source');

  need(/redactBrowserOpaqueValue\(cookie\.value\)/.test(s.main), 'cookie values must be redacted');
  need(/redactBrowserOpaqueValue\(value\)/.test(s.main), 'storage values must be redacted');
  need(/cross-origin cookie write/.test(s.main) && /showMessageBox/.test(s.main), 'cross-origin cookie writes need an operator grant');

  need(/function posixLiveChildStartTimes\(/.test(s.main) && /fieldsAfterComm\[19\]/.test(s.main), 'POSIX child identity must include creation time');
  need(/action === 'stop'/.test(remote) && /rc\.stop\(id\)/.test(remote), 'remote_control must expose stop');
  need(/rcModule\?\.stopAllSync\(\)/.test(s.main), 'remote-control children must be reaped on quit');

  for (const deadIpc of ['claude:softCancel', 'mcp:register', 'mcp:setSecret']) {
    need(!s.main.includes(`ipcMain.handle('${deadIpc}'`), `dead IPC handler must stay removed: ${deadIpc}`);
  }

  need(/resync_from_hosts/.test(s.main), 'skills need an agent-facing host resync');
  for (const name of ['AskUserQuestion', 'SlashCommand', 'WebFetch', 'WebSearch']) need(s.main.includes(name), 'host tool mapping missing: ' + name);
  need(/tools-enforced=false/.test(skillCatalog) && /call skill_list for metadata/.test(skillCatalog), 'skill tool scope/overflow must be disclosed honestly');
  need(/priority\(b\) - priority\(a\)/.test(skillCatalog), 'skill catalog must rank active/named/triggered skills before recency');
  need(/resolve commands against this machine/.test(skillCatalog) && /trust get_runtime\/the live model catalog/.test(skillCatalog), 'third-party skills must not override host executable or live model truth');

  need(s.approval.includes("replace(/\\.(?:exe|cmd|bat)$/i, '')"), 'Windows .cmd/.bat tool heads must normalize like .exe');
  need(/try[\s\S]{0,100}?clipboard\.writeText[\s\S]{0,120}?catch/.test(s.collab), 'invite copy failure must be surfaced');
  need(/title=\{data\.workspaceDir\}/.test(s.elxr), 'truncated ELXR workspace path must expose its full value');
  return failures;
}

const failures = violations(disk);
const mutants = [
  ['dashboard mirror', 'main', 'dashboardMirrorRemoveFromWorkspace(target.workspaceDir, target.id);', 'void target.id;'],
  ['MCP crash epoch', 'main', "bumpMcpToolCatalogEpoch('remote-auth-lost');", "void 'remote-auth-lost';"],
  ['workflow scope', 'main', 'const browserWorkflowRecordings = new Map<string, string>();', 'let browserWorkflowRecording = null;'],
  ['cookie redaction', 'main', 'redactBrowserOpaqueValue(cookie.value)', 'cookie.value'],
  ['POSIX identity', 'main', 'function posixLiveChildStartTimes(', 'function removedPosixLiveChildStartTimes('],
  ['cmd normalization', 'approval', "replace(/\\.(?:exe|cmd|bat)$/i, '')", "replace(/\\.exe$/i, '')"],
  ['workspace title', 'elxr', 'title={data.workspaceDir}', 'data-full-path={data.workspaceDir}'],
  ['dead IPC resurrection', 'main', "ipcMain.handle('mcp:listConfig'", "ipcMain.handle('mcp:register'"],
  ['skill host truth', 'main', 'resolve commands against this machine', 'trust command names in skill prose'],
  ['nested allowlist', 'main', 'runTool(op.name, op.input, permissionMode, sessionId, signal, allowedToolNames);', 'runTool(op.name, op.input, permissionMode, sessionId, signal);'],
];
for (const [label, key, from, to] of mutants) {
  if (!disk[key].includes(from)) failures.push('mutation setup failed: ' + label);
  else if (violations({ ...disk, [key]: label === 'cmd normalization' ? disk[key].replaceAll(from, to) : disk[key].replace(from, to) }).length === 0) failures.push('mutation survived: ' + label);
}
if (failures.length) {
  console.error('total verification contracts FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log('total verification contracts passed (routines, dashboards, MCP, browser, skills, capture, lifecycle, honesty; 10/10 mutations killed)');
