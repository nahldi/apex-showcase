                                                                            
                                                                                  
  
                                                         
                                                                            
                               
                                                                              
                                                                               
                       
                                                                         
                            
                                                                      
                                                                                 
                                                                     
                                                                                 
                                                    
                                                                             
                                                                             
                
                                                                              
                                                                           
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

let checks = 0;
const ok = () => { checks++; };
const fail = (msg) => { console.error(`check-skills-mcp-import: FAIL — ${msg}`); process.exit(1); };

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const skillsModal = read('src/components/SkillMarketplaceModal.tsx');
const pkg = JSON.parse(read('package.json'));

                                                                                
                                                                               
                                                                            
function objectBlock(src, key) {
  const m = src.match(new RegExp(`\\b${key}:\\s*\\{`));
  if (!m) return '';
  let i = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(i + 1, j);
    }
  }
  return '';
}

                                                   
for (const channel of ['skills:importFromClaude', 'mcp:importFromClaude']) {
  if (!new RegExp(`ipcMain\\.handle\\(\\s*['"]${channel}['"]`).test(main)) {
    fail(`main.ts must register ipcMain.handle('${channel}', ...)`);
  }
  ok();
}

                                                                                   
for (const surface of ['mcp', 'skills']) {
  const block = objectBlock(preload, surface);
  if (!block) fail(`preload.ts: ${surface} bridge surface block not found`);
  ok();
  if (!/importFromClaudeCode\s*:/.test(block)) {
    fail(`preload.ts: ${surface}.importFromClaudeCode is not exposed on the ${surface} bridge surface`);
  }
  ok();
}
                                                                                  
                                                    
if (!/importFromClaudeCode:\s*\(\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]skills:importFromClaude['"]/.test(preload)) {
  fail("preload skills.importFromClaudeCode must invoke 'skills:importFromClaude'");
}
ok();
if (!/importFromClaudeCode:\s*\(\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]mcp:importFromClaude['"]/.test(preload)) {
  fail("preload mcp.importFromClaudeCode must invoke 'mcp:importFromClaude'");
}
ok();

                                                                             
for (const surface of ['mcp', 'skills']) {
  const block = objectBlock(types, surface);
  if (!block) fail(`src/types.ts: ${surface} surface block not found`);
  ok();
  if (!/importFromClaudeCode\s*:/.test(block)) {
    fail(`src/types.ts: ${surface}.importFromClaudeCode is not declared on the ${surface} surface`);
  }
  ok();
}

                                                                    
for (const marker of ['.skills-seeded', '.mcp-seeded']) {
  if (!main.includes(marker)) {
    fail(`main.ts must use the boot-seed marker '${marker}' so the one-time import does not re-run every launch`);
  }
  ok();
}

                                                                                
                                                                              
                                                                                
                                                                                 
                                        
if (!/path\.basename\(/.test(main)) {
  fail('main.ts must sanitize imported skill destination names with path.basename(...)');
}
ok();
                                                                                  
                                                                                
const skillImportFn = main.match(/async function importSkillsFromClaudeCode\([^)]*\)[^{]*\{/);
let skillImportBody = '';
if (skillImportFn) {
                                                                           
  let i = main.indexOf('{', skillImportFn.index);
  let depth = 0;
  for (let j = i; j < main.length; j++) {
    if (main[j] === '{') depth++;
    else if (main[j] === '}') { depth--; if (depth === 0) { skillImportBody = main.slice(i + 1, j); break; } }
  }
} else {
  const handlerIdx = main.search(/ipcMain\.handle\(\s*['"]skills:importFromClaude['"]/);
  if (handlerIdx >= 0) skillImportBody = main.slice(handlerIdx, handlerIdx + 6000);
}
if (!skillImportBody) {
  fail('could not locate the skills import implementation (importSkillsFromClaudeCode helper or the inline handler body)');
}
ok();
if (!/path\.basename\(/.test(skillImportBody)) {
  fail("the skills import must sanitize each imported skill's destination directory name with path.basename");
}
ok();
                                                                             
                                                                           
if (!/path\.join\(\s*skillsDir\s*,\s*[A-Za-z_$][\w$]*\s*\)/.test(skillImportBody)) {
  fail('the skills import must write under path.join(skillsDir, <sanitized name>) — the destination must be built from the basename, not the raw source name');
}
ok();

                                                                              
                                                                                
                                                                             
                                                                         
const skipSet = main.match(/MCP_IMPORT_SKIP_NAMES\s*=\s*new Set\(\[([^\]]*)\]\)/);
if (!skipSet) fail('main.ts must define MCP_IMPORT_SKIP_NAMES = new Set([...]) for MCP servers never imported');
ok();
if (!/['"]sable['"]/.test(skipSet[1])) {
  fail("MCP_IMPORT_SKIP_NAMES must include 'sable' (external browser MCP, excluded since the app has its own browser)");
}
ok();
if (!/MCP_IMPORT_SKIP_NAMES\.has\(/.test(main)) {
  fail('the MCP import loop must consult MCP_IMPORT_SKIP_NAMES.has(...) so denylisted servers are actually skipped');
}
ok();
                                                        
if (/mcp__sable__/.test(main)) {
  fail('the host system prompt must not reference mcp__sable__ (the in-app agent should not be told about sable)');
}
ok();

                                                                               
                                                                           
                                                                      
                   
for (const marker of [
  "'.codex', 'skills'",
  "'.codex', 'plugins', 'cache'",
  'codexPluginSkillName',
]) {
  if (!main.includes(marker)) {
    fail(`main.ts must import Codex skill source marker ${marker}`);
  }
  ok();
}
if (!/codexPluginSkillName[\s\S]*__/.test(main)) {
  fail('Codex plugin-cache skills must be namespaced with "__" (e.g. superpowers__using-superpowers) to avoid duplicate leaf collisions');
}
ok();

                                                                                
                                                                                
                                                                        
for (const tool of ['skill_list', 'skill_read']) {
  if (!new RegExp(`name:\\s*['"]${tool}['"]`).test(main)) {
    fail(`TOOL_DEFS must expose ${tool}`);
  }
  ok();
  if (!new RegExp(`if \\(name === ['"]${tool}['"]\\)`).test(main)) {
    fail(`runTool must implement ${tool}`);
  }
  ok();
}
if (!/skill_list \/ skill_read/.test(main)) {
  fail('host notices must teach agents to use skill_list / skill_read');
}
ok();
if (!/skills_installed_count/.test(main) || !/skills_enabled_count/.test(main)) {
  fail('get_runtime must report installed/enabled skill counts');
}
ok();

                                                               
for (const phrase of ['Claude/Codex', 'local agent skills']) {
  if (!skillsModal.includes(phrase)) {
    fail(`Skills modal must mention "${phrase}" so Codex/superpowers import is discoverable`);
  }
  ok();
}

                                                                                 
                                                                                  
                                                                              
if (!/ipcMain\.handle\(\s*['"]skills:syncFromFolder['"]/.test(main)) {
  fail("main.ts must register ipcMain.handle('skills:syncFromFolder', ...)");
}
ok();
const syncFn = main.match(/async function syncSkillsFromFolder\([^)]*\)[^{]*\{/);
let syncBody = '';
if (syncFn) {
  let i = main.indexOf('{', syncFn.index);
  let depth = 0;
  for (let j = i; j < main.length; j++) {
    if (main[j] === '{') depth++;
    else if (main[j] === '}') { depth--; if (depth === 0) { syncBody = main.slice(i + 1, j); break; } }
  }
}
if (!syncBody) fail('main.ts must define the syncSkillsFromFolder helper');
ok();
                                                                               
                                                                           
                                                  
for (const [re, msg] of [
  [/showOpenDialog\([^)]*[\s\S]*?openDirectory/, 'syncSkillsFromFolder must open a native openDirectory picker'],
  [/fs\.rmSync\(/, 'syncSkillsFromFolder must clean-replace (fs.rmSync the dest before copy) so it mirrors the source'],
  [/copySkillTree\(/, 'syncSkillsFromFolder must copy via copySkillTree'],
  [/path\.basename\(/, 'syncSkillsFromFolder must basename-sanitize the destination skill name'],
  [/\.disabled/, 'syncSkillsFromFolder must preserve the .disabled (enabled/disabled) flag across the replace'],
]) {
  if (!re.test(syncBody)) fail(msg);
  ok();
}
{
  const block = objectBlock(preload, 'skills');
  if (!/syncFromFolder:\s*\(\)\s*=>\s*ipcRenderer\.invoke\(\s*['"]skills:syncFromFolder['"]/.test(block)) {
    fail("preload skills.syncFromFolder must invoke 'skills:syncFromFolder'");
  }
  ok();
  const tblock = objectBlock(types, 'skills');
  if (!/syncFromFolder\s*:/.test(tblock)) fail('src/types.ts: skills.syncFromFolder must be declared');
  ok();
}
if (!/window\.api\.skills\.syncFromFolder\(/.test(skillsModal)) {
  fail('Skills modal must call window.api.skills.syncFromFolder() (the "Sync from folder" button)');
}
ok();

                                                                                 
                            
if (pkg.scripts?.['check:skills-mcp-import'] !== 'node scripts/check-skills-mcp-import.mjs') {
  fail('package.json must register check:skills-mcp-import');
}
ok();

console.log(`check-skills-mcp-import: OK (${checks} checks; Claude+Codex skills import + MCP import + skill discovery/read tools + UI copy)`);
