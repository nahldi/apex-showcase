                                                                                    
                                                                                      
                                                                                   
                                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:roblox-studio-embed FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const main = read('electron/main.ts');
const eng = read('electron/appEmbed.ts');

                                                                              
                                                                              
                                                             
                                                                              
if (!/function ensureRobloxMcpSeeded\(\)\s*:\s*void/.test(main)) fail('main.ts missing ensureRobloxMcpSeeded(): void');
                                                                                   
                                        
if (!/cfg\.servers\.find\(\(s\)\s*=>\s*ROBLOX_RE\.test\(/.test(main)) fail('ensureRobloxMcpSeeded must find an already-wired server (idempotent, no double-seed)');
                                                                            
                                                                              

if (!/name:\s*'Roblox_Studio',\s*command:\s*'cmd\.exe',\s*args:\s*\['\/c',\s*mcpBat\],\s*autostart:\s*false/.test(main)) fail('ensureRobloxMcpSeeded must seed Roblox_Studio with autostart:false (on-demand)');
if (!/existing\.autostart\s*=\s*false/.test(main)) fail('ensureRobloxMcpSeeded must flip an existing Roblox entry to autostart:false (on-demand)');
if (!/ROBLOX_RE\s*=\s*\/\^roblox/i.test(main)) fail('ensureRobloxMcpSeeded must use a canonical Roblox_Studio name matcher (no double-seed)');
                                                                                   
const seedFn = (main.match(/function ensureRobloxMcpSeeded\(\)[\s\S]*?\n\}\n/) || [''])[0];
if (!/fs\.existsSync\(mcpBat\)/.test(seedFn)) fail('ensureRobloxMcpSeeded must fs.existsSync-gate on the mcp.bat (no-op without Roblox)');
if (!/mcp\.bat/.test(seedFn)) fail('ensureRobloxMcpSeeded must point at %LOCALAPPDATA%\\Roblox\\mcp.bat');
if (!/command:\s*'cmd\.exe'/.test(seedFn)) fail('ensureRobloxMcpSeeded must launch the bat via cmd.exe');
if (!/args:\s*\['\/c',\s*mcpBat\]/.test(seedFn)) fail("ensureRobloxMcpSeeded must use args ['/c', mcpBat]");
                                                            
if (!/catch \(e\) \{[\s\S]*?ensureRobloxMcpSeeded failed/.test(seedFn)) fail('ensureRobloxMcpSeeded must swallow errors (never block boot)');
                                                                                     
                                                                                    
                                 
const grokSeedIdx = main.indexOf("[boot] ensureGrokMcpSeeded failed");
const robloxSeedIdx = main.indexOf("[boot] ensureRobloxMcpSeeded failed");
const autostartIdx = main.indexOf('autostart ${srv.name} failed');
if (robloxSeedIdx < 0) fail('ensureRobloxMcpSeeded must be called at boot (with a [boot] failure guard)');
if (!(robloxSeedIdx > grokSeedIdx)) fail('the Roblox boot seed must run alongside (after) the grok boot seed');
if (!(autostartIdx > robloxSeedIdx)) fail('ensureRobloxMcpSeeded must run BEFORE the MCP autostart scan');

                                                                              
                                                                         
                                                                              
const ps = (eng.match(/const HELPER_SCRIPT = String\.raw`([\s\S]*?)`;/) || [, ''])[1];
if (!ps) fail('appEmbed.ts HELPER_SCRIPT template not found');
                                                                                       
if (!/public static IntPtr FindByTitle\(string needle\)/.test(ps)) fail('appEmbed.ts helper missing FindByTitle(string needle)');
if (!/IsWindowVisible\(h\)\s*&&\s*GetWindow\(h,\s*4\)\s*==\s*IntPtr\.Zero/.test(ps)) fail('FindByTitle must require a visible, top-level (no-owner) window');
if (!/ToLowerInvariant\(\)\.Contains\(_needle\)/.test(ps)) fail('FindByTitle must match the title case-insensitively (Contains)');
                             
if (!/\$cmd -eq 'findtitle'/.test(ps)) fail("appEmbed.ts helper missing the 'findtitle' stdin command");
if (!/\[ApexEmbed\]::FindByTitle\(\$needle\)/.test(ps)) fail("the 'findtitle' command must call FindByTitle");
                                                                               
if (!/async findByTitle\(substr: string, timeoutMs = \d+(?:, minW = \d+, minH = \d+)?\): Promise<EmbedFindResult>/.test(eng)) fail('appEmbed.ts bridge missing findByTitle(substr, timeoutMs[, minW, minH]) wrapper');
if (!/this\.send\(`findtitle /.test(eng)) fail('findByTitle wrapper must send the findtitle command');
                                                                                    
                                                                                       
                                                         
if (!/hwnd === prevHwnd/.test(eng)) fail('findByTitle must require a STABLE match (same hwnd two consecutive polls) before accepting (Studio pop-out fix)');
if (!/minW > 0 \|\| minH > 0/.test(eng)) fail('findByTitle must size-gate via minW/minH (screen out the Studio splash)');
if (!/\$minW = if \(\$sp\.Length -ge 3\)/.test(ps)) fail("the 'findtitle' helper must accept optional minW/minH and reject sub-size matches");
                                                                           
if (!/minW:\s*\d+,\s*minH:\s*\d+/.test((main.match(/async function embedOpenStudio\([\s\S]*?\n\}\n/) || [''])[0])) fail('embedOpenStudio must pass minW/minH to reject Studio splash windows');

                                                                              
                                                                                     
                                                 
                                                                              
                                                           
if (!/function resolveRobloxStudioExe\(\)\s*:\s*string \| null/.test(main)) fail('main.ts missing resolveRobloxStudioExe(): string | null');
const resolveFn = (main.match(/function resolveRobloxStudioExe\(\)[\s\S]*?\n\}\n/) || [''])[0];
if (!/RobloxStudioBeta\.exe/.test(resolveFn)) fail('resolveRobloxStudioExe must look for RobloxStudioBeta.exe');
if (!/'Roblox',\s*'Versions'/.test(resolveFn)) fail('resolveRobloxStudioExe must enumerate %LOCALAPPDATA%\\Roblox\\Versions');
if (!/mtimeMs/.test(resolveFn)) fail('resolveRobloxStudioExe must pick the newest by mtime');
                                                                    
if (!/async function embedOpenStudio\(/.test(main)) fail('main.ts missing embedOpenStudio()');
const studioFn = (main.match(/async function embedOpenStudio\([\s\S]*?\n\}\n/) || [''])[0];
if (!/resolveRobloxStudioExe\(\)/.test(studioFn)) fail('embedOpenStudio must resolve the Studio exe');
if (!/findBy:\s*\{\s*kind:\s*'title',\s*match:\s*'Roblox Studio'/.test(studioFn)) fail("embedOpenStudio must embed with findBy title 'Roblox Studio' (NOT findByPid)");
if (/findByPid/.test(studioFn)) fail('embedOpenStudio must NOT use findByPid (launcher hands off to a different pid)');
if (!/embedOpenCore\(/.test(studioFn)) fail('embedOpenStudio must reuse embedOpenCore for the reparent/track/teardown');
                                                                       
if (!/opts\?\.findBy\?\.kind === 'title'/.test(main)) fail('embedOpenCore must branch on opts.findBy.kind === "title"');
if (!/bridge\.findByTitle\(opts\.findBy\.match/.test(main)) fail('embedOpenCore title path must call bridge.findByTitle');
                  
if (!/name:\s*'app_embed_roblox_studio'/.test(main)) fail("main.ts missing the app_embed_roblox_studio tool definition");
if (!/if \(name === 'app_embed_roblox_studio'\)/.test(main)) fail('main.ts missing the app_embed_roblox_studio dispatcher');
if (!/app_embed_roblox_studio:\s*'high'/.test(main)) fail('app_embed_roblox_studio must have a TOOL_RISK entry (consistent with app_embed_open)');
                                                                                     
                                         
if (!/app_embed_roblox_studio'\)\s*\{[\s\S]*?embedOpenStudio\(sessionId\)/.test(main)) fail('the app_embed_roblox_studio dispatcher must call embedOpenStudio(sessionId)');
                                                                                
if (!/startRobloxMcpIfConfigured\(\)/.test((main.match(/async function embedOpenStudio\([\s\S]*?\n\}\n/) || [''])[0])) fail('embedOpenStudio must start the on-demand Roblox MCP (startRobloxMcpIfConfigured)');
                                                                                     
                                                                                    
if (!/async function captureEmbedImage\(hwnd: string\)/.test(main)) fail('main.ts missing captureEmbedImage (the SEE path)');
const capFn = (main.match(/async function captureEmbedImage\(hwnd: string\)[\s\S]*?\n\}\n/) || [''])[0];
if (!/desktopCapturer\.getSources\(\{ types: \['screen'\]/.test(capFn)) fail('captureEmbedImage must screen-crop via desktopCapturer (captures GPU/DirectX content for Studio)');
                   
if (!/ipcMain\.handle\('embed:openRobloxStudio'/.test(main)) fail("main.ts missing the 'embed:openRobloxStudio' IPC handler");

                                                                              
                                                                     
                                                                              
const launchers = read('src/lib/projectLaunchers.ts');
if (!/'roblox-studio'/.test(launchers)) fail('projectLaunchers.ts missing a Roblox Studio launcher entry');
if (!/action:\s*'embed-roblox-studio'/.test(launchers)) fail('the Roblox launcher must carry the embed-roblox-studio action discriminator');
if (!/BUILTIN_ACTION_LAUNCHERS/.test(launchers)) fail('projectLaunchers.ts must export BUILTIN_ACTION_LAUNCHERS');
                                                                                   
if (!/openRobloxStudio:/.test(read('electron/preload.ts'))) fail('preload.ts missing the embed.openRobloxStudio bridge');
if (!/openRobloxStudio:/.test(read('src/types.ts'))) fail('src/types.ts missing the embed.openRobloxStudio type');

                                                                              
                                                                                   
                                                                                     
                                                                                    
                                                                                     
                                                                                   
                                                                              
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
for (const rel of ['src/lib/projectLaunchers.ts', 'scripts/check-roblox-studio-embed.mjs']) {
  if (DASH_RE.test(read(rel))) fail(`${rel} contains an em/en dash (house rule: hyphen-minus only)`);
}
                                                                   
const findByTitleCs = (ps.match(/public static IntPtr FindByTitle[\s\S]*?\n  \}/) || [''])[0];
if (DASH_RE.test(findByTitleCs)) fail('the FindByTitle helper block contains an em/en dash');
const findByTitleTs = (eng.match(/async findByTitle\([\s\S]*?\n  \}/) || [''])[0];
if (DASH_RE.test(findByTitleTs)) fail('the findByTitle() wrapper block contains an em/en dash');
                                                                     
if (DASH_RE.test(studioFn)) fail('embedOpenStudio contains an em/en dash');
if (DASH_RE.test(resolveFn)) fail('resolveRobloxStudioExe contains an em/en dash');
if (DASH_RE.test(seedFn)) fail('ensureRobloxMcpSeeded contains an em/en dash');

console.log('check:roblox-studio-embed OK');
