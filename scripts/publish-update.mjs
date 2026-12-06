                                                                                 
                                                                                  
                                                                                      
                                                                                 
  
                                                                                   
                                                                                 
                                                                                  
                                                                                      
  
                                                                               
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isPathInside } from './lib/atomic-release.mjs';
import {
  ReleaseTransactionError,
  acquireReleaseLock,
  beginReleaseTransaction,
  closeOutStagedReleaseTransaction,
  completeReleaseTransaction,
  markReleaseTransactionBuilding,
  markReleaseTransactionBuilt,
  markReleaseTransactionLedgerProjected,
  markReleaseTransactionSmoked,
  markReleaseTransactionTreeCommitted,
  markReleaseTransactionVersioned,
  promoteReleaseTransaction,
  readActiveReleaseJournal,
  recoverReleaseTransaction,
  releaseReleaseLock,
  releaseTransactionPaths,
  rollBackPartialReleaseTransaction,
  runReleaseTransactionFixtureCli,
  updateReleaseLock,
} from './lib/release-transaction.mjs';
import { MEMORY_STATUS_PATHS, syncMemoryHeaders } from './sync-memory-headers.mjs';
import { runShipScoreWithReceipt } from './ship-score.mjs';
import { digestOutputTree } from './lib/publish-receipt.mjs';
import {
  createPackagedSmokeLaunchTree,
  prunePackagedSmokeLaunchTrees,
  removePackagedSmokeLaunchTree,
} from './lib/packaged-smoke-launch-tree.mjs';
import { RELEASE_DETAIL_FALLBACK, generateReleaseHistory, parseReleaseHistory } from './release-history.mjs';
import {
  AUTHORITY_RECORD_PATH,
  AUTHORITY_TRANSITIONS_PATH,
  buildAuthorityRecord,
  readAuthorityRecord,
  sameAuthorityState,
  toCdtTimestamp,
  unknownInstalled,
  writeAuthorityRecord,
} from './lib/authority-record.mjs';

                                                                                                    
function safeGitBranch(cwd) {
  try {
    return String(execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd, encoding: 'utf8', windowsHide: true,
    })).trim() || null;
  } catch { return null; }
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const args = process.argv.slice(2);
const has = (f) => args.includes('--' + f);
const get = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : undefined; };

function emitPublishProgress(event) {
  console.log(`PUBLISH_PROGRESS ${JSON.stringify(event)}`);
}

const PERSISTENT_LAUNCH_SURFACE_SETTLE_MS = 25_000;
const NATIVE_COOKIE_HOST_REGISTRY_KEY = 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\io.github.nahldi.apex.cookie_import';

                                                                              
                                                                                
function repairDurableLauncherShortcut(file) {
  try {
    const launcherRoot = path.join(process.env.LOCALAPPDATA || '', 'ApexBootstrap', 'prod');
    if (!fs.existsSync(launcherRoot)) return false;
    const versions = fs.readdirSync(launcherRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('v1-'))
      .map((entry) => path.join(launcherRoot, entry.name));
    let newestVbs = null;
    let newestMtime = 0;
    for (const dir of versions) {
      for (const name of fs.readdirSync(dir)) {
        if (!/^launch-[0-9a-f]+\.vbs$/i.test(name)) continue;
        const full = path.join(dir, name);
        const mtime = fs.statSync(full).mtimeMs;
        if (mtime > newestMtime) { newestMtime = mtime; newestVbs = full; }
      }
    }
    if (!newestVbs) return false;
    const wscript = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
    const exe = path.join(root, 'release', 'prod', 'Apex-win32-x64', 'Apex.exe');
    const command = [
      '$ws = New-Object -ComObject WScript.Shell',
      `$lnk = $ws.CreateShortcut('${file.replace(/'/g, "''")}')`,
      `$lnk.TargetPath = '${wscript.replace(/'/g, "''")}'`,
      `$lnk.Arguments = '"${newestVbs.replace(/'/g, "''")}"'`,
      `$lnk.WorkingDirectory = '${path.dirname(newestVbs).replace(/'/g, "''")}'`,
      `$lnk.IconLocation = '${exe.replace(/'/g, "''")},0'`,
      '$lnk.WindowStyle = 7',
      '$lnk.Save()',
    ].join('; ');
    const result = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8', windowsHide: true, timeout: 15_000,
    });
    void result;
    return true;
  } catch {
    return false;
  }
}

function readWindowsShortcut(file) {
  const encodedPath = Buffer.from(path.resolve(file), 'utf16le').toString('base64');
  const command = [
    `$p=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encodedPath}'))`,
    '$s=(New-Object -ComObject WScript.Shell).CreateShortcut($p)',
    '[PSCustomObject]@{target=[string]$s.TargetPath;arguments=[string]$s.Arguments}|ConvertTo-Json -Compress',
  ].join(';');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
  });
  return JSON.parse(String(output || '').trim());
}

function readNativeCookieHostRegistry() {
  try {
    const output = execFileSync('reg.exe', ['QUERY', NATIVE_COOKIE_HOST_REGISTRY_KEY, '/ve'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
    });
    const valueLine = String(output || '').split(/\r?\n/).find((line) => /\sREG_SZ\s/.test(line));
    const valueMatch = valueLine?.match(/\sREG_SZ\s+(.+?)\s*$/);
    if (!valueMatch) throw new Error('persistent Chrome native-host registry value is malformed');
    const manifestPath = path.resolve(valueMatch[1].trim());
    const manifestInfo = fs.lstatSync(manifestPath);
    if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) {
      throw new Error(`persistent Chrome native-host manifest is not plain: ${manifestPath}`);
    }
    const manifestBytes = fs.readFileSync(manifestPath);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    if (manifest?.name !== 'io.github.nahldi.apex.cookie_import') {
      throw new Error('persistent Chrome native-host manifest has the wrong name');
    }
    const executablePath = path.resolve(String(manifest?.path || ''));
    const executableInfo = fs.lstatSync(executablePath);
    if (!executableInfo.isFile() || executableInfo.isSymbolicLink()
      || path.basename(executablePath).toLowerCase() !== 'apex.exe'
      || /[\\/]release[\\/]staged[\\/]|[\\/]apex-publish-smoke-/i.test(executablePath)
      || /[\\/]apex-publish-smoke-/i.test(manifestPath)) {
      throw new Error(`persistent Chrome native-host executable is not installed production Apex: ${executablePath}`);
    }
    return Object.freeze({
      path: `registry:${NATIVE_COOKIE_HOST_REGISTRY_KEY}`,
      exists: true,
      manifestPath,
      manifestSha256: crypto.createHash('sha256').update(manifestBytes).digest('hex'),
      executablePath,
    });
  } catch (error) {
    if (Number(error?.status) === 1) {
      return Object.freeze({ path: `registry:${NATIVE_COOKIE_HOST_REGISTRY_KEY}`, exists: false });
    }
    throw error;
  }
}

function snapshotPersistentLaunchSurface() {
  if (process.platform !== 'win32') return Object.freeze([]);
  const entries = [];
  const files = [
    path.join(process.env.USERPROFILE || os.homedir(), 'Desktop', 'Apex.lnk'),
    path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Apex.lnk'),
  ];
  const launcherRoot = path.join(process.env.LOCALAPPDATA || '', 'ApexBootstrap', 'prod');
  if (launcherRoot && fs.existsSync(launcherRoot)) {
    const pending = [launcherRoot];
    let totalBytes = 0;
    while (pending.length > 0) {
      const current = pending.pop();
      const info = fs.lstatSync(current);
      if (info.isSymbolicLink()) throw new Error(`persistent launcher surface contains a reparse entry: ${current}`);
      if (info.isDirectory()) {
        for (const name of fs.readdirSync(current).sort().reverse()) pending.push(path.join(current, name));
        continue;
      }
      if (!info.isFile()) throw new Error(`persistent launcher surface contains an unsupported entry: ${current}`);
      files.push(current);
      totalBytes += info.size;
      if (files.length > 512 || totalBytes > 32 * 1024 * 1024) {
        throw new Error('persistent launcher surface exceeds its bounded snapshot');
      }
    }
  }
  for (const file of [...new Set(files)].sort()) {
    if (!fs.existsSync(file)) {
      entries.push({ path: file, exists: false });
      continue;
    }
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error(`persistent launch file is not plain: ${file}`);
    let shortcut = file.toLowerCase().endsWith('.lnk') ? readWindowsShortcut(file) : null;
    if (shortcut && path.basename(String(shortcut.target || '')).toLowerCase() !== 'wscript.exe') {
                                                                           
                                                                         
                                                                         
                                 

      const repaired = repairDurableLauncherShortcut(file);
      if (repaired) {
        console.warn(`launch-surface: repaired ${file} (was ${shortcut.target || 'missing'}) -> durable launcher`);
        shortcut = readWindowsShortcut(file);
      }
      if (path.basename(String(shortcut?.target || '')).toLowerCase() !== 'wscript.exe') {
        throw new Error(`persistent Apex shortcut does not target the durable launcher: ${file} -> ${shortcut?.target || 'missing'}`);
      }
    }
    entries.push({
      path: file,
      exists: true,
      size: info.size,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
      ...(shortcut ? { shortcut } : {}),
    });
  }
  entries.push(readNativeCookieHostRegistry());
  return Object.freeze(entries);
}

