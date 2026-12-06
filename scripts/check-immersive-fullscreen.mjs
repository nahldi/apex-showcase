                                                                            
                                                                           
                                                                           
                                                                                  
                                                                        
                       
                                              
                                                                               
                                            
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = readFileSync(path.join(root, 'src/types.ts'), 'utf8');
const store = readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8');
const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const browser = readFileSync(path.join(root, 'src/components/BrowserPane.tsx'), 'utf8');

const fail = (msg) => {
  console.error(`check-immersive-fullscreen: FAIL - ${msg}`);
  process.exit(1);
};

                                  
if (!/immersive\?\:\s*boolean/.test(types)) fail('PanelLayout must declare immersive?: boolean');
if (!/immersive:\s*false/.test(store)) fail('DEFAULT_LAYOUT must default immersive: false');
if (!/merged\.immersive\s*=\s*false/.test(store)) {
  fail('layout load must force immersive=false on boot (never strand the operator in a chrome-less app)');
}

                                                                                     
if (!/layout\.immersive &&[\s\S]{0,500}Exit fullscreen/.test(app)) {
  fail('App must render an always-visible "Exit fullscreen" strip while immersive');
}
if (!/setLayout\(\{ immersive: false \}\)/.test(app)) {
  fail('App must have a control + Esc that clear layout.immersive');
}
if (!/\{!layout\.immersive && \(\s*<TitleBar/.test(app)) {
  fail('App must hide the TitleBar when immersive');
}
if (!/immersive \? 'browser' : mask\(slots\.left\)/.test(app)) {
  fail('App must force a browser-only layout when immersive');
}
if (!/if \(!layout\.immersive\) return;[\s\S]{0,200}Escape[\s\S]{0,160}setLayout\(\{ immersive: false \}\)/.test(app)) {
  fail('App must bind an Esc-to-exit handler while immersive');
}

                                         
if (!/Enter fullscreen[\s\S]{0,160}setLayout\(\{ immersive: true \}\)/.test(browser)) {
  fail('BrowserPane page menu must offer "Enter fullscreen" that sets layout.immersive true');
}

                                                                           
                                                 
if (!/addEventListener\('cab:set-immersive'/.test(app)) {
  fail('App must listen for cab:set-immersive so immersive can be entered pane-independently');
}

console.log('check-immersive-fullscreen: OK');
