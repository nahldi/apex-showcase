#!/usr/bin/env node
                                                                             
                                                                          
                                                                       
                                                                        
                                                                        
                                  
  
                                                                                 
                                                                                  
                                 
import { build } from 'esbuild';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const LIVE_EMPTY_STORE = JSON.stringify({ sessions: [] });
const LIVE_EMPTY_STORE_BYTES = LIVE_EMPTY_STORE.length;

const fails = [];
const need = (cond, message) => { if (!cond) fails.push(message); };

function extractHandler(main) {
  const start = main.indexOf("ipcMain.handle('store:set'");
  const end = main.indexOf("ipcMain.handle('store:getSessions'", start);
  need(start >= 0 && end > start, 'production store:set handler must exist');
  return start >= 0 && end > start ? main.slice(start, end) : '';
}

function extractBalanced(source, needle, from = 0) {
  const start = source.indexOf(needle, from);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  let quote = null;
  let escape = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === quote) { quote = null; continue; }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return '';
}

function extractShrinkCatch(handler) {
  let from = 0;
  while (from < handler.length) {
    const idx = handler.indexOf('catch (error)', from);
    if (idx < 0) return '';
    const block = extractBalanced(handler, 'catch (error)', idx);
    if (block.includes('SessionPersistenceError')) return block;
    from = idx + 1;
  }
  return '';
}

function countVanished(prevSessions, nextSessions) {
  const nextById = new Map(nextSessions.map((session) => [session.id, session]));
  let deletedCount = 0;
  for (const old of prevSessions) {
    if (old.isArchived) continue;
    if (!nextById.get(old.id)) deletedCount += 1;
  }
  return deletedCount;
}

function collectVanishedIds(prevSessions, nextSessions) {
  const nextById = new Map(nextSessions.map((session) => [session.id, session]));
  const vanishedIds = [];
  for (const old of prevSessions) {
    if (!nextById.get(old.id)) vanishedIds.push(old.id);
  }
  return vanishedIds;
}

function makeSessions(count, archivedId) {
  return Array.from({ length: count }, (_, i) => {
    const id = `s${String(i).padStart(2, '0')}`;
    return {
      id,
      title: `Session ${i}`,
      updatedAt: i + 1,
      lastActivityAt: i + 1,
      isArchived: id === archivedId,
    };
  });
}

async function bundleImport(entry, scratch, tag) {
  const outfile = path.join(scratch, `${tag}.mjs`);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
    external: ['electron'],
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}-${Math.random()}`);
}

async function compileFn(source, scratch, tag) {
  const outfile = path.join(scratch, `${tag}.mjs`);
  await build({
    stdin: { contents: source, sourcefile: `${tag}.ts`, loader: 'ts', resolveDir: scratch },
    outfile,
    bundle: false,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}-${Math.random()}`);
}

async function compileShrinkGate({ errorClass, shrinkIf, catchBlock }, scratch, tag) {
  const source = `
class SessionPersistenceError extends Error {
  constructor(code, message) { super(message); this.name = 'SessionPersistenceError'; this.code = code; }
}
${errorClass}
export { SuspiciousStoreShrinkError };
export async function runShrinkGate(env) {
  const isSuspiciousShrink = env.isSuspiciousShrink;
  const backupStoreIndex = env.backupStoreIndex;
  const storeFile = env.storeFile;
  const storeBackupDir = env.storeBackupDir;
  const prevCount = env.prevCount;
  const nextCount = env.nextCount;
  const deletedCount = env.deletedCount;
  const vanishedIds = env.vanishedIds;
  const m = env.m;
  const writeJson = env.writeJson;
  const sessionStoreClient = env.sessionStoreClient;
  const contextFabricRuntime = env.contextFabricRuntime;
  const flightLog = env.flightLog;
  const console = env.console;
  try {
    ${shrinkIf}
  } ${catchBlock}
  return { continued: true };
}
`;
  return compileFn(source, scratch, `shrink-gate-${tag}`);
}

