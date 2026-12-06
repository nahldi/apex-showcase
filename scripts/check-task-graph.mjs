#!/usr/bin/env node
                                                                               
                                                                             
                                                                              

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const modalPath = path.join(root, 'src', 'components', 'TaskGraphModal.tsx');
let modal = fs.readFileSync(modalPath, 'utf8').replace(/\r\n/g, '\n');

const fixtureMutation = process.env.APEX_GUARD_FIXTURE_MUTATION || '';
if (fixtureMutation === 'drop-task-branch-edge') {
  const before = "addEdge(parentId, branchId, 'forked into');";
  const mutated = modal.replace(before, 'void branchId;');
  if (mutated === modal) throw new Error('fixture setup failed: branch-edge statement not found');
  modal = mutated;
} else if (fixtureMutation) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixtureMutation}`);
}

function extractFunction(source, name) {
  const sourceFile = ts.createSourceFile('TaskGraphModal.tsx', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (!found && ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node.getText(sourceFile);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!found) throw new Error(`production helper ${name} not found`);
  return found;
}

const helperNames = [
  'buildGraph',
  'safeRoutines',
  'safeTerminalTabs',
  'recentTranscriptToolCalls',
  'workspaceMatches',
  'normalizePath',
  'fileEditDetail',
  'summarizeResult',
  'isToolError',
  'preview',
  'statusWeight',
  'hostLabel',
  'formatMs',
];

let buildGraph;
try {
  const source = `${helperNames.map((name) => extractFunction(modal, name)).join('\n\n')}\nexport { buildGraph };`;
  const compiled = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  ({ buildGraph } = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`));
} catch (error) {
  throw new Error(`check-task-graph: production graph builder must execute in isolation: ${error?.message || error}`);
}

const parent = {
  id: 'parent',
  title: 'Parent',
  model: 'claude-fable-5',
  messages: [{
    id: 'm1',
    role: 'assistant',
    ts: 100,
    toolCalls: [{ id: 'write-1', name: 'edit_file', input: { path: 'C:/repo/a.ts' }, result: 'edited' }],
  }],
  workspaceDir: 'C:/repo',
  permissionMode: 'default',
  toolsEnabled: true,
  previewUrl: 'https://example.com/a',
  previewTabs: ['https://example.com/a', 'https://docs.example.com/b'],
  updatedAt: 100,
  lastActivityAt: 110,
};
const child = {
  ...parent,
  id: 'child',
  title: 'Child',
  parentSessionId: 'parent',
  messages: [],
  previewUrl: undefined,
  previewTabs: [],
  createdAt: 120,
  updatedAt: 120,
};
const archived = { ...parent, id: 'archived', title: 'Archived', isArchived: true };

const graph = buildGraph({
  sessions: [parent, child, archived],
  activeId: 'child',
  streaming: { child: true },
  settings: {
    routines: [
      { id: 'routine-1', name: 'Nightly', schedule: '0 3 * * *', enabled: true, mode: 'inject', startedAt: 80 },
      null,
      { id: 42, name: 'invalid' },
    ],
    terminalTabs: [
      { id: 'terminal-1', name: 'Repo shell', cwd: 'C:\\repo\\src\\', createdAt: 90 },
      { id: 7, name: 'invalid' },
    ],
  },
  autonomous: [{
    routineId: 'routine-1', running: true, iterationsDone: 2, maxIterations: 5,
    bytesWritten: 20, lastChunkAt: 130, startedAt: 81,
  }],
  processes: [{
    id: 'proc-1', name: 'vite', command: 'npm run dev', status: 'running',
    cwd: 'c:/repo', startedAt: 125, pid: 123, exitCode: null, outputBytes: 2048,
  }],
  remote: [{
    id: 'remote-1', status: 'live', sessionUrl: 'https://remote.example/run',
    cabSessionId: 'parent', cwd: 'C:/repo', startedAt: 126,
  }],
  tools: { recent: [{
    id: 'live-1', name: 'read_file', ok: false, error: 'denied', permissionMode: 'default',
    latencyMs: 12, ts: 140, risk: 'low', inputPreview: 'a.ts', resultPreview: '', sessionId: 'parent',
  }] },
});

const ids = new Set(graph.nodes.map((node) => node.id));
const edge = (from, to, label) => graph.edges.some((item) => item.from === from && item.to === to && item.label === label);

assert.ok(ids.has('session:parent') && ids.has('session:child'), 'live sessions must become graph nodes');
assert.ok(!ids.has('session:archived'), 'archived sessions must stay out of the live task graph');
assert.ok(ids.has('branch:parent:child'), 'parent lineage must become a stable branch node');
assert.ok(edge('session:parent', 'branch:parent:child', 'forked into'), 'parent must connect to its branch node');
assert.ok(edge('branch:parent:child', 'session:child', 'branch session'), 'branch node must connect to its child session');
assert.equal(graph.nodes.find((node) => node.id === 'session:child')?.status, 'running', 'streaming state must outrank active state');
assert.ok(ids.has('browser:parent:0') && ids.has('browser:parent:1'), 'all preview tabs must become browser nodes');
assert.ok(edge('session:parent', 'terminal:terminal-1', 'workspace terminal'), 'normalized nested workspace paths must link terminals');
assert.ok(edge('session:parent', 'process:proc-1', 'workspace process'), 'normalized workspace paths must link processes');
assert.ok(edge('session:parent', 'remote:remote-1', 'remote control'), 'remote control must link to its owning session');
assert.ok(edge('routine:routine-1', 'autonomous:routine-1', 'run status'), 'routine nodes must link to live autonomous runs');
assert.ok(edge('session:parent', 'toolcall:parent:write-1', 'file edit'), 'persisted transcript edits must link to their session');
assert.ok(edge('session:parent', 'toolrun:live-1', 'live tool run'), 'live tool telemetry must link to its session');
assert.equal(graph.nodes.filter((node) => node.kind === 'routine').length, 1, 'malformed routine settings must be ignored');
assert.equal(graph.nodes.filter((node) => node.kind === 'terminal').length, 1, 'malformed terminal settings must be ignored');
assert.equal(graph.nodes[0]?.id, 'toolrun:live-1', 'error nodes must sort ahead of running and active work');
assert.equal(new Set(graph.nodes.map((node) => node.id)).size, graph.nodes.length, 'graph node ids must stay unique');

                                                                              
                                                                
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
assert.match(pkg, /"check:task-graph"\s*:\s*"node scripts\/check-task-graph\.mjs"/, 'package.json must register check:task-graph');

console.log('check-task-graph: OK (real graph builder executed across sessions, branches, workspaces, routines, remote, and tools)');
