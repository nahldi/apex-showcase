import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fail = (message) => { throw new Error('check-elxr-durability: FAIL - ' + message); };
const check = (condition, message) => { if (!condition) fail(message); };
const parse = async (promise) => JSON.parse(await promise);
const segment = (source, start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

async function bundle(entry, outfile) {
  await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now());
}

async function runNode(script, args) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`child exited ${code}: ${output}`)));
  });
}

function emptyDb() {
  return { programs: [], leads: [], findings: [], submissions: [], payouts: [], events: [] };
}

async function main() {
  const storeSource = await readFile('electron/tools/elxrStore.ts', 'utf8');
  const daemonSource = await readFile('electron/tools/elxrDaemon.ts', 'utf8');
  const paymentsSource = await readFile('electron/tools/elxrPayments.ts', 'utf8');
  const acquireBody = segment(storeSource, 'async function acquireFileLock', 'async function lockStillOwned');
  const saveBody = segment(storeSource, 'async function saveDb', '// ----------------------------------------------------------------------------');
  check(acquireBody.includes('throw lockBusyError(`contended for ${LOCK_MAX_WAIT_MS}ms`)'), 'lock contention must fail closed');
  check(!acquireBody.includes('return false'), 'lock acquisition must never permit an unlocked write');
  check(saveBody.includes('await tmpHandle.sync()'), 'new DB generation must be flushed before install');
  check(saveBody.includes('await fsp.rename(file, backup)'), 'valid primary must rotate to a recovery generation');
  check(!saveBody.includes("await fsp.writeFile(file"), 'rename failure must not directly overwrite db.json');
  check(daemonSource.includes('db.daemon_state = state'), 'daemon state must live in the shared DB transaction');
  check(!daemonSource.includes('async function saveState'), 'standalone daemon state writes must be removed');
  check(daemonSource.includes("found.row.elxr_lease_id = lease.lease_id"), 'row lease ownership must be recorded with daemon state');
  check(paymentsSource.includes('fresh.events.push(auditEvent)'), 'receipt and audit rows must share one transaction');

  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-elxr-durability-'));
  try {
    const built = path.join(root, 'built');
    await mkdir(built);
    const store = await bundle('electron/tools/elxrStore.ts', path.join(built, 'store.mjs'));
    const daemon = await bundle('electron/tools/elxrDaemon.ts', path.join(built, 'daemon.mjs'));
    const payments = await bundle('electron/tools/elxrPayments.ts', path.join(built, 'payments.mjs'));

    const concurrentWs = path.join(root, 'concurrent');
    await mkdir(concurrentWs);
    const writer = path.join(built, 'writer.mjs');
    await writeFile(writer, `
const store = await import(process.argv[2]);
const ctx = { workspaceDir: process.argv[3] };
const prefix = process.argv[4];
const count = Number(process.argv[5]);
// This fixture deliberately runs CONCURRENT writers to prove the datastore
// serialises them. On Windows the loser of a lock race can surface EPERM, which
// the store reports as an explicitly RETRYABLE condition ("Retry the
// operation") rather than a lost write. Treating that as a hard failure made the
// guard flake under a saturated machine, and a guard that goes red for
// environmental reasons teaches people to re-run until green, which is how a
// real failure eventually gets waved through. Retry the retryable case with a
// bounded backoff; anything else still fails immediately.
const RETRYABLE = /write lock unavailable|EPERM|EBUSY|EEXIST|Retry the operation/i;
for (let index = 0; index < count; index += 1) {
  let attempt = 0;
  for (;;) {
    const result = JSON.parse(await store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: prefix + ':' + index } }, ctx));
    if (result.ok) break;
    const error = String(result.error || 'insert failed');
    attempt += 1;
    if (attempt > 40 || !RETRYABLE.test(error)) throw new Error(error);
    await new Promise((r) => setTimeout(r, 25 * attempt));
  }
}
`, 'utf8');
    const storeUrl = pathToFileURL(path.join(built, 'store.mjs')).href;
    const writerResults = await Promise.allSettled(Array.from({ length: 4 }, (_, index) => runNode(writer, [storeUrl, concurrentWs, `writer-${index}`, '6'])));
    const writerFailure = writerResults.find((result) => result.status === 'rejected');
    if (writerFailure?.status === 'rejected') throw writerFailure.reason;
    const concurrentDb = JSON.parse(await readFile(path.join(concurrentWs, '.elxr', 'db.json'), 'utf8'));
    check(concurrentDb.leads.length === 24, `cross-process writers lost updates (${concurrentDb.leads.length}/24 survived)`);

    const recoverWs = path.join(root, 'recover');
    await mkdir(recoverWs);
    const ctx = { workspaceDir: recoverWs };
    const first = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'first' } }, ctx));
    check(first.ok === true, 'first store write failed');
    const second = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'second' } }, ctx));
    check(second.ok === true, 'second store write failed');
    const dbFile = path.join(recoverWs, '.elxr', 'db.json');
    const backupFile = path.join(recoverWs, '.elxr', 'db.json.bak');
    check((await readFile(backupFile, 'utf8')).includes('first'), 'last-good backup was not rotated');
    await writeFile(dbFile, '{broken', 'utf8');
    const fallback = await parse(store.runElxrStoreTool('elxr_db', { action: 'query', table: 'leads' }, ctx));
    check(fallback.ok === true && fallback.data.rows.some((row) => row.marker === 'first'), 'read did not recover the backup generation');
    const recovered = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'recovered' } }, ctx));
    check(recovered.ok === true, 'mutation did not recover from the backup generation');
    const recoveredDb = JSON.parse(await readFile(dbFile, 'utf8'));
    check(recoveredDb.leads.some((row) => row.marker === 'first'), 'recovery discarded the last good data');
    check(recoveredDb.leads.some((row) => row.marker === 'recovered'), 'recovery did not persist the new mutation');
    check((await readdir(path.join(recoverWs, '.elxr'))).some((name) => name.startsWith('.db.json.corrupt.')), 'corrupt primary was not quarantined');

    const installFailureWs = path.join(root, 'install-failure');
    await mkdir(installFailureWs);
    const installCtx = { workspaceDir: installFailureWs };
    check((await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'last-good' } }, installCtx))).ok === true, 'install failure seed write failed');
    const installFile = path.join(installFailureWs, '.elxr', 'db.json');
    const beforeInstallFailure = await readFile(installFile, 'utf8');
    await mkdir(path.join(installFailureWs, '.elxr', 'db.json.bak'));
    const installFailure = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'must-not-replace' } }, installCtx));
    check(installFailure.ok === false, 'generation install fault did not surface');
    check(await readFile(installFile, 'utf8') === beforeInstallFailure, 'generation install fault changed the last good primary');

    const blockedWs = path.join(root, 'blocked');
    await mkdir(path.join(blockedWs, '.elxr'), { recursive: true });
    const blockedFile = path.join(blockedWs, '.elxr', 'db.json');
    await writeFile(blockedFile, '{only-bad-copy', 'utf8');
    const beforeBlocked = await readFile(blockedFile, 'utf8');
    const blocked = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'must-not-land' } }, { workspaceDir: blockedWs }));
    check(blocked.ok === false && /corrupt/i.test(blocked.error || ''), 'corrupt store without backup did not fail closed');
    check(await readFile(blockedFile, 'utf8') === beforeBlocked, 'blocked mutation changed the only corrupt generation');

    const daemonWs = path.join(root, 'daemon');
    await mkdir(daemonWs);
    const daemonCtx = { workspaceDir: daemonWs };
    const lead = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { status: 'new', title: 'durability test' } }, daemonCtx));
    const jobId = lead.data.row.id;
    check((await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'arm' }, daemonCtx))).ok === true, 'daemon arm failed');
    check((await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'set_auto_execute', enabled: true }, daemonCtx))).ok === true, 'daemon auto execute toggle failed');
    const tick = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'tick' }, daemonCtx));
    check(tick.ok === true && tick.data.leased?.lease?.job_id === jobId, 'daemon did not lease the seeded job');
    const claimedDb = JSON.parse(await readFile(path.join(daemonWs, '.elxr', 'db.json'), 'utf8'));
    const claimedRow = claimedDb.leads.find((row) => row.id === jobId);
    const activeLease = claimedDb.daemon_state.leases.find((lease) => lease.status === 'active' && lease.job_id === jobId);
    check(claimedRow.status === 'leased' && claimedRow.elxr_lease_id === activeLease.lease_id, 'row and lease did not commit in one DB generation');
    const complete = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'complete', job_id: jobId, outcome: 'done', tokens: 12, usd: 0.01 }, daemonCtx));
    check(complete.ok === true, 'daemon completion failed');
    const completedDb = JSON.parse(await readFile(path.join(daemonWs, '.elxr', 'db.json'), 'utf8'));
    check(completedDb.leads.find((row) => row.id === jobId).status === 'worked', 'completed row status did not persist');
    check(completedDb.daemon_state.leases.some((lease) => lease.job_id === jobId && lease.status === 'done'), 'completed lease state did not persist');
    check(completedDb.events.some((event) => event.kind === 'daemon' && event.action === 'complete' && event.job_id === jobId && event.lease_id === activeLease.lease_id), 'completion audit event was not atomic or generation-specific');

    const paymentWs = path.join(root, 'payment');
    await mkdir(paymentWs);
    const paymentCtx = { workspaceDir: paymentWs };
    const submission = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'submissions', data: { status: 'agreed' } }, paymentCtx));
    const receipt = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'record_receipt', submission_id: submission.data.row.id, text: 'Payment received $125.00 on 2026-07-18' }, paymentCtx));
    check(receipt.ok === true, 'payment receipt recording failed');
    const paymentDb = JSON.parse(await readFile(path.join(paymentWs, '.elxr', 'db.json'), 'utf8'));
    check(paymentDb.payouts.some((row) => row.submission_id === submission.data.row.id && row.stage === 'landed'), 'landed payout row is missing');
    check(paymentDb.events.some((event) => event.kind === 'payment' && event.submission_id === submission.data.row.id), 'payment audit row is missing from the same generation');

    const legacyWs = path.join(root, 'legacy');
    await mkdir(path.join(legacyWs, '.elxr'), { recursive: true });
    const legacyDb = emptyDb();
    legacyDb.leads.push({ id: 'legacy-job', created: '2026-07-18T00:00:00.000Z', updated: '2026-07-18T00:00:00.000Z', status: 'leased' });
    await writeFile(path.join(legacyWs, '.elxr', 'db.json'), JSON.stringify(legacyDb), 'utf8');
    const leaseNow = Date.now();
    await writeFile(path.join(legacyWs, '.elxr', 'daemon.json'), JSON.stringify({
      armed: true,
      auto_execute: false,
      config: { daily_token_cap: 0, daily_usd_cap: 0, tick_interval_s: 300, max_concurrent_leases: 1, lease_ttl_s: 1800 },
      leases: [
        { lease_id: 'legacy-lease-b', job_id: 'legacy-job', table: 'leads', prev_status: 'triaged', next_action: 'triage', leased_at: new Date(leaseNow - 1_000).toISOString(), heartbeat_at: new Date(leaseNow).toISOString(), status: 'active' },
        { lease_id: 'legacy-lease-a', job_id: 'legacy-job', table: 'leads', prev_status: 'new', next_action: 'triage', leased_at: new Date(leaseNow - 2_000).toISOString(), heartbeat_at: new Date(leaseNow).toISOString(), status: 'active' },
      ],
      counters: { date_utc: new Date().toISOString().slice(0, 10), ticks: 0, jobs_done: 0, jobs_failed: 0, tokens_spent: 0, usd_spent: 0 },
    }), 'utf8');
    const legacyStatus = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'status' }, { workspaceDir: legacyWs }));
    check(legacyStatus.ok === true, 'valid legacy daemon state did not migrate');
    const migratedDb = JSON.parse(await readFile(path.join(legacyWs, '.elxr', 'db.json'), 'utf8'));
    check(migratedDb.daemon_state.leases.find((lease) => lease.lease_id === 'legacy-lease-a').status === 'active', 'oldest legacy lease was not selected deterministically');
    check(migratedDb.daemon_state.leases.find((lease) => lease.lease_id === 'legacy-lease-b').status === 'quarantined', 'duplicate legacy lease was not quarantined');
    check(migratedDb.leads[0].elxr_lease_id === 'legacy-lease-a', 'legacy row ownership was not reconciled to the canonical lease');
    const duplicateClaim = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'tick' }, { workspaceDir: legacyWs }));
    check(duplicateClaim.ok === true && duplicateClaim.data.reason === 'at lease capacity', 'duplicate reconciliation allowed a second claim while canonical lease was active');
    const legacyComplete = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'complete', job_id: 'legacy-job', outcome: 'done' }, { workspaceDir: legacyWs }));
    check(legacyComplete.ok === true && legacyComplete.data.closed_lease.lease_id === 'legacy-lease-a', 'completion did not close the exact canonical lease');
    const legacyCompletedDb = JSON.parse(await readFile(path.join(legacyWs, '.elxr', 'db.json'), 'utf8'));
    check(legacyCompletedDb.leads[0].status === 'worked' && !legacyCompletedDb.leads[0].elxr_lease_id, 'canonical completion did not clean only its row generation');
    check(legacyCompletedDb.daemon_state.leases.find((lease) => lease.lease_id === 'legacy-lease-b').status === 'quarantined', 'canonical completion changed the quarantined duplicate');

    const orphanWs = path.join(root, 'legacy-orphan');
    await mkdir(path.join(orphanWs, '.elxr'), { recursive: true });
    const orphanDb = emptyDb();
    orphanDb.leads.push({ id: 'orphan-job', created: '2026-07-18T00:00:00.000Z', updated: '2026-07-18T00:00:00.000Z', status: 'leased', elxr_lease_id: 'missing-generation', elxr_prev_status: 'new' });
    await writeFile(path.join(orphanWs, '.elxr', 'db.json'), JSON.stringify(orphanDb), 'utf8');
    await writeFile(path.join(orphanWs, '.elxr', 'daemon.json'), JSON.stringify({
      armed: true,
      auto_execute: true,
      config: { daily_token_cap: 0, daily_usd_cap: 0, tick_interval_s: 300, max_concurrent_leases: 1, lease_ttl_s: 1800 },
      leases: [
        { lease_id: 'orphan-active-a', job_id: 'orphan-job', table: 'leads', prev_status: 'new', next_action: 'triage', leased_at: new Date(leaseNow - 2_000).toISOString(), heartbeat_at: new Date(leaseNow).toISOString(), status: 'active' },
        { lease_id: 'orphan-active-b', job_id: 'orphan-job', table: 'leads', prev_status: 'new', next_action: 'triage', leased_at: new Date(leaseNow - 1_000).toISOString(), heartbeat_at: new Date(leaseNow).toISOString(), status: 'active' },
      ],
      counters: { date_utc: new Date().toISOString().slice(0, 10), ticks: 0, jobs_done: 0, jobs_failed: 0, tokens_spent: 0, usd_spent: 0 },
    }), 'utf8');
    const mismatchedComplete = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'complete', job_id: 'orphan-job', outcome: 'done' }, { workspaceDir: orphanWs }));
    check(mismatchedComplete.ok === false, 'completion accepted a row owned by a different lease generation');
    const orphanStatus = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'status' }, { workspaceDir: orphanWs }));
    check(orphanStatus.ok === true && orphanStatus.data.active_leases.length === 0, 'mismatched legacy generations remained active after status reconciliation');
    const orphanRecoveredDb = JSON.parse(await readFile(path.join(orphanWs, '.elxr', 'db.json'), 'utf8'));
    check(orphanRecoveredDb.leads[0].status === 'new' && !orphanRecoveredDb.leads[0].elxr_lease_id, 'mismatched row generation was not restored and cleaned');
    check(orphanRecoveredDb.daemon_state.leases.filter((lease) => lease.job_id === 'orphan-job').every((lease) => lease.status === 'quarantined'), 'mismatched active leases were not quarantined');
    check(orphanRecoveredDb.daemon_state.counters.jobs_done === 0 && !orphanRecoveredDb.events.some((event) => event.action === 'complete' && event.job_id === 'orphan-job'), 'refused mismatched completion changed counters or audit state');
    const orphanClaim = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'tick' }, { workspaceDir: orphanWs }));
    const freshLeaseId = orphanClaim.data.leased?.lease?.lease_id;
    check(orphanClaim.ok === true && freshLeaseId && !['missing-generation', 'orphan-active-a', 'orphan-active-b'].includes(freshLeaseId), 'orphan cleanup did not permit one fresh exact claim');
    const orphanComplete = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'complete', job_id: 'orphan-job', outcome: 'done' }, { workspaceDir: orphanWs }));
    check(orphanComplete.ok === true && orphanComplete.data.closed_lease.lease_id === freshLeaseId, 'fresh post-recovery completion did not match the claimed generation');

    const corruptLegacyWs = path.join(root, 'corrupt-legacy');
    await mkdir(path.join(corruptLegacyWs, '.elxr'), { recursive: true });
    await writeFile(path.join(corruptLegacyWs, '.elxr', 'db.json'), JSON.stringify(emptyDb()), 'utf8');
    await writeFile(path.join(corruptLegacyWs, '.elxr', 'daemon.json'), '{broken-legacy', 'utf8');
    const corruptLegacy = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'status' }, { workspaceDir: corruptLegacyWs }));
    check(corruptLegacy.ok === false && /corrupt/i.test(corruptLegacy.error || ''), 'corrupt legacy state did not block migration');
    const untouchedLegacyDb = JSON.parse(await readFile(path.join(corruptLegacyWs, '.elxr', 'db.json'), 'utf8'));
    check(!Object.prototype.hasOwnProperty.call(untouchedLegacyDb, 'daemon_state'), 'corrupt legacy state was replaced by an empty daemon state');

    const corruptEmbeddedWs = path.join(root, 'corrupt-embedded');
    await mkdir(path.join(corruptEmbeddedWs, '.elxr'), { recursive: true });
    const corruptEmbeddedDb = { ...emptyDb(), daemon_state: 'broken' };
    await writeFile(path.join(corruptEmbeddedWs, '.elxr', 'db.json'), JSON.stringify(corruptEmbeddedDb), 'utf8');
    const corruptEmbedded = await parse(daemon.runElxrDaemonTool('elxr_daemon', { action: 'arm' }, { workspaceDir: corruptEmbeddedWs }));
    check(corruptEmbedded.ok === false && /corrupt/i.test(corruptEmbedded.error || ''), 'corrupt embedded state did not block mutation');
    check(JSON.parse(await readFile(path.join(corruptEmbeddedWs, '.elxr', 'db.json'), 'utf8')).daemon_state === 'broken', 'corrupt embedded state was overwritten');

    const staleLock = path.join(paymentWs, '.elxr', '.db.lock');
    const staleAt = new Date(Date.now() - 60_000);
    await writeFile(staleLock, JSON.stringify({ pid: 2_147_483_647, owner: 'dead-guard-owner', ts: staleAt.getTime() }), 'utf8');
    await utimes(staleLock, staleAt, staleAt);
    const afterStale = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'after-stale-lock' } }, paymentCtx));
    check(afterStale.ok === true, 'stale lock from a dead process was not recovered');

    if (process.argv.includes('--contention')) {
      const lockFile = staleLock;
      const before = await readFile(path.join(paymentWs, '.elxr', 'db.json'), 'utf8');
      await writeFile(lockFile, JSON.stringify({ pid: process.pid, owner: 'guard', ts: Date.now() }), 'utf8');
      try {
        const locked = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table: 'leads', data: { marker: 'blocked-by-lock' } }, paymentCtx));
        check(locked.ok === false && locked.data?.code === 'ELXR_DB_LOCK_BUSY' && locked.data?.retryable === true && /write lock unavailable/i.test(locked.error || ''), 'live lock contention did not return a retryable failure');
        check(await readFile(path.join(paymentWs, '.elxr', 'db.json'), 'utf8') === before, 'contended writer changed db.json');
      } finally {
        await rm(lockFile, { force: true });
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log('check-elxr-durability: PASS');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