async function assertPersistentLaunchSurfaceStable(before) {
  const beforeByPath = new Map(before.map((entry) => [entry.path, entry]));
  const deadline = Date.now() + PERSISTENT_LAUNCH_SURFACE_SETTLE_MS;
  do {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const after = snapshotPersistentLaunchSurface();
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      const afterByPath = new Map(after.map((entry) => [entry.path, entry]));
      const changedPath = [...new Set([...beforeByPath.keys(), ...afterByPath.keys()])]
        .find((entryPath) => JSON.stringify(beforeByPath.get(entryPath)) !== JSON.stringify(afterByPath.get(entryPath)));
      throw new Error(`packaged smoke mutated persistent launch surface ${changedPath || 'unknown'}: ${JSON.stringify({
        before: changedPath ? beforeByPath.get(changedPath) || null : null,
        after: changedPath ? afterByPath.get(changedPath) || null : null,
      })}`);
    }
  } while (Date.now() < deadline);
}

                                                                           
                                                                                
                                                       
const transactionTestRoot = get('transaction-test-root');
if (transactionTestRoot) {
  const code = await runReleaseTransactionFixtureCli({
    releaseRoot: path.resolve(transactionTestRoot),
    action: get('transaction-test-action'),
    holdMs: get('transaction-test-hold-ms'),
    crashAfter: get('transaction-test-crash-after'),
  });
  process.exit(code);
}
const releaseRoot = path.resolve(get('release-root') || process.env.APEX_RELEASE_ROOT || path.join(root, 'release'));

                                                                              
                                                                            
if (has('no-commit') && !has('no-bump')) {
  console.error('--no-commit requires --no-bump and a completely clean tree; refusing to create bytes that HEAD does not describe.');
  process.exit(64);
}

                                                                                    
                                                                                      
function bumpVersion(current, level = 'patch') {
  let [maj, min, pat] = String(current).split('.').map((x) => parseInt(x, 10) || 0);
  if (level === 'major') { maj += 1; min = 0; pat = 0; }
  else if (level === 'minor') { min += 1; pat = 0; }
  else { pat += 1; }
  if (pat > 9) { min += Math.floor(pat / 10); pat = pat % 10; }
  if (min > 9) { maj += Math.floor(min / 10); min = min % 10; }
  return `${maj}.${min}.${pat}`;
}

                               
export const RELEASE_NOTES_MAX_CHARS = 12_000;
const RELEASE_CDT_OFFSET_MS = 5 * 60 * 60 * 1000;
const RELEASE_NOTES_SECURITY =
  '## Security\n\n' +
  'Apex stores credentials encrypted with the OS keychain, keeps sessions local by default, ' +
  'stages and hash-verifies updates before install, and sends no telemetry.';

export function releaseCdtDate(value = new Date()) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(time)) throw new Error('invalid release CDT date input');
  return new Date(time - RELEASE_CDT_OFFSET_MS).toISOString().slice(0, 10);
}

export function composeReleaseNotes(version, ledgerText, isoDate = releaseCdtDate()) {
  const fallback = () => {
    return 'Apex prod v' + version;
  };
  try {
    const normalized = String(ledgerText || '').replace(/\r\n/g, '\n');
    const escapedVersion = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const heading = new RegExp('^## v' + escapedVersion + ' \\([^\\n)]*\\)[^\\n]*$', 'm');
    const match = heading.exec(normalized);
    if (!match || typeof match.index !== 'number') return fallback();

    const bodyStart = match.index + match[0].length;
    const remainder = normalized.slice(bodyStart).replace(/^\n/, '');
    const nextHeading = remainder.search(/^## /m);
    const entryBody = (nextHeading >= 0 ? remainder.slice(0, nextHeading) : remainder).trim();
    if (!entryBody) return fallback();

    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))
      ? String(isoDate)
      : releaseCdtDate();
    const prefix = `# Apex v${version} - ${date}\n\n## Changes`;
    const suffix = `\n\n${RELEASE_NOTES_SECURITY}`;
    const bodyBudget = Math.max(0, RELEASE_NOTES_MAX_CHARS - prefix.length - suffix.length - 2);
    const boundedBody = entryBody.length > bodyBudget
      ? entryBody.slice(0, Math.max(0, bodyBudget - 1)).trimEnd() + '…'
      : entryBody;
    return `${prefix}\n\n${boundedBody}${suffix}`.slice(0, RELEASE_NOTES_MAX_CHARS);
  } catch {
    return fallback();
  }
}
                             

function releaseHasMeaningfulPublicNotes(release) {
  return Boolean(release?.categories?.some((category) => category.items?.some((item) => (
    item !== RELEASE_DETAIL_FALLBACK && /[\p{L}\p{N}]/u.test(String(item || ''))
  ))));
}

function notesPayloadIsMeaningful(version, notes) {
  const normalized = String(notes || '').replace(/\r\n/g, '\n').trim();
  const words = normalized.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (normalized.length < 40 || words.length < 6 || normalized.startsWith('--')) return false;
  const escaped = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`^(?:#?\\s*)?(?:apex(?:\\s+prod)?\\s+)?v?${escaped}(?:\\s*[-—]\\s*\\d{4}-\\d{2}-\\d{2})?[.!]?$`, 'i').test(normalized)) return false;
  const parsed = parseReleaseHistory('', { currentVersion: version, pending: { version, notes: normalized } });
  return releaseHasMeaningfulPublicNotes(parsed.releases.find((release) => release.version === version));
}

function defaultReleaseNotes(version) {
  const ledgerText = fs.readFileSync(path.join(root, 'ROADMAP-DONE.md'), 'utf8');
  const parsed = parseReleaseHistory(ledgerText, { currentVersion: version });
  const release = parsed.releases.find((candidate) => candidate.version === version);
  if (!releaseHasMeaningfulPublicNotes(release)) {
    throw new Error(`ROADMAP-DONE.md v${version} needs meaningful public release notes`);
  }
  const prefix = `# Apex v${version} - ${releaseCdtDate()}\n\n`;
  const suffix = `\n\n${RELEASE_NOTES_SECURITY}`;
  const lines = [];
  for (const category of release.categories) {
    lines.push(`## ${category.name}`, '');
    for (const item of category.items) lines.push(`- ${item}`);
    lines.push('');
  }
  const body = lines.join('\n').trim();
  const budget = Math.max(0, RELEASE_NOTES_MAX_CHARS - prefix.length - suffix.length);
  return `${prefix}${body.slice(0, budget).trimEnd()}${suffix}`.slice(0, RELEASE_NOTES_MAX_CHARS);
}

                                                                               
                                                                          
function rawIndexForNormIndex(raw, norm, normIndex) {
  if (raw === norm) return normIndex;
  const targetLine = norm.slice(0, normIndex).split('\n').length - 1;
  let rawIndex = 0;
  for (let line = 0; line < targetLine; line += 1) {
    const newline = raw.indexOf('\n', rawIndex);
    if (newline < 0) return raw.length;
    rawIndex = newline + 1;
  }
  return rawIndex;
}

                                                                           
                                                                                
                                                                        
function atomicWriteLedger(ledgerPath, out) {
  const stat = fs.statSync(ledgerPath);
  const tempPath = path.join(
    path.dirname(ledgerPath),
    `.${path.basename(ledgerPath)}.${process.pid}.${Date.now()}.tmp`,
  );
  let fd;
  try {
    fd = fs.openSync(tempPath, 'wx', stat.mode);
    fs.writeFileSync(fd, out, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    if (process.env.APEX_TEST_LEDGER_FAIL_BEFORE_RENAME === '1') {
      throw new Error('injected ledger failure before atomic rename');
    }
    fs.renameSync(tempPath, ledgerPath);
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {                           }
    }
    try { fs.unlinkSync(tempPath); } catch (cleanupError) {
      if (cleanupError?.code !== 'ENOENT') {
        console.warn(`ledger: temp cleanup failed (${cleanupError?.message || cleanupError})`);
      }
    }
    throw error;
  }
}

