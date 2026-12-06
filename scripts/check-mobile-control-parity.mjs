#!/usr/bin/env node
                                          
                                                                             
  
                                                                                
                                                                                   
                                                                                  
                                                                              
  
                                                                                  
                                                                                    
                                                                                    

import fs from 'node:fs';
import assert from 'node:assert/strict';

const APP = 'mobile-portal/web/app.js';
const orig = fs.readFileSync(APP, 'utf8');

                                                                                       
function fnBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = source.indexOf('{', start + signature.length);
  if (open < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
                                                                                
                                                                         
    if (ch === '/' && source[i + 1] === '/') { i = source.indexOf('\n', i); if (i < 0) break; continue; }
    if (ch === '/' && source[i + 1] === '*') { i = source.indexOf('*/', i); if (i < 0) break; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

const PARITY_CONTROLS = ['/model', '/effort', '/stop', '/fast'];
const JS_BUILTINS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function',
  'String', 'Number', 'Boolean', 'Array', 'Object', 'JSON', 'Math', 'Date', 'Set', 'Map', 'Promise',
  'parseInt', 'parseFloat', 'isNaN', 'setTimeout', 'clearTimeout', 'requestAnimationFrame']);

function audit(app) {
  const failures = [];
  const need = (cond, message) => { if (!cond) failures.push(message); };

  const registry = (() => {
    const at = app.indexOf('const SLASH_COMMANDS = [');
    const end = app.indexOf('\n];', at);
    return at < 0 ? '' : app.slice(at, end < 0 ? at : end);
  })();
  const runSlash = fnBody(app, 'function runSlashCommand(c, args)');
  const submit = fnBody(app, 'function handleSlashSubmit(text)');
  const controlMatch = /const CONTROL_COMMANDS = \[([^\]]*)\];/.exec(app);
  const blocked = controlMatch ? [...controlMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];

  need(!!registry, 'SLASH_COMMANDS registry must exist');
  need(!!runSlash, 'runSlashCommand must exist');
  need(!!submit, 'handleSlashSubmit must exist');

                                                                  
  need(!!controlMatch, 'CONTROL_COMMANDS must still name the unwired desktop-only commands');
  need(blocked.length === 1 && blocked[0] === '/resume',
    "CONTROL_COMMANDS must be exactly ['/resume'] - everything else shipped to the phone (got "
      + JSON.stringify(blocked) + ')');

                                                               
  for (const name of PARITY_CONTROLS) {
    need(new RegExp("name: '" + name.replace('/', '\\/') + "',[^}]+kind: 'control'").test(registry),
      name + " must be registered in SLASH_COMMANDS as kind:'control'");
    need(blocked.indexOf(name) === -1, name + ' shipped to the phone; it must not be listed as blocked');
  }

                                                                    
  need(/if \(c\.kind === 'control'\)/.test(runSlash),
    "runSlashCommand must dispatch kind:'control' (without the branch every control is a silent no-op)");
  const registered = [...registry.matchAll(/name: '([^']+)'[^}]*?kind: 'control'/g)].map((m) => m[1]);
  for (const name of registered) {
    need(new RegExp("c\\.name === '" + name.replace(/\//g, '\\/') + "'").test(runSlash),
      name + " is kind:'control' but runSlashCommand has no branch for it");
  }

                                                                                
                                                                                
                                                                      
  for (const hit of stripComments(runSlash).matchAll(/(?:^|[^.\w$'"])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const callee = hit[1];
    if (JS_BUILTINS.has(callee)) continue;
    need(new RegExp('(?:function|const|let|var)\\s+' + callee + '\\b').test(app),
      'runSlashCommand calls ' + callee + '() but the phone bundle never defines it');
  }

                                                                              
                                                                              
  need(/exact\) \{[\s\S]{0,300}?runSlashCommand\(exact/.test(submit),
    'handleSlashSubmit must route a registered command through runSlashCommand, not to the agent');
  need(/CONTROL_COMMANDS\.indexOf\(name\) !== -1\)[\s\S]{0,400}?showToast\([\s\S]{0,240}?return true;/.test(submit),
    '/resume must be refused with a toast and swallowed (return true), never sent as a message');

                                                                    
  need(!/el\([^,]+,\s*\{[^}]*\},\s*['"`]<svg/.test(app), 'el() must not take raw <svg> markup as a child');

                                                                                       
  need(/c\.name === '\/model' \|\| c\.name === '\/effort'\) \{ openControlsSheet\(\)/.test(runSlash),
    '/model and /effort must open the controls sheet');
  const sheet = fnBody(app, 'function openControlsSheet()');
  need(!!sheet, 'openControlsSheet() must exist');
  need(/model/i.test(sheet) && /effort/i.test(sheet),
    'the controls sheet must offer BOTH model and effort (both commands land there)');

                                                                              
  const stopBranch = /if \(c\.name === '\/stop'\) \{([\s\S]{0,400}?)\n\s*\}/.exec(runSlash);
  need(!!stopBranch, '/stop must have a dispatch branch');
  if (stopBranch) {
    need(/onStop\(\)/.test(stopBranch[1]),
      '/stop must call onStop() - it owns the session.stop frame plus the ack/reject delivery wait');
    need(/state\.streaming/.test(stopBranch[1]) && /showToast\(/.test(stopBranch[1]),
      '/stop with no live turn must say so instead of silently doing nothing');
  }

                                                                       
  const fastBranch = /if \(c\.name === '\/fast'\) \{([\s\S]{0,500}?)\n\s*\}/.exec(runSlash);
  need(!!fastBranch, '/fast must have a dispatch branch');
  if (fastBranch) {
    need(/providerOf\(state\.openModel\)/.test(fastBranch[1]), '/fast must branch on the open model provider');
    need(/setOpenFastMode\(/.test(fastBranch[1]), "/fast must reach Claude's service-tier toggle");
    need(/setOpenProviderFastMode\(/.test(fastBranch[1]), '/fast must reach the OpenAI/xAI fast-mode toggle');
    const claudeReceipt = fnBody(app, 'function setOpenFastMode(fast, onApplied)');
    const providerReceipt = fnBody(app, 'function setOpenProviderFastMode(fastMode, onApplied)');
    need(
      /requestOpenSessionField\('fast',[\s\S]*?showToast\([\s\S]*?Confirmed by the desktop/.test(claudeReceipt) &&
        /requestOpenSessionField\('fastMode',[\s\S]*?showToast\([\s\S]*?Confirmed by the desktop/.test(providerReceipt),
      '/fast must confirm the authoritative desktop receipt for both provider families',
    );
  }

  return failures;
}

const failures = audit(orig);
for (const failure of failures) console.error('  FAIL - ' + failure);
if (failures.length) {
  console.error('\ncheck-mobile-control-parity: ' + failures.length + ' FAILURE(S)');
  process.exit(1);
}

                                                                                  
                                                                       
const mutations = [
  ['/stop dropped from the registry without being blocked (falls through and is sent as chat text)',
    orig.replace(/\s*\{ name: '\/stop', desc: [^\n]+kind: 'control' \},/, '')],
  ['/model demoted back to a blocked desktop-only command',
    orig.replace("const CONTROL_COMMANDS = ['/resume'];", "const CONTROL_COMMANDS = ['/model', '/resume'];")],
  ["runSlashCommand's kind:'control' dispatch renamed (every control silently no-ops)",
    orig.replace("if (c.kind === 'control')", "if (c.kind === 'controlX')")],
  ['/stop pointed at an undefined sendStop() callee (ReferenceError kills the command)',
    orig.replace('      onStop();\n', '      sendStop();\n')],
  ['/stop loses its no-live-turn feedback',
    orig.replace(/if \(!state\.streaming\) \{ showToast\([^\n]+\n/, '')],
  ['/fast collapsed to a single handler (the other provider family can never toggle)',
    orig.replace(/else setOpenProviderFastMode\(next\);/, '')],
  ['the /resume refusal stops swallowing, so it is ALSO sent to the agent',
    (() => {
      const at = orig.indexOf('if (CONTROL_COMMANDS.indexOf(name) !== -1)');
      const hit = orig.indexOf('return true;', at);
      return orig.slice(0, hit) + 'return false;' + orig.slice(hit + 'return true;'.length);
    })()],
];

let rejected = 0;
for (const [label, mutated] of mutations) {
  assert.notEqual(mutated, orig, 'mutation probe did not apply: ' + label);
  const caught = audit(mutated).length > 0;
  if (caught) { rejected++; console.log('  ok - mutation rejected: ' + label); }
  else console.error('  FAIL - mutation survived: ' + label);
  assert.ok(caught, 'mutation must be rejected: ' + label);
}

console.log('\ncheck-mobile-control-parity: PASS (' + rejected + '/' + mutations.length
  + ' mutations rejected, no disk writes).');