function compilePrivacyPersist(privacyBlock) {
  return `
export function runPrivacyPersist(env) {
  const privacyOff = env.privacyOff;
  const index = env.index;
  const writeJson = env.writeJson;
  const storeFile = env.storeFile;
  ${privacyBlock}
}
`;
}

function seedUserData(dir, sessions) {
  const storeFile = path.join(dir, 'store.json');
  const sessionsDir = path.join(dir, 'sessions');
  const storeBackupDir = path.join(dir, 'store-backups');
  mkdirSync(sessionsDir, { recursive: true });
  mkdirSync(storeBackupDir, { recursive: true });
  writeFileSync(storeFile, JSON.stringify({ sessions }));
  for (const session of sessions) {
    writeFileSync(
      path.join(sessionsDir, `${session.id}.jsonl`),
      `${JSON.stringify({ id: 'm1', role: 'user', content: session.id })}\n`,
    );
  }
  return { storeFile, sessionsDir, storeBackupDir };
}

function listJsonl(sessionsDir) {
  if (!existsSync(sessionsDir)) return [];
  return readdirSync(sessionsDir).filter((name) => name.endsWith('.jsonl')).sort();
}

function isShrinkRefusal(error) {
  return Boolean(
    error
    && (error.name === 'SuspiciousStoreShrinkError' || error.code === 'SUSPICIOUS_STORE_SHRINK'),
  );
}

async function runPersistScenario({
  label,
  prevSessions,
  incomingSessions,
  privacyOff,
  meta,
  pieces,
  isSuspiciousShrink,
  mergeSessionStoreDelta,
  backupStoreIndex,
  scratch,
}) {
  const dir = path.join(scratch, `case-${label}`);
  mkdirSync(dir, { recursive: true });
  const { storeFile, sessionsDir, storeBackupDir } = seedUserData(dir, prevSessions);
  const merged = mergeSessionStoreDelta(
    { sessions: prevSessions },
    { sessions: incomingSessions },
    { allDirty: true, ...meta },
  );
  const prevCount = prevSessions.length;
  const nextCount = merged.store.sessions.length;
  const deletedCount = countVanished(prevSessions, merged.store.sessions);
  const vanishedIds = collectVanishedIds(prevSessions, merged.store.sessions);
  const gateWrites = [];
  const gateRemoves = [];
  const backups = [];
  const gate = await compileShrinkGate(pieces, scratch, label);
  let gateResult;
  try {
    gateResult = await gate.runShrinkGate({
      isSuspiciousShrink,
      backupStoreIndex: (file, dest, reason) => {
        backups.push(reason);
        backupStoreIndex(file, dest, reason);
      },
      storeFile,
      storeBackupDir,
      prevCount,
      nextCount,
      deletedCount,
      vanishedIds,
      m: meta && typeof meta === 'object' ? meta : {},
      writeJson: (file, data) => {
        gateWrites.push({ file, data });
        writeFileSync(file, JSON.stringify(data));
      },
      sessionStoreClient: {
        remove: async (id) => {
          gateRemoves.push(id);
          rmSync(path.join(sessionsDir, `${id}.jsonl`), { force: true });
        },
      },
      contextFabricRuntime: {
        commitSessionDeletion: async (id) => { gateRemoves.push(`fabric:${id}`); },
      },
      flightLog() {},
      console: { error() {}, warn() {}, log() {} },
    });
  } catch (error) {
    if (!isShrinkRefusal(error)) throw error;
    gateResult = { refusedByThrow: true, error };
  }
  const refused = gateResult?.continued !== true;
  if (!refused) {
    if (privacyOff) {
      const privacyMod = await compileFn(compilePrivacyPersist(pieces.privacyBlock), scratch, `privacy-${label}`);
      privacyMod.runPrivacyPersist({
        privacyOff: true,
        index: { version: 1, sessions: merged.store.sessions },
        storeFile,
        writeJson: (file, data) => writeFileSync(file, JSON.stringify(data)),
      });
    } else {
      for (const id of merged.removedIds) {
        rmSync(path.join(sessionsDir, `${id}.jsonl`), { force: true });
      }
      writeFileSync(storeFile, JSON.stringify({ sessions: merged.store.sessions }));
    }
  }
  const storeRaw = existsSync(storeFile) ? readFileSync(storeFile, 'utf8') : '';
  let storeJson = null;
  try { storeJson = JSON.parse(storeRaw); } catch { storeJson = null; }
  return {
    prevCount,
    nextCount,
    deletedCount,
    vanishedIds,
    suspicious: isSuspiciousShrink(prevCount, nextCount, deletedCount),
    refused,
    gateWrites,
    gateRemoves,
    backups,
    storeRaw,
    storeBytes: storeRaw.length,
    storeJson,
    jsonl: listJsonl(sessionsDir),
    removedIds: merged.removedIds,
  };
}

