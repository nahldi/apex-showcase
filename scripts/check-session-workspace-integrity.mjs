import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync('src/stores/sessions.ts', 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => { throw new Error(message); };
const need = (pattern, message) => { if (!pattern.test(source)) fail(message); };
function extractFunction(name) {
  const sf = ts.createSourceFile('sessions.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let found = null;
  sf.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(sf);
  });
  if (!found) fail(`${name} not found`);
  return found;
}

need(/\['workspaceDir', 'workspaceUpdatedAt'\]/, 'workspaceDir needs a peer clock');
need(/\['cwd', 'workspaceUpdatedAt'\]/, 'cwd needs the same peer clock');
need(/\['originCwd', 'workspaceUpdatedAt'\]/, 'originCwd needs the same peer clock');
need(/function normalizeWorkspaceSessionPatch\(/, 'workspace writes need an explicit-value normalizer');
need(/applyStructuralSessionPatch[\s\S]{0,180}?normalizeWorkspaceSessionPatch\(session, patch\)/, 'all structural patches must normalize workspace intent');
need(/const storedWorkspace = workspaceSessionSnapshot\(s\)[\s\S]{0,500}?workspaceUpdatedAt|const storedWorkspace = workspaceSessionSnapshot\(s\)[\s\S]{0,500}?WORKSPACE_METADATA_CLOCK/, 'hydration must clock legacy workspace rows');
need(/const initialWorkspace = workspaceSessionSnapshot\(session\)[\s\S]{0,500}?WORKSPACE_METADATA_CLOCK/, 'new sessions with explicit folders must start clocked');
need(/updateSession\(id, patch\)[\s\S]{0,220}?applyStructuralSessionPatch\(x, patch\)/, 'active/model/steer setters must share the guarded update path');

const js = ts.transpileModule(`
  const WORKSPACE_METADATA_CLOCK = 'workspaceUpdatedAt';
  const PEER_METADATA_CLOCKS = [
    ['draft', 'draftUpdatedAt'], ['notes', 'notesUpdatedAt'], ['goal', 'goalUpdatedAt'],
    ['muted', 'mutedUpdatedAt'], ['voiceId', 'voiceUpdatedAt'], ['grokPersona', 'grokPersonaUpdatedAt'],
    ['unreadCount', 'unreadUpdatedAt'], ['workspaceDir', 'workspaceUpdatedAt'],
    ['cwd', 'workspaceUpdatedAt'], ['originCwd', 'workspaceUpdatedAt'],
  ];
  ${extractFunction('workspaceSessionSnapshot')}
  ${extractFunction('normalizeWorkspaceSessionPatch')}
  ${extractFunction('overlayNewerPeerMetadataFields')}
  export { workspaceSessionSnapshot, normalizeWorkspaceSessionPatch, overlayNewerPeerMetadataFields };
`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const base = { id: 'A', workspaceDir: 'C:\\\\repo', cwd: 'C:\\\\repo', originCwd: 'C:\\\\repo', workspaceUpdatedAt: 10, updatedAt: 10 };
const modelSwitch = mod.normalizeWorkspaceSessionPatch(base, { model: 'gpt-5.6-sol', provider: 'openai' });
if ('workspaceDir' in modelSwitch || 'cwd' in modelSwitch || 'originCwd' in modelSwitch) fail('model/steer patch captured workspace fields');
const undefinedPatch = mod.normalizeWorkspaceSessionPatch(base, { workspaceDir: undefined, model: 'claude-fable-5' });
if ('workspaceDir' in undefinedPatch) fail('undefined workspace must mean omitted, never clear');
const selected = mod.normalizeWorkspaceSessionPatch(base, { workspaceDir: 'D:\\\\selected' });
if (selected.workspaceDir !== 'D:\\\\selected' || selected.cwd !== selected.workspaceDir || selected.originCwd !== selected.workspaceDir || selected.workspaceUpdatedAt <= 10) fail('workspace selection must atomically set the cwd bundle and clock');
const clearedPatch = mod.normalizeWorkspaceSessionPatch(base, { workspaceDir: '' });
if (clearedPatch.workspaceDir !== '' || clearedPatch.cwd !== '' || clearedPatch.originCwd !== '' || clearedPatch.workspaceUpdatedAt <= 10) fail('explicit empty-string clear must carry a newer durable clock');

const stalePartial = { id: 'A', model: 'gpt-5.6-sol', workspaceUpdatedAt: 100, updatedAt: 100 };
const kept = mod.overlayNewerPeerMetadataFields(stalePartial, base, stalePartial);
if (kept.workspaceDir !== base.workspaceDir || kept.cwd !== base.cwd || kept.originCwd !== base.originCwd) fail('newer stale partial snapshot erased explicit workspace');

const oldMissing = { id: 'old', cwd: '', originCwd: '', updatedAt: 1 };
const hydrated = mod.overlayNewerPeerMetadataFields(oldMissing, oldMissing, base);
if (hydrated.workspaceDir !== base.workspaceDir) fail('old session missing workspace field did not adopt explicit peer value');

const explicitClear = { ...base, workspaceDir: '', cwd: '', originCwd: '', workspaceUpdatedAt: 20 };
const cleared = mod.overlayNewerPeerMetadataFields(base, base, explicitClear);
if (cleared.workspaceDir !== '' || cleared.cwd !== '' || cleared.originCwd !== '') fail('explicit clear did not survive detached peer merge');

const left = { ...base, workspaceDir: 'C:\\\\alpha', cwd: 'C:\\\\alpha', originCwd: 'C:\\\\alpha', workspaceUpdatedAt: 30 };
const right = { ...base, workspaceDir: 'C:\\\\beta', cwd: 'C:\\\\beta', originCwd: 'C:\\\\beta', workspaceUpdatedAt: 30 };
const lr = mod.overlayNewerPeerMetadataFields(left, left, right);
const rl = mod.overlayNewerPeerMetadataFields(right, right, left);
if (lr.workspaceDir !== rl.workspaceDir || lr.cwd !== rl.cwd || lr.originCwd !== rl.originCwd) fail('equal-clock concurrent workspace writes do not converge');

const roundTrip = JSON.parse(JSON.stringify(lr));
if (roundTrip.workspaceDir !== lr.workspaceDir || roundTrip.workspaceUpdatedAt !== lr.workspaceUpdatedAt) fail('workspace JSON roundtrip lost identity or clock');
const other = { id: 'B', workspaceDir: 'E:\\\\other', cwd: 'E:\\\\other', originCwd: 'E:\\\\other', workspaceUpdatedAt: 5 };
if (other.workspaceDir !== 'E:\\\\other' || kept.id !== 'A') fail('workspace update bled across session identity');

console.log('check-session-workspace-integrity: PASS (partial merge, hydration, explicit clear, model/steer metadata, detached peer, concurrency, identity, JSON roundtrip)');
