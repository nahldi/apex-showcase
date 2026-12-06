                                                                                     
                                                                                    
                                                                       
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:app-embedding FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

                    
if (!fs.existsSync(path.join(root, 'electron', 'appEmbed.ts'))) fail('electron/appEmbed.ts missing');
const eng = read('electron/appEmbed.ts');
for (const need of ['export function getEmbedBridge', 'export function disposeEmbedBridge', 'class WinEmbedBridge', 'user32.dll', 'SetParent', 'EnumWindows', 'GetWindowThreadProcessId']) {
  if (!eng.includes(need)) fail(`appEmbed.ts missing "${need}"`);
}
                                                                                      
if (!/ReadLine/.test(eng)) fail('appEmbed.ts must use a persistent [Console]::In.ReadLine() command loop');
if (!/stdio:\s*\['pipe',\s*'pipe',\s*'pipe'\]/.test(eng)) fail('appEmbed.ts helper must spawn with piped stdin/stdout/stderr');
                                                                                  
                                                                                        
                                                                                    
if (!/SetProcessDpiAwarenessContext/.test(eng)) fail('appEmbed.ts helper must call SetProcessDpiAwarenessContext (DPI-correct embed sizing)');
if (!/SetProcessDpiAwarenessContext\(\[IntPtr\]\(-4\)\)/.test(psMatchPre())) fail('helper must request per-monitor-v2 ((IntPtr)-4) DPI awareness');
                                                                                     
                                                      
if (!/findByPid\(pid: number, timeoutMs = \d+, abort\?: \(\) => boolean\)/.test(eng)) fail('appEmbed.ts findByPid must accept an abort callback');
                                                                                    
                                                                                    
const ps = psMatchPre();
if (!/0x0073/.test(ps)) fail('reparent must use SetWindowPos flags 0x0073 (HWND_TOP, NOZORDER dropped) so clicks reach the guest');
                                                                        
if (!/67108864/.test(ps)) fail('reparent must add WS_CLIPSIBLINGS (67108864) to the child style');
                                                                                      
                                                                                            
for (const need of ['AttachThreadInput', 'public static void FocusChild', 'FocusChild($h, $par)']) {
  if (!ps.includes(need) && !eng.includes(need)) fail(`appEmbed.ts missing scoped-focus piece "${need}"`);
}
                                                                                           
                                                                                          
const reparentBlock = (ps.match(/\$cmd -eq 'reparent'\)([\s\S]*?)\$cmd -eq 'move'\)/) || [, ''])[1];
                                                                                                
if (/::FocusChild\(/.test(reparentBlock)) fail("reparent must NOT call FocusChild (v3.2.8: embedding must not steal host keyboard focus)");
if (!/DO NOT FocusChild here/.test(ps)) fail('reparent must document why it no longer steals focus');
                                                                           
if (!/\$cmd -eq 'pin'/.test(ps)) fail("appEmbed.ts helper missing the 'pin' watchdog command");
if (!/async pin\(hwnd: string, parentHwnd: string/.test(eng)) fail('appEmbed.ts bridge missing pin() method');
                                                                                      
                                                     
if (!ps.includes('SetWindowPos($h, [IntPtr]::Zero, [int]$sp[2], [int]$sp[3], [int]$sp[4], [int]$sp[5], 0x10)')) fail("'move' must use SetWindowPos HWND_TOP+NOACTIVATE (0x10)");
                                                           
const mainEarly = read('electron/main.ts');
for (const need of ['function ensureEmbedRepinLoop', 'lastPx', 'bridge.pin(', 'maybeStopEmbedRepinLoop']) {
  if (!mainEarly.includes(need)) fail(`main.ts missing embed watchdog piece "${need}"`);
}
function psMatchPre() { const m = eng.match(/const HELPER_SCRIPT = String\.raw`([\s\S]*?)`;/); return m ? m[1] : ''; }
                                                                                 
                                                                                       
const psMatch = eng.match(/const HELPER_SCRIPT = String\.raw`([\s\S]*?)`;/);
if (!psMatch) fail('appEmbed.ts HELPER_SCRIPT template not found');
if (/\$pid\b/.test(psMatch[1])) fail('PowerShell helper must NOT use $pid (automatic var); use $tpid/$targetPid');

                                                                          
const main = read('electron/main.ts');
for (const need of [
  /import \{[^}]*\bgetEmbedBridge\b[^}]*\bdisposeEmbedBridge\b[^}]*\} from '\.\/appEmbed\.js'/,
  'async function embedOpenCore',
  "ipcMain.handle('embed:open'",
  "ipcMain.handle('embed:pickAndOpen'",                                           
  "ipcMain.handle('embed:setBounds'",
  "ipcMain.handle('embed:close'",
  "ipcMain.handle('embed:list'",
  'getNativeWindowHandle',                       
  'embedScreenRectsDip',                                 
  'disposeEmbedBridge()',                        
]) {
  const present = need instanceof RegExp ? need.test(main) : main.includes(need);
  if (!present) fail(`main.ts missing "${need}"`);
}
                                   
                                                                              
                                                                                  
