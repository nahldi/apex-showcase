                                                                                
                                                                                 
                                                                              
                                                                                    
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tb = readFileSync(path.join(root, 'src/components/TitleBar.tsx'), 'utf8');
const fail = (msg) => {
  console.error(`check-titlebar-oneclick-update: FAIL - ${msg}`);
  process.exit(1);
};

                                                                 
if (!/async function oneClickStage\(\)[\s\S]{0,260}window\.api\.app\.stageUpdate\(\)/.test(tb)) {
  fail('oneClickStage must call window.api.app.stageUpdate()');
}
if (!/async function oneClickRestart\(\)[\s\S]{0,200}window\.api\.app\.applyUpdate\(\)/.test(tb)) {
  fail('oneClickRestart must call window.api.app.applyUpdate() (relaunch)');
}
                                                                           
                                          
if (!/\(updateInfo\?\.hasUpdate \|\| updateStaged\) && \(/.test(tb)) {
  fail('the Update button must render only when an update is available (hasUpdate || staged)');
}
if (!/updateStaged \? oneClickRestart\(\) : oneClickStage\(\)/.test(tb)) {
  fail('the Update button click must restart when staged, else stage');
}
                                
if (!/> Restart\b/.test(tb) || !/> Update\b/.test(tb)) {
  fail('the button must show Update (then Restart) labels');
}

console.log('check-titlebar-oneclick-update: OK');
