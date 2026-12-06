                                                               
  
            
                                                       
                                                                    
  
                                                                                
                                                                                
                                                                                  
                                                                        
import { build } from 'esbuild';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const TABLES = ['programs', 'leads', 'findings', 'submissions', 'payouts', 'events'];
const args = new Set(process.argv.slice(2));
const valueArg = (name, fallback) => {
  const raw = process.argv.slice(2).find((arg) => arg.startsWith(`--${name}=`));
  if (!raw) return fallback;
  const value = Number(raw.slice(name.length + 3));
  return Number.isFinite(value) ? value : fallback;
};
const stringArg = (name) => {
  const raw = process.argv.slice(2).find((arg) => arg.startsWith(`--${name}=`));
  return raw ? raw.slice(name.length + 3) : '';
};
const rowsPerTable = Math.max(1, Math.min(50_000, Math.floor(valueArg('rows', 50_000))));
const payloadBytes = Math.max(0, Math.min(4096, Math.floor(valueArg('payload-bytes', 64))));
const iterations = Math.max(1, Math.min(10, Math.floor(valueArg('iterations', 1))));
const allTables = args.has('--all-tables');
const seedFile = stringArg('seed-file');
const entryFile = stringArg('entry') || 'electron/tools/elxrStore.ts';

const root = await mkdtemp(path.join(os.tmpdir(), 'apex-elxr-benchmark-'));
try {
  const built = path.join(root, 'built');
  const workspace = path.join(root, 'workspace');
  const storeDir = path.join(workspace, '.elxr');
  await mkdir(built);
  await mkdir(storeDir, { recursive: true });
  const outfile = path.join(built, 'elxr-store.mjs');
  await build({
    entryPoints: [entryFile],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  const store = await import(pathToFileURL(outfile).href + `?v=${Date.now()}`);

  let db;
  let seededPayload;
  if (seedFile) {
    seededPayload = await readFile(path.resolve(seedFile), 'utf8');
    const parsed = JSON.parse(seededPayload);
    db = Object.fromEntries(TABLES.map((table) => [table, Array.isArray(parsed[table]) ? parsed[table] : []]));
    for (const [key, value] of Object.entries(parsed)) if (!(key in db)) db[key] = value;
  } else {
    db = Object.fromEntries(TABLES.map((table) => [table, []]));
    const populated = allTables ? TABLES : ['leads'];
    const padding = 'x'.repeat(payloadBytes);
    const baseMs = Date.UTC(2026, 0, 1);
    for (const table of populated) {
      const rows = db[table];
      for (let index = 0; index < rowsPerTable; index += 1) {
        const stamp = new Date(baseMs + index * 1000).toISOString();
        rows.push({
          id: `${table}-${String(index).padStart(5, '0')}`,
          created: stamp,
          updated: stamp,
          status: index % 3 === 0 ? 'new' : 'active',
          bucket: index % 17,
          payload: padding,
        });
      }
    }
    seededPayload = JSON.stringify(db, null, 2);
  }
  const file = path.join(storeDir, 'db.json');
  await writeFile(file, seededPayload, 'utf8');
  const ctx = { workspaceDir: workspace };
  const tableCounts = Object.fromEntries(TABLES.map((table) => [table, db[table].length]));
  const targetTable = TABLES.reduce((best, table) => db[table].length > db[best].length ? table : best, TABLES[0]);
  if (!db[targetTable].length) throw new Error('seed contains no rows');
  const targetId = db[targetTable][Math.floor(db[targetTable].length / 2)].id;
  const targetCount = db[targetTable].length;

  const samples = { read_ms: [], query_ms: [], dashboard_ms: [], mutation_ms: [], mutation_bytes: [] };
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let start = performance.now();
    const loaded = await store.elxrLoadDb(ctx);
    samples.read_ms.push(performance.now() - start);
    if (loaded[targetTable].length !== targetCount) throw new Error('seed read count mismatch');

    start = performance.now();
    const query = JSON.parse(await store.runElxrStoreTool(
      'elxr_db',
      { action: 'query', table: targetTable, limit: 100 },
      ctx,
    ));
    samples.query_ms.push(performance.now() - start);
    if (!query.ok || query.data.total !== targetCount || query.data.count !== Math.min(100, targetCount)) {
      throw new Error('query result mismatch');
    }

    start = performance.now();
    const dashboard = JSON.parse(await store.runElxrStoreTool('elxr_dashboard', {}, ctx));
    samples.dashboard_ms.push(performance.now() - start);
    if (!dashboard.ok) throw new Error(dashboard.error || 'dashboard failed');

    start = performance.now();
    const mutation = JSON.parse(await store.runElxrStoreTool(
      'elxr_db',
      { action: 'update', table: targetTable, id: targetId, data: { benchmark_iteration: iteration } },
      ctx,
    ));
    samples.mutation_ms.push(performance.now() - start);
    if (!mutation.ok) throw new Error(mutation.error || 'mutation failed');
    samples.mutation_bytes.push((await stat(file)).size);
  }

  const initialBytes = Buffer.byteLength(seededPayload);
  const finalBytes = (await stat(file)).size;
  const mean = (values) => Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
  const result = {
    source: seedFile ? path.resolve(seedFile) : 'synthetic',
    store_entry: path.resolve(entryFile),
    rows_per_table: seedFile ? null : rowsPerTable,
    table_counts: tableCounts,
    populated_tables: TABLES.filter((table) => db[table].length > 0).length,
    total_rows: TABLES.reduce((sum, table) => sum + db[table].length, 0),
    payload_bytes_per_row: seedFile ? null : payloadBytes,
    query_table: targetTable,
    initial_db_bytes: initialBytes,
    final_db_bytes: finalBytes,
    mean_read_ms: mean(samples.read_ms),
    mean_query_ms: mean(samples.query_ms),
    mean_dashboard_ms: mean(samples.dashboard_ms),
    mean_mutation_ms: mean(samples.mutation_ms),
    samples,
  };
  console.log(JSON.stringify(result, null, 2));
} finally {
  await rm(root, { recursive: true, force: true });
}
