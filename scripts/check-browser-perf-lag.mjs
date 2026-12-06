                                                                     
                                                                                 
                                                                                
                                                  
                                                                               
                                                                           
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (p) => readFileSync(path.join(root, p), 'utf8');
const bp = R('src/components/BrowserPane.tsx');
const css = R('src/index.css');
const app = R('src/App.tsx');
const fail = (m) => { console.error(`check-browser-perf-lag: FAIL - ${m}`); process.exit(1); };

                                                                      
if (!/display: i === activeTab \? 'flex' : 'none'/.test(bp)) {
  fail('inactive browser tabs must use display:none (not visibility:hidden) to drop them from compositing on resize');
}
if (/visibility: i === activeTab \? 'visible' : 'hidden'/.test(bp)) {
  fail('the per-tab webview pool must not fall back to visibility:hidden (keeps guest frames composited)');
}

                                                            
if (!/html\.resizing \.glass[\s\S]{0,120}backdrop-filter: none !important/.test(css)) {
  fail('index.css must drop .glass backdrop-filter while html.resizing');
}
if (!/el\.classList\.add\('resizing'\)/.test(app) || !/addEventListener\('resize', onResize\)/.test(app)) {
  fail('App must toggle html.resizing on window resize');
}
if (!/setTimeout\(\(\) => el\.classList\.remove\('resizing'\), 160\)/.test(app)) {
  fail('App must clear html.resizing shortly after the last resize event');
}

console.log('check-browser-perf-lag: OK');