function receiptValue(value) {
  const normalized = String(value ?? '').trim().replace(/`/g, "'");
  return normalized || 'unavailable';
}

function publicationReceiptProjection(receipts = {}) {
  const verification = receipts.verificationReceipt || null;
  const build = receipts.buildReceipt || null;
  const smoke = receipts.smokeArtifactReceipt || null;
  const continuity = receipts.crashContinuityReceipt || smoke?.crashContinuityReceipt || null;
  const hasVerifier = Boolean(
    verification?.receiptId
    && /^[0-9a-f]{64}$/i.test(String(verification?.receiptDigest || ''))
    && /^[0-9a-f]{64}$/i.test(String(verification?.inputDigest || ''))
    && /^ship-score:\d+\.\d{2}:[0-9a-f]{16}$/i.test(String(receipts.guardReceipt || '')),
  );
  const hasBuild = Boolean(
    build?.receiptId
    && /^[0-9a-f]{64}$/i.test(String(build?.receiptDigest || ''))
    && /^[0-9a-f]{64}$/i.test(String(build?.inputDigest || ''))
    && /^[0-9a-f]{64}$/i.test(String(build?.outputDigest || ''))
    && /^[0-9a-f]{64}$/i.test(String(build?.artifactDigest || ''))
    && build?.packageExecutionCount === 1,
  );
  const hasSmoke = Boolean(
    smoke?.status === 'passed'
    && /^[0-9a-f]{64}$/i.test(String(smoke?.artifactDigest || ''))
    && smoke.artifactDigest === build?.artifactDigest
    && /^[0-9a-f]{64}$/i.test(String(continuity?.receiptDigest || '')),
  );
  const hasTransaction = Boolean(
    receipts.transactionId
    && /^[0-9a-f]{40}$/i.test(String(receipts.sourceCommit || ''))
    && /^[0-9a-f]{64}$/i.test(String(receipts.pointerDigest || '')),
  );
  const receipt = `- Release evidence: published from release commit \`${receiptValue(receipts.sourceCommit)}\`; notes were sourced from this pre-recorded entry.`;
  const statusLine = hasVerifier && hasBuild && hasSmoke && hasTransaction
    ? '- Status: PUBLISHED. Publication receipts are recorded below.'
    : '- Status: PUBLISHED. Detailed publication receipts were incomplete at ledger closeout; only the available facts below are recorded.';
  const lines = [
    '<!-- APEX:PUBLICATION-RECEIPTS START -->',
    receipt,
    `- Release transaction: id \`${receiptValue(receipts.transactionId)}\`; source commit \`${receiptValue(receipts.sourceCommit)}\`; pointer digest \`${receiptValue(receipts.pointerDigest)}\`.`,
  ];
  if (verification) {
    lines.push(
      `- Verification receipt: guard \`${receiptValue(receipts.guardReceipt)}\`; id \`${receiptValue(verification.receiptId)}\`; digest \`${receiptValue(verification.receiptDigest)}\`; input \`${receiptValue(verification.inputDigest)}\`; cache hit \`${verification.cacheHit === true ? 'yes' : 'no'}\`.`,
    );
  } else {
    lines.push(`- Verification receipt: not recorded; guard \`${receiptValue(receipts.guardReceipt)}\`.`);
  }
  if (build) {
    lines.push(
      `- Build receipt: id \`${receiptValue(build.receiptId)}\`; digest \`${receiptValue(build.receiptDigest)}\`; input \`${receiptValue(build.inputDigest)}\`; output \`${receiptValue(build.outputDigest)}\`; cache hit \`${build.cacheHit === true ? 'yes' : 'no'}\`; package executions \`${receiptValue(build.packageExecutionCount)}\`.`,
    );
  } else {
    lines.push('- Build receipt: not recorded.');
  }
  if (smoke || receipts.smokeReceipt) {
    lines.push(
      `- Smoke receipt: \`${receiptValue(receipts.smokeReceipt || smoke?.detail)}\`; status \`${receiptValue(smoke?.status)}\`; artifact digest \`${receiptValue(smoke?.artifactDigest || build?.artifactDigest)}\`; continuity digest \`${receiptValue(continuity?.receiptDigest)}\`.`,
    );
  } else {
    lines.push('- Smoke receipt: not recorded.');
  }
  lines.push('<!-- APEX:PUBLICATION-RECEIPTS END -->');
  return { statusLine, block: lines.join('\n') };
}

function publicationReceiptsFromJournal(journal) {
  const pointerEvent = [...(journal?.events || [])].reverse().find((event) => event?.state === 'pointer_promoted');
  return {
    transactionId: journal?.transactionId || null,
    sourceCommit: journal?.sourceCommit || null,
    pointerDigest: pointerEvent?.details?.newPointerDigest || null,
    guardReceipt: journal?.guardReceipt || null,
    verificationReceipt: journal?.verificationReceipt || null,
    buildReceipt: journal?.buildReceipt || null,
    smokeReceipt: journal?.smokeReceipt || null,
    smokeArtifactReceipt: journal?.smokeArtifactReceipt || null,
    crashContinuityReceipt: journal?.crashContinuityReceipt || null,
  };
}

                                                                                  
                                                                           
function recordInLedger(version, notes, root, publicationReceipts = {}) {
  const ledgerPath = path.join(root, 'ROADMAP-DONE.md');
  if (!fs.existsSync(ledgerPath)) {
    console.warn('ledger: ROADMAP-DONE.md missing; skipped');
    return false;
  }

  const raw = fs.readFileSync(ledgerPath, 'utf8');
  const norm = raw.replace(/\r\n/g, '\n');
  const escapedVersion = String(version).replace(/\./g, '\\.');
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  let sha = '';
  let releaseSubject = '';
  try {
    sha = execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf8' }).trim();
    releaseSubject = execSync('git log -1 --pretty=%s', { cwd: root, encoding: 'utf8' }).trim();
  } catch {
                                                                                    
  }

  const existing = new RegExp(`^##[^\\n]*\\bv${escapedVersion}\\b[^\\n]*`, 'm').exec(raw);
  if (existing && typeof existing.index === 'number') {
    const remainder = raw.slice(existing.index + existing[0].length);
    const next = remainder.search(/^## /m);
    const end = next >= 0 ? existing.index + existing[0].length + next : raw.length;
    const currentEntry = raw.slice(existing.index, end);
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const projectedReceipts = publicationReceiptProjection({
      sourceCommit: sha || null,
      ...publicationReceipts,
    });
    const receiptPattern = /^- Release evidence: published from release commit `[^`]+`; notes were sourced from this pre-recorded entry\.$/m;
    const receiptBlockPattern = /<!-- APEX:PUBLICATION-RECEIPTS START -->[\s\S]*?<!-- APEX:PUBLICATION-RECEIPTS END -->/m;
    let finalized = currentEntry.replace(/^- Pending publication:/m, '- Completed:');
                                                                                 
                                                                                  
                                                                            
                                                                                 
                                                                                
                                                                              
                                                                                 
                                                       
                                                                                  
                                                                                
                                                                              
                                                                               
                                                                               
                                                
    finalized = finalized.replace(
      /^- Status: (?:verified, pending publish|PENDING PUBLICATION)\.[^\n]*$/m,
      projectedReceipts.statusLine,
    );
    if (/^- Status: PUBLISHED\.[^\n]*$/m.test(finalized)) {
      finalized = finalized.replace(/^- Status: PUBLISHED\.[^\n]*$/m, projectedReceipts.statusLine);
    }
    finalized = finalized.replace(receiptBlockPattern, '').replace(receiptPattern, '').trimEnd();
    finalized += eol + projectedReceipts.block.replace(/\n/g, eol) + eol + eol;
    if (finalized === currentEntry) {
      console.log(`ledger: v${version} already finalized; skipped`);
      return false;
    }
    atomicWriteLedger(ledgerPath, raw.slice(0, existing.index) + finalized + raw.slice(end));
    console.log(`ledger: finalized pre-recorded v${version} in ROADMAP-DONE.md`);
    return true;
  }

  const releasePrefix = new RegExp(`^release: v${escapedVersion}(?:\\s+-\\s+(.+))?$`);
  const subjectNotes = releaseSubject.match(releasePrefix)?.[1];
  const safeNotes = String(subjectNotes || notes || `Apex prod v${version}`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  const projectedReceipts = publicationReceiptProjection({
    sourceCommit: sha || null,
    ...publicationReceipts,
  });
  const entry =
    `## v${version} (${date}) - ${safeNotes}\n` +
    `- Auto-recorded at publish (scripts/publish-update.mjs). Notes: "${safeNotes}".\n` +
    projectedReceipts.statusLine + '\n' +
    projectedReceipts.block + '\n\n';

  const heading = norm.match(/^## /m);
  let out;
  if (heading && typeof heading.index === 'number') {
    const index = rawIndexForNormIndex(raw, norm, heading.index);
    out = raw.slice(0, index) + entry + raw.slice(index);
  } else {
    out = raw + (raw.endsWith('\n') ? '' : '\n') + '\n' + entry;
  }
  atomicWriteLedger(ledgerPath, out);
  console.log(`ledger: recorded v${version} in ROADMAP-DONE.md`);
  return true;
}

const RELEASE_HISTORY_GENERATED_PATHS = ['CHANGELOG.md', 'build/generated/release-history.json'];
                                                                              
                                                                           
                                                                                 
                                                                                 
                                                                           
const AUTHORITY_GENERATED_PATHS = [
  AUTHORITY_RECORD_PATH.split(path.sep).join('/'),
  AUTHORITY_TRANSITIONS_PATH.split(path.sep).join('/'),
];
const RELEASE_GENERATED_PATHS = [
  'package.json',
  'package-lock.json',
  ...MEMORY_STATUS_PATHS,
  ...RELEASE_HISTORY_GENERATED_PATHS,
  ...AUTHORITY_GENERATED_PATHS,
];

function gitPathList(rootDir, gitArgs) {
  const out = execFileSync('git', [...gitArgs, '-z'], { cwd: rootDir, encoding: 'utf8' });
  return out.split('\0').filter(Boolean).map((value) => value.replace(/\\/g, '/').replace(/^\.\//, ''));
}

function gitHead(rootDir) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim();
}

function trackedExistingPaths(rootDir, candidates) {
  const tracked = new Set(gitPathList(rootDir, ['ls-files']));
  return candidates
    .map((value) => String(value || '').replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter((value) => tracked.has(value) && fs.existsSync(path.join(rootDir, value)));
}

                                                                              
                                                                                
                                                                                 
function isRuntimeAffectingReleasePath(relativePath) {
  const normalized = String(relativePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const lower = normalized.toLowerCase();
  if (!lower.endsWith('.md')) return true;
  const base = path.posix.basename(lower);
  if (['agents.md', 'claude.md', 'codex.md', 'rules.md'].includes(base)) return true;
  if (!lower.includes('/') || lower.startsWith('docs/') || lower.startsWith('handoff/')) return false;
  return true;
}

function runtimeDirtyOutsideIndex(rootDir, generatedPaths = RELEASE_GENERATED_PATHS) {
  const generated = new Set(generatedPaths.map((value) => value.replace(/\\/g, '/')));
  const unstaged = gitPathList(rootDir, ['diff', '--name-only', '--diff-filter=ACDMRTUXB']);
  const untracked = gitPathList(rootDir, ['ls-files', '--others', '--exclude-standard']);
  return [...new Set([...unstaged, ...untracked])]
    .filter((value) => !generated.has(value) && isRuntimeAffectingReleasePath(value))
    .sort();
}

function assertNoRuntimeDirtyOutsideIndex(rootDir, generatedPaths = RELEASE_GENERATED_PATHS) {
  const dirty = runtimeDirtyOutsideIndex(rootDir, generatedPaths);
  if (dirty.length) {
    throw new Error(
      `unstaged/untracked runtime-affecting paths are outside the reviewed release index:\n${dirty.map((value) => `  - ${value}`).join('\n')}\n` +
      'Stage the reviewed release set explicitly, or preserve/remove those paths before publishing.',
    );
  }
}

function assertCompletelyClean(rootDir) {
  const status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  if (status) throw new Error('--no-commit requires a completely clean index and working tree');
}

function assertEmptyReleaseIndex(rootDir) {
  const staged = gitPathList(rootDir, ['diff', '--cached', '--name-only', '--diff-filter=ACDMRTUXB']);
  if (staged.length) {
    throw new Error(
      `release index changed outside the publisher-owned commit:\n${staged.map((value) => `  - ${value}`).join('\n')}\n` +
      'Refusing artifact provenance because HEAD no longer describes the complete staged runtime state.',
    );
  }
}

function isGitPathDirty(rootDir, relativePath) {
  return execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all', '--', relativePath], {
    cwd: rootDir,
    encoding: 'utf8',
  }).trim().length > 0;
}

function assertMemoryHeaderVersions(rootDir, version) {
  for (const name of ['CLAUDE.md', 'AGENTS.md', 'CODEX.md']) {
    const file = path.join(rootDir, name);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const block = text.match(/<!-- APEX:CURRENT-HEAD START -->[\s\S]*?<!-- APEX:CURRENT-HEAD END -->/)?.[0] || '';
    if (!new RegExp(`CURRENT SHIPPED HEAD = v${String(version).replace(/\./g, '\\.')}(?:\\*\\*|\\b)`).test(block)) {
      throw new Error(`--no-commit requires ${name} to already name v${version}`);
    }
  }
}

function stageGeneratedReleasePaths(rootDir) {
  const existing = [...new Set([
    ...trackedExistingPaths(rootDir, RELEASE_GENERATED_PATHS),
                                                                            
                                                                               
                              
    ...[...RELEASE_HISTORY_GENERATED_PATHS, ...AUTHORITY_GENERATED_PATHS]
      .filter((relativePath) => fs.existsSync(path.join(rootDir, relativePath))),
  ])];
  if (existing.length) execFileSync('git', ['add', '--', ...existing], { cwd: rootDir, stdio: 'inherit' });
}

function moveExistingStagingAside(stagingOut) {
  if (!fs.existsSync(stagingOut)) return null;
  const backup = `${stagingOut}.prepublish-${process.pid}-${Date.now()}`;
  fs.renameSync(stagingOut, backup);
  return backup;
}

function restoreFailedPublishOutputs(stagingOut, stagingBackup, prodManifest, previousManifest) {
  try {
    fs.rmSync(stagingOut, { recursive: true, force: true });
    if (stagingBackup) fs.renameSync(stagingBackup, stagingOut);
  } catch (error) {
                                                                                
                                                                                  
    try { fs.rmSync(prodManifest, { force: true }); } catch {}
    console.error(
      `Failed to restore the prior staged artifact (${error?.message || error}). ` +
      `The update manifest was removed; preserved backup=${stagingBackup || 'none'}.`,
    );
    return false;
  }
  try {
    if (previousManifest === null) fs.rmSync(prodManifest, { force: true });
    else {
      fs.mkdirSync(path.dirname(prodManifest), { recursive: true });
      fs.writeFileSync(prodManifest, previousManifest);
    }
  } catch (error) {
    console.error(`Failed to restore the prior update manifest after publish failure (${error?.message || error}).`);
    return false;
  }
  return true;
}

const PROD_TRANSACTION_NAME = /^prod-(\d+\.\d+\.\d+)-([0-9a-f]{7,12})-(\d{13})-([0-9a-f]{12})$/i;
const PROD_TRANSACTION_RETENTION = 2;

function validProdTransaction(dirPath, name, resolvedTransactionsRoot) {
  if (!PROD_TRANSACTION_NAME.test(name)) return null;
  const resolvedDir = path.resolve(dirPath);
  if (path.dirname(resolvedDir) !== resolvedTransactionsRoot || !isPathInside(resolvedTransactionsRoot, resolvedDir)) {
    return null;
  }
  let stat;
  try { stat = fs.lstatSync(resolvedDir); } catch { return null; }
  if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(resolvedDir, 'transaction-manifest.json'), 'utf8'));
    const artifactPath = path.resolve(String(manifest?.artifactPath || ''));
    if (!isPathInside(resolvedDir, artifactPath)) return null;
    const artifactStat = fs.lstatSync(artifactPath);
    if (!artifactStat.isDirectory() || artifactStat.isSymbolicLink()) return null;
    const timestamp = Number(name.match(PROD_TRANSACTION_NAME)?.[3]);
    if (!Number.isSafeInteger(timestamp)) return null;
    return { name, dirPath: resolvedDir, timestamp };
  } catch {
    return null;
  }
}

                                                                                 
                                                                               
function prunePublishedTransactions(transactionsRoot, currentTransactionId) {
  const resolvedTransactionsRoot = path.resolve(transactionsRoot);
  const currentDir = path.resolve(resolvedTransactionsRoot, currentTransactionId);
  const validPrior = [];
  for (const entry of fs.readdirSync(resolvedTransactionsRoot, { withFileTypes: true })) {
    if (entry.name === currentTransactionId) continue;
    const candidate = validProdTransaction(
      path.join(resolvedTransactionsRoot, entry.name),
      entry.name,
      resolvedTransactionsRoot,
    );
    if (candidate) validPrior.push(candidate);
  }
  validPrior.sort((a, b) => b.timestamp - a.timestamp || b.name.localeCompare(a.name));
  const keep = new Set([currentDir, ...validPrior.slice(0, PROD_TRANSACTION_RETENTION - 1).map((item) => item.dirPath)]);
  for (const candidate of validPrior.slice(PROD_TRANSACTION_RETENTION - 1)) {
    if (keep.has(candidate.dirPath) || candidate.dirPath === currentDir) continue;
    try {
      fs.rmSync(candidate.dirPath, { recursive: true });
      console.log(`release retention: pruned ${candidate.name}`);
    } catch (error) {
      console.warn(`release retention: could not prune ${candidate.name} (${error?.message || error})`);
    }
  }
}

                                                                              
                                                  
const ledgerTestRoot = get('ledger-test-root');
if (ledgerTestRoot) {
  const testVersion = get('ledger-test-version');
  const testNotes = get('ledger-test-notes') || `Apex prod v${testVersion}`;
  const testReceiptsPath = get('ledger-test-receipts');
  if (!/^\d+\.\d+\.\d+$/.test(String(testVersion || ''))) {
    console.error('ledger test requires --ledger-test-version X.Y.Z');
    process.exit(64);
  }
  try {
    let testReceipts = {};
    if (testReceiptsPath) {
      const receiptBytes = fs.readFileSync(path.resolve(testReceiptsPath));
      if (receiptBytes.length > 64 * 1024) throw new Error('ledger test receipts exceed 64 KiB');
      testReceipts = JSON.parse(receiptBytes.toString('utf8'));
    }
    recordInLedger(testVersion, testNotes, path.resolve(ledgerTestRoot), testReceipts);
    process.exit(0);
  } catch (error) {
    console.error(`ledger test failed: ${error?.message || error}`);
    process.exit(1);
  }
}

                                                                               
                                                                                  
                                                                                
                                   
let releaseLease;
let releaseRecovery = null;
try {
  releaseLease = acquireReleaseLock({ releaseRoot, phase: 'preflight' });
  if (releaseLease.takeover) {
    console.log(
      `RECOVERY RECEIPT stale lock takeover: prior owner pid=${releaseLease.takeover.priorOwnerPid}, ` +
      `epoch=${releaseLease.takeover.priorEpoch}, ageMs=${releaseLease.takeover.ageMs}`,
    );
  }
  process.once('exit', () => { releaseReleaseLock(releaseLease); });
  updateReleaseLock(releaseLease, 'recovery-check');
  releaseRecovery = recoverReleaseTransaction(releaseRoot, {
    beforeRollForward: (journal) => {
      const currentHead = gitHead(root);
      if (currentHead === journal.sourceCommit) return;
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', journal.sourceCommit, currentHead], {
          cwd: root,
          stdio: 'ignore',
          windowsHide: true,
        });
      } catch {
        throw new ReleaseTransactionError(
          `release recovery source ${journal.sourceCommit} is not an ancestor of current HEAD ${currentHead}; residue preserved`,
          76,
        );
      }
    },
  });
  if (releaseRecovery.action !== 'none') {
    console.log(
      `RECOVERY RECEIPT action=${releaseRecovery.action}, ` +
      `transaction=${releaseRecovery.journal?.transactionId || 'none'}, ` +
      `outcome=${releaseRecovery.receipt?.outcome || 'none'}`,
    );
  }
  if (releaseRecovery.action === 'complete') {
    console.log('Recovered release transaction was already complete; no new version was started.');
    process.exit(0);
  }
} catch (error) {
  const code = error instanceof ReleaseTransactionError ? error.exitCode : 1;
  console.error(`Release transaction preflight FAILED (${error?.message || error}).`);
  process.exit(code);
}

