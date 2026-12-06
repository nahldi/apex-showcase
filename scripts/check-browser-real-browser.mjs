                                                           
                                                                                  
                                                                               
                                                               
                                                                                
                                                                                 
                                                                                   
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

                                                                              
const bp = read('src/components/BrowserPane.tsx');

if (/key=\{`\$\{session\.id\}-\$\{activeTab\}`\}/.test(bp))
  fail('BrowserPane still has the single webview keyed `${session.id}-${activeTab}` (destroyed on every tab switch — the reload regression).');

                                                                           
if (!/tabs\.map\(/.test(bp) || !/<webview/.test(bp))
  fail('BrowserPane no longer renders a per-tab webview map.');
for (const tok of ['poolRef', 'setPoolRef', 'mountedUidsRef', 'tabUidsRef', 'activeUid', 'srcForUid'])
  if (!bp.includes(tok)) fail(`BrowserPane missing pool primitive: ${tok}`);

                                                                               
                                                     
if (!/useLayoutEffect\(\(\) => \{\s*webviewRef\.current = poolRef\.current\.get\(activeUid\)/.test(bp))
  fail('webviewRef is not repointed to the active pooled webview via useLayoutEffect(activeUid).');

                                                                               
                                                                           
                                                                                
                                                                                 
                                                                                 
                                                                             
if (!/\}, \[session\?\.id, activeUid, activeTab\]\);/.test(bp))
  fail('The webview listener effect must be keyed on [session?.id, activeUid, activeTab] (close-shift + index-shift rebind).');

                                                                      
                                                 
if (/\bnavEpoch\b/.test(bp) || /\bwebviewSrc\b/.test(bp))
  fail('Stale navEpoch/webviewSrc still referenced (replaced by the persistent pool).');
if (!/loadURL\?\.\(final\)/.test(bp))
  fail('navigate() no longer loads into the live webview via loadURL.');

                                                                              
                                                                              
                                                                           
                                     
const isComment = (line) => /^\s*(\/\/|\*|\/\*)/.test(line);
const codeHasBareRequire = (line) =>
  !isComment(line) &&
  /require\(['"]electron['"]\)/.test(line) &&
  !/nodeRequire|createRequire/.test(line);

const mainSrc = read('electron/main.ts');

                                                                           
const ctxIdx = mainSrc.indexOf("contents.on('context-menu'");
if (ctxIdx === -1) fail('context-menu handler not found in main.ts.');
else {
  const ctxLines = mainSrc.slice(ctxIdx, ctxIdx + 2600).split('\n');
  if (ctxLines.some(codeHasBareRequire))
    fail('context-menu handler still calls require("electron") — undefined in the ESM main bundle (silently breaks right-click).');
}

                                                                                
                                                                       
for (const f of ['electron/main.ts', 'electron/vantage.ts']) {
  for (const line of read(f).split('\n')) {
    if (codeHasBareRequire(line))
      fail(`${f}: bare require('electron') is undefined in the ESM main bundle — use the top-level import. Line: ${line.trim().slice(0, 90)}`);
  }
}

                                                                               
                                                               
{
  const bp = read('src/components/BrowserPane.tsx');
  if (!/function closeTabsToRight\(/.test(bp)) fail("BrowserPane: closeTabsToRight() (Close tabs to the right) missing");
  if (!/function closeOtherTabs\(/.test(bp)) fail("BrowserPane: closeOtherTabs() (Close other tabs) missing");
  for (const lbl of ["label: 'Duplicate tab'", "label: 'Close tabs to the right'", "label: 'Close other tabs'", "label: 'Reopen closed tab'"]) {
    if (!bp.includes(lbl)) fail(`BrowserPane tab menu missing ${lbl}`);
  }
}

                                                                              
                                                                               
                                                                                 
                                                                            
                                                                                  
                                                                
{
  const bp = read('src/components/BrowserPane.tsx');
  if (!/function applyTabPermutation\(order: number\[\]/.test(bp))
    fail('BrowserPane: applyTabPermutation(order) (shared uid-preserving reorder) missing');
  if (!/tabUidsRef\.current = order\.map\(/.test(bp))
    fail('BrowserPane: applyTabPermutation must permute tabUidsRef by the same order (else a reorder reloads tabs)');
  if (!/function setTabPinned\(i: number, pinned: boolean\)/.test(bp))
    fail('BrowserPane: setTabPinned() (pin/unpin) missing');
  if (!/applyTabPermutation\(order\);/.test(bp))
    fail('BrowserPane: moveTab must route through applyTabPermutation (single reorder path)');
  if (!/const renderOrderRef = useRef<string\[\]>\(\[\]\)/.test(bp))
    fail('BrowserPane: stable renderOrderRef for the webview pool missing (prevents reorder-reload)');
  if (!/renderOrderRef\.current\.map\(\(uid\) => renderUid\(uid\)\)/.test(bp))
    fail('BrowserPane: the pool must render in stable renderOrderRef order, not tabUids/tab order');
  if (!/label: pinned \? 'Unpin tab' : 'Pin tab'/.test(bp))
    fail('BrowserPane: Pin/Unpin tab context-menu item missing');
  if (!/previewTabPinned/.test(bp) || !/previewTabPinned/.test(read('src/types.ts')))
    fail('previewTabPinned (persisted pinned state) missing from BrowserPane/types');
}

                                                                              
                                                                               
                                                                                  
                                                                                       
{
  const m = read('electron/main.ts');
  if (!/const tabUAOverrideByWc = new Map<number, TabUAMode>\(\)/.test(m))
    fail('main: tabUAOverrideByWc map (per-tab UA override) missing');
  if (!/const uaMode = typeof wcId === 'number' \? tabUAOverrideByWc\.get\(wcId\)/.test(m))
    fail('main: the onBeforeSendHeaders rewriter must consult tabUAOverrideByWc by webContentsId (default path untouched)');
  if (!/setHeader\(h, 'User-Agent', effUA\)/.test(m))
    fail('main: the rewriter must apply the effective per-tab UA (effUA), not the unconditional default');
  if (!/ipcMain\.handle\('browser:setTabUA'/.test(m)) fail('main: browser:setTabUA IPC missing');
  if (!/function mobileChromeUA\(\)/.test(m)) fail('main: mobileChromeUA() (mobile UA derived from engine) missing');
  const bp = read('src/components/BrowserPane.tsx');
  if (!/function setTabUAMode\(/.test(bp)) fail('BrowserPane: setTabUAMode() missing');
  if (!/setTabUA\?\.\(id, mode\)/.test(bp)) fail('BrowserPane: page menu must call browser.setTabUA(id, mode)');
}

                                                                              
{
  const bp = read('src/components/BrowserPane.tsx');
                                                                                   
  if (!/Readability-style reader/.test(bp)) fail('BrowserPane: reader mode is not the scoring-based extractor');
  if (!/function linkDensity\(/.test(bp)) fail('BrowserPane reader: linkDensity scoring missing');
  if (!/var STRIP =/.test(bp)) fail('BrowserPane reader: chrome STRIP set missing');
  if (!/min read/.test(bp)) fail('BrowserPane reader: reading-time missing');
                                                                    
  if (!/function onTabStripDrop\(/.test(bp) || !/function onTabStripDragOver\(/.test(bp))
    fail('BrowserPane: tab-bar drag-drop handlers missing');
  if (!/onDrop=\{onTabStripDrop\}/.test(bp)) fail('BrowserPane: tab strip not wired to onTabStripDrop');
  if (!/dragTabRef\.current !== null\) return;/.test(bp)) fail('BrowserPane: external drop must not fight the tab-reorder drag');
}

                                                                              
                                                                          
                                                                           
                                                                          
                                                                          
                                                                                   
{
  const app = read('src/App.tsx');
                                                                           
                                                                             
                                                                             
                                                                            
  const bindsSrc = app + read('src/lib/keybindings.ts');
  for (const [action, chord] of [
    ['browserNewTab', 'Ctrl+T'], ['browserCloseTab', 'Ctrl+W'],
    ['browserNextTab', 'Ctrl+Tab'], ['browserPrevTab', 'Ctrl+Shift+Tab'],
    ['browserBack', 'Alt+ArrowLeft'], ['browserForward', 'Alt+ArrowRight'],
    ['browserReload', 'F5'],
  ]) {
    if (!new RegExp(`${action}:\\s*'${chord.replace(/\+/g, '\\+')}'`).test(bindsSrc))
      fail(`DEFAULT_BINDS (src/lib/keybindings.ts) missing ${action}: '${chord}'`);
  }
  if (!app.includes("import { DEFAULT_BINDS } from './lib/keybindings'"))
    fail("App.tsx must consume the central DEFAULT_BINDS from './lib/keybindings'");
                                               
  for (const ev of ['cab:browser-new-tab', 'cab:browser-close-tab', 'cab:browser-cycle-tab', 'cab:browser-back', 'cab:browser-forward', 'cab:browser-reload']) {
    if (!app.includes(ev)) fail(`App.tsx browser shortcut handler missing dispatch ${ev}`);
  }
                                
  if (!/\/\^\[1-9\]\$\/\.test\(e\.key\)/.test(app)) fail('App.tsx missing Ctrl+1-9 jump-to-tab block');

                                                                                     
                                               
  const bp = read('src/components/BrowserPane.tsx');
  for (const ev of ['cab:browser-new-tab', 'cab:browser-close-tab', 'cab:browser-cycle-tab', 'cab:browser-back', 'cab:browser-forward', 'cab:browser-reload']) {
    if (!bp.includes(ev)) fail(`BrowserPane missing listener for ${ev}`);
  }
                                                                              
  if (!/index === -1 \? n - 1/.test(bp)) fail('BrowserPane onSwitchTab must treat index === -1 as the last tab (Ctrl+9)');
}

                                                                                   
                                                                                 
                                                                                  
                                                                              
{
  const main = read('electron/main.ts');
  if (!/ipcMain\.handle\('browser:clearSiteData'/.test(main)) fail('main missing browser:clearSiteData handler');
  if (!/clearStorageData\(\{ origin \}\)/.test(main)) fail('clearSiteData must clear per-origin storage');
  if (!/cookies\.remove\(url, c\.name\)/.test(main)) fail('clearSiteData must remove the base-domain cookies');
  const pre = read('electron/preload.ts');
  if (!/clearSiteData:\s*\(url: string\)\s*=>\s*ipcRenderer\.invoke\('browser:clearSiteData', url\)/.test(pre)) fail('preload missing browser.clearSiteData');
  const ty = read('src/types.ts');
  if (!/clearSiteData:\s*\(url: string\)\s*=>\s*Promise</.test(ty)) fail('types missing browser.clearSiteData');
  if (!/async function clearSiteDataAndReload\(/.test(bp)) fail('BrowserPane missing clearSiteDataAndReload');
  if (!/Clear data for this site/.test(bp)) fail('BrowserPane page menu missing the Clear-data-for-this-site item');
}

                                                                                   
                                                                         
                                                                              
{
  const main = read('electron/main.ts');
  if (!/_r = await \(0, eval\)\(\$\{JSON\.stringify\(code\)\}\)/.test(main)) fail('browser_eval must await eval code as an expression so a bare expression returns its value');
  if (!/se instanceof SyntaxError\) \{ _r = await \(async function\(\)\{ \$\{code\}/.test(main)) fail('browser_eval must fall back to an async function body on a SyntaxError (legacy `return` form)');
}

                                                                               
                                                                                 
                                      
{
  const main = read('electron/main.ts');
  if (!/function operatorBrowserBusy\(/.test(main)) fail('main missing operatorBrowserBusy helper');
  if (!/ipcMain\.on\('browser:operator-activity'/.test(main)) fail('main missing browser:operator-activity IPC');
  const resolver = main.slice(main.indexOf('async function getSessionWebContents'), main.indexOf('function describeBrowserTarget'));
  const boundLookup = resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);');
  const busyFallback = resolver.indexOf('operatorBrowserBusy(sessionId)) return null');
  if (boundLookup < 0 || busyFallback <= boundLookup) fail('getSessionWebContents must use a bound pane before operator-busy hidden fallback');
                                                                              
                                                                              
                                  
  if (!/!getActingAgent\(\) &&\s*!operatorBrowserBusy\(sessionId\) &&\s*visiblePaneUsable\(\)/.test(main)) fail('browser_navigate foreground path must yield when the operator is busy or the window is not usable (visiblePaneUsable)');
  const pre = read('electron/preload.ts');
  if (!/signalActivity:\s*\(sessionId: string\)\s*=>\s*ipcRenderer\.send\('browser:operator-activity', sessionId\)/.test(pre)) fail('preload missing browser.signalActivity');
  const bp = read('src/components/BrowserPane.tsx');
  if (!/function signalOperatorBrowserActivity\(/.test(bp)) fail('BrowserPane missing signalOperatorBrowserActivity');
  if (!/onPointerDownCapture=\{signalOperatorBrowserActivity\}/.test(bp)) fail('BrowserPane root must signal operator activity on pointer-down');
  if (!/wv\.addEventListener\('focus' as any, onWvFocus\)/.test(bp)) fail('BrowserPane must signal operator activity on webview focus (in-page clicks)');
}

                                                                                   
{
  const bp = read('src/components/BrowserPane.tsx');
  const slot = read('src/components/BrowserSlot.tsx');
                                                                                      
                                                                            
  if (!/fallback \|\| session\?\.previewUrl \|\| getHomepage\(\)/.test(bp)) fail('srcForUid must seed from session.previewUrl before the homepage (split loaded the wrong page)');
                                                                                  
                                                                              
  if (!/Close this split pane/.test(bp)) fail('split close button must be clearly labeled');
  if (!/normal-case font-medium">Close<\/span>/.test(bp)) fail('split close button must show a visible "Close" label');
  if (!/onCloseSplit=\{ownerLabel \? onClose : undefined\}/.test(slot)) fail('BrowserSlot must show the close on every split leaf (not just non-primary)');
}

                                                                                 
                                                                               
                                                                               
                                                                                
                                                                                
                                                          
if (!/tabs\.map\(\(t, i\)[\s\S]{0,700}const s = String\(t \|\| ''\);/.test(bp))
  fail('the tab strip host label must coerce the tab url via String(t || "") before slicing (a null tab must not crash the render)');
if (/\bcatch\s*\{\s*return t\.slice\(0, 24\);/.test(bp))
  fail('the tab strip catch must not slice the raw url (a null tab -> null.slice crashes the whole render)');

if (!process.exitCode) console.log('OK: real-browser invariants (persistent tab pool + right-click + tab-menu staples + keyboard shortcuts + per-site clear + eval semantics + operator-priority arbitration + split-view close/seed + null-safe tab host) hold.');
