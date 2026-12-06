                                                
  
                                                                             
                                                                                 
                                                                              
                                


  
                                                                                 
                                                                               
                                                   
                                                                              
                                                                               
                                                                                 
                                                                                  
                                         
                                                                                
                                                                              
                                      
                                                                              
                                                                   
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const stripComments = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '');

let checks = 0;
const ok = () => { checks++; };
const fail = (msg) => { console.error(`check-elxr-tool-gating: FAIL — ${msg}`); process.exit(1); };

const main = read('electron/main.ts');
const code = stripComments(main);

                                                                             
const setMatch = code.match(/const ELXR_SCOPED_TOOL_NAMES:\s*Set<string>\s*=\s*new Set<string>\(\[([\s\S]*?)\]\);/);
if (!setMatch) fail('ELXR_SCOPED_TOOL_NAMES set not defined (built from specialized group *_TOOL_NAMES)');
ok();
const setBody = setMatch[1];

const mustSpread = [
  'BOUNTY_TOOL_NAMES', 'VERDICT_TOOL_NAMES', 'SCOPE_TOOL_NAMES', 'RECON_TOOL_NAMES',
  'LABENGINE_TOOL_NAMES', 'RECONKIT_TOOL_NAMES', 'ADVISORY_TOOL_NAMES', 'ELXRSTORE_TOOL_NAMES',
  'ELXRLINT_TOOL_NAMES', 'ELXRAUDIT_TOOL_NAMES', 'ELXRORCH_TOOL_NAMES', 'ELXRORACLE_TOOL_NAMES',
  'ELXRFIREHOSE_TOOL_NAMES', 'ELXRLABLIB_TOOL_NAMES', 'ELXRVENDOR_TOOL_NAMES', 'ELXRLEARN_TOOL_NAMES',
  'ELXRVERIFY_TOOL_NAMES', 'ELXRSESSION_TOOL_NAMES', 'ELXRTOS_TOOL_NAMES', 'ELXRSHADOW_TOOL_NAMES',
  'ELXRINBOX_TOOL_NAMES', 'ELXRDAEMON_TOOL_NAMES', 'ELXRCOST_TOOL_NAMES', 'ELXRPAYMENTS_TOOL_NAMES',
  'SECRETSSCAN_TOOL_NAMES', 'ELXREMAIL_TOOL_NAMES', 'ELXRPLATFORMS_TOOL_NAMES', 'ELXRCLOUDLAB_TOOL_NAMES',
  'ELXRPGP_TOOL_NAMES',
];
for (const g of mustSpread) {
  if (!setBody.includes(`...${g}`)) fail(`ELXR_SCOPED_TOOL_NAMES must spread ${g}`);
  ok();
}
for (const inline of ['auth_scope_create', 'auth_scope_list', 'auth_scope_get', 'auth_scope_clear', 'auth_totp']) {
  if (!setBody.includes(`'${inline}'`)) fail(`ELXR_SCOPED_TOOL_NAMES must include inline tool '${inline}'`);
  ok();
}

                                                                               
for (const generic of ['SEMANTIC_TOOL_NAMES', 'AGENTKIT_TOOL_NAMES']) {
  if (setBody.includes(`...${generic}`)) fail(`${generic} is generic/dual-use and must NOT be in ELXR_SCOPED_TOOL_NAMES`);
  ok();
}

                                                                                    
const fnMatch = code.match(/function toolScopeForSession\([^)]*\):\s*ToolScope\s*\{([\s\S]*?)\n\}/);
if (!fnMatch) fail('toolScopeForSession(sessionId, cwd): ToolScope not defined');
ok();
const fn = fnMatch[1];
if (!/appView === 'vantage'/.test(fn) || !/return 'vantage'/.test(fn)) fail('toolScopeForSession must map appView==="vantage" -> vantage');
ok();
if (!/appView === 'elxr'/.test(fn) || !/return 'elxr'/.test(fn)) fail('toolScopeForSession must map appView==="elxr" -> elxr');
ok();
                                                                                    
                                                                                     
                                                                               
                                   
if (!/isElxrHeadlessOptIn\(ws\)/.test(fn)) fail('toolScopeForSession must fall back to isElxrHeadlessOptIn(ws) (ELXR_HOME / .elxr/HOME marker)');
ok();
if (/isElxrWorkspace\(/.test(fn)) fail('toolScopeForSession must NOT scope off a bare .elxr dir (isElxrWorkspace) — it mis-tags coding sessions as ELXR');
ok();
if (!/return 'normal'/.test(fn)) fail('toolScopeForSession must default to normal');
ok();

                                                                           
const scopeWiringIsOrdered = (source) => {
  const fable = source.indexOf('FABLE_BLOCKED_TOOL_NAMES.has(String((t');
  const scope = source.indexOf('filterToolsForSessionScope(baseToolDefs');
  const assign = source.indexOf('body.tools = composedToolDefs');
  return fable >= 0 && fable < scope && scope < assign;
};
const fableIdx = code.indexOf('FABLE_BLOCKED_TOOL_NAMES.has(String((t');
const scopeIdx = code.indexOf('filterToolsForSessionScope(baseToolDefs');
const assignIdx = code.indexOf('body.tools = composedToolDefs');
if (scopeIdx < 0) fail('body builder must filter baseToolDefs through filterToolsForSessionScope(payload.sessionId, payload.cwd)');
ok();
if (!(fableIdx >= 0 && fableIdx < scopeIdx)) fail('scope gating must run AFTER the Fable strip');
ok();
if (!(scopeIdx < assignIdx)) fail('scope gating must run BEFORE body.tools assignment');
ok();
const scopeMutant = code.replace(
  'filterToolsForSessionScope(baseToolDefs',
  'filterToolsForSessionScope(ungatedToolDefs',
);
if (scopeMutant === code) fail('scope-gating mutation anchor is missing');
if (scopeWiringIsOrdered(scopeMutant)) {
  fail('mutation tooth: replacing the scoped base catalog must break the guard');
}
ok();
                                                                           
const helperIdx = code.indexOf('function toolAllowedForScope');
const helperRegion = code.slice(helperIdx, scopeIdx);
if (helperIdx < 0 || !/ELXR_SCOPED_TOOL_NAMES\.has\(name\)\)\s*return scope === 'elxr'/.test(helperRegion)) {
  fail('gate must expose ELXR tools only when toolScope === "elxr"');
}
ok();
if (!/VANTAGE_TOOL_NAMES\.has\(name\)\)\s*return scope === 'vantage'/.test(helperRegion)) {
  fail('gate must expose VANTAGE tools only when toolScope === "vantage"');
}
ok();
if (!/return true;/.test(helperRegion)) fail('gate must pass through all core (non-ELXR, non-VANTAGE) tools');
ok();

                                                                              
const CORE_TOOLS = ['read_file', 'write_file', 'edit_file', 'bash', 'shell_exec', 'browser_navigate',
  'browser_screenshot', 'spawn_subagent', 'web_search', 'memory_get', 'todo_write', 'grep', 'list_files'];
