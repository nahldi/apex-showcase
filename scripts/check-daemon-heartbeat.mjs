                                                                                
  
                                                                             
                                                             
                                                                                 
                                                                                  
                                                                                
                                                                              
                                     
                                                                                
                                                                                  
                                                                                 
                                     
  
                                                                                  
                                                                                
                                                                                  
                                                              
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const stripLineComments = (s) => s.replace(/^\s*\/\/.*$/gm, '');

let checks = 0;
const ok = () => { checks++; };
const fail = (msg) => { console.error(`check-daemon-heartbeat: FAIL — ${msg}`); process.exit(1); };

const mainRaw = read('electron/main.ts');
const main = stripLineComments(mainRaw);
const daemonRaw = read('electron/tools/elxrDaemon.ts');
const daemon = stripLineComments(daemonRaw);

                                                                              
                                                                               
                                                                              

                                                                          
if (!/interface ElxrDaemonRuntime\b[\s\S]*?\btimer:\s*NodeJS\.Timeout\s*\|\s*null/.test(main)) {
  fail('ElxrDaemonRuntime must hold a single timer: NodeJS.Timeout | null handle (one governed interval, not many)');
}
ok();

                                                                                
const intervalSets = [...main.matchAll(/elxrDaemonRt\.timer\s*=\s*setInterval\(\s*\(\)\s*=>\s*\{\s*void\s+elxrDaemonTickOnce\(\)/g)];
if (intervalSets.length === 0) {
  fail('host must arm a setInterval that calls elxrDaemonTickOnce() (the governed planning heartbeat)');
}
ok();

                                                                             
const stopFn = main.match(/function elxrDaemonStopTimer\(\):\s*void\s*\{([\s\S]*?)\n\}/);
if (!stopFn) fail('elxrDaemonStopTimer(): void teardown helper not found');
ok();
if (!/clearInterval\(elxrDaemonRt\.timer\)/.test(stopFn[1])) {
  fail('elxrDaemonStopTimer must clearInterval(elxrDaemonRt.timer)');
}
ok();
if (!/elxrDaemonRt\.timer\s*=\s*null/.test(stopFn[1])) {
  fail('elxrDaemonStopTimer must null out the timer handle after clearing it');
}
ok();

                                                                                
                                                                                 
                                                                           
                                                                           
                                                                                   
                                                                                   
const beforeQuit = main.match(/app\.on\('before-quit',\s*\(event\)\s*=>\s*\{[\s\S]*?\n\}\);/);
if (!beforeQuit) fail("app.on('before-quit', (event) => { ... }) teardown handler not found");
ok();
if (!/elxrDaemonStopTimer\(\)/.test(beforeQuit[0])) {
  fail('before-quit must call elxrDaemonStopTimer() so the governed interval never outlives the app');
}
ok();

                                                                                   
                                                                                   
                                                                   
                                                                                      
                                                                                     
                                                                                    
                                                                        
const armBranchIdx = main.indexOf("elxrDaemonCall({ action: 'arm'");
if (armBranchIdx < 0) fail("expected an 'arm' branch in the elxr:daemon IPC handler that issues elxrDaemonCall({ action: 'arm', ... })");
ok();
                                                                              
if (main.indexOf('elxrDaemonRt.timer = setInterval', armBranchIdx) < 0) {
  fail("the 'arm' path must start the governed interval (setInterval) after arming the governor");
}
ok();
                                                                                  
                                                             
const resumeFn = main.match(/async function elxrDaemonResumeIfArmed\([\s\S]*?\n\}/);
if (!resumeFn) fail('elxrDaemonResumeIfArmed() boot-resume helper not found');
ok();
const armedGuardIdx = resumeFn[0].search(/if\s*\(!d\.armed\)\s*return false/);
const resumeIntervalIdx = resumeFn[0].indexOf('elxrDaemonRt.timer = setInterval');
if (armedGuardIdx < 0 || resumeIntervalIdx < 0 || armedGuardIdx > resumeIntervalIdx) {
  fail('elxrDaemonResumeIfArmed must check the on-disk armed flag and return early when disarmed BEFORE starting the interval (resume-if-armed, never self-arm)');
}
ok();
if (/elxrDaemonCall\(\{\s*action:\s*'arm'/.test(resumeFn[0])) {
  fail('elxrDaemonResumeIfArmed must NOT arm the governor (resume-only; arming stays operator-driven)');
}
ok();

                                                                   
const whenReadyIdx = main.lastIndexOf('app.whenReady().then(');
if (whenReadyIdx >= 0) {
  const bootRegion = main.slice(whenReadyIdx);
  if (/elxrDaemonCall\(\{\s*action:\s*'arm'/.test(bootRegion)) {
    fail('main must NOT auto-arm the governor at boot');
  }
  ok();
}

                                                                              
                                                                  
                                                                              
if (!/Boot state is DISARMED|never self-arms?/i.test(daemonRaw)) {
  fail('tools/elxrDaemon.ts must keep the documented "never self-arms / boot DISARMED" invariant');
}
ok();
                                               
const defState = daemon.match(/function defaultState\(\):\s*DaemonState\s*\{([\s\S]*?)\n\}/);
if (!defState || !/armed:\s*false/.test(defState[1])) {
  fail('defaultState() must boot DISARMED (armed: false)');
}
ok();
                                                                                  
const tickFn = daemon.match(/async function tickAction\(ctx:\s*ElxrCtx\):\s*Promise<ElxrResult>\s*\{([\s\S]*?)\n\}/);
if (!tickFn || !/if\s*\(!state\.armed\)/.test(tickFn[1])) {
  fail('tickAction must no-op when the governor is not armed (disarmed -> no planning/leasing)');
}
ok();

                                                                              
                                                                       
                                                                              

                                                                                 
                                                                                    
const runCallIdx = main.indexOf('elxrRunLeasedJob(');
if (runCallIdx < 0) fail('elxrRunLeasedJob( call site not found in the tick path');
ok();

                                                                                   
                                                                         
                                                                   
const rtLiteral = main.match(/const elxrDaemonRt:\s*ElxrDaemonRuntime\s*=\s*\{([\s\S]*?)\n\};/);
if (!rtLiteral) fail('const elxrDaemonRt: ElxrDaemonRuntime = { ... } initializer not found');
ok();
const toggleField = rtLiteral[1].match(/(\b[A-Za-z_][A-Za-z0-9_]*(?:[Ee]xec|[Aa]uto|[Rr]un|[Ww]ork)[A-Za-z0-9_]*)\s*:\s*false\b/);
if (!toggleField) {
  fail('elxrDaemonRt must declare an auto-execution toggle initialized to false (B1b defaults OFF; armed daemon plans + escalates but does not execute)');
}
ok();
const toggleName = toggleField[1];

                                                                                    
const ifaceBlock = main.match(/interface ElxrDaemonRuntime\b\s*\{([\s\S]*?)\n\}/);
if (!ifaceBlock || !new RegExp(`\\b${toggleName}\\s*:\\s*boolean`).test(ifaceBlock[1])) {
  fail(`ElxrDaemonRuntime interface must declare ${toggleName}: boolean (the B1b auto-execution toggle)`);
}
ok();

                                                                                
                                                                                 
                                                                                 
const tickOnceFn = main.match(/async function elxrDaemonTickOnce\(\):\s*Promise<string>\s*\{([\s\S]*?)\n\}/);
if (!tickOnceFn) fail('elxrDaemonTickOnce(): Promise<string> not found');
ok();
const tickBody = tickOnceFn[1];
const guardIdx = tickBody.search(new RegExp(`elxrDaemonRt\\.${toggleName}\\b`));
const runIdxInTick = tickBody.indexOf('elxrRunLeasedJob(');
if (guardIdx < 0) {
  fail(`elxrDaemonTickOnce must reference elxrDaemonRt.${toggleName} to gate execution`);
}
ok();
if (!(runIdxInTick > guardIdx)) {
  fail(`the ${toggleName} gate must be evaluated BEFORE elxrRunLeasedJob runs (so default-OFF blocks execution)`);
}
ok();

console.log(`check-daemon-heartbeat: OK (${checks} checks; B1a interval armed-only + before-quit teardown; B1b execution gated by elxrDaemonRt.${toggleName} default-OFF; governor never self-arms)`);
