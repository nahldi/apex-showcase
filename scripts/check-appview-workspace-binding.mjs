import fs from 'node:fs';

const fail = (message) => {
  console.error(`check-appview-workspace-binding: FAIL — ${message}`);
  process.exit(1);
};

const main = fs.readFileSync('electron/main.ts', 'utf8');
const app = fs.readFileSync('src/App.tsx', 'utf8');

const resolverStart = main.indexOf('function readSessionWorkspaceDir(');
const resolverEnd = main.indexOf('\nfunction readSessionMeta(', resolverStart);
if (resolverStart === -1 || resolverEnd === -1) {
  fail('readSessionWorkspaceDir resolver region is missing');
}
const resolver = main.slice(resolverStart, resolverEnd);

const elxrDeclaration = main.indexOf('const ELXR_DEFAULT_WORKSPACE_DIR =');
const vantageDeclaration = main.indexOf('const VANTAGE_DEFAULT_WORKSPACE_DIR =');
if (elxrDeclaration === -1 || elxrDeclaration > resolverStart) {
  fail('ELXR_DEFAULT_WORKSPACE_DIR must be module-scope before readSessionWorkspaceDir');
}
if (vantageDeclaration === -1 || vantageDeclaration > resolverStart) {
  fail('VANTAGE_DEFAULT_WORKSPACE_DIR must be module-scope before readSessionWorkspaceDir');
}
if (!/sessions\?: Array<\{[^}]*appView\?: string[^}]*workspaceDir\?: string[^}]*\}>/.test(resolver)) {
  fail('session workspace lookup must read appView from the persisted store row');
}
if (!/hit\?\.appView === 'elxr'[\s\S]*ELXR_DEFAULT_WORKSPACE_DIR/.test(resolver)) {
  fail('found ELXR sessions with an empty workspace must resolve to the canonical ELXR directory');
}
if (!/hit\?\.appView === 'vantage'[\s\S]*VANTAGE_DEFAULT_WORKSPACE_DIR/.test(resolver)) {
  fail('found VANTAGE sessions with an empty workspace must resolve to the canonical VANTAGE directory');
}
if (!/fs\.existsSync\(canonicalWorkspaceDir\)[\s\S]*return canonicalWorkspaceDir/.test(resolver)) {
  fail('the backend canonical fallback must exist on disk before it is returned');
}
const activeFallbackCalls = resolver.match(/readActiveWorkspaceDir\(\)/g) || [];
if (activeFallbackCalls.length !== 1 || !/if \(!sessionId\) return readActiveWorkspaceDir\(\)/.test(resolver)) {
  fail('a found session must never fall back to another active session workspace');
}

const portableStart = app.indexOf('function resolveAppViewWorkspace(');
const portableEnd = app.indexOf('\ntype PortalHistoryAttachment', portableStart);
if (portableStart === -1 || portableEnd === -1) {
  fail('portable app-view workspace resolver is missing');
}
const portable = app.slice(portableStart, portableEnd);
if (!/const persisted = existing \? resolveSessionWorkspace\(existing\) : '';[\s\S]*if \(persisted\) return persisted;/.test(portable)) {
  fail('renderer must preserve bindings through the shared workspaceDir -> cwd -> originCwd resolver');
}
if (!/resolveSessionWorkspace\(session\)[\s\S]*resolveSessionWorkspace\(develop\)/.test(portable)) {
  fail('renderer app-view discovery must use the shared workspace resolver');
}
if (!/DEVELOP_APEX_CWD[\s\S]*joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'tradingterm'\)[\s\S]*joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'ElxrSolutions'\)/.test(portable)) {
  fail('renderer must derive both app-view workspaces as siblings of the current Apex workspace');
}
const ensureStart = app.indexOf("const ensureAppViewSession = useCallback(");
const ensureEnd = app.indexOf('\n  const openAppView = useCallback(', ensureStart);
if (ensureStart === -1 || ensureEnd === -1) fail('ensureAppViewSession region is missing');
const ensure = app.slice(ensureStart, ensureEnd);
if (!/resolveAppViewWorkspace\(appView, store\.sessions, existing\)/.test(ensure)) {
  fail('app-view open path must use the portable resolver');
}
for (const field of ['workspaceDir', 'cwd', 'originCwd']) {
  if (!new RegExp(`if \\(!existing\\.${field}\\) patch\\.${field} = workspaceDir`).test(ensure)) {
    fail(`existing app-view sessions must fill missing ${field} without overwriting a persisted value`);
  }
}
if (!/store\.updateSession\(existing\.id, patch\)/.test(ensure)) {
  fail('existing app-view repair must persist through updateSession');
}

const mutations = [
  {
    label: 'renderer shared resolver bypassed',
    original: app,
    mutated: app.replace(
      "const persisted = existing ? resolveSessionWorkspace(existing) : '';",
      "const persisted = existing?.workspaceDir || '';",
    ),
    invariant: (source) => /const persisted = existing \? resolveSessionWorkspace\(existing\) : '';/.test(source),
  },
  {
    label: 'backend cwd fallback dropped',
    original: main,
    mutated: main.replace(
      "const storedCandidate = hit?.workspaceDir || hit?.cwd || hit?.originCwd || '';",
      "const storedCandidate = hit?.workspaceDir || hit?.originCwd || '';",
    ),
    invariant: (source) => /const storedCandidate = hit\?\.workspaceDir \|\| hit\?\.cwd \|\| hit\?\.originCwd \|\| ''/.test(source),
  },
  {
    label: 'existing cwd overwritten',
    original: app,
    mutated: app.replace('if (!existing.cwd) patch.cwd = workspaceDir;', 'patch.cwd = workspaceDir;'),
    invariant: (source) => /if \(!existing\.cwd\) patch\.cwd = workspaceDir/.test(source),
  },
  {
    label: 'missing canonical path accepted',
    original: main,
    mutated: main.replace(
      'if (canonicalWorkspaceDir && fs.existsSync(canonicalWorkspaceDir)) return canonicalWorkspaceDir;',
      'if (canonicalWorkspaceDir) return canonicalWorkspaceDir;',
    ),
    invariant: (source) => /canonicalWorkspaceDir && fs\.existsSync\(canonicalWorkspaceDir\)/.test(source),
  },
];

for (const mutation of mutations) {
  if (mutation.mutated === mutation.original) fail(`mutation did not apply: ${mutation.label}`);
  if (mutation.invariant(mutation.mutated)) fail(`mutation survived: ${mutation.label}`);
}

console.log(`check-appview-workspace-binding: OK (backend + shared renderer resolver; ${mutations.length}/${mutations.length} mutations killed)`);
