#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = {
  contract: 'electron/capabilityContracts.ts',
  main: 'electron/main.ts',
  preload: 'electron/preload.ts',
  mobile: 'electron/mobilePortal.ts',
  types: 'src/types.ts',
  spaces: 'src/components/SpacesModal.tsx',
};
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const snapshot = Object.fromEntries(Object.entries(files).map(([key, file]) => [key, read(file)]));

function failures(s) {
  const out = [];
  const need = (row, ok, detail) => { if (!ok) out.push(row + ': ' + detail); };
  const all = (source, needles) => needles.every((needle) => source.includes(needle));

  need('shared', all(s.contract, [
    'ROADMAP_CAPABILITY_CONTRACT_VERSION = 1',
    'parentSessionId: string;',
    "if (sid !== parent) return resultError(request, 'parent-mismatch'",
    "const receiptKey = sid + '\\u0000' + request.actionId",
    'atomicWrite(this.deps.stateFile',
  ]), 'version, parent ownership, idempotency receipt, or atomic state write missing');

  need('artifact-stage', all(s.contract, [
    "'artifact.stage'",
    "'artifact.select'",
    "'artifact.archive'",
    'activeVersionId: string;',
    'versions: RoadmapArtifactVersion[];',
    'path.join(this.deps.artifactRoot, scopedId(sessionId), artifactId)',
  ]), 'versioned parent-scoped stage/history contract missing');

  need('cowork', all(s.contract, [
    "'cowork.ensure'",
    "'cowork.pause'",
    "'cowork.resume'",
    'path.join(this.deps.coworkRoot, scopedId(sid))',
    'sourceWorkspaceDir: this.deps.workspaceForSession(sid) || undefined',
  ]), 'isolated local workspace contract missing');

  need('spaces-2', all(s.types, [
    'export interface SpaceLink',
    'sessionIds: string[];',
    'folders?: string[];',
    'links?: SpaceLink[];',
  ]) && all(s.spaces, [
    'window.api.workspace.pick()',
    'openInExplorer(folder)',
    'window.api.browser.openExternal(link.url)',
  ]), 'authoritative members, folder pins, or validated links missing');

  need('work-swarm', all(s.contract, [
    "'swarm.set-goal'",
    "'swarm.pause-dispatch'",
    "'swarm.resume-dispatch'",
    "'swarm.steer-worker'",
    "'swarm.stop-worker'",
    "'swarm.stage-artifact'",
    'workers.filter((worker) => worker.parentSessionId === sessionId)',
  ]) && all(s.main, [
    'messageSubagentWorker(workerId, message, parentSessionId)',
    'stopSubagentWorker(workerId, parentSessionId',
  ]), 'parent-scoped worker controls missing');

  need('connector-health', all(s.contract, [
    "'connectors.refresh-health'",
    'health: RoadmapConnectorHealth[];',
    'connectorHealth: (parentSessionId: string)',
  ]) && all(s.main, [
    'connectorHealth: () => roadmapConnectorHealth()',
    'mobilePortal?.pushRoadmapCapabilityState(snapshot)',
  ]) && s.mobile.includes('pushRoadmapCapabilityState(snapshot: RoadmapCapabilitySnapshot)'), 'mobile live health push missing');

  need('gpt-filechange', all(s.main, [
    "item?.type === 'fileChange'",
    "const ok = status === 'completed';",
    'Codex applied ${count} native file change',
  ]) && !/routeNativeFileChange|translateCodexFileChanges/.test(s.main), 'native fileChange must trust terminal app-server status and never double-apply the diff');

  need('bridge', [
    "ipcRenderer.invoke('roadmap-capabilities:get', sessionId)",
    "ipcRenderer.invoke('roadmap-capabilities:action', request)",
    "ipcRenderer.on('roadmap-capabilities:changed', h)",
  ].every(n => !s.preload.includes(n)) && all(s.mobile, [
    'roadmapCapabilityContractVersion: 1',
    'actionRoadmapCapability(request)',
  ]), 'dead desktop preload bridge must remain absent or mobile capability contract missing');

  return out;
}

const baseFailures = failures(snapshot);
if (baseFailures.length) {
  for (const failure of baseFailures) console.error('FAIL  ' + failure);
  process.exit(1);
}

const mutants = [
  ['artifact-stage', 'contract', "'artifact.stage'", "'artifact.removed'"],
  ['cowork', 'contract', "'cowork.ensure'", "'cowork.removed'"],
  ['spaces-2', 'types', 'folders?: string[];', 'foldersRemoved?: string[];'],
  ['work-swarm', 'contract', "'swarm.set-goal'", "'swarm.removed'"],
  ['connector-health', 'contract', "'connectors.refresh-health'", "'connectors.removed'"],
  ['gpt-filechange', 'main', "const ok = status === 'completed';", 'const ok = true;'],
  ['connector-health', 'main', 'mobilePortal?.pushRoadmapCapabilityState(snapshot)', '/* removed mobile push */'],
  { row: 'bridge', file: 'preload', insert: "ipcRenderer.invoke('roadmap-capabilities:get', sessionId)\nipcRenderer.invoke('roadmap-capabilities:action', request)\nipcRenderer.on('roadmap-capabilities:changed', h)" },
];

for (const entry of mutants) {
  let row, file, from, to, insertText;
  if (Array.isArray(entry)) {
    [row, file, from, to] = entry;
  } else if (entry && typeof entry === 'object') {
    ({ row, file, from, to, insert: insertText } = entry);
  }
  if (from && !snapshot[file].includes(from)) throw new Error('mutant target missing: ' + row);
  let code = snapshot[file];
  if (from && to) {
    code = code.replaceAll(from, to);
  } else if (insertText) {
    code = code + '\n' + insertText;
  }
  const mutant = { ...snapshot, [file]: code };
  if (!failures(mutant).some((failure) => failure.startsWith(row + ':'))) {
    throw new Error('removal mutant survived: ' + row);
  }
}

console.log('roadmap backend contracts: PASS (8 contracts; 8/8 roadmap removal mutants killed)');