const GATED_FILES = ['bounty', 'verdict', 'scope', 'recon', 'labEngines', 'reconKit', 'advisory',
  'elxrStore', 'elxrLint', 'elxrAudit', 'elxrOrchestrator', 'elxrOracle', 'elxrFirehose', 'elxrLabLib',
  'elxrVendor', 'elxrLearn', 'elxrVerify', 'elxrSession', 'elxrTos', 'elxrShadow', 'elxrInbox',
  'elxrDaemon', 'elxrCost', 'elxrPayments', 'secretsScan', 'elxrEmail', 'elxrPlatforms', 'elxrCloudLab', 'elxrPgp'];
for (const g of GATED_FILES) {
  const p = path.join('electron', 'tools', `${g}.ts`);
  if (!existsSync(path.join(root, p))) fail(`gated group file missing: ${p}`);
  const src = read(p);
  for (const core of CORE_TOOLS) {
                                                                            
    if (new RegExp(`name:\\s*['"]${core}['"]`).test(src)) {
      fail(`gated group ${g} defines a tool named '${core}' — would strip a core tool from normal sessions`);
    }
  }
}
ok();

                                                                              
                                                                                  
                                                                          
                                                                        
const defsStart = main.indexOf('const TOOL_DEFS = [');
if (defsStart < 0) fail('could not locate const TOOL_DEFS = [');
const defsEnd = defsStart + main.slice(defsStart).search(/\n\];/);
const defsRegion = main.slice(defsStart, defsEnd);
const inlineNames = [...defsRegion.matchAll(/\bname:\s*['"]([a-z][a-z0-9_]*)['"]/g)].map((m) => m[1]);
const inlineElxrFamily = inlineNames.filter((n) => /^(elxr_|auth_scope|auth_totp)/.test(n));
for (const n of new Set(inlineElxrFamily)) {
  if (!setBody.includes(`'${n}'`)) {
    fail(`inline ELXR-family tool '${n}' is in TOOL_DEFS but missing from ELXR_SCOPED_TOOL_NAMES (would leak into normal sessions)`);
  }
  ok();
}
if (inlineElxrFamily.length === 0) fail('expected to find inline ELXR-family tools (auth_*/elxr_approve_*) in TOOL_DEFS — extraction may be broken');
ok();

                                                                   
if (!/tool_scope: sessionScope/.test(code)) fail('get_runtime must report tool_scope');
ok();
if (!/tools_sent_count: toolsSent/.test(code)) fail('get_runtime must report tools_sent_count (post-gating)');
ok();

console.log(`check-elxr-tool-gating: OK (${checks} checks)`);
