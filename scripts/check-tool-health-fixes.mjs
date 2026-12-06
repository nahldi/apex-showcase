                                                                            
                                                                      
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };
const slice = (re) => { const m = main.match(re); return m ? m[0] : ''; };

                                                                                
                                                                
need(/function normalizeNavTarget\(raw: string\): string/.test(main), 'normalizeNavTarget helper must exist');
need(/\^\[a-z\]\[a-z0-9\+\.-\]\*:\\\/\\\//.test(main), 'normalizeNavTarget must detect a real scheme as scheme:// (so host:port like localhost:3000 is NOT treated as a scheme)');
const nav = slice(/if \(name === 'browser_navigate'\) \{[\s\S]*?isInAppNavigable\(url\)\)/);
                                                                           
                                                                             
                                              
need(/const url = localNavTarget \? localNavTarget\.url : normalizeNavTarget\(rawUrl\);/.test(nav), 'browser_navigate must normalize non-local targets before the scheme check (bare domains navigate)');

                                                                              
                                                                       
const fdiff = slice(/if \(name === 'file_diff'\) \{[\s\S]*?execSpawn/);
need(/const a = resolveAgentPath\(String\(input\.a \|\| ''\)\)/.test(fdiff), 'file_diff must resolveAgentPath its a path');
need(/const b = resolveAgentPath\(String\(input\.b \|\| ''\)\)/.test(fdiff), 'file_diff must resolveAgentPath its b path');
const ofe = slice(/if \(name === 'open_file_in_editor'\) \{[\s\S]*?agent:open-file/);
need(/const p = resolveAgentPath\(String\(input\.path \|\| ''\)\)/.test(ofe), 'open_file_in_editor must resolveAgentPath its path');

                                                                                          
const git = slice(/if \(name === 'git_op'\) \{[\s\S]*?worktree-remove/);
need(/worktree-add is disabled: Git cannot bind this path mutation/.test(git), 'git_op worktree mutations must fail closed (worktree feature retired by canonical path binding)');
need(/args = branch \? \['fetch', 'origin', branch\] : \['fetch', '--all', '--prune'\]/.test(git), 'git_op fetch must honor an explicit branch');

                                                                                      
need(/exists but is outside your trusted folders/.test(main), 'app_open must give an actionable trust error (not a bare "not in trusted folders")');

if (fails.length) {
  console.error('check-tool-health-fixes: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-tool-health-fixes: OK');
