                                                                             
                                                                                
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const bootstrap = readFileSync(path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs'), 'utf8');
const shortcut = readFileSync(path.join(root, 'scripts', 'install-shortcut.mjs'), 'utf8');
const fail = (message) => { console.error(`check-update-half-applied: FAIL: ${message}`); process.exit(1); };

const detStart = main.indexOf('function detectHalfAppliedInstall(');
if (detStart === -1) fail('detectHalfAppliedInstall is missing');
const detBody = main.slice(detStart, detStart + 900);
if (!/app\.getVersion\(\)/.test(detBody) || !/APP_CHANNEL_INFO\.version/.test(detBody)
  || !/asarVersion\s*!==\s*resourceVersion/.test(detBody) || !/app\.isPackaged/.test(detBody)) {
  fail('bootable mixed-build oracle lost its app.asar versus channel.json comparison');
}
const annStart = main.indexOf('function announceHalfAppliedIfAny(');
const annBody = main.slice(annStart, annStart + 1100);
if (annStart === -1 || !/state:\s*'half-applied'/.test(annBody) || !/flightLog\(/.test(annBody)) {
  fail('bootable mixed-build state must remain durable and visible');
}
if (!/halfApplied\?:\s*boolean/.test(main) || !/halfApplied:\s*ha\.halfApplied/.test(main)) {
  fail('update status lost the durable halfApplied surface');
}

const helperStart = main.indexOf('function spawnApplyHelper(');
const helperEnd = main.indexOf('async function appUpdateApply', helperStart);
const helper = main.slice(helperStart, helperEnd);
const writeIndex = helper.indexOf('writeExternalUpdateTransactionResponsive({');
const relaunchIndex = helper.indexOf("app.relaunch({ execPath: 'wscript.exe'");
if (writeIndex === -1 || relaunchIndex === -1 || !(writeIndex < relaunchIndex)) {
  fail('external transaction sentinel must be durable before the app exits');
}
if (!/fs\.fsyncSync\(fd\)/.test(bootstrap) || !/fs\.renameSync\(tmp, destination\)/.test(bootstrap)) {
  fail('transaction writer must fsync then atomically rename its sentinel');
}
if (!/Flush\(\$true\)/.test(bootstrap) || !/Write-DurableJson \$receiptFile/.test(bootstrap)) {
  fail('outliving bootstrap must durably flush its completion or recovery receipt');
}
if (!/if \(\$previousOld\)/.test(bootstrap)
  || !/outcome = 'restored-previous'/.test(bootstrap)
  || !/Move-Item -LiteralPath \$previous -Destination \$installDir/.test(bootstrap)) {
  fail('cut recovery must restore the verified previous tree before launch');
}
if (!/installExternalUpdateBootstrap/.test(shortcut) || !/wscript\.exe/.test(shortcut)) {
  fail('ordinary production shortcuts must route through the external bootstrap');
}
const ready = main.lastIndexOf('app.whenReady().then(');
if (ready === -1 || !/ensureExternalUpdateBootstrapAtBoot\(\)/.test(main.slice(ready, ready + 7000))) {
  fail('first valid production boot must migrate ordinary shortcuts');
}

console.log('check-update-half-applied: OK (mixed-build oracle retained; durable external sentinel; shortcut-first previous-tree restore before mutable app boot)');
