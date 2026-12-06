                                                            
                                                                       
                                                                         
                                                                 
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');
let failed = false;
const need = (file, needles) => {
  let src = '';
  try { src = read(file); } catch { console.log(`FAIL: cannot read ${file}`); failed = true; return; }
  for (const n of (Array.isArray(needles) ? needles : [needles])) {
    if (!src.includes(n)) { console.log(`FAIL: ${file} missing ${JSON.stringify(n)}`); failed = true; }
  }
};

                                                                                
                                                                        
                                                                              


need('src/components/ChatPane.tsx', ['katex/dist/katex.min.css', 'CHAT_REMARK_PLUGINS', 'CHAT_REHYPE_PLUGINS']);
need('src/lib/markdownPlugins.ts', ['remark-math', 'rehype-katex', 'remarkMath', 'rehypeKatex', 'singleDollarTextMath']);
                                                                                 
                                                                      
need('src/components/ChatPane.tsx', ['occurrences', 'gotoMatch', 'data-mid', 'flash-highlight']);
need('src/index.css', ['flash-highlight']);
                            
need('src/components/ChatPane.tsx', ['Copy as Markdown', 'Attach as context', 'onContextMenu={openCtx}']);
                                                                             
                                                                             
need('src/components/AgentWidgets.tsx', ['Press a number key', 'orderedOptions[n - 1]']);
                   
need('src/lib/slashCommands.ts', ["name: '/rename'"]);
need('src/components/ChatPane.tsx', ['renameSession: (title: string)']);
                                     
need('electron/main.ts', ['Claude finished responding']);
                                                                
need('electron/main.ts', ['mobile-portal:sign-in', 'getPortalAccessToken', 'portalSignedIn', 'writePortalRefreshToken', "portalSupabaseToken('refresh_token'"]);
need('electron/mobilePortal.ts', ['getToken', '/agent?token=', 'captureBrowser', "case 'browser.view'", "case 'browser.input'"]);
need('electron/preload.ts', ['mobile-portal:sign-in', 'mobile-portal:sign-out']);
need('src/components/MobilePortalButton.tsx', ['signIn', 'Portal admin login']);

if (failed) { console.log('check-parity-portal-signin: FAIL'); process.exit(1); }
console.log('check-parity-portal-signin: OK');