const recoveringBuild = releaseRecovery?.action === 'rolled_back';
const recoveringBuiltArtifact = releaseRecovery?.action === 'validated_built_artifact_preserved';
const recoveringCloseout = releaseRecovery?.action === 'pointer_promoted';
const recoveryJournal = releaseRecovery?.journal || null;

                                                                              
                                                                             
                                                                        
try {
  if (recoveringBuiltArtifact || recoveringCloseout) {
    console.log('Release input preflight: closeout recovery preserves in-flight generated status paths.');
  } else if (has('no-commit')) assertCompletelyClean(root);
  else assertNoRuntimeDirtyOutsideIndex(root, []);
} catch (error) {
  console.error(`Release input preflight FAILED (${error?.message || error}); no version/header files were changed.`);
  process.exit(1);
}
                                                                             
                                                                              
                                                                            
                                                                               
                                                                                
                                                                             
                                                                           
const reviewedIndexTree = (() => {
  try {
    return execFileSync('git', ['write-tree'], { cwd: root, encoding: 'utf8' }).trim();
  } catch (error) {
    console.error(`Release input preflight FAILED (could not bind the reviewed index: ${error?.message || error}).`);
    process.exit(1);
  }
})();

                                                                                
                                                                                 
                                                                            
                                                                                 
                                                                                
                                                                               
                                                                               
  
                                                                            
                                                                                
                        
const reviewedPackageJson = (() => {
  try {
    return JSON.parse(execFileSync('git', ['show', ':package.json'], { cwd: root, encoding: 'utf8' }));
  } catch (error) {
    console.error(`Release input preflight FAILED (could not read the reviewed package.json: ${error?.message || error}).`);
    process.exit(1);
  }
})();

                                                                                     
function assertGeneratedPackageJsonOnlyVersionChanged(stage, expectedVersion) {
  let current;
  try {
    current = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch (error) {
    throw new Error(`could not re-read package.json at ${stage}: ${error?.message || error}`);
  }
  if (String(current.version) !== String(expectedVersion)) {
    throw new Error(`package.json version is ${current.version} but this release is ${expectedVersion} (${stage}).`);
  }
                                                                             
                                                                               
                                                            
  const reviewedKeys = new Set(Object.keys(reviewedPackageJson));
  const currentKeys = new Set(Object.keys(current));
  const drifted = [...new Set([...reviewedKeys, ...currentKeys])].filter((key) => key !== 'version'
    && JSON.stringify(reviewedPackageJson[key]) !== JSON.stringify(current[key]));
  if (drifted.length) {
    throw new Error(
      `package.json changed beyond its version since the release set was reviewed (${stage}).\n` +
      `  drifted keys: ${drifted.join(', ')}\n` +
      'A generated path is staged wholesale at commit time, so an edit here would ship unverified. ' +
      'Re-run the release so the dependency set and guard registrations are the ones that were tested.',
    );
  }
}

                                                                            
function assertReviewedIndexUnchanged(stage) {
  let current = '';
  try {
    current = execFileSync('git', ['write-tree'], { cwd: root, encoding: 'utf8' }).trim();
  } catch (error) {
    throw new Error(`could not re-verify the reviewed index at ${stage}: ${error?.message || error}`);
  }
  if (current !== reviewedIndexTree) {
    throw new Error(
      `the staged release set CHANGED after it was reviewed (${stage}).\n` +
      `  reviewed index tree: ${reviewedIndexTree}\n` +
      `  current index tree:  ${current}\n` +
      'Something was staged after its guards ran. Re-run the release so every committed byte is the byte that was verified.',
    );
  }
}
                                                                           
                                                                                     
                                                                                  
                                                                               
                                           
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
let version = pkg.version || '0.1.0';
const originalVersion = version;
let didBump = false;

function packageLockNamesVersion(candidate, expected) {
  return candidate?.version === expected && candidate?.packages?.['']?.version === expected;
}

export function publicReleaseNotes(value) {
  return String(value || '')
    .replace(
      /^- Status: (?:verified, pending publish|PENDING PUBLICATION)\.[^\n]*(?:\n|$)/gmi,
      '',
    )
    .trim();
}

export function publicReleaseNotesHaveMeaningfulChanges(version, value) {
  const normalized = String(value || '').replace(/\r\n/g, '\n').trim();
  const changes = /^## Changes\s*$\n([\s\S]*?)(?=^##\s|\s*$)/m.exec(normalized);
  if (!changes) return notesPayloadIsMeaningful(version, normalized);
  return changes[1].split('\n').some((line) => {
    const match = /^\s*[-*]\s+(.+?)\s*$/.exec(line);
    return Boolean(match && /[\p{L}\p{N}]/u.test(match[1]));
  });
}

if (!packageLockNamesVersion(lock, version)) {
  console.error(
    `Release input preflight FAILED (package-lock.json versions must equal package.json ${version}); no version/header files were changed.`,
  );
  process.exit(1);
}

const releaseLevel = has('major') ? 'major' : has('minor') ? 'minor' : 'patch';
const targetVersion = (recoveringBuild || recoveringBuiltArtifact || recoveringCloseout)
  ? recoveryJournal.version
  : has('no-bump') ? version : bumpVersion(version, releaseLevel);
if ((recoveringBuild || recoveringBuiltArtifact || recoveringCloseout) && version !== targetVersion) {
  console.error(
    `Release recovery FAILED (package.json is v${version}, journal requires v${targetVersion}); ` +
    'transaction residue was preserved.',
  );
  process.exit(76);
}
let notes;
let publicNotes;
try {
  const canonicalNotes = defaultReleaseNotes(targetVersion);
  const suppliedNotes = get('notes');
  if (suppliedNotes && !notesPayloadIsMeaningful(targetVersion, suppliedNotes)) {
    throw new Error(`--notes for v${targetVersion} must contain meaningful public detail`);
  }
  notes = suppliedNotes || canonicalNotes;
  publicNotes = publicReleaseNotes(notes);
  if (!publicReleaseNotesHaveMeaningfulChanges(targetVersion, publicNotes)) {
    throw new Error(`public release notes for v${targetVersion} have no change detail after removing pre-publication status`);
  }
} catch (error) {
  console.error(`Release notes preflight FAILED (${error?.message || error}); no version/header files were changed.`);
  process.exit(1);
}

let releaseGuardReceipt = 'ship-score:unknown';
let releaseVerificationReceipt = null;
if (recoveringBuild || recoveringBuiltArtifact || recoveringCloseout) {
  releaseGuardReceipt = recoveryJournal.guardReceipt || 'ship-score:recovery-unknown';
  releaseVerificationReceipt = recoveryJournal.verificationReceipt || null;
  console.log('ship-score: recovery reuses the guard receipt captured before the original transaction');
} else if (process.env.APEX_SKIP_SHIP_SCORE === '1') {
  releaseGuardReceipt = 'ship-score:skipped-emergency';
  console.warn('WARNING: ship-score gate SKIPPED via APEX_SKIP_SHIP_SCORE=1. Shipping without the readiness scorecard.');
} else {
  const scored = await runShipScoreWithReceipt({ reviewedIndexTree, onProgress: emitPublishProgress });
  if (!scored.ok) {
    console.error(`\nPublish ABORTED by ship-score gate (score=${scored.score.toFixed(2)}). Fix the FAIL rows above, then re-run. (Emergency override: APEX_SKIP_SHIP_SCORE=1.)`);
    process.exit(1);
  }
  releaseGuardReceipt = `ship-score:${scored.score.toFixed(2)}:${scored.receiptDigest.slice(0, 16)}`;
  releaseVerificationReceipt = {
    receiptId: scored.receiptId,
    receiptDigest: scored.receiptDigest,
    inputDigest: scored.inputDigest,
    cacheHit: scored.cacheHit,
  };
}

if (!has('no-bump') && !recoveringBuild && !recoveringBuiltArtifact && !recoveringCloseout) {
  version = targetVersion;
  pkg.version = version;
  lock.version = version;
  lock.packages[''].version = version;
  didBump = true;
  try {
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  } catch (error) {
    revertVersionBump('version metadata update failed');
    throw error;
  }
  console.log(`Version bumped (${releaseLevel}) -> ` + version);
}

                                                                                  
                                                                                      
                                                                                       
                                                                                   
                                                                              
                                                                                           
function revertVersionBump(reason) {
  if (!didBump) return;
  let packageRestored = false;
  let lockRestored = false;
  try {
    const cur = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (cur.version === originalVersion) {
      packageRestored = true;
    } else if (cur.version !== version) {
      console.error(`Version-bump revert skipped (${reason}): package.json is "${cur.version}", not the bumped "${version}"; another writer changed it; resolve manually.`);
    } else {
      cur.version = originalVersion;
      fs.writeFileSync(pkgPath, JSON.stringify(cur, null, 2) + '\n');
      packageRestored = true;
    }
  } catch (e) {
    console.error(`Version-bump revert FAILED for package.json (${reason}: ${e?.message || e}); reconcile manually.`);
  }
  try {
    const cur = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (packageLockNamesVersion(cur, originalVersion)) {
      lockRestored = true;
    } else if (!packageLockNamesVersion(cur, version)) {
      console.error(`Version-bump revert skipped (${reason}): package-lock.json does not consistently name bumped version "${version}"; another writer changed it; resolve manually.`);
    } else {
      cur.version = originalVersion;
      cur.packages[''].version = originalVersion;
      fs.writeFileSync(lockPath, JSON.stringify(cur, null, 2) + '\n');
      lockRestored = true;
    }
  } catch (e) {
    console.error(`Version-bump revert FAILED for package-lock.json (${reason}: ${e?.message || e}); reconcile manually.`);
  }
  if (packageRestored && lockRestored) {
    console.error(`Reverted version bump ${version} -> ${originalVersion} after post-bump failure (${reason}); package metadata restored.`);
  }
  if (packageRestored) {
                                                                                        
    try { syncMemoryHeaders(root, originalVersion); }
    catch (e) { console.warn(`memory-headers: revert re-sync failed (${e?.message || e}); check:memory-headers-fresh will catch any drift.`); }
    try { generateReleaseHistory({ root, currentVersion: originalVersion }); }
    catch (e) { console.warn(`release-history: revert regeneration failed (${e?.message || e}); check:release-history will catch any drift.`); }
  }
}

                                                                                     
                                                                                  
                                                                                         
                                                                              
                                                                             
try {
  if (recoveringBuild || recoveringBuiltArtifact || recoveringCloseout) {
    console.log(`memory-headers: recovery keeps the committed v${version} release inputs unchanged`);
  } else if (has('no-commit')) {
    assertCompletelyClean(root);
    assertMemoryHeaderVersions(root, version);
    console.log(`memory-headers: clean committed headers already name v${version}`);
  } else {
    const synced = syncMemoryHeaders(root, version);
    console.log(
      synced.changed.length
        ? `memory-headers: set CURRENT SHIPPED HEAD = v${version} in ${synced.changed.join(', ')}`
        : `memory-headers: already at v${version}`,
    );
  }
} catch (e) {
  revertVersionBump('memory-headers sync failed');
  console.error(`memory-headers: sync FAILED (${e?.message || e}); aborting so check:memory-headers-fresh can't ship drift.`);
  process.exit(1);
}

try {
  if (recoveringBuild || recoveringBuiltArtifact || recoveringCloseout) {
    console.log(`release-history: recovery reuses committed v${version} generated history`);
  } else {
    generateReleaseHistory({
      root,
      currentVersion: version,
      pending: { version, notes: publicNotes, date: releaseCdtDate() },
    });
    if (has('no-commit')) assertCompletelyClean(root);
  }
} catch (e) {
  revertVersionBump('release-history generation failed');
  console.error(`release-history: generation FAILED (${e?.message || e}); aborting before commit/package.`);
  process.exit(1);
}
const prodManifest = path.join(releaseRoot, 'prod', 'latest-prod.json');

                                                                               
                                                                                  
                                                                                   
                                                                                    
                                                                                
                                                                                    
                                                                                    
                                                                                
                                                                                    
                                                                         
let didCommit = false;
let releaseCommitSha = null;
let releaseParentSha = null;
if (recoveringBuild || recoveringBuiltArtifact || recoveringCloseout) {
  releaseCommitSha = recoveryJournal.sourceCommit;
  const currentHead = gitHead(root);
  let sourceStillAuthoritative = currentHead === releaseCommitSha;
  if ((recoveringBuiltArtifact || recoveringCloseout) && !sourceStillAuthoritative) {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', releaseCommitSha, currentHead], {
        cwd: root, stdio: 'ignore', windowsHide: true,
      });
      sourceStillAuthoritative = true;
    } catch { sourceStillAuthoritative = false; }
  }
  if (!sourceStillAuthoritative) {
    console.error(
      `Release recovery FAILED (HEAD=${currentHead}, journal source=${releaseCommitSha}); ` +
      'transaction residue was preserved.',
    );
    process.exit(76);
  }
  if (recoveringBuild || recoveringBuiltArtifact) assertEmptyReleaseIndex(root);
  console.log(`Release recovery reuses committed source ${releaseCommitSha.slice(0, 12)} for v${version}.`);
} else if (!has('no-commit')) {
  try {
                                                                                 
                                                                               
    assertNoRuntimeDirtyOutsideIndex(root);
                                                                               
                                                                            
                                                                                
                                                                                 
                                                                          
    assertReviewedIndexUnchanged('release commit');
                                                                               
                                                                               
                                                                  
    assertGeneratedPackageJsonOnlyVersionChanged('release commit', version);
    stageGeneratedReleasePaths(root);
    const staged = gitPathList(root, ['diff', '--cached', '--name-only', '--diff-filter=ACDMRTUXB']);
    if (staged.length) {
      const msg = `release: v${version} - ${notes}`.slice(0, 240);
                                                                              
                                                                         
      releaseParentSha = gitHead(root);
      execFileSync('git', ['commit', '-m', msg], { cwd: root, stdio: 'inherit' });
      didCommit = true;
      releaseCommitSha = gitHead(root);
                                                                            
                                                                         
      assertNoRuntimeDirtyOutsideIndex(root, []);
      assertEmptyReleaseIndex(root);
      console.log(`Release committed -> ${releaseCommitSha.slice(0, 12)} (artifact sourceCommit will match this commit)`);
    } else {
      releaseCommitSha = gitHead(root);
      assertEmptyReleaseIndex(root);
      console.log('No uncommitted release changes; building from current HEAD.');
    }
  } catch (e) {
                                                                                   
                                                                                 
    if (didCommit && releaseCommitSha && releaseParentSha) {
      try {
        const currentHead = gitHead(root);
        if (currentHead === releaseCommitSha) {
          execFileSync('git', ['reset', '--soft', releaseParentSha], { cwd: root, stdio: 'inherit' });
          console.error(`Pre-build validation failed; rolled back only release commit ${releaseCommitSha.slice(0, 12)}.`);
        } else {
          console.error(`Pre-build validation failed after HEAD moved to ${currentHead}; refusing to reset another writer's commit.`);
        }
      } catch (rollbackError) {
        console.error(`Pre-build guarded rollback failed (${rollbackError?.message || rollbackError}); resolve the git state manually.`);
      }
    }
    revertVersionBump('release commit failed');
    console.error(`Release commit FAILED (${e?.message || e}); aborting before build to avoid a stale sourceCommit.`);
    process.exit(1);
  }
} else {
  releaseCommitSha = gitHead(root);
  assertEmptyReleaseIndex(root);
}

                                                                                        
                                                                                            
                                                                                        
const releaseLayout = releaseTransactionPaths(releaseRoot);
const resumedJournal = (recoveringBuiltArtifact || recoveringCloseout) ? readActiveReleaseJournal(releaseRoot) : null;
const transactionId = resumedJournal?.transactionId || [
  'prod',
  version,
  String(releaseCommitSha || 'nohead').slice(0, 12),
  Date.now(),
  crypto.randomBytes(6).toString('hex'),
].join('-');
const transactionsRoot = releaseLayout.transactionsRoot;
const stagingOut = resumedJournal
  ? path.resolve(releaseRoot, resumedJournal.stagingRelative)
  : path.join(transactionsRoot, transactionId);
