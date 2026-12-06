                                                                               
                                                                                
                                                                               
                                                               
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const mod = rd('electron/githubAccounts.ts');
const main = rd('electron/main.ts');
const preload = rd('electron/preload.ts');
const types = rd('src/types.ts');
const sync = rd('electron/sync.ts');
const app = rd('src/App.tsx');
const slash = rd('src/lib/slashCommands.ts');
const modal = rd('src/components/GitHubModal.tsx');
const titlebar = rd('src/components/TitleBar.tsx');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                         
need(/safeStorage\.encryptString/.test(mod) && /safeStorage\.decryptString/.test(mod), 'store: uses safeStorage encrypt/decrypt');
need(/fsyncSync/.test(mod) && /renameSync\(tmp, storeFile\)/.test(mod), 'store: atomic tmp/fsync/rename write');
need(/github-accounts\.bin/.test(mod), 'store: file is github-accounts.bin');
need(/api\.github\.com\/user/.test(mod) && /status === 401/.test(mod), 'validate: hits GET /user + handles 401');
need(/addGithubAccount|setActiveGithub|removeGithubAccount|githubStatus|listGithubAccounts/.test(mod), 'store: exports the account ops');

                                                           
const redactBody = (mod.match(/function redact\(s: GithubStore\): GithubAccountRedacted\[\] \{[\s\S]*?\n\}/) || [''])[0];
need(redactBody.length > 0, 'security: redact() present');
need(!/token/.test(redactBody), 'security: redact() must NOT include the token field');
need(/GithubAccountRedacted[\s\S]*?\}/.test(mod) && !/token:/.test((mod.match(/interface GithubAccountRedacted \{[\s\S]*?\}/) || [''])[0]), 'security: GithubAccountRedacted has no token field');
need(/getActiveGithubToken\(\): string \| null/.test(mod), 'security: getActiveGithubToken is main-only (typed string|null)');

                                                                                  
need(/GITHUB_TOKEN: token/.test(mod) && /GH_TOKEN: token/.test(mod), 'env: sets GITHUB_TOKEN + GH_TOKEN');
need(/GIT_CONFIG_COUNT: '2'/.test(mod) && /GIT_CONFIG_VALUE_0: ''/.test(mod), 'env: resets inherited github.com helper (entry 0 empty)');
need(/credential\.https:\/\/github\.com\.helper/.test(mod), 'env: installs a github.com credential helper');
need(/if \(!token\) return \{\};/.test(mod), 'env: returns {} when no active account (zero-regression)');

                              
need(/configureGithubAccounts\(userDataDir\)/.test(main), 'main: configures the store at userData');
need(/function withGithubEnv\(/.test(main), 'main: withGithubEnv helper');
need(/execBash\(cmd, effectiveCwd, input\.timeout_ms as number, signal, withGithubEnv\(\), boundCwd\)/.test(main), 'main: bash tool injects github env');
need(/env: \{ \.\.\.sanitizedHostShellEnv\(withGithubEnv\(\)\), PS1: '', TERM: 'dumb' \}/.test(main), 'main: persistent shell injects github env');
need(/execSpawn\(bin, args, cwd, 30_000, signal, withGithubEnv\(\)\)/.test(main), 'main: git_op injects github env');
need(/const isOfficialGithub =/.test(main) && /@modelcontextprotocol\\\/server-github/.test(main) && /GITHUB_PERSONAL_ACCESS_TOKEN = ght/.test(main), 'main: github MCP seeded with active token, gated to the OFFICIAL server only');

                                            
need(/ipcMain\.handle\('github:list'/.test(main) && /ipcMain\.handle\('github:status'/.test(main), 'ipc: list + status');
need(/ipcMain\.handle\('github:add'.*\n.*addGithubAccount/.test(main) || /ipcMain\.handle\('github:add', async \(_e, token: string\)/.test(main), 'ipc: add takes a token one-way');
need(/ipcMain\.handle\('github:setActive'/.test(main) && /ipcMain\.handle\('github:remove'/.test(main), 'ipc: setActive + remove');
                               
need(!/ipcMain\.handle\('github:[^']*',[^)]*\)\s*=>\s*[^\n]*getActiveGithubToken/.test(main), 'security: no github: IPC returns getActiveGithubToken');

                       
need(/'github-accounts\.bin'/.test(sync), 'sync: github-accounts.bin excluded from encrypted sync');

                                                          
need(/github: \{[\s\S]*?list:[\s\S]*?add:[\s\S]*?setActive:[\s\S]*?remove:[\s\S]*?\}/.test(preload), 'preload: github namespace (list/add/setActive/remove)');
need(/github: \{[\s\S]*?list: \(\) => Promise<GithubAccountInfo\[\]>/.test(types), 'types: github bridge');
need(/interface GithubAccountInfo \{[\s\S]*?active: boolean;[\s\S]*?\}/.test(types) && !/token/.test((types.match(/interface GithubAccountInfo \{[\s\S]*?\}/) || [''])[0]), 'types: GithubAccountInfo has no token');

                    
need(/export function GitHubModal\(/.test(modal), 'ui: GitHubModal component');
need(/window\.api\.github\.add/.test(modal) && /type="password"/.test(modal), 'ui: PAT add via password input');
need(/const GitHubModal = lazy\(/.test(app) && /'github': \(\) => setGithubOpen\(true\)/.test(app) && /<GitHubModal open=\{githubOpen\}/.test(app), 'ui: App lazy import + route + render');
need(/name: '\/github'/.test(slash) && /ctx\.openModal\('github'\)/.test(slash) && /\| 'github'/.test(slash), 'ui: /github slash + openModal union');
need(/label="GitHub accounts"[\s\S]*?detail: 'github'/.test(titlebar), 'ui: TitleBar account-menu entry');

if (fails.length) {
  console.error('check-github-accounts: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-github-accounts: OK');
