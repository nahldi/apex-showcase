import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const mainPath = path.join(here, '..', 'electron', 'main.ts');
const normalize = (s) => s.replace(/\r\n/g, '\n');
const source = normalize(readFileSync(mainPath, 'utf8'));

function failures(main) {
  const out = [];
  const need = (ok, message) => { if (!ok) out.push(message); };
  need(/interface FileUndoEntry \{[^}]*owner: string;/.test(main), 'undo entries must carry an owner');
  need(/const undoCallerAgentId = getActingAgent\(\)\?\.agentId;/.test(main), 'caller agent identity must be captured');
  need(/const undoOwner = undoCallerAgentId \?\? `main:\$\{sessionId \|\| 'active'\}`;/.test(main), 'main edits need a stable session owner marker');
  need(/const undoEntryOwnedByCaller = \(entry: FileUndoEntry\): boolean => !undoCallerAgentId \|\| entry\.owner === undoCallerAgentId;/.test(main), 'worker ownership filter and main bypass are required');
  need((main.match(/pushFileUndo\(\{[^\n]*owner: undoOwner,/g) || []).length === 3, 'all three edit paths must stamp the acting owner');
  need(/fileUndoStack\s*\.filter\(undoEntryOwnedByCaller\)/.test(main), 'worker history must exclude other owners');
  need(/undoEntryOwnedByCaller\(fileUndoStack\[i\]\)/.test(main), 'undo selection must enforce entry ownership');
  need(/no undoable edit owned by this agent/.test(main), 'ineligible undo needs a clear ownership message');
  const undoAt = main.indexOf("if (name === 'undo_file_edit')");
  const undoEnd = main.indexOf('// Common cwd realpath', undoAt);
  const undoBlock = undoAt >= 0 && undoEnd > undoAt ? main.slice(undoAt, undoEnd) : '';
  need(/const undoLeaseErr = enforceFileLease\(undoPath\);\s*if \(undoLeaseErr\) return undoLeaseErr;/.test(undoBlock), 'undo mutation must enforce the file lease');
  need(/win\.webContents\.send\('agent:open-file', \{ path: p, sessionId \}\);/.test(main), 'open-file emit must carry the calling sessionId');
  return out;
}

function selectUndoIndex(entries, callerAgentId, wantPath = null) {
  const owned = (entry) => !callerAgentId || entry.owner === callerAgentId;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (owned(entries[i]) && (!wantPath || entries[i].path === wantPath)) return i;
  }
  return -1;
}

const entries = [
  { owner: 'agent-a', path: 'a.ts' },
  { owner: 'agent-b', path: 'b.ts' },
];
assert.equal(selectUndoIndex(entries, 'agent-a'), 0, 'agent A must skip newer agent B edit');
assert.equal(selectUndoIndex(entries, 'agent-c'), -1, 'second agent cannot pop another owner\'s entry');
assert.equal(selectUndoIndex(entries, 'agent-c', 'a.ts'), -1, 'path form cannot pop another owner\'s entry');
assert.equal(selectUndoIndex(entries, undefined), 1, 'main session retains process-wide bypass');
assert.equal(selectUndoIndex(entries, undefined, 'a.ts'), 0, 'main path form retains bypass');

const liveFailures = failures(source);
assert.deepEqual(liveFailures, [], liveFailures.join('\n'));

const mutants = [
  ['drop owner filter', "const undoEntryOwnedByCaller = (entry: FileUndoEntry): boolean => !undoCallerAgentId || entry.owner === undoCallerAgentId;", "const undoEntryOwnedByCaller = (_entry: FileUndoEntry): boolean => true;"],
  ['drop lease call', "      const undoLeaseErr = enforceFileLease(undoPath);\n      if (undoLeaseErr) return undoLeaseErr;\n", ''],
];
for (const [name, from, to] of mutants) {
  assert.ok(source.includes(from), `mutant anchor missing: ${name}`);
  const mutant = source.replace(from, to);
  assert.notDeepEqual(failures(mutant), [], `negative mutant survived: ${name}`);
}

console.log(`check-undo-ownership: PASS (5 behavior cases, ${mutants.length} mutants killed)`);
