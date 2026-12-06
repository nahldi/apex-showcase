import fs from 'node:fs';

                                                                              
                                                                          
                                                                              
                                                                               
                                                                               
                                                                               
                                                                              
                                                                            

const fail = (m) => { throw new Error(`check-codex-home-isolation: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const forbid = (src, re, m) => { if (re.test(src)) fail(m); };

const main = read('electron/main.ts');
const pkg = read('package.json');

                                                                          
need(main, /const apexCodexHome = path\.join\(userDataDir, 'codex-home'\);/,
  'Apex must define its own CODEX_HOME under userData (apexCodexHome).');
need(main, /function ensureApexCodexHome\(\): string/,
  'Must expose ensureApexCodexHome() to prepare/migrate the Apex Codex home.');
forbid(main, /fs\.cpSync\(defaultCodexHome,\s*apexCodexHome/,
  'Module boot must never recursively copy the external Codex home.');
need(main, /prepareCodexHomeEssentials\(defaultCodexHome, apexCodexHome\)/,
  'Boot must validate/copy only bounded non-auth essentials.');
need(main, /skipped:\s*\['auth\.json:isolated'\]/,
  'Migration must explicitly record that auth.json stays isolated.');
forbid(main, /path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/,
  'Main must never address auth.json under the default Codex home.');
forbid(main, /healApexCodexAuthFromDefault|apexCodexAuthImportBlocked|allowAuthImport|defaultSnapshot|hasDefaultAuth/,
  'Legacy default-home auth import and healing paths must remain retired.');
need(main, /MIGRATE_SKIP[\s\S]{0,500}['"]codex-home['"]/,
  'Blanket userData migration must not duplicate a rotating Codex credential.');
need(main, /createWindow\(\);[\s\S]{0,500}scheduleApexCodexCustomizationImport\(\)/,
  'Customization import must start only after createWindow returns.');

                                                                     
                                       
need(main, /const home = apexCodexHomeForSpawn\(\);[\s\S]{0,2200}child = spawn\(command, args, \{[\s\S]{0,320}shell: false,[\s\S]{0,320}env: \{ \.\.\.process\.env, CODEX_HOME: home \}/,
  'startProcess() must use structured shell:false args and the guarded Apex CODEX_HOME override.');
need(main, /const codexJs = mockEntrypoint \? null : resolveCodexJs\(\);[\s\S]{0,800}codexJs!,\s*'app-server'/,
  'production app-server launch must use resolveCodexJs with a structured node argument vector.');
need(main, /'-c', 'mcp_servers=\{\}'[\s\S]{0,120}'-c', "cli_auth_credentials_store='file'"/,
  'app-server args must clear inherited MCP servers and force file credential storage.');
need(main, /async function treeKillAndWait\([\s\S]*?execFile\([\s\S]*?['"]taskkill['"][\s\S]*?\['\/PID',[\s\S]*?'\/T',[\s\S]*?'\/F'\]/,
  'Windows bridge teardown must await taskkill /T /F completion.');
need(main, /async restart\(\)[\s\S]*?await this\.stopAndWait\([\s\S]*?await this\.ensureStartedUnlocked\(\)/,
  'General bridge restart must await old-process teardown before replacement start.');
need(main, /private async ensureStarted\([^)]*\)[\s\S]*?await this\.lifecycleBarrier;/,
  'Status and other bridge callers must wait behind credential lifecycle mutations.');
need(main, /function isolatedCodexTestContractEnabled\([\s\S]*?APP_CHANNEL_INFO\.channel !== 'dev'[\s\S]*?APEX_TEST_ROOT[\s\S]*?APEX_USER_DATA_DIR/,
  'Codex test seams must require a dev-only throwaway-root contract.');
need(main, /const requested = \(process\.env\.APEX_TEST_CODEX_ENTRYPOINT \|\| ''\)\.trim\(\);[\s\S]{0,260}!isolatedCodexTestContractEnabled\('APEX_TEST_CODEX_APPSERVER'\)/,
  'Structured mock app-server entrypoints must fail closed outside the isolated test contract.');
need(main, /fs\.realpathSync\.native\(path\.resolve\(requested\)\)[\s\S]{0,650}!inside\(testRoot, entrypoint\) \|\| inside\(userData, entrypoint\)/,
  'Mock entrypoint must resolve under the throwaway root and outside userData.');
forbid(main, /spawn\(command,\s*\{[\s\S]{0,160}shell:\s*true/,
  'Codex app-server must never interpret a shell command string.');
need(main, /requestedE2ePlantAuth[\s\S]*?!isolatedCodexTestContractEnabled\('APEX_TEST_LOGIN_RECOVERY'\)[\s\S]*?fixtureInsideRoot[\s\S]*?fixtureInsideUserData/,
  'Synthetic login fixtures must stay under the test root and outside test userData.');

                                                                                  
need(main, /const codexAuthFile = path\.join\(apexCodexHome, 'auth\.json'\);/,
  'codexAuthFile must be derived from the Apex-owned home (apexCodexHome).');
forbid(main, /const codexAuthFile = path\.join\(os\.homedir\(\), '\.codex', 'auth\.json'\);/,
  'codexAuthFile must NOT point at the shared os.homedir()/.codex home.');

                                                                              
need(main, /async function openAuthExternal\(url: string\): Promise<\{ ok: boolean; error\?: string \}>/,
  'An awaited openAuthExternal opener must exist.');
need(main, /await shell\.openExternal\(url\);/,
  'openAuthExternal must await shell.openExternal.');
need(main, /const opened = await openAuthExternal\(String\(target\)\);[\s\S]{0,400}Could not open ChatGPT sign-in:/,
  'signIn() must await the external open and fail with a real error on refusal.');

                                                                            
need(main, /async awaitLoginCompletion\(loginId: string/,
  'Bridge must expose awaitLoginCompletion() keyed by loginId.');
need(main, /if \(method === 'account\/login\/completed'\)/,
  'onNotification must handle account/login/completed.');
need(main, /const native = await codexBridge\.awaitLoginCompletion\(started\.loginId\);/,
  'addOpenAIAccount must await the native login completion when a loginId is present.');

                                                                                 
need(main, /could not activate replacement account/,
  'removeOpenAIAccount must return a phase-specific replacement-activation error.');
need(main, /could not sign out last account/,
  'removeOpenAIAccount must return a phase-specific last-account sign-out error.');
need(main, /if \(authMutated && previousStore\) \{[\s\S]{0,160}rollbackOpenAIAccountActivation\(previousSnapshot, previousStore\)/,
  'removeOpenAIAccount must roll back auth+store if the post-remove save fails.');

                     
need(pkg, /"check:codex-home-isolation":\s*"node scripts\/check-codex-home-isolation\.mjs"/,
  'package.json must register this guard as check:codex-home-isolation.');
need(pkg, /"check:codex-home-migration-v2":\s*"node scripts\/check-codex-home-migration-v2\.mjs"/,
  'package.json must register the focused migration-v2 runtime guard.');

console.log('check-codex-home-isolation: OK');