const transactionManifest = resumedJournal
  ? path.resolve(releaseRoot, resumedJournal.transactionManifestRelative)
  : path.join(stagingOut, 'transaction-manifest.json');
const env = {
  ...process.env,
  APEX_PUBLISH_TRANSACTION: transactionId,
  CAB_PACKAGE_RELEASE_ROOT: releaseRoot,
  CAB_PACKAGE_CHANNEL: 'prod',
  CAB_PACKAGE_OUT: stagingOut,
  CAB_PACKAGE_RELEASE_MANIFEST: transactionManifest,
  CAB_PACKAGE_APP_VERSION: version,
  CAB_PACKAGE_RELEASE_NOTES: publicNotes,
  CAB_PACKAGE_SOURCE_COMMIT: releaseCommitSha,
  APEX_VERIFICATION_RECEIPT: releaseVerificationReceipt?.receiptDigest || '',
};

let smokeUserData = null;
let packagedSmokeLaunch = null;
if (recoveringCloseout) {
  console.log(`Release recovery resumes closeout for published transaction ${transactionId}.`);
  updateReleaseLock(releaseLease, 'closeout-recovery', transactionId);
} else try {
  if (recoveringBuiltArtifact) {
    console.log(`Release recovery reuses hash-valid packaged transaction ${transactionId}; package execution is skipped.`);
    updateReleaseLock(releaseLease, 'built-recovery', transactionId);
  } else {
    console.log('Building prod publish transaction ' + transactionId + ' (exact build cache plus mandatory package)...');
    beginReleaseTransaction({
      releaseRoot,
      transactionId,
      version,
      sourceCommit: releaseCommitSha,
      stagingOut,
      transactionManifest,
      prodManifest,
      lease: releaseLease,
      guardReceipt: releaseGuardReceipt,
      verificationReceipt: releaseVerificationReceipt,
    });
    markReleaseTransactionVersioned(releaseRoot);
    markReleaseTransactionTreeCommitted(releaseRoot);
    markReleaseTransactionBuilding(releaseRoot);
    updateReleaseLock(releaseLease, 'building', transactionId);
    if (fs.existsSync(stagingOut)) throw new Error(`publish transaction already exists: ${stagingOut}`);
    fs.mkdirSync(transactionsRoot, { recursive: true });
                                                                                          
                                                       
    execSync('npm run internal:publish-package', { cwd: root, env, stdio: 'inherit' });

    const currentHead = gitHead(root);
    if (!releaseCommitSha || currentHead !== releaseCommitSha) {
      throw new Error(`HEAD moved during packaging (release=${releaseCommitSha || 'none'}, current=${currentHead}); refusing artifact provenance`);
    }
    assertNoRuntimeDirtyOutsideIndex(root, []);
    assertEmptyReleaseIndex(root);
  }

  const builtManifest = JSON.parse(fs.readFileSync(transactionManifest, 'utf8'));
  const manifestArtifactSha256 = String(builtManifest?.artifactSha256 || '');
  const artifactPath = path.resolve(String(builtManifest?.artifactPath || ''));
  const expectedArtifact = path.join(stagingOut, 'Apex-win32-x64');
  if (
    builtManifest?.sourceCommit !== releaseCommitSha
    || builtManifest?.version !== version
    || artifactPath !== path.resolve(expectedArtifact)
    || !isPathInside(stagingOut, artifactPath)
    || !/^[0-9a-f]{64}$/i.test(manifestArtifactSha256)
  ) {
    throw new Error(
      `packaged manifest provenance mismatch (version=${builtManifest?.version || 'missing'}, sourceCommit=${builtManifest?.sourceCommit || 'missing'}, artifact=${artifactPath})`,
    );
  }
  const artifactDigest = digestOutputTree(artifactPath);
  if (!recoveringBuiltArtifact) {
    const handoffPath = path.join(stagingOut, 'build-receipt.json');
    const handoff = JSON.parse(fs.readFileSync(handoffPath, 'utf8'));
    const { receiptDigest: handoffDigest, ...unsignedHandoff } = handoff;
    const calculatedHandoffDigest = crypto.createHash('sha256').update(JSON.stringify(unsignedHandoff)).digest('hex');
    const outputLeaseBeforeDigest = String(handoff.packageReceipt?.outputLeaseBeforeDigest || '');
    const outputLeaseAfterDigest = String(handoff.packageReceipt?.outputLeaseAfterDigest || '');
    if (
      !/^[0-9a-f]{64}$/i.test(outputLeaseBeforeDigest)
      || outputLeaseBeforeDigest !== outputLeaseAfterDigest
      || outputLeaseAfterDigest !== handoff.buildReceipt?.outputDigest
    ) {
      throw new Error('build-output package lease failed exact before/after digest binding');
    }
    if (
      handoffDigest !== calculatedHandoffDigest
      || handoff.transactionId !== transactionId
      || handoff.version !== version
      || handoff.sourceCommit !== releaseCommitSha
      || handoff.packageReceipt?.executionCount !== 1
      || handoff.packageReceipt?.artifactDigest !== artifactDigest
    ) {
      throw new Error('build receipt handoff failed exact transaction, single-package, or artifact binding');
    }
    markReleaseTransactionBuilt(releaseRoot, {
      ...handoff.buildReceipt,
      packageExecutionCount: handoff.packageReceipt.executionCount,
      artifactDigest,
    });
    updateReleaseLock(releaseLease, 'built', transactionId);
  } else if (releaseRecovery.artifactDigest !== artifactDigest) {
    throw new Error('recovered built artifact digest changed after recovery validation');
  }

  const artifactExe = path.join(artifactPath, 'Apex.exe');
  if (!fs.existsSync(artifactExe)) throw new Error(`packaged executable is missing: ${artifactExe}`);
  const smokeLaunchParent = path.join(releaseRoot, 'staged', 'smoke-launch');
  const smokeLaunchPrune = prunePackagedSmokeLaunchTrees(smokeLaunchParent);
  if (smokeLaunchPrune.skipped > 0) {
    throw new Error(`packaged smoke launch cleanup found ${smokeLaunchPrune.skipped} unowned entries`);
  }
  packagedSmokeLaunch = createPackagedSmokeLaunchTree({
    artifactPath,
    launchRoot: path.join(smokeLaunchParent, transactionId),
    sourceExecutableName: 'Apex.exe',
  });
  const packagedExe = packagedSmokeLaunch.executablePath;
  const persistentLaunchSurfaceBeforePackagedTests = snapshotPersistentLaunchSurface();
                                                                               
                                                                                     
  const crashRestartContinuityReceiptPath = path.join(path.dirname(artifactPath), 'crash-restart-continuity.json');
  execFileSync(process.execPath, [
    path.join(root, 'scripts', 'check-dev-crash-restart-continuity.mjs'),
    `--exe=${packagedExe}`,
    `--smoke-launch-root=${packagedSmokeLaunch.launchRoot}`,
    '--channel=prod',
    `--artifact-digest=${artifactDigest}`,
    `--manifest-artifact-sha256=${manifestArtifactSha256}`,
    `--receipt=${crashRestartContinuityReceiptPath}`,
  ], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 240_000,
  });
  const crashRestartContinuityReceiptBytes = fs.readFileSync(crashRestartContinuityReceiptPath);
  const crashRestartContinuityReceipt = JSON.parse(crashRestartContinuityReceiptBytes.toString('utf8'));
  if (crashRestartContinuityReceipt?.schemaVersion !== 'crash_restart_continuity_v1'
    || crashRestartContinuityReceipt?.ok !== true
    || crashRestartContinuityReceipt?.artifactDigest !== artifactDigest
    || crashRestartContinuityReceipt?.manifestArtifactSha256 !== manifestArtifactSha256) {
    throw new Error('packaged crash-restart continuity receipt is invalid or not bound to the artifact');
  }
  const crashRestartContinuityReceiptDigest = crypto.createHash('sha256')
    .update(crashRestartContinuityReceiptBytes)
    .digest('hex');
  const smokeStartedAt = performance.now();
  emitPublishProgress({
    stage: 'smoke', state: 'running', elapsedMs: 0, attempt: 1, cacheHit: recoveringBuiltArtifact,
    receiptId: `${transactionId}:smoke`, receiptDigest: '', detail: `artifact ${artifactDigest.slice(0, 12)}`,
  });
  smokeUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-publish-smoke-'));
  execFileSync(process.execPath, [
    path.join(root, 'scripts', 'smoke-packaged-runtime.mjs'),
    '--channel=prod',
    `--exe=${packagedExe}`,
    `--user-data-dir=${smokeUserData}`,
    `--expected-commit=${releaseCommitSha}`,
    '--boot-only',
  ], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 120_000,
  });
  await assertPersistentLaunchSurfaceStable(persistentLaunchSurfaceBeforePackagedTests);
  const afterSmokeArtifactDigest = digestOutputTree(artifactPath);
  if (afterSmokeArtifactDigest !== artifactDigest) throw new Error('packaged artifact changed during mandatory smoke');
  markReleaseTransactionSmoked(releaseRoot, {
    status: 'passed',
    artifactDigest,
    detail: 'packaged-boot-smoke:passed',
    crashContinuityReceipt: {
      schemaVersion: crashRestartContinuityReceipt.schemaVersion,
      status: 'passed',
      artifactDigest,
      manifestArtifactSha256,
      receiptDigest: crashRestartContinuityReceiptDigest,
      relativePath: path.relative(releaseRoot, crashRestartContinuityReceiptPath).replace(/\\/g, '/'),
    },
  });
  emitPublishProgress({
    stage: 'smoke', state: 'complete', elapsedMs: Math.max(0, Math.round(performance.now() - smokeStartedAt)),
    attempt: 1, cacheHit: false, receiptId: `${transactionId}:smoke`, receiptDigest: artifactDigest,
    detail: 'mandatory packaged boot passed',
  });
  closeOutStagedReleaseTransaction(releaseRoot);
  updateReleaseLock(releaseLease, 'pointer-cas', transactionId);
  promoteReleaseTransaction(releaseRoot, {
    beforeCompare: () => {
      if (process.env.APEX_TEST_RELEASE_FAIL_BEFORE_RENAME === '1') {
        throw new Error('injected release-pointer failure before atomic rename');
      }
    },
  });
  updateReleaseLock(releaseLease, 'pointer-promoted', transactionId);
  try {
    prunePublishedTransactions(transactionsRoot, transactionId);
  } catch (error) {
    console.warn(`release retention: cleanup skipped after publication (${error?.message || error})`);
  }
} catch (e) {
  try {
    if (readActiveReleaseJournal(releaseRoot)) {
      const rolledBack = rollBackPartialReleaseTransaction(
        releaseRoot,
        e instanceof ReleaseTransactionError && e.exitCode === 75 ? 'pointer CAS mismatch' : 'publish failure',
        { allowPointerMismatch: e instanceof ReleaseTransactionError && e.exitCode === 75 },
      );
      console.error(
        `RECOVERY RECEIPT action=rolled_back, transaction=${rolledBack.journal.transactionId}, ` +
        `outcome=${rolledBack.receipt.outcome}`,
      );
    }
  } catch (cleanupError) {
    console.error(`Failed publish transaction residue was preserved (${cleanupError?.message || cleanupError}).`);
  }
                                                                              
                                                                                  
                                                                                   
  if (didCommit && releaseCommitSha && releaseParentSha) {
    try {
      const currentHead = gitHead(root);
      if (currentHead !== releaseCommitSha) {
        console.error(
          `Build failed, but HEAD moved after the release commit (release=${releaseCommitSha}, current=${currentHead}); refusing to reset another writer's commit. Resolve the git state manually.`,
        );
      } else {
        execFileSync('git', ['reset', '--soft', releaseParentSha], { cwd: root, stdio: 'inherit' });
        console.error(`Build failed; rolled back only release commit ${releaseCommitSha.slice(0, 12)}. Working tree preserved.`);
      }
    } catch (re) {
      console.error(`Build failed AND guarded rollback of release commit ${releaseCommitSha} failed (${re?.message || re}); resolve it manually.`);
    }
  }
  revertVersionBump('build failed');
  throw e;
} finally {
  if (packagedSmokeLaunch) {
    try { removePackagedSmokeLaunchTree(packagedSmokeLaunch); }
    catch (cleanupError) { console.warn(`publish smoke launch-tree cleanup failed: ${cleanupError?.message || cleanupError}`); }
  }
  if (smokeUserData) {
    try { fs.rmSync(smokeUserData, { recursive: true, force: true }); }
    catch (cleanupError) { console.warn(`publish smoke userData cleanup failed: ${cleanupError?.message || cleanupError}`); }
  }
}

                                                                                  
                                                                              
                                                                
let postPublishHeaderPaths = [];
let closeoutFailure = null;
try {
                                                                               
                                                                            
                                                                              
                                                                             
                                                                                
                                                          
  let manifestDigest = null;
  try {
    manifestDigest = crypto.createHash('sha256')
      .update(fs.readFileSync(prodManifest))
      .digest('hex');
  } catch { manifestDigest = null; }
  const priorAuthority = readAuthorityRecord(root);
  const authorityObservedAt = toCdtTimestamp();
  const authorityRecord = buildAuthorityRecord({
    prior: priorAuthority,
    transition: 'publish',
    observedAt: authorityObservedAt,
    observer: 'publish-update.mjs',
    published: { version, sourceCommit: releaseCommitSha, manifestDigest, receiptAt: authorityObservedAt },
    repository: {
      head: releaseCommitSha,
      branch: safeGitBranch(root),
      observedAt: authorityObservedAt,
      observer: 'publish-update.mjs',
    },
    staged: { version, transactionId },
    installed: unknownInstalled('publishing stages an update the operator applies themselves; no runtime receipt exists'),
  });
                                                                            
                                                                              
                                                                                
                       
  if (!sameAuthorityState(priorAuthority, authorityRecord)) {
    writeAuthorityRecord(root, authorityRecord);
                                                                                
                                                                        
                                                                             
                                         
    try {
      const authorityPaths = AUTHORITY_GENERATED_PATHS
        .filter((relativePath) => fs.existsSync(path.join(root, relativePath)));
      if (authorityPaths.length) {
        execFileSync('git', ['add', '--', ...authorityPaths], { cwd: root, stdio: 'ignore' });
      }
    } catch (stageError) {
      console.warn(`authority-record: could not stage the record (${stageError?.message || stageError})`);
    }
  }
  syncMemoryHeaders(root, version, releaseCommitSha);
                                                                                 
                                                                             
                                                                                
                                                     
  postPublishHeaderPaths = trackedExistingPaths(root, [
    ...MEMORY_STATUS_PATHS,
    AUTHORITY_RECORD_PATH.split(path.sep).join('/'),
    AUTHORITY_TRANSITIONS_PATH.split(path.sep).join('/'),
  ]).filter((relativePath) => isGitPathDirty(root, relativePath));
  console.log(
    postPublishHeaderPaths.length
      ? `memory-headers: pinned v${version} to release sourceCommit ${releaseCommitSha.slice(0, 12)} in ${postPublishHeaderPaths.join(', ')}`
      : `memory-headers: already committed at release sourceCommit ${releaseCommitSha.slice(0, 12)}`,
  );
} catch (e) {
  closeoutFailure = `memory-header closeout: ${e?.message || e}`;
  console.warn(`memory-headers: post-publish sourceCommit sync failed (${e?.message || e}) — exact-source guard will fail the next verification`);
}

                                                                          
                                                                                 
                                                                           
let ledgerWrote = false;
let releaseHistoryRegenerated = false;
let publicationReceipts = {
  transactionId,
  sourceCommit: releaseCommitSha,
  guardReceipt: releaseGuardReceipt,
};
try {
  publicationReceipts = publicationReceiptsFromJournal(readActiveReleaseJournal(releaseRoot));
} catch (receiptError) {
  console.warn(`ledger: detailed transaction receipts unavailable (${receiptError?.message || receiptError}); ledger wording will stay limited`);
}
if (isGitPathDirty(root, 'ROADMAP-DONE.md')) {
  console.warn('ledger: ROADMAP-DONE.md still has staged/unstaged work after the release commit; preserving it byte-for-byte and skipping finalization.');
} else {
  try {
    ledgerWrote = recordInLedger(version, notes, root, publicationReceipts);
  } catch (e) {
    closeoutFailure ||= `ledger closeout: ${e?.message || e}`;
    console.warn(`ledger: append/finalization failed (${e?.message || e}) — check:ledger-sync will catch it`);
  }
  if (ledgerWrote) {
    try {
      generateReleaseHistory({ root, currentVersion: version });
      releaseHistoryRegenerated = true;
      console.log('release-history: regenerated CHANGELOG.md and packaged JSON from the recorded ledger');
    } catch (e) {
      closeoutFailure ||= `release-history closeout: ${e?.message || e}`;
      console.warn(`release-history: post-ledger regeneration failed (${e?.message || e}) — check:release-history will catch it`);
    }
  }
}

                                                                               
                                                                              
                                                                     
const followupPaths = trackedExistingPaths(root, [...new Set([
  ...(ledgerWrote ? ['ROADMAP-DONE.md'] : []),
  ...(releaseHistoryRegenerated ? RELEASE_HISTORY_GENERATED_PATHS : []),
  ...postPublishHeaderPaths,
])]);
if (followupPaths.length && !has('no-commit')) {
  try {
    execFileSync('git', ['add', '--', ...followupPaths], { cwd: root, stdio: 'inherit' });
    execFileSync(
      'git',
      ['commit', '--only', '-m', `ledger: record v${version} and pin release status`, '--', ...followupPaths],
      { cwd: root, stdio: 'inherit' },
    );
  } catch (e) {
    closeoutFailure ||= `release-status follow-up: ${e?.message || e}`;
    console.warn(`release-status follow-up commit failed (${e?.message || e}) — exact-source and ledger guards will catch it`);
  }
}