const scratch = mkdtempSync(path.join(tmpdir(), 'apex-session-mass-shrink-'));
try {
  need(LIVE_EMPTY_STORE_BYTES === 15, `live-loss artifact must be 15 bytes, got ${LIVE_EMPTY_STORE_BYTES} from ${LIVE_EMPTY_STORE}`);

  const main = rd('electron/main.ts');
  const client = rd('electron/sessionStoreClient.ts');
  const handler = extractHandler(main);
  const errorClass = extractBalanced(main, 'class SuspiciousStoreShrinkError');
  const shrinkIf = extractBalanced(handler, 'if (isSuspiciousShrink(prevCount, nextCount, deletedCount))');
  const catchBlock = extractShrinkCatch(handler);
  const privacyBlock = extractBalanced(handler, 'if (privacyOff)');
  need(errorClass.includes('extends SessionPersistenceError') && errorClass.includes("super('SUSPICIOUS_STORE_SHRINK'"),
    'SuspiciousStoreShrinkError must be a SessionPersistenceError with code SUSPICIOUS_STORE_SHRINK');
  need(client.includes("| 'SUSPICIOUS_STORE_SHRINK'"),
    'SessionPersistenceErrorCode must include SUSPICIOUS_STORE_SHRINK');
  need(shrinkIf.length > 0, 'store:set must keep if (isSuspiciousShrink(prevCount, nextCount, deletedCount)) as the mass-vanish gate');
  need(catchBlock.includes('if (error instanceof SessionPersistenceError) throw error;'),
    'store:set episode-diff catch must rethrow SessionPersistenceError (swallowing it used to clobber the store)');
  need(privacyBlock.length > 0, 'store:set must keep the privacyOff persist branch');
  need(
    /if \(!now\) vanishedIds\.push\(old\.id\)/.test(handler)
      && /if \(!now\) \{ anyDeleted = true; deletedCount\+\+; \}/.test(handler),
    'vanishedIds must record every missing id; deletedCount must increment only for a live vanish, not an archive',
  );

  const shrinkAt = handler.indexOf('if (isSuspiciousShrink(prevCount, nextCount, deletedCount))');
  const writeIndexAt = handler.indexOf('writeJson(storeFile, index, true)');
  const writeFilteredAt = handler.indexOf('writeJson(storeFile, filtered, true)');
  const removeAt = handler.indexOf('await sessionStoreClient.remove(id)');
  const deleteCommitAt = handler.indexOf('await contextFabricRuntime.commitSessionDeletion(id');
  const sigAdvanceAt = handler.indexOf('lastStoreSessionsSig = sig');
  need(shrinkAt >= 0 && writeIndexAt > shrinkAt, 'shrink gate must precede writeJson(storeFile, index)');
  need(shrinkAt >= 0 && writeFilteredAt > shrinkAt, 'shrink gate must precede the privacy-off store write');
  need(shrinkAt >= 0 && removeAt > shrinkAt, 'shrink gate must precede sessionStoreClient.remove');
  need(shrinkAt >= 0 && deleteCommitAt > shrinkAt, 'shrink gate must precede commitSessionDeletion');
  need(shrinkAt >= 0 && sigAdvanceAt > shrinkAt,
    'lastStoreSessionsSig must not advance before the shrink gate (a refused payload must re-enter the diff)');
  need(
    shrinkIf.includes("backupStoreIndex(storeFile, storeBackupDir, 'rescue')"),
    'shrink gate must still take a permanent rescue backup',
  );
  need(
    /\bthrow new SuspiciousStoreShrinkError\(prevCount, nextCount, unexplained\)/.test(shrinkIf)
      || (/\breturn\b/.test(shrinkIf) && /\bunexplained\.length\b/.test(shrinkIf)),
    'shrink gate must abort via throw/return when vanished ids are absent from meta.removedIds',
  );
  need(
    !privacyBlock.includes('sessionStoreClient.remove')
      && !privacyBlock.includes('commitSessionDeletion'),
    'privacy-off must not delete session files',
  );
  need(
    /delete \(filtered as any\)\.sessions/.test(privacyBlock)
      && /writeJson\(storeFile, filtered, true\)/.test(privacyBlock),
    'privacy-off must drop the sessions key and write the stripped index, not {"sessions":[]}',
  );

  const backup = await bundleImport(path.join(root, 'electron/storeBackup.ts'), scratch, 'storeBackup');
  const mergeMod = await bundleImport(path.join(root, 'electron/sessionIndexMerge.ts'), scratch, 'sessionIndexMerge');
  const { isSuspiciousShrink, backupStoreIndex } = backup;
  const { mergeSessionStoreDelta } = mergeMod;
  const pieces = { errorClass, shrinkIf, catchBlock, privacyBlock };

  need(isSuspiciousShrink(17, 0, 17) === true, 'isSuspiciousShrink(17, 0, 17) must be true (live 17-to-0 loss)');
  need(isSuspiciousShrink(17, 16, 1) === false, 'isSuspiciousShrink(17, 16, 1) must stay false (one delete)');
  need(isSuspiciousShrink(17, 17, 0) === false, 'isSuspiciousShrink(17, 17, 0) must stay false (archive / no vanish)');
  need(isSuspiciousShrink(0, 0, 0) === false, 'isSuspiciousShrink(0, 0, 0) must stay false (new empty store)');

  const errorMod = await compileFn(`
class SessionPersistenceError extends Error {
  constructor(code, message) { super(message); this.name = 'SessionPersistenceError'; this.code = code; }
}
${errorClass}
export { SessionPersistenceError, SuspiciousStoreShrinkError };
`, scratch, 'shrink-error');
  const unexplained = makeSessions(17).map((session) => session.id);
  const constructed = new errorMod.SuspiciousStoreShrinkError(17, 0, unexplained);
  need(constructed instanceof errorMod.SessionPersistenceError,
    'SuspiciousStoreShrinkError must remain a typed SessionPersistenceError');
  need(constructed.code === 'SUSPICIOUS_STORE_SHRINK', 'SuspiciousStoreShrinkError.code must be SUSPICIOUS_STORE_SHRINK');
  need(constructed.prevCount === 17 && constructed.nextCount === 0, 'error must carry the 17-to-0 counts');
  need(constructed.unexplainedIds.length === 17, 'error must name every unexplained vanished id');

  const seventeen = makeSessions(17);
  const emptyMerge = mergeSessionStoreDelta({ sessions: seventeen }, { sessions: [] }, { allDirty: true });
  need(emptyMerge.store.sessions.length === 0, 'allDirty empty incoming must produce sessions=[]');
  need(emptyMerge.removedIds.length === 17, 'allDirty empty incoming must mark all 17 sessions removed');
  need(
    JSON.stringify({ sessions: emptyMerge.store.sessions }) === LIVE_EMPTY_STORE,
    'unstopped 17-to-0 persist would write the live 15-byte {"sessions":[]} artifact',
  );

  const archived = makeSessions(17, 's03');
  need(countVanished(seventeen, archived) === 0, 'archiving one session must not increment deletedCount');
  need(countVanished(seventeen, seventeen.slice(0, 16)) === 1, 'deleting one session must increment deletedCount by 1');
  need(collectVanishedIds(seventeen, []).length === 17, '17-to-0 must vanish all 17 ids');

  const mass = await runPersistScenario({
    label: 'mass-17-to-0',
    prevSessions: seventeen,
    incomingSessions: [],
    privacyOff: false,
    meta: {},
    pieces,
    isSuspiciousShrink,
    mergeSessionStoreDelta,
    backupStoreIndex,
    scratch,
  });
  need(mass.suspicious === true, '17-to-0 persist must classify as suspicious shrink');
  need(mass.refused === true, 'suspicious 17-to-0 shrink must be refused by the extracted store:set shrink-if');
  need(mass.gateWrites.length === 0, 'shrink refusal must not write store.json from inside the gate');
  need(mass.gateRemoves.length === 0, 'shrink refusal must not delete session files from inside the gate');
  need(Array.isArray(mass.storeJson?.sessions) && mass.storeJson.sessions.length === 17,
    'refused 17-to-0 must leave the durable 17-session index on disk');
  need(mass.jsonl.length === 17, 'refused 17-to-0 must not delete session JSONL files');
  need(mass.storeBytes !== LIVE_EMPTY_STORE_BYTES && mass.storeRaw !== LIVE_EMPTY_STORE,
    'refused 17-to-0 must not land the 15-byte {"sessions":[]} store');
  need(mass.backups.includes('rescue'), 'refused 17-to-0 must still keep a rescue backup');

  const oneDelete = await runPersistScenario({
    label: 'one-delete',
    prevSessions: seventeen,
    incomingSessions: seventeen.slice(0, 16),
    privacyOff: false,
    meta: { removedIds: ['s16'] },
    pieces,
    isSuspiciousShrink,
    mergeSessionStoreDelta,
    backupStoreIndex,
    scratch,
  });
  need(oneDelete.suspicious === false, 'one-session deletion must not be a suspicious shrink');
  need(oneDelete.refused === false, 'one-session deletion must remain allowed');
  need(oneDelete.storeJson?.sessions?.length === 16, 'one-session deletion must persist the remaining 16');
  need(oneDelete.jsonl.length === 16 && !oneDelete.jsonl.includes('s16.jsonl'),
    'one-session deletion must remove only that session JSONL');

  const oneArchive = await runPersistScenario({
    label: 'one-archive',
    prevSessions: seventeen,
    incomingSessions: archived,
    privacyOff: false,
    meta: {},
    pieces,
    isSuspiciousShrink,
    mergeSessionStoreDelta,
    backupStoreIndex,
    scratch,
  });
  need(oneArchive.suspicious === false, 'one-session archive must not be a suspicious shrink');
  need(oneArchive.refused === false, 'one-session archive must remain allowed');
  need(oneArchive.storeJson?.sessions?.length === 17, 'archive must keep all 17 index rows');
  need(oneArchive.jsonl.length === 17, 'archive must not delete session JSONL files');
  need(oneArchive.storeJson?.sessions?.some((session) => session.id === 's03' && session.isArchived === true),
    'archive must persist isArchived on the archived session');

  const freshEmpty = await runPersistScenario({
    label: 'fresh-empty',
    prevSessions: [],
    incomingSessions: [],
    privacyOff: false,
    meta: {},
    pieces,
    isSuspiciousShrink,
    mergeSessionStoreDelta,
    backupStoreIndex,
    scratch,
  });
  need(freshEmpty.suspicious === false, 'a genuinely new empty store must not look like a mass shrink');
  need(freshEmpty.refused === false, 'a genuinely new empty store must remain allowed');
  need(freshEmpty.storeRaw === LIVE_EMPTY_STORE && freshEmpty.storeBytes === 15,
    'a genuinely new empty store may write the 15-byte {"sessions":[]} index');

  const privacy = await runPersistScenario({
    label: 'privacy-off',
    prevSessions: seventeen,
    incomingSessions: seventeen,
    privacyOff: true,
    meta: {},
    pieces,
    isSuspiciousShrink,
    mergeSessionStoreDelta,
    backupStoreIndex,
    scratch,
  });
  need(privacy.suspicious === false, 'privacy-off with a live 17-session set is not a shrink');
  need(privacy.refused === false, 'privacy-off persist must remain allowed');
  need(privacy.storeJson && !('sessions' in privacy.storeJson),
    'privacy-off must omit the sessions key instead of writing sessions=[]');
  need(privacy.storeRaw !== LIVE_EMPTY_STORE, 'privacy-off must not write the 15-byte sessions=[] artifact');
  need(privacy.jsonl.length === 17, 'privacy-off must leave existing session JSONL files untouched');

  const mutations = [
    ['shrink gate removed', (text) => text.replace(shrinkIf, '/* mutant: no shrink gate */')],
    ['shrink predicate forced false', (text) => text.replace(
      'if (isSuspiciousShrink(prevCount, nextCount, deletedCount))',
      'if (false && isSuspiciousShrink(prevCount, nextCount, deletedCount))',
    )],
    ['shrink predicate zeroed', (text) => text.replace(
      'isSuspiciousShrink(prevCount, nextCount, deletedCount)',
      'isSuspiciousShrink(0, 0, 0)',
    )],
    ['refusal throw swallowed', (text) => {
      const block = extractBalanced(text, 'if (isSuspiciousShrink(prevCount, nextCount, deletedCount))');
      if (!block) return text;
      return text.replace(block, block
        .replace(/\bthrow new SuspiciousStoreShrinkError\([^;]*\);/g, 'void 0;')
        .replace(/\breturn\b[^;]*;/g, 'void 0;'));
    }],
    ['catch rethrow swallowed', (text) => text.replace(
      'if (error instanceof SessionPersistenceError) throw error;',
      'if (error instanceof SessionPersistenceError) { /* mutant: swallowed */ }',
    )],
    ['refuse then write empty store', (text) => {
      const block = extractBalanced(text, 'if (isSuspiciousShrink(prevCount, nextCount, deletedCount))');
      if (!block) return text;
      const poisoned = block.replace(
        /\bthrow new SuspiciousStoreShrinkError|\breturn\b/,
        'writeJson(storeFile, { sessions: [] }, true); $&',
      );
      return text.replace(block, poisoned);
    }],
  ];

  let mutationsKilled = 0;
  for (const [label, mutate] of mutations) {
    const mutatedHandler = mutate(handler);
    if (mutatedHandler === handler) {
      fails.push(`mutation setup failed: ${label}`);
      continue;
    }
    const mutantPieces = {
      errorClass,
      shrinkIf: extractBalanced(mutatedHandler, 'if (isSuspiciousShrink(prevCount, nextCount, deletedCount))')
        || '/* mutant: shrink-if gone */',
      catchBlock: extractShrinkCatch(mutatedHandler) || catchBlock,
      privacyBlock,
    };
    const mutant = await runPersistScenario({
      label: `mut-${mutationsKilled}`,
      prevSessions: seventeen,
      incomingSessions: [],
      privacyOff: false,
      meta: {},
      pieces: mutantPieces,
      isSuspiciousShrink,
      mergeSessionStoreDelta,
      backupStoreIndex,
      scratch,
    });
    const stillProtected = mutant.refused === true
      && mutant.gateWrites.length === 0
      && mutant.jsonl.length === 17
      && mutant.storeJson?.sessions?.length === 17;
    if (stillProtected) fails.push(`mutation survived: ${label}`);
    else mutationsKilled += 1;
  }
  need(mutationsKilled === mutations.length, `expected ${mutations.length} mutations killed, got ${mutationsKilled}`);
} catch (error) {
  fails.push(`executable mass-shrink oracle threw: ${error instanceof Error ? (error.stack || error.message) : String(error)}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (fails.length) {
  console.error('check-session-mass-shrink-refusal: FAIL');
  for (const fail of fails) console.error('  - ' + fail);
  process.exit(1);
}
console.log('check-session-mass-shrink-refusal: OK (17-to-0 refused before store write/session delete; one-delete/archive/empty/privacy-off allowed; mutations killed)');
