#!/usr/bin/env node
                                                          
                                                         
                                     

import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.cwd();
const SRC = path.join(ROOT, 'electron', 'tools', 'appDoctor.ts');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-app-doctor-'));
const GUARD = 'check-app-doctor-honesty';

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

async function bundleImport(mutate) {
  let mutationRan = false;
  const result = await build({
    entryPoints: [SRC],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    external: ['electron'],
    plugins: mutate ? [{
      name: 'app-doctor-mutation',
      setup(api) {
        api.onLoad({ filter: /appDoctor\.ts$/ }, (args) => {
          const source = fs.readFileSync(args.path, 'utf8');
          const changed = mutate(source);
          if (changed === source) throw new Error('mutation did not change source');
          mutationRan = true;
          return { contents: changed, loader: 'ts' };
        });
      },
    }] : [],
  });
  if (mutationRan !== Boolean(mutate)) throw new Error('mutation execution mismatch');
  const outfile = path.join(TMP, `mod_${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(outfile, result.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}-${Math.random()}`);
}

function assert(condition, msg) {
  if (!condition) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
}

async function main() {
  try {
    console.log('[' + GUARD + '] bundling real module...');
    const mod = await bundleImport(null);

    let mutationsKilled = 0;

                                                                              
  const noBootCtx = {
    userDataDir: path.join(TMP, 'doctor-test'),
    tail: 50,
    channel: 'dev',
    platform: 'win32',
    appStartedAt: Date.now() - 60_000,
    readChildRegistry: () => [],
    appMetrics: () => [],
    connectorList: () => [],
    readSubagentJobs: () => [],
    windowsLiveChildStartTimes: () => new Map(),
    processMemory: () => ({}),
    lanes: ['logs'],
    logTail: 50
  };
  ensureDir(noBootCtx.userDataDir);
  fs.writeFileSync(path.join(noBootCtx.userDataDir, 'lifecycle.log'), '[2026-07-16T00:00:00.000Z] old line\n');
  fs.writeFileSync(path.join(noBootCtx.userDataDir, 'crash.log'), '[2026-07-16T00:00:00.000Z] crash entry\n[2026-07-29T00:00:00.000Z] another crash\n');

  const red1Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, noBootCtx);
  const red1 = JSON.parse(red1Json);
  const logsLane = red1.lanes.find(l => l.lane === 'logs');
  const hasSinceBootError = (logsLane.findings || []).some(f => f.id === 'logs.crash-since-boot' && f.severity === 'error');
  assert(!hasSinceBootError, 'RED1: missing boot marker produced error severity since-boot finding');
  console.log('RED1 passed: missing boot marker yields no error');

                                                                            
  const realBoot = Date.now() - 10_000;
  const oldMarker = realBoot - 86400000;               
  const precCtx = {
    userDataDir: path.join(TMP, 'doctor-prec'),
    tail: 50,
    channel: 'dev',
    platform: 'win32',
    appStartedAt: realBoot,
    readChildRegistry: () => [],
    appMetrics: () => [],
    connectorList: () => [],
    readSubagentJobs: () => [],
    windowsLiveChildStartTimes: () => new Map(),
    processMemory: () => ({}),
    lanes: ['logs'],
    logTail: 50
  };
  ensureDir(precCtx.userDataDir);
  fs.writeFileSync(path.join(precCtx.userDataDir, 'lifecycle.log'), '[1970-01-01T00:00:00.000Z] === boot pid=1\n');
  fs.writeFileSync(path.join(precCtx.userDataDir, 'crash.log'), `[${new Date(oldMarker).toISOString()}] old crash\n[${new Date(realBoot + 1000).toISOString()}] new crash\n`);

  const precJson = await mod.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, precCtx);
  const prec = JSON.parse(precJson);
  const precLogs = prec.lanes.find(l => l.lane === 'logs');
  const sinceBootFinding = (precLogs.findings || []).find(f => f.id === 'logs.crash-since-boot');
  assert(sinceBootFinding && sinceBootFinding.severity === 'error', 'RED2: appStartedAt did not take precedence over older marker');
  console.log('RED2 passed: appStartedAt wins over older marker');

                                                               
  fs.writeFileSync(path.join(noBootCtx.userDataDir, 'lifecycle.log'), '[2026-08-02T04:30:45.985Z] HB gap=30005ms rss=1738MB heapUsed=108/4096MB(2.6%) ext=249MB ab=0MB sysFree=11356MB peakRss=1830MB\n');
  const red3Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, noBootCtx);
  const red3 = JSON.parse(red3Json);
  const procLane = red3.lanes.find(l => l.lane === 'processes');
  const memFinding = (procLane.findings || []).find(f => f.id && f.id.includes('memory'));
  assert(!memFinding || memFinding.severity === 'info', 'RED3: insufficient samples produced trend claim');
  console.log('RED3 passed: insufficient samples yields no trend claim');

                                                                           
  const g1Boot = Date.now() - 30000;
  const g1Crash = Date.now() - 20000;
  const g1Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g1'), appStartedAt: g1Boot };
  ensureDir(g1Ctx.userDataDir);
  fs.writeFileSync(path.join(g1Ctx.userDataDir, 'lifecycle.log'), `[${new Date(g1Boot).toISOString()}] === boot pid=1\n`);
  fs.writeFileSync(path.join(g1Ctx.userDataDir, 'crash.log'), `[${new Date(g1Crash).toISOString()}] crash after boot\n`);
  const g1Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, g1Ctx);
  const g1 = JSON.parse(g1Json);
  const g1Logs = g1.lanes.find(l => l.lane === 'logs');
  const g1Since = (g1Logs.findings || []).find(f => f.id === 'logs.crash-since-boot');
  assert(g1Since && g1Since.severity === 'error', 'GREEN1: real boundary + post-boot crash did not emit crash-since-boot error');
  console.log('GREEN1 passed: crash-since-boot emitted at error');

                                                                                            
  const g2Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g2'), appStartedAt: null };
  ensureDir(g2Ctx.userDataDir);
  fs.writeFileSync(path.join(g2Ctx.userDataDir, 'lifecycle.log'), '[2026-07-16T00:00:00.000Z] old line\n');
  fs.writeFileSync(path.join(g2Ctx.userDataDir, 'crash.log'), '[2026-07-16T00:00:00.000Z] crash entry\n');
  const g2Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, g2Ctx);
  const g2 = JSON.parse(g2Json);
  const g2Logs = g2.lanes.find(l => l.lane === 'logs');
  const g2Hist = (g2Logs.findings || []).find(f => f.id === 'logs.crash-historical');
  assert(g2Hist && g2Hist.severity === 'info' && !g2Hist.title.toLowerCase().includes('since boot'), 'GREEN2: historical crash did not emit info with correct wording');
  console.log('GREEN2 passed: crash-historical emitted at info without since-boot claim');

                                                                                         
  const g3Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g3'), lanes: ['processes'] };
  ensureDir(g3Ctx.userDataDir);
  const hb1 = '[2026-08-02T04:30:45.985Z] HB gap=30005ms rss=1738MB heapUsed=108/4096MB(2.6%) ext=249MB ab=0MB sysFree=11356MB peakRss=1830MB\n';
  const hb2 = '[2026-08-02T04:45:46.000Z] HB gap=30012ms rss=1900MB heapUsed=66/4096MB(1.6%) ext=249MB ab=0MB sysFree=11000MB peakRss=1900MB\n';
  const hb3 = '[2026-08-02T05:14:46.628Z] HB gap=30012ms rss=2245MB heapUsed=66/4096MB(1.6%) ext=249MB ab=0MB sysFree=9876MB peakRss=2245MB\n';
  fs.writeFileSync(path.join(g3Ctx.userDataDir, 'lifecycle.log'), hb1 + hb2 + hb3);
  const g3Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g3Ctx);
  const g3 = JSON.parse(g3Json);
  const g3Proc = g3.lanes.find(l => l.lane === 'processes');
  const g3Mem = (g3Proc.findings || []).find(f => f.id === 'processes.memory-growth');
  assert(g3Mem && g3Mem.severity === 'error', 'GREEN3: +507 MB growth + falling sysFree did not emit error');
  const hbMemStr = (g3Proc.facts && g3Proc.facts.hbMemory) || '';
  assert(hbMemStr.includes('rssMb') && hbMemStr.includes('2245') && hbMemStr.includes('507') && hbMemStr.includes('sampleCount'), 'GREEN3: facts not present or wrong');
  console.log('GREEN3 passed: memory-growth error + facts correct');

                                                  
  const g4Ctx = { ...g3Ctx, userDataDir: path.join(TMP, 'doctor-g4') };
  ensureDir(g4Ctx.userDataDir);
  const flat = hb1.replace('rss=1738MB', 'rss=1738MB').replace('sysFree=11356MB', 'sysFree=11356MB');
  fs.writeFileSync(path.join(g4Ctx.userDataDir, 'lifecycle.log'), flat + flat.replace('04:30', '04:45') + flat.replace('04:30', '05:14'));
  const g4Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g4Ctx);
  const g4 = JSON.parse(g4Json);
  const g4Proc = g4.lanes.find(l => l.lane === 'processes');
  const g4Mem = (g4Proc.findings || []).find(f => f.id === 'processes.memory-growth');
  assert(!g4Mem, 'GREEN4: flat RSS produced false alarm');
  console.log('GREEN4 passed: flat RSS produces no finding');

                                                               
  const g5Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g5'), lanes: ['processes'] };
  ensureDir(g5Ctx.userDataDir);
  fs.writeFileSync(path.join(g5Ctx.userDataDir, 'lifecycle.log'), '[2026-08-02T04:44:46.186Z] LOOP-LAG max=864ms mean=33ms\n');
  const g5Json = await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g5Ctx);
  const g5 = JSON.parse(g5Json);
  const g5Proc = g5.lanes.find(l => l.lane === 'processes');
  const g5Stall = (g5Proc.findings || []).find(f => f.id === 'processes.main-thread-stall');
  assert(g5Stall && g5Stall.severity === 'error', 'GREEN5: 864ms stall did not emit error');
  console.log('GREEN5a passed: 864ms stall emits error');

  fs.writeFileSync(path.join(g5Ctx.userDataDir, 'lifecycle.log'), '[2026-08-02T04:44:46.186Z] LOOP-LAG max=40ms mean=10ms\n');
  const g5bJson = await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g5Ctx);
  const g5b = JSON.parse(g5bJson);
  const g5bProc = g5b.lanes.find(l => l.lane === 'processes');
  const g5bStall = (g5bProc.findings || []).find(f => f.id === 'processes.main-thread-stall');
  assert(!g5bStall, 'GREEN5b: 40ms stall produced false alarm');
  console.log('GREEN5b passed: 40ms stall produces no finding');

                                                           
  const g6Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g6'), lanes: ['processes'] };
  ensureDir(g6Ctx.userDataDir);
  fs.writeFileSync(path.join(g6Ctx.userDataDir, 'lifecycle.log'), [
    '[2026-08-02T03:00:00.000Z] === boot pid=10 v=1.0.0 ===',
    '[2026-08-02T03:01:00.000Z] PROCESS-READY',
    '[2026-08-02T03:01:30.000Z] HB gap=30000ms rss=150MB heapUsed=60/4096MB(1.5%) ext=9MB ab=0MB sysFree=16000MB peakRss=150MB',
    '[2026-08-02T03:02:00.000Z] HB gap=30000ms rss=151MB heapUsed=60/4096MB(1.5%) ext=9MB ab=0MB sysFree=16000MB peakRss=151MB',
    '[2026-08-02T03:03:00.000Z] === boot pid=20 v=1.0.1 ===',
    '[2026-08-02T03:03:01.000Z] PROCESS-READY',
    '[2026-08-02T03:03:30.000Z] HB gap=30000ms rss=560MB heapUsed=61/4096MB(1.5%) ext=9MB ab=0MB sysFree=16000MB peakRss=560MB',
    '[2026-08-02T03:04:00.000Z] HB gap=30000ms rss=420MB heapUsed=61/4096MB(1.5%) ext=9MB ab=0MB sysFree=16000MB peakRss=560MB',
    '[2026-08-02T03:04:30.000Z] HB gap=30000ms rss=300MB heapUsed=61/4096MB(1.5%) ext=9MB ab=0MB sysFree=16000MB peakRss=560MB',
  ].join('\n') + '\n');
  const g6 = JSON.parse(await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g6Ctx));
  const g6Proc = g6.lanes.find(l => l.lane === 'processes');
  assert(!(g6Proc.findings || []).some(f => f.id === 'processes.memory-growth'), 'RED4: clean restart was treated as native memory growth');
  const g6Facts = JSON.parse(g6Proc.facts.hbMemory);
  assert(g6Facts.sampleCount === 3 && g6Facts.rssDeltaMb === -260, 'RED4: memory facts crossed the latest boot boundary');
  console.log('RED4 passed: memory trend stays inside the current process generation');

                                                          
  const g7Ctx = { ...noBootCtx, userDataDir: path.join(TMP, 'doctor-g7'), lanes: ['processes'] };
  ensureDir(g7Ctx.userDataDir);
  fs.writeFileSync(path.join(g7Ctx.userDataDir, 'lifecycle.log'), [
    '[2026-08-02T04:00:00.000Z] === boot pid=30 v=1.0.1 ===',
    '[2026-08-02T04:00:12.000Z] LOOP-LAG max=12054ms mean=92ms',
    '[2026-08-02T04:00:13.000Z] PROCESS-READY',
    '[2026-08-02T04:00:43.000Z] LOOP-LAG max=40ms mean=10ms',
  ].join('\n') + '\n');
  const g7 = JSON.parse(await mod.runAppDoctorTool('app_doctor', { lanes: ['processes'], tail: 50 }, g7Ctx));
  const g7Proc = g7.lanes.find(l => l.lane === 'processes');
  assert(!(g7Proc.findings || []).some(f => f.id === 'processes.main-thread-stall'), 'RED5: startup work was reported as a live main-thread stall');
  const mainSource = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');
  const readyAt = mainSource.indexOf("flightLog('PROCESS-READY')");
  const windowAt = mainSource.indexOf('createWindow();', mainSource.indexOf('app.whenReady().then(async () => {'));
  const resetAt = mainSource.lastIndexOf('eld?.reset()', readyAt);
  assert(windowAt >= 0 && resetAt > windowAt && readyAt > resetAt, 'RED5: runtime does not reset startup delay before the PROCESS-READY boundary');
  console.log('RED5 passed: startup lag is fenced from live UI lag');

                                                                         
  const g8Ctx = {
    ...noBootCtx,
    userDataDir: path.join(TMP, 'doctor-g8'),
    lanes: ['workspace'],
    readSessionWorkspaceDir: () => path.join(ROOT, 'deleted-historical-project'),
    inspectWorkspaceApexStorage: () => ({ ok: true, exists: false }),
  };
  ensureDir(g8Ctx.userDataDir);
  fs.writeFileSync(path.join(g8Ctx.userDataDir, 'store.json'), JSON.stringify({
    sessions: [{ id: 'archived-missing', isArchived: true, lastActivityAt: Date.now() - (90 * 86400000) }],
  }));
  const g8 = JSON.parse(await mod.runAppDoctorTool('app_doctor', { lanes: ['workspace'], tail: 50 }, g8Ctx));
  const g8Workspace = g8.lanes.find(l => l.lane === 'workspace');
  assert(!(g8Workspace.findings || []).some(f => f.id === 'workspace.missing-dir'), 'RED6: archived session emitted a current missing-workspace error');
  console.log('RED6 passed: archived missing workspaces stay out of current health');

    const mutant = await bundleImport((source) => source.replace(
      "'logs.crash-since-boot', 'error'",
      "'logs.crash-since-boot', 'info'",
    ));
    const mutantResult = JSON.parse(await mutant.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, g1Ctx));
    const mutantFinding = mutantResult.lanes.find((lane) => lane.lane === 'logs')?.findings
      ?.find((finding) => finding.id === 'logs.crash-since-boot');
    if (mutantFinding?.severity !== 'error') mutationsKilled += 1;
    assert(mutationsKilled >= 1, 'AppDoctor mutation tooth did not catch severity downgrade');
    console.log('[' + GUARD + `] exit 0, mutations=${mutationsKilled} (behavioral contract verified)`);
  } finally {
    fs.rmSync(TMP, { recursive: true, force: true });
  }
}

main().catch(e => { console.error(e); process.exit(1); });