try {
  if (closeoutFailure) throw new Error(closeoutFailure);
  updateReleaseLock(releaseLease, 'ledger-projected', transactionId);
  markReleaseTransactionLedgerProjected(
    releaseRoot,
    ledgerWrote ? 'ROADMAP-DONE and generated history projected' : 'ledger preserved or already current',
  );
  const completedTransaction = completeReleaseTransaction(releaseRoot);
  updateReleaseLock(releaseLease, 'complete', transactionId);
  console.log(
    `CLOSEOUT RECEIPT transaction=${transactionId}, outcome=${completedTransaction.receipt.outcome}, ` +
    `steps=${completedTransaction.receipt.steps.join(',')}, ` +
    `pointer=${completedTransaction.receipt.digests.newPointer || 'missing'}`,
  );
} catch (error) {
  console.error(
    `Release closeout transaction FAILED (${error?.message || error}); ` +
    'the published pointer remains atomic and the journal is preserved for recovery.',
  );
  process.exit(1);
}

console.log('\n=== Published prod update v' + version + ' ===');
console.log('Manifest (prod reads this): ' + prodManifest);
console.log('Staged artifact:            ' + path.join(stagingOut, 'Apex-win32-x64'));
console.log('In the PROD app: About / Settings -> Check now -> Stage update -> Restart to update.');
console.log('Completion ledger:          recorded automatically when not already present.');
