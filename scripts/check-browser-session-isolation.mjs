                                      
  
                                                                               
                                                                    
                                                                         
                                                          
  
                                                                            
                                                                             
                                                                           
                                                                          
import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');

                                                    
assert(/interface HeadlessTab \{/.test(main), 'HeadlessTab interface (one window per tab) must exist');
assert(/tabs: HeadlessTab\[\];/.test(main), 'HeadlessBrowserSlot must hold a tabs[] pool');
assert(/activeIndex: number;/.test(main), 'HeadlessBrowserSlot must track an activeIndex');
assert(/function headlessActiveWc\(/.test(main), 'headlessActiveWc helper must resolve the active tab webContents');
assert(/function headlessOpenTab\(/.test(main), 'headlessOpenTab must add a background tab');
assert(/function reconcileHeadlessSlotToTabs\(/.test(main), 'reconcileHeadlessSlotToTabs must mirror the store tab list into the pool');

                                                                           
                                                                              
                                                                               
                                                                 
const resolver = read('electron/browser-target-resolver.ts');
assert(/const boundTo = only\.boundSessionId;/.test(resolver), 'lone-webview borrow must check the webview owner');
assert(
  /if \(boundTo === sessionId\) \{\s*return \{ kind: 'lone-webview', wcId: only\.id \};/.test(resolver),
  'a session may use its OWN bound lone webview',
);
assert(
  /if \(!boundTo && sessionId === focusedSessionId\) \{/.test(resolver),
  'unbound lone webview may only be claimed by the FOCUSED session (no cross-session borrow)',
);
assert(/focusedSessionId: focused \|\| null,/.test(main), 'main must pass the focused session id into the resolver');
assert(/const focused = readFocusedSessionId\(\);/.test(main), 'the focused-session signal must come from readFocusedSessionId');
assert(/function readFocusedSessionId\(/.test(main), 'readFocusedSessionId (settings.lastActiveSessionId) must exist');
assert(/lastActiveSessionId/.test(main), 'focused-session signal must read lastActiveSessionId');

                                                                                 
assert(/function hasVisibleBoundPane\(/.test(main), 'hasVisibleBoundPane helper must exist');
assert(/!hasVisibleBoundPane\(sessionId\)/.test(main), 'tab ops must mirror into the pool only for background sessions');

                                                                        
assert(/for \(const t of slot\.tabs\)/.test(main), 'closeHeadlessBrowserSlot must destroy every tab window');

                                                             
assert(/function readSessionPreviewTabs\(/.test(main), 'readSessionPreviewTabs must read previewTabs + active index');
assert(/reconcileHeadlessSlotToTabs\(slot, urls, activeIndex\)/.test(main), 'getOrCreate must reconcile the pool to persisted tabs');

if (!process.exitCode) {
  console.log('browser session isolation contract OK');
}