if (!/showOpenDialog\([\s\S]*?Choose an app to embed/.test(main)) fail('embed:pickAndOpen must use a native showOpenDialog');
if (!/bypassTrust:\s*true/.test(main)) fail('embed:pickAndOpen must call embedOpenCore with bypassTrust (user-picked file = consent)');
if (!/!opts\?\.bypassTrust\s*&&\s*!isPathTrusted/.test(main)) fail('embedOpenCore trust gate must honor opts.bypassTrust');
                                                                                  
                                                                                      
                                                                                  
if (!/payload\?\.userConsent\s*\?\s*\{ bypassTrust: true \}/.test(main)) fail('embed:open IPC must map payload.userConsent → bypassTrust');
                                                                             
                                                                                
                          
if (!/childExited\s*&&\s*!isolated\s*&&\s*!opts\?\._retried/.test(main)) fail('embedOpenCore must auto-isolate-retry on early child exit');
                                                                                  
                                                                                       
if (!/const refusal = selfEmbedRefusal\(target\);[\s\S]{0,120}if \(refusal\) return \{ ok: false, error: refusal \};/.test(main)) fail('embedOpenCore must refuse the current Apex executable before launch');
if (!/export function selfEmbedRefusal\(target: string\): string \| null \{[\s\S]{0,120}isSelfExecutable\(target\)/.test(eng)) fail('appEmbed.ts must use the canonical self-executable identity check');
if (/const isolated = !!payload\?\.separateUserData \|\| sameExe/.test(main)) fail('embedOpenCore must not revive same-exe auto-isolation');
                                                                                              
if (!/findByPid\(pid, \d+, \(\) => childExited\)/.test(main)) fail('embedOpenCore must pass () => childExited to findByPid');
                                                                                      
                                                                                       
if (!/child\.once\('exit', \(\) => \{ clearTimeout\(t\); resolve\(false\); \}\)/.test(main)) fail('embedOpenCore must do a post-reparent stability settle');
if (!/if \(!settled\)/.test(main)) fail('embedOpenCore must handle a failed stability settle (retry isolated)');
                                                                                 
                                               
if (!/emitEmbedEvent\('embed:opened',\s*\{ id, title: entry\.title(?:, sessionId: entry\.sessionId[^}]*)? \}\)/.test(main)) fail("embedOpenCore must emit embed:opened so every open path populates the store");
                                                                               
if (!/child\.pid/.test(main)) fail('main.ts embed launcher must capture child.pid for HWND-by-PID discovery');
                                                                                         
                                                                                       
                                                                                         
                                                                                        
if (!/APEX_EMBED_CHILD:\s*'1'/.test(main)) fail('embedOpenCore must set APEX_EMBED_CHILD=1 env on separateUserData guests');
if (!/!gotLock\s*&&\s*!isEmbedChild/.test(main)) fail('single-instance quit must exempt an embed child (!gotLock && !isEmbedChild)');
if (!/try\s*\{\s*\n?\s*createWindow\(\);/.test(main)) fail('whenReady must call createWindow() inside a try (bootstrap resilience)');
                                                                                      
                                                                                  
                                                                
if (!/single-instance loser — skipping window creation/.test(main)) fail('whenReady must skip window creation for a single-instance loser (embed flash-then-gone root fix)');
                                                                                            
if (!/for \(const r of embedScreenRectsDip\(\)\)/.test(main)) fail('pointOverApexWindow must exempt embed rects');
                                     
for (const t of ["name === 'app_embed_open'", "name === 'app_embed_list'", "name === 'app_embed_close'"]) {
  if (!main.includes(t)) fail(`main.ts tool dispatch missing ${t}`);
}
                                                                  
for (const t of ["name: 'app_embed_open'", "name: 'app_embed_list'", "name: 'app_embed_close'"]) {
  if (!main.includes(t)) fail(`main.ts tool DEFINITION missing ${t}`);
}

                                                     
                                                                               
for (const need of ['public static string Capture', 'PrintWindow', 'FindRenderWidget', 'Chrome_RenderWidgetHostHWND', 'public static void TypeIntoChild', 'public static void KeyIntoChild', 'public static bool ClickAt', 'ForceForeground']) {
  if (!eng.includes(need)) fail(`appEmbed.ts missing see/control piece "${need}"`);
}
                                                                                         
                                                                                       
if (!/PostMessage\(t, 0x0102/.test(psMatchPost())) fail('TypeIntoChild must PostMessage WM_CHAR (0x0102) to the render widget');
                                                                                   
if (!/Add-Type -ReferencedAssemblies 'System\.Drawing'/.test(eng)) fail('Add-Type must reference System.Drawing for Capture');
if (!/PrintWindow\(h, hdc, 2\)/.test(eng)) fail('Capture must use PrintWindow PW_RENDERFULLCONTENT (flag 2)');
                  
for (const need of ['async click(hwnd: string, parentHwnd: string', 'async typeText(hwnd: string, parentHwnd: string', 'async key(hwnd: string, parentHwnd: string', 'async capture(hwnd: string, outPath: string']) {
  if (!eng.includes(need)) fail(`appEmbed.ts bridge missing see/control method "${need}"`);
}
function psMatchPost() { const m = eng.match(/const HELPER_SCRIPT = String\.raw`([\s\S]*?)`;/); return m ? m[1] : ''; }
                                                       
for (const t of ["name: 'app_embed_screenshot'", "name: 'app_embed_click'", "name: 'app_embed_type'", "name: 'app_embed_key'"]) {
  if (!main.includes(t)) fail(`main.ts missing see/control tool DEFINITION ${t}`);
}
for (const t of ["name === 'app_embed_screenshot'", "name === 'app_embed_click'", "name === 'app_embed_type'", "name === 'app_embed_key'"]) {
  if (!main.includes(t)) fail(`main.ts missing see/control tool dispatch ${t}`);
}
                                                                        
if (!/name === 'app_embed_screenshot'[\s\S]{0,1600}imageToolResult/.test(main)) fail('app_embed_screenshot must return imageToolResult (a real image block)');
                                                                                           
                                                                                                 
if (!/async function captureEmbedImage/.test(main)) fail('main.ts missing captureEmbedImage (screen-capture+crop SEE path)');
if (!/captureEmbedImage[\s\S]{0,2200}\.crop\(/.test(main)) fail('captureEmbedImage must desktopCapturer + crop to the guest rect');
if (/disable-features=CalculateNativeWinOcclusion/.test(main)) fail('embedOpenCore must not inject the old Apex-in-Apex occlusion flag into unrelated guests');
if (!/async rect\(hwnd: string\)/.test(eng)) fail('appEmbed.ts bridge missing rect() (guest physical rect for capture crop)');
if (!/async foreground\(hwnd: string\)/.test(eng)) fail('appEmbed.ts bridge missing foreground() (bring host up so the embed is capturable)');
                                                                               
for (const need of ["ipcMain.handle('embed:screenshot'", "ipcMain.handle('embed:click'", "ipcMain.handle('embed:type'", "ipcMain.handle('embed:key'"]) {
  if (!main.includes(need)) fail(`main.ts missing see/control IPC "${need}"`);
}
const preloadSrc = read('electron/preload.ts');
for (const need of ["ipcRenderer.invoke('embed:screenshot'", "ipcRenderer.invoke('embed:click'", "ipcRenderer.invoke('embed:type'", "ipcRenderer.invoke('embed:key'"]) {
  if (!preloadSrc.includes(need)) fail(`preload.ts missing see/control bridge "${need}"`);
}
                                                 
for (const need of ['app_embed_screenshot:', 'app_embed_click:', 'app_embed_type:', 'app_embed_key:']) {
  if (!main.includes(need)) fail(`main.ts risk map missing ${need}`);
}

                             
const preload = read('electron/preload.ts');
if (!/embed:\s*\{/.test(preload)) fail('preload.ts missing embed namespace');
for (const need of ["ipcRenderer.invoke('embed:open'", "ipcRenderer.invoke('embed:setBounds'", "ipcRenderer.on('embed:opened'", "ipcRenderer.on('embed:exited'"]) {
  if (!preload.includes(need)) fail(`preload.ts embed namespace missing ${need}`);
}
const types = read('src/types.ts');
if (!/embed:\s*\{/.test(types)) fail('src/types.ts missing embed namespace typing');

                            
if (!fs.existsSync(path.join(root, 'src', 'components', 'EmbedHost.tsx'))) fail('src/components/EmbedHost.tsx missing');
if (!fs.existsSync(path.join(root, 'src', 'stores', 'embeds.ts'))) fail('src/stores/embeds.ts missing');
const bp = read('src/components/BrowserPane.tsx');
if (!/<EmbedHost(\s|\/|>)/.test(bp)) fail('BrowserPane.tsx must mount <EmbedHost>');
if (!bp.includes('wireEmbedEvents')) fail('BrowserPane.tsx must call wireEmbedEvents()');
                                                                                          
if (!/embed\?\.pickAndOpen/.test(bp)) fail('BrowserPane.tsx must call window.api.embed.pickAndOpen() (user-facing embed trigger)');
if (!/embedAppFromPicker/.test(bp)) fail('BrowserPane.tsx missing embedAppFromPicker handler');
                                                                                      
                                                                                          
                                                                                 
                                         
if (!/async function openPickedExecutable/.test(bp)) fail('BrowserPane.tsx missing openPickedExecutable (folder-button embed helper)');
if (!/embed\.open\(\{ target: p, userConsent: true(?:, sessionId:[^}]*)? \}\)/.test(bp)) fail('openPickedExecutable must embed with userConsent:true');
if (!/void openPickedExecutable\(r\.path\)/.test(bp)) fail('folder button exe branch must route to openPickedExecutable (embed), not openPath');
                                           
if (!/pickAndOpen/.test(preload)) fail('preload.ts embed namespace must expose pickAndOpen');
if (!/pickAndOpen/.test(types)) fail('src/types.ts embed namespace must type pickAndOpen');

                                                                                         
                                                                                       
if (!/ipcMain\.handle\('embed:hostFocus'/.test(main)) fail("main.ts missing embed:hostFocus IPC (host focus reclaim)");
if (!/embed:hostFocus'[\s\S]{0,200}win\.webContents\.focus\(\)/.test(main)) fail('embed:hostFocus must call win.webContents.focus()');
                                                                                       
                                                                                     
if (!/win!\.webContents\.focus\(\);[\s\S]{0,160}setTimeout\([\s\S]{0,120}webContents\.focus\(\)/.test(main)) fail('embedOpenCore must return focus to the host after the guest settles');
                                               
if (!/ipcRenderer\.invoke\('embed:hostFocus'\)/.test(preloadSrc)) fail('preload.ts missing embed.hostFocus bridge');
if (!/hostFocus:\s*\(\)\s*=>/.test(types)) fail('src/types.ts embed namespace must type hostFocus');
                                                                                       
                                                                                        
                                                                         
const embedHost = read('src/components/EmbedHost.tsx');
if (!/addEventListener\('mousedown'/.test(embedHost) || !/embed\?\.hostFocus/.test(embedHost)) fail('EmbedHost must reclaim host focus on host-DOM mousedown (embed.hostFocus)');
                                                                                       
                                                                              
if (!/APEX_TEST_BACKGROUND/.test(main)) fail('createWindow must honor APEX_TEST_BACKGROUND (hidden test launches)');

console.log('check:app-embedding OK — engine + IPC + tools + user-picker + cursor-guard exemption + teardown + host-focus reclaim + renderer host all present');
