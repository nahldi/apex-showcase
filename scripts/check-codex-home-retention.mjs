#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';

import { bundleImport } from './check-context-conservation.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-codex-retention-'));
const codexHome = path.join(scratch, 'codex-home');
const dbPath = path.join(codexHome, 'logs_2.sqlite');
const nowSeconds = 1_786_557_000;
let retentionBundle = null;
let clientBundle = null;

const migrationChecksums = [
  Buffer.from('f477e6056db490de009f392c16761f4719b17ba37d043ca92d907b5ff885846f6e8c821a357475d74b6d0d6f511eb279', 'hex'),
  Buffer.from('ceb8935d858fdef35f38354c4f31cd6e9c26b869ac5f0a029e80d37ca02695ab9dc8958848d5193c3becc4238cb3b043', 'hex'),
];

function createLogDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE _sqlx_migrations (
      version BIGINT PRIMARY KEY,
      description TEXT NOT NULL,
      installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      success BOOLEAN NOT NULL,
      checksum BLOB NOT NULL,
      execution_time BIGINT NOT NULL
    );
    CREATE TABLE logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      ts_nanos INTEGER NOT NULL,
      level TEXT NOT NULL,
      target TEXT NOT NULL,
      feedback_log_body TEXT,
      module_path TEXT,
      file TEXT,
      line INTEGER,
      thread_id TEXT,
      process_uuid TEXT,
      estimated_bytes INTEGER NOT NULL
    );
  `);
  const migration = db.prepare('INSERT INTO _sqlx_migrations (version,description,success,checksum,execution_time) VALUES (?,?,?,?,?)');
  migration.run(1, 'logs', 1, migrationChecksums[0], 1);
  migration.run(2, 'logs feedback log body', 1, migrationChecksums[1], 1);
  return db;
}

function insertLog(db, { ts, level, bytes, marker }) {
  db.prepare(`INSERT INTO logs
    (ts,ts_nanos,level,target,feedback_log_body,module_path,file,line,thread_id,process_uuid,estimated_bytes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(ts, 0, level, `target-${marker}`, marker.repeat(Math.max(1, Math.ceil(bytes / marker.length))), 'm', 'f', 1, null, 'p', bytes);
}

