import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-elxr-control-panel-workspace: ${m}`); };
const app = fs.readFileSync('src/App.tsx', 'utf8');
const main = fs.readFileSync('electron/main.ts', 'utf8');
const portal = fs.readFileSync('electron/mobilePortal.ts', 'utf8');

const src = app + '\n' + main + '\n' + portal;
const need = (re, m) => { if (!re.test(src)) fail(m); };
const no = (re, m) => { if (re.test(src)) fail(m); };

need(/function resolveAppViewWorkspace\([\s\S]*const persisted = existing \? resolveSessionWorkspace\(existing\) : '';[\s\S]*if \(persisted\) return persisted;/,
  'renderer must preserve an existing portable app-view workspace');
need(/resolveAppViewWorkspace[\s\S]*DEVELOP_APEX_CWD[\s\S]*joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'tradingterm'\)[\s\S]*joinWorkspacePath\(parentWorkspacePath\(apexWorkspace\), 'ElxrSolutions'\)/,
  'renderer must derive portable VANTAGE and ELXR workspaces as siblings of the Apex workspace');
need(/ELXR_DEFAULT_WORKSPACE_DIR\s*=\s*path\.join\(os\.homedir\(\), 'Desktop', 'projects', 'ElxrSolutions'\)/,
  'main must retain a portable home-relative ELXR fallback');
need(/ensureAppViewSession[\s\S]*resolveAppViewWorkspace\(appView, store\.sessions, existing\)[\s\S]*if \(!existing\.workspaceDir\) patch\.workspaceDir = workspaceDir[\s\S]*if \(!existing\.cwd\) patch\.cwd = workspaceDir[\s\S]*if \(!existing\.originCwd\) patch\.originCwd = workspaceDir[\s\S]*store\.updateSession\(existing\.id, patch\)/,
  'opening an existing app view must fill missing workspace fields without overwriting a portable binding');
need(/openAppView[\s\S]*ensureAppViewSession\(\s*appView/,
  'desktop app-view open path must use the repair helper');
need(/kind === 'openApp'[\s\S]*ensureAppViewSession\(\s*which/,
  'mobile openApp path must use the same repair helper');
need(/getElxrPanel\?: \(sessionId\?: string\) => Promise<unknown>/,
  'mobile portal dependency must accept the requested ELXR session id');
need(/this\.deps\.getElxrPanel\(sessionId\)/,
  'mobile elxr.panel handler must pass the requested session id to the desktop snapshot');
need(/function elxrDaemonWorkspace\([^)]*\)[\s\S]*s\.appView === 'elxr'/,
  'panel snapshot workspace resolver must prefer non-archived ELXR appView sessions');
need(/function elxrDaemonWorkspace\([^)]*\)[\s\S]*ELXR_DEFAULT_WORKSPACE_DIR/,
  'panel snapshot workspace resolver must fall back to ElxrSolutions, never an arbitrary first session');
no(/function elxrDaemonWorkspace\([^)]*\)[\s\S]{0,450}\.find\(\(s\) => !s\.isArchived\)/,
  'elxrDaemonWorkspace must not pick the first non-archived session; that points the panel at unrelated workspaces');

console.log('check-elxr-control-panel-workspace: OK');
