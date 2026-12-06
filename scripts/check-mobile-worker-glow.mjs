                                                                               
                                                                           
                                                                                  
                                                                                 
                                                                                   
                                                                 
import fs from 'node:fs';
const fail = (m) => { console.error('check-mobile-worker-glow: FAIL - ' + m); process.exit(1); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const portal = fs.readFileSync('electron/mobilePortal.ts', 'utf8');
need(portal, /workersActive\?:\s*number/, 'SessionMetaLite must declare workersActive?: number');
need(portal, /notifySessionUpdated\(/, 'portal must expose notifySessionUpdated for the live push');

const main = fs.readFileSync('electron/main.ts', 'utf8');
need(main, /function activeWorkerCountForSession\(sid: string \| undefined\): number/, 'main must count running workers per session');
need(main, /j\.parentSessionId === sid && physicallyActiveWorkers\.has\(j\.id\)/, 'worker count must filter by parentSessionId + exact physical liveness');
need(main, /function pushWorkerCount\(sid: string \| undefined\): void/, 'main must have pushWorkerCount (live portal push)');
need(main, /notifySessionUpdated\(sid,\s*\{\s*workersActive:/, 'pushWorkerCount must push workersActive via notifySessionUpdated');
                                                                               
need(main, /\.\.\.s,\s*workersActive:\s*activeWorkerCountForSession\(s\.id\)/, 'live listSessions must stamp workersActive onto each session');
need(main, /workersActive:\s*activeWorkerCountForSession\(s\.id\),/, 'store-fallback listSessions must stamp workersActive');
                                                                              
                                                                       
const launch = main.slice(main.indexOf('function launchSubagentJob('), main.indexOf('function clearQueuedSubagentAdmissionRetry('));
const physicalStart = launch.indexOf('physicallyActiveWorkers.add(id)');
const startPush = launch.indexOf('pushWorkerCount(job.parentSessionId)', physicalStart);
const physicalEnd = launch.indexOf('physicallyActiveWorkers.delete(id)', startPush);
const endPush = launch.indexOf('pushWorkerCount(job.parentSessionId)', physicalEnd);
if (!(physicalStart >= 0 && startPush > physicalStart)) fail('must push the count after physical worker admission');
if (!(physicalEnd > startPush && endPush > physicalEnd)) fail('must push the count after physical worker unwind');

const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');
need(app, /function visibleWorkersActive\(session, pendingStops = pendingWorkerStops\)[\s\S]{0,520}return Math\.max\(0, remoteCount - pending\);\s*\}/,
  'visible worker count must subtract this session\'s pending Stop latches without going negative');
need(app, /function isWorking\(s\)\s*\{\s*return !!\(s && \(s\.streaming \|\| visibleWorkersActive\(s\) > 0\)\);\s*\}/,
  'phone isWorking() must be streaming OR visibleWorkersActive(s)>0');
need(app, /if \(Array\.isArray\(f\.workers\)\) \{[\s\S]{0,360}const liveWorkers = reconcileWorkersRoster\(f\.sessionId, f\.workers\);[\s\S]{0,120}s\.workersActive = liveWorkers\.length;[\s\S]{0,80}else if \(f\.workersActive != null\) \{[\s\S]{0,360}s\.workersActive = hasSettledWorkerForSession\(f\.sessionId\)/,
  'session.updated must derive roster counts and preserve monotonic count-only fallback after local Stop');
                                                                                 
                                                                              
                                                                                 
                                                                               
need(app, /const working = sessions\.filter\(\(s\) => !isAsking\(s\) && isWorking\(s\)\);/, 'home deck must derive the Working group from isWorking');
need(app, /addReg\('Working', working, 'working'\);/, 'the Working group must be rendered from the isWorking-derived list');
console.log('check-mobile-worker-glow: PASS');
