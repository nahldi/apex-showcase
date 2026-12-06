                                                                                  
                                                                                
                             
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const tb = readFileSync(path.join(root, 'src/components/TitleBar.tsx'), 'utf8');
const about = readFileSync(path.join(root, 'src/components/AboutModal.tsx'), 'utf8');
const fail = (msg) => {
  console.error(`check-update-auto-stage: FAIL - ${msg}`);
  process.exit(1);
};

                                                      
if (!/function startUpdateAutoCheck\(\)/.test(main)) fail('main.ts must define startUpdateAutoCheck()');
if (!/try \{ startUpdateAutoCheck\(\); \}/.test(main)) fail('boot path must call startUpdateAutoCheck()');
if (!/updateManifestWatcher = fs\.watch\(dir,/.test(main)) fail('auto-check must watch the manifest directory for instant publish detection');
if (!/UPDATE_AUTO_CHECK_INTERVAL_MS = 10 \* 60_000/.test(main)) fail('auto-check must keep the periodic fallback interval');
if (!/if \(status\.error \|\| !status\.hasUpdate \|\| status\.staged\) return;/.test(main)) {
  fail('auto-stage must run only when an unstaged update exists');
}
if (!/UPDATE_AUTO_STAGE_MAX_FAILS_PER_BUILD/.test(main)) fail('auto-stage must cap consecutive failures per build (no retry storm)');
if (!/APEX_PACKAGED_SMOKE.*return;[\s\S]{0,600}if \(IS_PACKAGED_TEST_RUNTIME\) return;[\s\S]{0,80}if \(!app\.isPackaged\) return;/.test(main)) {
  fail('auto-check must stay off in packaged-smoke, verification runtimes, and unpackaged runs');
}
if (!/function stopUpdateAutoCheck\(\)/.test(main) || !/stopUpdateAutoCheck\(\);\s*\n\s*await cancelUpdateStagingForQuit\(\)/.test(main)) {
  fail('quit path must stop the auto-check timer and watcher');
}

                                                                 
if (!/const applyDeadline = AbortSignal\.timeout\(15 \* 60_000\);/.test(main)) {
  fail('appUpdateApplyInner must create a whole-apply deadline signal');
}
if (!/prepareLiveRollbackSlot\(backupDir, applyDeadline\)/.test(main)) {
  fail('rollback-slot preparation during apply must inherit the apply deadline');
}
if (!/prepareLiveRollbackSlot\(transaction\.backupRoot, applyDeadline\)/.test(main)) {
  fail('rollback path slot preparation must inherit the apply deadline');
}
if (!/source: staged\.stagedPath,\s*\n\s*signal: applyDeadline,/.test(main)) {
  fail('pre-apply staged re-hash must inherit the apply deadline');
}
if (!/async function prepareLiveRollbackSlot\(backupDir: string, signal\?: AbortSignal\)/.test(main)) {
  fail('prepareLiveRollbackSlot must accept and forward an abort signal');
}

                                                                           
if (!/state\.state === 'staging'[\s\S]{0,120}setUpdating\(\(u\) => \(u === 'idle' \? 'staging' : u\)\)/.test(tb)) {
  fail('TitleBar must show Updating while a background auto-stage runs');
}
if (!/state\.state === 'error' && state\.error\) setUpdateErr\(String\(state\.error\)\)/.test(tb)) {
  fail('TitleBar must surface background staging errors on the pill');
}

                                                                               
if (!/window\.api\.app\.updateStatus\(\)\s*\n\s*\.then\(\(r\) => \{ if \(!r\.error\) setCheck\(\{ status: 'ready', \.\.\.r \}\); \}\)/.test(about)) {
  fail('AboutModal must seed update state on open (zero-click Restart button)');
}
if (!/\{updateProgress && \(\(\) => \{/.test(about)) {
  fail('AboutModal must render staging progress for background stages too');
}

console.log('check-update-auto-stage: OK');
