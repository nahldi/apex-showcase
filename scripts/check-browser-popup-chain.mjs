                                                                                    
                                                                                      
                                                                                    
                                                                                 
                                                                                    
                                                                      
  
                                                                        
                                                                                    
                                                                                       
                                                             
import fs from 'node:fs';
const fail = (m) => { console.error('check-browser-popup-chain: FAIL - ' + m); process.exit(1); };
const main = fs.readFileSync('electron/main.ts', 'utf8');
const bp = fs.readFileSync('src/components/BrowserPane.tsx', 'utf8');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                                                                                  
                                           
need(main, /isOAuthPopup\(u, disposition, features\) \|\| disposition === 'new-window'/,
  "main must treat disposition==='new-window' (script window.open) as a real popup window");
                                                                                  
                                                                  
need(main, /function installBrowserPopupChain\(wc: Electron\.WebContents, partition = browserPartitionForSession\(wc\.session\)\): void/,
  'main must define installBrowserPopupChain with the opener session partition');
need(main, /wc\.on\('did-create-window', \(gw\) => \{[\s\S]{0,120}installBrowserPopupChain\(gw\.webContents, partition\)/,
  'installBrowserPopupChain must recurse into nested popups with the same partition');
need(main, /did-create-window', \(childWindow\) => \{[\s\S]{0,180}installBrowserPopupChain\(childWindow\.webContents, browserPartitionForSession\(contents\.session\)\)/,
  'the guest webview did-create-window must seed installBrowserPopupChain with its live partition');
                                                   
if (/childWindow\.webContents\.setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/.test(main))
  fail('the blanket deny-all child setWindowOpenHandler is back (breaks nested OAuth popups)');

                                                                                    
                                                                                 
                                          
  
                                                                     
                                                 
                                                                              
                                                                                   
                                                                                    
                                                                                 
                                                                                  
                                                                      
                                                                                    
                                                                                   
                                                                             
                                                                                     
  
                                                                                     
                                                                               
                                                                                
                                                                                    
                                                                                      
                                                                        
  
                                                                                   
                                                                               
                                                                                 
                                                                                  
const onOpenTab = bp.match(/function onOpenTab\(e: Event\)[\s\S]*?\n {4}\}/);
if (!onOpenTab) fail('could not locate the onOpenTab handler in BrowserPane.tsx');
                                                                                  
                           
need(onOpenTab[0], /if \(!shouldHandleBrowserEvent\(toSessionId\)\) return;/,
  'onOpenTab must route a new-tab open through shouldHandleBrowserEvent (ownership + click-preservation), not silently drop it');
                                                                                    
                                                                                    
                                                                             
const helper = bp.match(/function shouldHandleBrowserEvent\([\s\S]*?\n {2}\}/);
if (!helper) fail('could not locate the shouldHandleBrowserEvent helper in BrowserPane.tsx');
need(helper[0], /return !!mine && mine === activeIdRef\.current;/,
  'shouldHandleBrowserEvent must still ACCEPT an untagged open on the foreground primary pane (mine === activeIdRef.current) so a primary-pane new-tab click is never silently lost');
                                                                                 
                                                                                        
if (/toSessionId !== sessionIdRef\.current && sessionIdOverride\) return;/.test(bp))
  fail('the obsolete tagged-mismatch→primary-fallback literal is back (re-opens the cross-session browser leak)');

console.log('check-browser-popup-chain: PASS');