try {
  const db = createLogDb(dbPath);
  insertLog(db, { ts: nowSeconds - 40 * 86_400, level: 'TRACE', bytes: 8_192, marker: 'old-trace' });
  insertLog(db, { ts: nowSeconds - 2 * 86_400, level: 'WARN', bytes: 2_048, marker: 'recent-warn' });
  insertLog(db, { ts: nowSeconds - 2 * 86_400, level: 'ERROR', bytes: 2_048, marker: 'recent-error' });
  for (let i = 0; i < 240; i += 1) {
    insertLog(db, { ts: nowSeconds - 100_000 + i, level: i % 2 ? 'TRACE' : 'DEBUG', bytes: 8_192, marker: `bulk-${i}` });
  }
  db.close();

  const unknownRollout = path.join(codexHome, 'sessions', 'unknown.jsonl');
  const pluginState = path.join(codexHome, '.tmp', 'plugins', 'state.json');
  fs.mkdirSync(path.dirname(unknownRollout), { recursive: true });
  fs.mkdirSync(path.dirname(pluginState), { recursive: true });
  fs.writeFileSync(unknownRollout, 'unknown durable rollout');
  fs.writeFileSync(pluginState, 'unknown plugin state');

  retentionBundle = await bundleImport('electron/codexHomeRetention.ts');
  const api = retentionBundle.module;
  assert.equal(typeof api.maintainStoppedCodexHome, 'function');
  assert.equal(typeof api.recordOwnedEphemeralCodexThread, 'function');
  assert.equal(typeof api.markOwnedEphemeralCodexThreadTerminal, 'function');
  assert.equal(typeof api.listOwnedEphemeralCodexThreadCandidates, 'function');
  assert.equal(typeof api.ackOwnedEphemeralCodexThreadDeleted, 'function');

  const beforeBytes = fs.statSync(dbPath).size;
  const blocked = await api.maintainStoppedCodexHome({
    codexHome,
    appServerStopped: false,
    nowSeconds,
    maxRetainedEstimatedBytes: 256 * 1024,
    triggerBytes: 64 * 1024,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'app_server_live');
  assert.equal(fs.statSync(dbPath).size, beforeBytes, 'live app-server refusal must not touch the database');

  const receipt = await api.maintainStoppedCodexHome({
    codexHome,
    appServerStopped: true,
    nowSeconds,
    maxRetainedEstimatedBytes: 256 * 1024,
    triggerBytes: 64 * 1024,
  });
  assert.equal(receipt.ok, true, JSON.stringify(receipt));
  assert.ok(receipt.deletedRows > 0);
  assert.ok(fs.statSync(dbPath).size < beforeBytes, 'maintenance must reclaim physical database bytes');

  const check = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(check.prepare("SELECT count(*) n FROM logs WHERE target='target-old-trace'").get().n, 0);
  assert.equal(check.prepare("SELECT count(*) n FROM logs WHERE target='target-recent-warn'").get().n, 1);
  assert.equal(check.prepare("SELECT count(*) n FROM logs WHERE target='target-recent-error'").get().n, 1);
  assert.equal(check.prepare("SELECT integrity_check ok FROM pragma_integrity_check").get().ok, 'ok');
  check.close();
  assert.equal(fs.readFileSync(unknownRollout, 'utf8'), 'unknown durable rollout');
  assert.equal(fs.readFileSync(pluginState, 'utf8'), 'unknown plugin state');
  const secondBefore = fs.statSync(dbPath).size;
  const second = await api.maintainStoppedCodexHome({
    codexHome,
    appServerStopped: true,
    nowSeconds,
    maxRetainedEstimatedBytes: 256 * 1024,
    triggerBytes: 64 * 1024,
  });
  assert.equal(second.ok, true);
  assert.equal(second.deletedRows, 0);
  assert.equal(second.compacted, false, 'already-bounded logs must not VACUUM again on every quit');
  assert.equal(fs.statSync(dbPath).size, secondBefore);

  const freeDbPath = path.join(scratch, 'free-home', 'logs_2.sqlite');
  const freeDb = createLogDb(freeDbPath);
  freeDb.exec('PRAGMA auto_vacuum = NONE');
  for (let i = 0; i < 96; i += 1) {
    insertLog(freeDb, { ts: nowSeconds - 1, level: 'WARN', bytes: 1_000_000, marker: `free-${i}` });
  }
  freeDb.exec('DELETE FROM logs WHERE id > 2');
  const freePagesBefore = Number(freeDb.prepare('PRAGMA freelist_count').get().freelist_count || 0);
  freeDb.close();
  assert.ok(freePagesBefore > 0, 'fixture must create physically reclaimable free pages');
  const reclaimed = await api.maintainStoppedCodexHome({
    codexHome: path.dirname(freeDbPath),
    appServerStopped: true,
    nowSeconds,
    maxRetainedEstimatedBytes: 256 * 1024 * 1024,
    triggerBytes: 512 * 1024 * 1024,
  });
  assert.equal(reclaimed.ok, true, JSON.stringify(reclaimed));
  const freeCheck = new DatabaseSync(freeDbPath, { readOnly: true });
  assert.equal(Number(freeCheck.prepare('PRAGMA freelist_count').get().freelist_count || 0), 0,
    'an interrupted prior VACUUM must remain physically reclaimable on the next pass');
  freeCheck.close();
  const reclaimedBytes = fs.statSync(freeDbPath).size;
  const reclaimThird = await api.maintainStoppedCodexHome({
    codexHome: path.dirname(freeDbPath),
    appServerStopped: true,
    nowSeconds,
    maxRetainedEstimatedBytes: 256 * 1024 * 1024,
    triggerBytes: 512 * 1024 * 1024,
  });
  assert.equal(reclaimThird.compacted, false, 'successful physical reclaim must not repeat on a third pass');
  assert.equal(fs.statSync(freeDbPath).size, reclaimedBytes);

  api.recordOwnedEphemeralCodexThread({ codexHome, threadId: 'thread-a', createdAtMs: 100, ownerToken: 'boot-a' });
  api.recordOwnedEphemeralCodexThread({ codexHome, threadId: 'thread-b', createdAtMs: 101, ownerToken: 'boot-a' });
  api.markOwnedEphemeralCodexThreadTerminal({ codexHome, threadId: 'thread-a', terminalAtMs: 200 });
  assert.deepEqual(api.listOwnedEphemeralCodexThreadCandidates({ codexHome }).map((row) => row.threadId), ['thread-a']);
  api.ackOwnedEphemeralCodexThreadDeleted({ codexHome, threadId: 'thread-a' });
  assert.deepEqual(api.listOwnedEphemeralCodexThreadCandidates({ codexHome }), []);
  assert.deepEqual(
    api.listOwnedEphemeralCodexThreadCandidates({ codexHome, currentOwnerToken: 'boot-b' }).map((row) => row.threadId),
    ['thread-b'],
    'a prior app-server owner cannot strand its active ephemeral thread after restart',
  );

  const wrongDb = path.join(scratch, 'wrong-home', 'logs_2.sqlite');
  fs.mkdirSync(path.dirname(wrongDb), { recursive: true });
  const wrong = new DatabaseSync(wrongDb);
  wrong.exec('CREATE TABLE logs (id INTEGER PRIMARY KEY, ts INTEGER, level TEXT)');
  wrong.close();
  const wrongBefore = fs.readFileSync(wrongDb);
  const refused = await api.maintainStoppedCodexHome({ codexHome: path.dirname(wrongDb), appServerStopped: true, nowSeconds });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'unsupported_schema');
  assert.deepEqual(fs.readFileSync(wrongDb), wrongBefore, 'unknown schema must remain byte-identical');

  const source = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
  assert.match(source, /maintainStoppedCodexHome|runCodexHomeMaintenanceOffMain/);
  assert.match(source, /recordOwnedEphemeralCodexThread/);
  assert.match(source, /markOwnedEphemeralCodexThreadTerminal/);
  assert.match(source, /listOwnedEphemeralCodexThreadCandidates/);
  const runTurnFinally = source.match(/private async runChatTurn[\s\S]*?\n\s*} finally \{([\s\S]*?)\n\s*}\n\s*const authoritativeFinal/);
  assert.ok(runTurnFinally, 'Codex runChatTurn finally block must remain extractable');
  assert.match(runTurnFinally[1], /markOwnedEphemeralCodexThreadTerminal/,
    'failed or cancelled ephemeral turns must checkpoint terminal ownership');
  assert.match(runTurnFinally[1], /thread\/delete/,
    'failed or cancelled ephemeral turns must attempt native deletion while the bridge remains ready');
  assert.doesNotMatch(fs.readFileSync('electron/codexHomeRetention.ts', 'utf8'), /rmSync\([^\n]*(sessions|\.tmp)/,
    'maintenance must not raw-delete unknown Codex sessions or plugin state');
  assert.match(source, /codexStoppedForMaintenance\s*=\s*true/);
  assert.match(source, /codexStoppedForMaintenance\s*\?/,
    'maintenance admission must remain conditional on confirmed app-server stop');
  assert.doesNotMatch(source, /const maintenance\s*=\s*await runCodexHomeMaintenanceOffMain\(/,
    'quit must not serially await potentially expensive Codex maintenance before other shutdown owners');
  assert.match(source, /const codexHomeMaintenanceForQuit\s*=\s*codexHomePreStartMaintenance\s*\?\?[\s\S]{0,1800}runCodexHomeMaintenanceOffMain\(/,
    'quit must reuse a pre-start owner or create one bounded owner after confirmed app-server stop');
  assert.match(source, /timeoutMs:\s*5_000/,
    'production quit maintenance must have an explicit five-second budget');
  assert.match(source, /Promise\.allSettled\(\[[\s\S]{0,1200}codexHomeMaintenanceForQuit/,
    'Codex maintenance must settle concurrently with the other shutdown owners');
  assert.match(source, /ensureCodexHomeMaintenanceBeforeAppServer/,
    'large existing Codex homes need one off-main pre-start maintenance owner');
  const ensureStarted = source.match(/private async ensureStarted\([^)]*\) \{([\s\S]*?)\n\s*}\n\n\s*private async ensureStartedUnlocked/);
  assert.ok(ensureStarted, 'Codex ensureStarted boundary must remain extractable');
  assert.match(ensureStarted[1], /await ensureCodexHomeMaintenanceBeforeAppServer\(\)/,
    'Codex app-server admission must await the one-time maintenance owner');
  assert.match(source, /ensureCodexHomeMaintenanceBeforeAppServer[\s\S]{0,2200}timeoutMs:\s*30_000/,
    'pre-start maintenance must have enough bounded time for the measured 10.2-second database');
  assert.doesNotMatch(source, /app\.whenReady\(\)\.then\(async \(\) => \{[\s\S]{0,500}await ensureCodexHomeMaintenanceBeforeAppServer/,
    'maintenance must not block the renderer boot path');
  assert.doesNotMatch(source, /createWindow\(\);[\s\S]{0,800}ensureCodexHomeMaintenanceBeforeAppServer\(\)/,
    'renderer boot must not start an unowned database worker that can overlap immediate quit');
  assert.match(source, /const codexHomeMaintenanceForQuit\s*=\s*codexHomePreStartMaintenance\s*\?\?\s*\(/,
    'quit must reuse the existing pre-start owner instead of launching a second worker');
  assert.match(source, /CodexHomeMaintenanceWorkerUnreapedError/,
    'Codex startup must distinguish an unreaped maintenance owner from a completed failure');
  assert.match(source, /instanceof CodexHomeMaintenanceWorkerUnreapedError[\s\S]{0,300}throw error/,
    'Codex app-server admission must stay closed while the maintenance owner may still be alive');
  assert.match(fs.readFileSync('vite.config.ts', 'utf8'), /codexHomeRetentionWorker\.mjs/);
  const workerSource = fs.readFileSync('electron/codexHomeRetentionWorker.ts', 'utf8');
  assert.match(workerSource, /process[\s\S]{0,120}parentPort/,
    'packaged utility worker must receive its channel from process.parentPort');
  assert.doesNotMatch(workerSource, /import\s*\{[^}]*parentPort[^}]*\}\s*from\s*['"]electron['"]/,
    'Electron utilityProcess workers have no named electron parentPort transport');

  clientBundle = await bundleImport('electron/codexHomeRetentionClient.ts');
  const client = clientBundle.module;
  const messages = [];
  const fakeFork = () => {
    const events = new EventEmitter();
    return {
      postMessage(message) {
        messages.push(message);
        queueMicrotask(() => events.emit('message', {
          t: 'result',
          id: message.id,
          receipt: { ok: true, deletedRows: 7, beforeBytes: 900, afterBytes: 300 },
        }));
      },
      on(event, callback) { events.on(event, callback); },
      once(event, callback) { events.once(event, callback); },
      kill() {
        queueMicrotask(() => events.emit('exit', 0));
        return true;
      },
    };
  };
  const offMain = await client.runCodexHomeMaintenanceOffMain({
    fork: fakeFork,
    modulePath: path.join(scratch, 'codexHomeRetentionWorker.mjs'),
    maintenance: { codexHome, appServerStopped: true },
  });
  assert.equal(offMain.afterBytes, 300);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].input.appServerStopped, true);

  let slowKilled = 0;
  const slowStarted = Date.now();
  const slowFork = () => {
    const events = new EventEmitter();
    return {
      postMessage() {},
      on(event, callback) { events.on(event, callback); },
      once(event, callback) { events.once(event, callback); },
      kill() {
        slowKilled += 1;
        queueMicrotask(() => events.emit('exit', 0));
        return true;
      },
    };
  };
  await assert.rejects(client.runCodexHomeMaintenanceOffMain({
    fork: slowFork,
    modulePath: path.join(scratch, 'codexHomeRetentionWorker.mjs'),
    maintenance: { codexHome, appServerStopped: true },
    timeoutMs: 40,
  }), /timed out/);
  assert.equal(slowKilled, 1, 'timed-out maintenance must kill its utility owner exactly once');
  assert.ok(Date.now() - slowStarted < 250, 'injected timeout must not inherit the old one-second minimum');

  let unreapedAlive = true;
  const unreapedFork = () => {
    const events = new EventEmitter();
    return {
      postMessage() {},
      on(event, callback) { events.on(event, callback); },
      once(event, callback) { events.once(event, callback); },
      kill() { return true; },
    };
  };
  await assert.rejects(client.runCodexHomeMaintenanceOffMain({
    fork: unreapedFork,
    modulePath: path.join(scratch, 'codexHomeRetentionWorker.mjs'),
    maintenance: { codexHome, appServerStopped: true },
    timeoutMs: 40,
  }), (error) => error?.name === 'CodexHomeMaintenanceWorkerUnreapedError');
  assert.equal(unreapedAlive, true, 'fixture must preserve the unconfirmed worker owner');

  console.log('check-codex-home-retention: PASS (stopped schema-gated log compaction, bounded concurrent quit owner, native thread ledger, unknown state preserved)');
} finally {
  await retentionBundle?.dispose();
  await clientBundle?.dispose();
  fs.rmSync(scratch, { recursive: true, force: true });
}
