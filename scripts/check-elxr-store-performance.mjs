                                                 
                                                                             
                                                                                
                                                                              
                                                                            
                                                                    
import { build } from 'esbuild';
import { performance } from 'node:perf_hooks';
import {
  mkdir, mkdtemp, readFile, rm, utimes, writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TABLES = ['programs', 'leads', 'findings', 'submissions', 'payouts', 'events'];
const fail = (message) => { throw new Error(`check-elxr-store-performance: FAIL - ${message}`); };
const check = (condition, message) => { if (!condition) fail(message); };
const emptyDb = () => Object.fromEntries(TABLES.map((table) => [table, []]));
const parseTool = async (promise) => JSON.parse(await promise);

function referenceQuery(rows, where, limit) {
  const matches = (row) => Object.entries(where || {}).every(([key, value]) => {
    const actual = row[key];
    if (actual === value) return true;
    if (typeof actual === 'object' || typeof value === 'object') {
      return JSON.stringify(actual) === JSON.stringify(value);
    }
    return false;
  });
  const hits = rows.filter(matches).slice().sort(
    (a, b) => (b.created || '').localeCompare(a.created || ''),
  );
  return { total: hits.length, rows: hits.slice(0, limit) };
}

const source = await readFile('electron/tools/elxrStore.ts', 'utf8');
const querySegment = source.slice(source.indexOf("case 'query':"), source.indexOf("case 'delete':"));
const dashboardSegment = source.slice(source.indexOf('async function elxrDashboard'), source.indexOf('// ----------------------------------------------------------------------------', source.indexOf('async function elxrDashboard')));
const saveSegment = source.slice(source.indexOf('async function saveDb'), source.indexOf('// ----------------------------------------------------------------------------', source.indexOf('async function saveDb')));
const lockSegment = source.slice(source.indexOf('async function acquireFileLock'), source.indexOf('async function lockStillOwned'));
check(querySegment.includes('.filter(') && querySegment.includes('.sort('), 'query no longer retains the measured native stable-sort path');
check(dashboardSegment.includes('const dbAll = await loadDb(ctx)'), 'dashboard does not load one authoritative snapshot');
check(dashboardSegment.includes('dbView(ctx, dbAll)') && dashboardSegment.includes('elxrAnalytics({}, ctx, dbAll)'), 'dashboard projections do not reuse one snapshot');
check((dashboardSegment.match(/await loadDb\(ctx\)/g) || []).length === 1, 'dashboard parses the DB more than once');
check(saveSegment.includes('rowCount >= COMPACT_JSON_ROW_THRESHOLD'), 'large-store compact serialization gate is missing');
check(saveSegment.includes('await tmpHandle.sync()'), 'generation temp file is not fsynced');
check(saveSegment.includes('await fsp.rename(file, backup)'), 'last-good generation rotation is missing');
check(!saveSegment.includes('await fsp.writeFile(file'), 'rename failure can directly overwrite the primary');
check(lockSegment.includes('throw lockBusyError(`contended for ${LOCK_MAX_WAIT_MS}ms`)'), 'lock contention no longer fails closed');
check(!/journal|checkpoint/i.test(source.slice(source.indexOf('const TABLE_CAP'), source.indexOf('interface Row'))), 'unreviewed journal/checkpoint format was introduced');

const root = await mkdtemp(path.join(os.tmpdir(), 'apex-elxr-perf-guard-'));
try {
  const built = path.join(root, 'built');
  await mkdir(built);
  const outfile = path.join(built, 'store.mjs');
  await build({ entryPoints: ['electron/tools/elxrStore.ts'], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent' });
  const store = await import(pathToFileURL(outfile).href + `?v=${Date.now()}`);

                                                                               
                                                                          
  const queryWs = path.join(root, 'query');
  await mkdir(path.join(queryWs, '.elxr'), { recursive: true });
  const queryDb = emptyDb();
  for (let index = 0; index < 8_000; index += 1) {
    const shuffled = (index * 3_219) % 8_000;
    queryDb.leads.push({
      id: `row-${index}`,
      created: new Date(Date.UTC(2026, 0, 1) + Math.floor(shuffled / 4) * 1000).toISOString(),
      updated: '2026-01-01T00:00:00.000Z',
      bucket: index % 7,
      meta: { tier: index % 2, tags: [index % 3, 'x'] },
    });
  }
  const queryFile = path.join(queryWs, '.elxr', 'db.json');
  const querySeed = JSON.stringify(queryDb, null, 2);
  await writeFile(queryFile, querySeed, 'utf8');
  const where = { bucket: 3, meta: { tier: 1, tags: [1, 'x'] } };
  for (const limit of [1, 7, 100, 10_000]) {
    const expected = referenceQuery(queryDb.leads, where, Math.min(10_000, Math.max(1, limit)));
    const actual = await parseTool(store.runElxrStoreTool('elxr_db', { action: 'query', table: 'leads', where, limit }, { workspaceDir: queryWs }));
    check(actual.ok === true, `query limit=${limit} failed`);
    check(actual.data.total === expected.total, `query limit=${limit} total changed`);
    check(JSON.stringify(actual.data.rows.map((row) => row.id)) === JSON.stringify(expected.rows.map((row) => row.id)), `query limit=${limit} ordering/equality changed`);
  }
  check(await readFile(queryFile, 'utf8') === querySeed, 'pure queries mutated the datastore');

                                                                               
                                                                
  const largeWs = path.join(root, 'large');
  await mkdir(path.join(largeWs, '.elxr'), { recursive: true });
  const largeDb = emptyDb();
  const padding = 'x'.repeat(64);
  for (let index = 0; index < 12_000; index += 1) {
    const stamp = new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString();
    largeDb.events.push({ id: `event-${index}`, created: stamp, updated: stamp, status: 'done', padding });
  }
  const largeFile = path.join(largeWs, '.elxr', 'db.json');
  const largeSeed = JSON.stringify(largeDb, null, 2);
  await writeFile(largeFile, largeSeed, 'utf8');
  const mutationStart = performance.now();
  const mutation = await parseTool(store.runElxrStoreTool('elxr_db', {
    action: 'update', table: 'events', id: 'event-6000', data: { marker: 'updated' },
  }, { workspaceDir: largeWs }));
  const mutationMs = performance.now() - mutationStart;
  check(mutation.ok === true, 'large-store mutation failed');
  const compactRaw = await readFile(largeFile, 'utf8');
  const compactDb = JSON.parse(compactRaw);
  check(compactDb.events.length === 12_000 && compactDb.events[6_000].marker === 'updated', 'large-store compact generation changed data/schema');
  check(compactRaw === JSON.stringify(compactDb), 'large-store generation was not compact JSON');
  const prettyBytes = Buffer.byteLength(JSON.stringify(compactDb, null, 2));
  check(Buffer.byteLength(compactRaw) < prettyBytes * 0.85, 'large-store write-volume reduction is not material');
  check(await readFile(path.join(largeWs, '.elxr', 'db.json.bak'), 'utf8') === largeSeed, 'large-store mutation did not retain the exact last-good generation');
  check(mutationMs < 2_500, `12k-row mutation exceeded generous performance ceiling (${Math.round(mutationMs)}ms)`);

                                                                                
  const smallWs = path.join(root, 'small');
  await mkdir(path.join(smallWs, '.elxr'), { recursive: true });
  const smallDb = emptyDb();
  smallDb.leads.push({ id: 'small-1', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' });
  await writeFile(path.join(smallWs, '.elxr', 'db.json'), JSON.stringify(smallDb, null, 2), 'utf8');
  check((await parseTool(store.runElxrStoreTool('elxr_db', { action: 'update', table: 'leads', id: 'small-1', data: { marker: true } }, { workspaceDir: smallWs }))).ok === true, 'small mutation failed');
  check((await readFile(path.join(smallWs, '.elxr', 'db.json'), 'utf8')).startsWith('{\n  "programs"'), 'small operational store stopped being human-readable');

                                                                                  
  const corruptWs = path.join(root, 'corrupt');
  await mkdir(path.join(corruptWs, '.elxr'), { recursive: true });
  const corruptFile = path.join(corruptWs, '.elxr', 'db.json');
  const corruptBackup = path.join(corruptWs, '.elxr', 'db.json.bak');
  await writeFile(corruptFile, '{bad-primary', 'utf8');
  await writeFile(corruptBackup, '{bad-backup', 'utf8');
  const corrupt = await parseTool(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'must-not-land' } }, { workspaceDir: corruptWs }));
  check(corrupt.ok === false && /corrupt/i.test(corrupt.error || ''), 'double corruption did not fail closed');
  check(await readFile(corruptFile, 'utf8') === '{bad-primary' && await readFile(corruptBackup, 'utf8') === '{bad-backup', 'corruption failure changed a damaged generation');

                                                                              
  const renameWs = path.join(root, 'rename-failure');
  await mkdir(path.join(renameWs, '.elxr'), { recursive: true });
  const renameDb = emptyDb();
  renameDb.leads.push({ id: 'last-good', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' });
  const renameFile = path.join(renameWs, '.elxr', 'db.json');
  const renameSeed = JSON.stringify(renameDb, null, 2);
  await writeFile(renameFile, renameSeed, 'utf8');
  await mkdir(path.join(renameWs, '.elxr', 'db.json.bak'));
  const renameFailure = await parseTool(store.runElxrStoreTool('elxr_db', { action: 'update', table: 'leads', id: 'last-good', data: { marker: 'must-not-land' } }, { workspaceDir: renameWs }));
  check(renameFailure.ok === false, 'backup-path rename fault did not surface');
  check(await readFile(renameFile, 'utf8') === renameSeed, 'rename fault changed the last-good primary');

                                                                            
  const lockWs = path.join(root, 'lock');
  await mkdir(path.join(lockWs, '.elxr'), { recursive: true });
  const lockDb = emptyDb();
  lockDb.leads.push({ id: 'locked', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' });
  const lockDbFile = path.join(lockWs, '.elxr', 'db.json');
  const lockSeed = JSON.stringify(lockDb, null, 2);
  await writeFile(lockDbFile, lockSeed, 'utf8');
  const lockFile = path.join(lockWs, '.elxr', '.db.lock');
  await writeFile(lockFile, JSON.stringify({ pid: process.pid, owner: 'perf-guard', ts: Date.now() }), 'utf8');
  const now = new Date();
  await utimes(lockFile, now, now);
  const locked = await parseTool(store.runElxrStoreTool('elxr_db', { action: 'update', table: 'leads', id: 'locked', data: { marker: 'must-not-land' } }, { workspaceDir: lockWs }));
  check(locked.ok === false && locked.data?.code === 'ELXR_DB_LOCK_BUSY' && locked.data?.retryable === true, 'live lock did not return retryable fail-closed result');
  check(await readFile(lockDbFile, 'utf8') === lockSeed, 'contended mutation changed db.json');

  console.log(`check-elxr-store-performance: PASS (${Math.round(mutationMs)}ms 12k mutation, ${Buffer.byteLength(compactRaw)}/${prettyBytes} compact/pretty bytes)`);
} finally {
  await rm(root, { recursive: true, force: true });
}
