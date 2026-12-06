#!/usr/bin/env node
                                                                               
                                                                             
                                                                  
                                                                            
                                     
                                                                            
                                                                                  
                                                                        
                                                                             
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const fail = (m) => { console.error('  \u2717 ' + m); failures++; };
const ok = (m) => console.log('  \u2713 ' + m);

const main = read('electron/main.ts');
const meta = read('src/components/chat/toolMeta.ts');

                                                                                                            
const fenceMatch = main.match(/const CODEX_DISABLED_NATIVE_TOOL_FEATURES = \[([\s\S]*?)\];/);
if (!fenceMatch) fail('CODEX_DISABLED_NATIVE_TOOL_FEATURES fence list not found');
else {
  const fence = fenceMatch[1];
  for (const feat of ['multi_agent', 'multi_agent_v2']) {
    if (!new RegExp(`'${feat}'`).test(fence)) fail(`fence must disable Codex native feature '${feat}'`);
    else ok(`fence disables '${feat}'`);
  }
}
if (!/CODEX_DISABLED_NATIVE_TOOL_FEATURES\.flatMap\(\(feature\) => \['--disable', feature\]\)/.test(main)) fail('disabled features must be passed to the app-server as --disable flags');
else ok('fence flags reach the app-server command');
if (!/'app-server',\s+\.\.\.CODEX_DISABLED_NATIVE_TOOL_FEATURES\.flatMap/.test(main)) fail('app-server command must include the --disable feature flags');
else ok('app-server command carries the fence');

                                                                                            
                                                                                 
                                                                              
                                                    
const canonIdx = main.indexOf("name: 'codex_subagent'");
const fallbackIdx = main.indexOf('name: `codex_${item.type}`');
if (canonIdx === -1) fail("electron toolMeta must canonicalize unmanaged agent items to name 'codex_subagent'");
else ok('electron toolMeta canonicalizes leaked multi-agent items to codex_subagent');
if (fallbackIdx === -1) fail('electron toolMeta generic fallback (codex_${item.type}) not found');
else if (canonIdx !== -1 && canonIdx > fallbackIdx) fail('codex_subagent canonicalization must run BEFORE the codex_${item.type} fallback (else the raw camelCase type leaks first)');
else ok('canonicalization precedes the generic codex_${item.type} fallback');
if (!/if \(isUnmanagedCodexAgentItem\(item\)\) \{\s*\n\s*return \{[^}]*name: 'codex_subagent'/.test(main)) {
  fail('codex_subagent canonicalization must be gated on isUnmanagedCodexAgentItem(item)');
} else ok('canonicalization gated on isUnmanagedCodexAgentItem');

                                                                                                
if (!/\/\^codex_\/i/.test(meta)) fail('summarizeTool must have a /^codex_/i native-tool branch');
else ok('summarizeTool recognizes codex_* tools');
if (/via Apex \(\$\{name\}\)/.test(meta)) fail('summarizeTool must NOT show the raw wire name as "... via Apex (${name})"');
else ok('no raw "via Apex (${name})" parenthetical');
const verbs = {
  shell: 'Ran a command',
  file_change: 'Edited files',
  web_search: 'Searched the web',
  image_generation: 'Generated an image',
  view_image: 'Viewed an image',
  subagent: 'Sub-agent working',
};
for (const [leaf, verb] of Object.entries(verbs)) {
  if (!meta.includes(`'${verb}'`)) fail(`summarizeTool codex_${leaf} must map to clean label "${verb}"`);
  else ok(`codex_${leaf} -> "${verb}"`);
}
                                                                 
                                                     
if (!/\[a-z0-9\]\)\(\[A-Z\]/.test(meta)) fail('summarizeTool codex_* fallback must split camelCase (de-camel unknown wire types)');
else ok('unknown codex leaves are de-camelCased');
                                                                             
if (!/subagent: \{ Icon: Bot,/.test(meta)) fail('codex_subagent card must use the Bot icon');
else ok('codex_subagent uses the Bot icon');

if (failures) {
  console.error(`\ncheck:codex-tool-nativeness FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:codex-tool-nativeness OK');
