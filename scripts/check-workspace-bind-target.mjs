import fs from 'node:fs';

const read = (path) => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const app = read('src/App.tsx');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');

const fail = (message) => { throw new Error(message); };

function balancedBlock(source, marker, label) {
  const start = source.indexOf(marker);
  if (start < 0) fail(`${label} marker not found`);
  const brace = source.indexOf('{', start + marker.length);
  if (brace < 0) fail(`${label} body not found`);
  let depth = 0;
  for (let i = brace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(brace + 1, i);
    }
  }
  fail(`${label} body is unbalanced`);
}

function assertMain(source) {
  const handler = balancedBlock(source, "if (name === 'set_workspace')", 'set_workspace');
  if (!/webContents\.send\(\s*['"]agent:set-workspace['"]\s*,\s*{\s*path:\s*p\s*,\s*sessionId\s*}\s*\)/.test(handler)) {
    fail('set_workspace must send the calling sessionId with the path');
  }
}

function assertApp(source) {
  const handler = balancedBlock(source, 'window.api.agent.onSetWorkspace((info) =>', 'onSetWorkspace');
  if (!/if\s*\(\s*!info\.sessionId\s*\)\s*return\s*;/.test(handler)) {
    fail('onSetWorkspace must no-op when the caller sessionId is absent');
  }
  if (!/updateSession\(\s*info\.sessionId\s*,\s*{\s*workspaceDir:\s*info\.path\s*}\s*\)/.test(handler)) {
    fail('onSetWorkspace must update the calling session');
  }
  if (/\bactiveId\b/.test(handler)) {
    fail('onSetWorkspace must never target activeId');
  }
}

function assertPreload(source) {
  const bridge = source.slice(
    source.indexOf('onSetWorkspace:'),
    source.indexOf('onTodos:', source.indexOf('onSetWorkspace:')),
  );
  if (!/info:\s*{\s*path:\s*string\s*;\s*sessionId\?:\s*string\s*}/.test(bridge)) {
    fail('preload onSetWorkspace payload type must include sessionId');
  }
  if (!/=>\s*cb\(info\)/.test(bridge)) {
    fail('preload onSetWorkspace must forward the full IPC payload');
  }
  if (/cb\(\s*{\s*path:/.test(bridge)) {
    fail('preload onSetWorkspace must not strip sessionId');
  }
}

function assertRendererType(source) {
  const declaration = source.slice(
    source.indexOf('onSetWorkspace:'),
    source.indexOf('onTodos:', source.indexOf('onSetWorkspace:')),
  );
  if (!/info:\s*{\s*path:\s*string\s*;\s*sessionId\?:\s*string\s*}/.test(declaration)) {
    fail('renderer onSetWorkspace payload type must include sessionId');
  }
}

assertMain(main);
assertApp(app);
assertPreload(preload);
assertRendererType(types);

const rejects = (label, check) => {
  try {
    check();
  } catch {
    return;
  }
  fail(`mutation survived: ${label}`);
};

                                                                              
                                                                                  
                                                                                     
                                                                  
rejects('main send without sessionId', () => assertMain(
  main.replace("'agent:set-workspace', { path: p, sessionId }", "'agent:set-workspace', { path: p }"),
));
rejects('renderer activeId targeting', () => assertApp(app.replaceAll('info.sessionId', 'activeId')));
rejects('preload strips sessionId', () => assertPreload(preload.replace(/(onSetWorkspace:[\s\S]*?=>\s*)cb\(info\)/, '$1cb({ path: info.path })')));
rejects('renderer type drops sessionId', () => assertRendererType(types.replace(/(onSetWorkspace:[\s\S]*?path:\s*string)\s*;\s*sessionId\?:\s*string/, '$1')));

console.log('check-workspace-bind-target: PASS (caller identity, no active fallback, full preload payload, typed renderer contract; 4 mutations rejected)');
