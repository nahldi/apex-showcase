#!/usr/bin/env node
                                                   
  
                                   
                                                                              
                                                                             
                                                                                
                              

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

function sliceBetween(source, startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) return '';
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

function removeBalancedBlock(source, startNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) return source;
  const open = source.indexOf('{', start + startNeedle.length);
  if (open < 0) return source;
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      return source.slice(0, start) + source.slice(index + 1);
    }
  }
  return source;
}

function audit({ portal, main, app }) {
  const failures = [];
  const require = (condition, message) => { if (!condition) failures.push(message); };

  const portalCase = sliceBetween(portal, "case 'session.compact':", "case 'session.stop':");
  require(!!portalCase, "electron/mobilePortal.ts has a session.compact case beside session.stop");
  require(/compactSession:\s*\(sessionId: string\)/.test(portal),
    'PortalDeps exposes the compactSession dependency');
  require(/validateRelaySession\(sid\)/.test(portalCase),
    'session.compact validates the targeted session id');
  require(/this\.deps\.compactSession\(sid\)/.test(portalCase),
    'session.compact calls the desktop compaction dependency with sid');
  require(/this\.reply\(f, 'session\.compact\.result', \{ sessionId: sid, ok: true \}\)/.test(portalCase),
    'session.compact returns an ok result frame');
  require(/this\.reply\(f, 'session\.compact\.result', \{ sessionId: sid, ok: false, error:/.test(portalCase),
    'session.compact returns an error result frame');

  const mainCompact = sliceBetween(main, 'compactSession: async (sessionId: string)', 'stopSession: async (sessionId: string)');
  require(!!mainCompact, 'electron/main.ts wires compactSession beside stopSession');
  require(/webContents\.send\('cab:compact-current',\s*\{\s*reason:\s*'manual',\s*sessionId:\s*sid\s*\}\)/s.test(mainCompact),
    "desktop dispatches cab:compact-current with reason:'manual' and the targeted sid");
  require(/return \{ ok: false, error:/.test(mainCompact),
    'desktop compaction dependency reports a missing/unready renderer');
                                                                            
                                                                              
                                                                 
  const compactSends = (mainCompact.match(/webContents\.send\('cab:compact-current'/g) || []).length;
  require(compactSends === 1,
    'desktop compaction dispatches cab:compact-current to EXACTLY ONE elected window (never a broadcast)');
  require(!/\bfor\s*\(/.test(mainCompact),
    'desktop compaction never loops over windows — it resolves a single elected target');

  const contextSheet = sliceBetween(app, 'function openContextSheet()', '// Tappable token-usage chip.');
  require(/el\('button'/.test(contextSheet) && /'Compact now'/.test(contextSheet),
    'the context sheet renders a native Compact now button');
  require(/requestSessionCompact\(\)/.test(contextSheet),
    'the context-sheet action uses the shared compact request path');
  require(/disabled:\s*state\.streaming/.test(contextSheet),
    'the context-sheet action is disabled during a live turn');

  const compactRequest = sliceBetween(app, 'function requestSessionCompact()', 'function openContextSheet()');
  require(/relay\.send\('session\.compact',\s*\{\s*sessionId:\s*sid,\s*[\s\S]{0,120}?id:\s*retryId[\s\S]{0,40}?\},\s*true\)/s.test(compactRequest),
    'the phone sends session.compact with the targeted sessionId');
  require(/relay\.on\('session\.compact\.result'/.test(app),
    'the phone handles the desktop compact result');
  require(/Compaction started/.test(app) && /Compaction failed/.test(app),
    'the phone reports both started and failed outcomes');
  require(/_compactPendingTimer/.test(compactRequest) && /setTimeout\([\s\S]*12_000/.test(compactRequest),
    'a lost compact result clears the pending state on a bounded timeout');

                                                                                      
                                                                                   
                                                                                 
                                                                                    
                                                           
    
                                                                                 
                                                                                  
                                                                                     
                                                              
  const MOBILE_CONTROLS = ['/compact', '/clear', '/model', '/effort', '/stop', '/fast'];
  const BLOCKED_CONTROLS = ['/resume'];
  const controlsMatch = /const CONTROL_COMMANDS = \[([^\]]*)\];/.exec(app);
  const blocked = controlsMatch
    ? [...controlsMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1])
    : [];
  const registryBlock = sliceBetween(app, 'const SLASH_COMMANDS = [', '\n];');
  const registered = [...registryBlock.matchAll(/name: '([^']+)'/g)].map((match) => match[1]);
  const slashSubmit = sliceBetween(app, 'function handleSlashSubmit(text)', '/* ---- /btw:');
  const explicitBranches = [...slashSubmit.matchAll(/name === '([^']+)'/g)].map((match) => match[1]);
  const dispatched = new Set([...registered, ...explicitBranches]);

  require(!!controlsMatch, 'CONTROL_COMMANDS must still name the genuinely-unwired commands');
  for (const name of MOBILE_CONTROLS) {
    require(dispatched.has(name),
      name + ' must dispatch on the phone (SLASH_COMMANDS entry or an explicit handleSlashSubmit branch); '
        + 'dropped from both lists it falls through and is sent as literal chat text');
    require(blocked.indexOf(name) === -1,
      name + ' is a shipped mobile control and must NOT be listed in CONTROL_COMMANDS');
  }
  for (const name of BLOCKED_CONTROLS) {
    require(blocked.indexOf(name) !== -1,
      name + ' has no desktop relay handler, so it must stay in CONTROL_COMMANDS and be refused, never sent as chat text');
    require(!dispatched.has(name),
      name + ' is unwired; it must not claim a dispatch path it cannot honor');
  }
  require(blocked.length > 0 && blocked.every((name) => BLOCKED_CONTROLS.indexOf(name) !== -1),
    'CONTROL_COMMANDS must hold exactly the genuinely-unwired commands (' + BLOCKED_CONTROLS.join(', ') + ')');
  require(/if \(CONTROL_COMMANDS\.indexOf\(name\) !== -1\)[\s\S]{0,400}?showToast\([\s\S]{0,240}?return true;/.test(slashSubmit),
    'a blocked command must be answered with a toast and swallowed (return true), never forwarded as a message');

  const compactBranchAt = slashSubmit.indexOf("if (name === '/compact')");
  const refusalAt = slashSubmit.indexOf('if (CONTROL_COMMANDS.indexOf(name)');
  require(compactBranchAt >= 0 && refusalAt > compactBranchAt,
    '/compact routes before the desktop-only refusal branch');
  require(/if \(name === '\/compact'\)[\s\S]*requestSessionCompact\(\)/.test(slashSubmit),
    '/compact uses the same shared request path as the context action');
  require(/\{ name: '\/clear', desc: [^\n]+kind: 'client' \}/.test(app),
    '/clear remains a real mobile client command');
  const runSlash = sliceBetween(app, 'function runSlashCommand(c, args)', '// Composer submit hook.');
  require(/c\.name === '\/clear'\) openClearSessionSheet\(\)/.test(runSlash),
    '/clear routes to the mobile confirmation sheet instead of desktop-only refusal');
  require(/if \(c\.kind === 'control'\)/.test(runSlash),
    "runSlashCommand must have a kind:'control' dispatch branch (without it every control command is a silent no-op)");
  const controlKinds = [...registryBlock.matchAll(/name: '([^']+)'[^}]*?kind: 'control'/g)].map((match) => match[1]);
  require(controlKinds.length >= 4,
    "the control-parity wave registers /model, /effort, /stop and /fast as kind:'control' (found " + controlKinds.length + ')');
  for (const name of controlKinds) {
    require(new RegExp("c\\.name === '" + name.replace(/\//g, '\\/') + "'").test(runSlash),
      name + " is kind:'control' but runSlashCommand has no branch for it - the phone would show the command and do nothing");
  }

                                                                                 
                                                                                    
                                                                               
                                                                               
  const JS_BUILTINS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function',
    'String', 'Number', 'Boolean', 'Array', 'Object', 'JSON', 'Math', 'Date', 'Set', 'Map', 'Promise',
    'parseInt', 'parseFloat', 'isNaN', 'setTimeout', 'clearTimeout', 'requestAnimationFrame',
    'encodeURIComponent', 'decodeURIComponent']);
  const runSlashCode = runSlash.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const callees = new Set(
    [...runSlashCode.matchAll(/(?:^|[^.\w$'"])([A-Za-z_$][\w$]*)\s*\(/g)]
      .map((match) => match[1])
      .filter((name) => !JS_BUILTINS.has(name)),
  );
  for (const callee of callees) {
    require(new RegExp('(?:function|const|let|var)\\s+' + callee + '\\b').test(app),
      'runSlashCommand calls ' + callee + '() but the phone bundle never defines it - '
        + 'the command throws ReferenceError and silently does nothing');
  }

  return failures;
}

const sources = {
  portal: read('electron/mobilePortal.ts'),
  main: read('electron/main.ts'),
  app: read('mobile-portal/web/app.js'),
};

const failures = audit(sources);
for (const failure of failures) console.error('  FAIL - ' + failure);
if (failures.length) {
  console.error(`\ncheck-mobile-compaction: ${failures.length} FAILURE(S)`);
  process.exit(1);
}

const mutations = [
  {
    name: 'broadcasting cab:compact-current to every window (double-compaction regression)',
    sources: {
      ...sources,
      main: sources.main.replace(
        "target.webContents.send('cab:compact-current', { reason: 'manual', sessionId: sid });",
        "for (const w of BrowserWindow.getAllWindows()) w.webContents.send('cab:compact-current', { reason: 'manual', sessionId: sid });",
      ),
    },
  },
  {
    name: 'deleting the mobilePortal session.compact case',
    sources: {
      ...sources,
      portal: sources.portal.replace(
        sliceBetween(sources.portal, "case 'session.compact':", "case 'session.stop':"),
        '',
      ),
    },
  },
  {
    name: 'reverting /compact to the desktop-only refusal branch',
    sources: {
      ...sources,
      app: removeBalancedBlock(sources.app, "if (name === '/compact')")
        .replace(
          "const CONTROL_COMMANDS = ['/resume'];",
          "const CONTROL_COMMANDS = ['/compact', '/resume'];",
        ),
    },
  },
  {
    name: 'reverting /clear to the desktop-only refusal branch',
    sources: {
      ...sources,
      app: sources.app
        .replace(/\s*\{ name: '\/clear', desc: [^\n]+kind: 'client' \},/, '')
        .replace(
          "const CONTROL_COMMANDS = ['/resume'];",
          "const CONTROL_COMMANDS = ['/clear', '/resume'];",
        ),
    },
  },
  {
    name: 'removing sessionId from the sent frame',
    sources: {
      ...sources,
      app: sources.app.replace(
        /relay\.send\('session\.compact',\s*\{\s*sessionId:\s*sid,\s*[\s\S]{0,120}?id:\s*retryId[\s\S]{0,40}?\},\s*true\)/,
        "relay.send('session.compact', { ...(retryId ? { id: retryId } : {}) }, true)",
      ),
    },
  },
  {
                                                                          
                                                                                
    name: 'dropping /stop from the registry without blocking it (falls through to chat text)',
    sources: {
      ...sources,
      app: sources.app.replace(/\s*\{ name: '\/stop', desc: [^\n]+kind: 'control' \},/, ''),
    },
  },
  {
    name: "deleting runSlashCommand's kind:'control' branch (every control silently no-ops)",
    sources: {
      ...sources,
      app: removeBalancedBlock(sources.app, "if (c.kind === 'control')"),
    },
  },
  {
    name: 'demoting /fast back to a blocked desktop-only command',
    sources: {
      ...sources,
      app: sources.app.replace(
        "const CONTROL_COMMANDS = ['/resume'];",
        "const CONTROL_COMMANDS = ['/fast', '/resume'];",
      ),
    },
  },
  {
                                                                                
                                                              
    name: 'pointing /stop at an undefined sendStop() callee',
    sources: {
      ...sources,
      app: sources.app.replace('      onStop();\n', '      sendStop();\n'),
    },
  },
];

let mutationFailures = 0;
for (const mutation of mutations) {
  const rejected = audit(mutation.sources).length > 0;
  assert.ok(rejected, 'mutation must be rejected: ' + mutation.name);
  if (rejected) console.log('  ok - mutation rejected: ' + mutation.name);
  else {
    console.error('  FAIL - mutation survived: ' + mutation.name);
    mutationFailures++;
  }
}
if (mutationFailures) {
  console.error(`\ncheck-mobile-compaction: ${mutationFailures} MUTATION(S) SURVIVED`);
  process.exit(1);
}

console.log(`\ncheck-mobile-compaction: PASS (${mutations.length}/${mutations.length} required mutations rejected).`);
