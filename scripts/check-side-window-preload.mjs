                                                                            
                                                                           
                                                                         
                                                                               
                                                                              
                                                                                 
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const fail = (msg) => {
  console.error(`check-side-window-preload: FAIL - ${msg}`);
  process.exit(1);
};

                                                                                     
const quick = main.match(/quickWin = new BrowserWindow\(\{[\s\S]{0,600}?\}\);/);
if (!quick) fail('could not find the quickWin BrowserWindow block');
if (!/preload\.mjs/.test(quick[0]) || !/sandbox:\s*false/.test(quick[0])) {
  fail('the #/quick window must set sandbox:false alongside its preload.mjs (ESM preload needs it)');
}

                                                           
const sess = main.match(/window:openSessionWindow[\s\S]{0,2600}?w\.loadURL\(target\)/);
if (!sess) fail('could not find the openSessionWindow handler');
if (!/preload\.mjs/.test(sess[0]) || !/sandbox:\s*false/.test(sess[0])) {
  fail('the #/session side window must set sandbox:false alongside its preload.mjs (ESM preload needs it)');
}

                                                                           
                                                                           
if (!/window\.api\?\.app\?\.channelInfo\?\.\(\)/.test(app)) {
  fail('App mount effect must guard window.api?.app?.channelInfo?.() so a missing preload cannot crash render');
}

                                                                                   
if (/title:\s*'[^']*[—–][^']*'/.test(main)) {
  fail('a BrowserWindow title contains an em/en dash');
}

console.log('check-side-window-preload: OK');
