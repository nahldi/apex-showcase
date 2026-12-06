                                                                                  
                                                                                     
                                                                                    
                                                                                     
                                                                                  
                                                                                      
                                                                                    
                                                     
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:crash-child-reaper FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

                                                
if (!/const childRegistryFile = path\.join\(userDataDir, '\.apex-children\.json'\)/.test(main)) fail('missing childRegistryFile registry path');
if (!/function registerChildPid\(pid: number \| undefined \| null, kind: ApexChildKind\)/.test(main)) fail('missing registerChildPid');
if (!/function unregisterChildPid\(pid: number \| undefined \| null\)/.test(main)) fail('missing unregisterChildPid');
if (!/async function sweepOrphanedChildrenOnBoot\(list: ApexChildRegistryEntry\[\]\): Promise<void>/.test(main)) fail('missing async sweepOrphanedChildrenOnBoot');
if (!/function reapRegisteredChildrenForCleanExit\(\)/.test(main)) fail('missing synchronous clean-exit child barrier');

                                                                                   
                                                                                   
                                                                                  
const sweep = (main.match(/async function sweepOrphanedChildrenOnBoot\(list: ApexChildRegistryEntry\[\]\): Promise<void> \{[\s\S]*?\n\}/) || [''])[0];
if (!sweep) fail('could not extract sweepOrphanedChildrenOnBoot body');
if (/writeJson\(childRegistryFile, \[\]\)/.test(sweep)) fail('boot sweep must not clear the registry before confirmation');
if (!/Math\.abs\(started - e\.startedAt\) > 60_000\) continue/.test(sweep)) fail('boot sweep must guard against PID reuse (creation-time tolerance) before killing');
if (!/await windowsLiveChildStartTimesAsync\(list\)/.test(sweep)) fail('boot sweep must obtain PID-reuse-safe live creation times asynchronously');
if (!/ToUnixTimeMilliseconds\(\)/.test(main.match(/function windowsLiveChildStartTimes[\s\S]*?\n\}/)?.[0] || '')) fail('live-child helper must read process creation time (epoch-ms) on Windows');
if (!/await execFileSettled\('taskkill'/.test(sweep)) fail('boot sweep must asynchronously tree-kill a confirmed orphan on Windows');
if (!/const current = readChildRegistry\(\)/.test(sweep) || !/survivorKeys/.test(sweep) || !/writeJson\(childRegistryFile, next\)/.test(sweep)) {
  fail('boot sweep must preserve new children and retain confirmed survivors');
}
if (!/ORPHAN-SWEEP begin/.test(sweep) || !/ORPHAN-SWEEP done/.test(sweep) || !/ORPHAN-SWEEP failed/.test(sweep)) {
  fail('boot sweep must leave before/after/failure lifecycle breadcrumbs');
}

                                                                                   
                                                                                     
const queueIdx = main.indexOf('orphanedChildrenBootSnapshot = readChildRegistry()');
const createIdx = main.indexOf("console.log('[boot] reached createWindow')");
const sweepIdx = main.indexOf('void sweepOrphanedChildrenOnBoot(priorChildren)');
const autostartIdx = main.indexOf('[mcp] autostart scan failed');
if (queueIdx < 0 || createIdx < 0 || sweepIdx < 0 || autostartIdx < 0 || !(queueIdx < createIdx && createIdx < sweepIdx && sweepIdx < autostartIdx)) {
  fail('boot orphan rows must be captured before createWindow and swept asynchronously after it, before MCP autostart');
}

                                                                                   
for (const kind of ["'mcp'", "'bg'", "'shell'"]) {
  if (!new RegExp(`registerChildPid\\(child\\.pid, ${kind}\\)`).test(main)) fail(`a spawn site must registerChildPid(child.pid, ${kind})`);
}
                                                                             
if ((main.match(/unregisterChildPid\(child\.pid\)/g) || []).length < 3) fail('children must unregister on exit at their spawn sites');

                                                                            
const cleanReap = (main.match(/function reapRegisteredChildrenForCleanExit\([\s\S]*?\n\}/) || [''])[0];
if (!/execFileSync\('taskkill'/.test(cleanReap)) fail('clean-exit barrier must synchronously tree-kill on Windows');
if (!/survivors\.push\(e\)/.test(cleanReap)) fail('clean-exit barrier must retain children that survive the kill');
const beforeQuitStart = main.lastIndexOf("app.on('before-quit'");
const beforeQuit = main.slice(beforeQuitStart, main.indexOf("app.on('will-quit'", beforeQuitStart));
if (!/writeJson\(childRegistryFile, reapRegisteredChildrenForCleanExit\(\)\)/.test(beforeQuit)) fail('before-quit must persist the synchronous barrier result');
if (/writeJson\(childRegistryFile, \[\]\)/.test(beforeQuit)) fail('before-quit must never blindly erase the child registry');

                                                                              
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(fs.readFileSync(path.join(root, 'scripts/check-crash-child-reaper.mjs'), 'utf8'))) fail('this guard contains an em/en dash');

console.log('check:crash-child-reaper OK');
