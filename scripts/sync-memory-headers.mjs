                                                                                 
                                                                                   
                                                                                
                                                                             
  
                                                                                     
                                                                                      
                                                                                
                                                                               
                                                                                            
  
                                                                                     
                                                                                        
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readAuthorityRecord, renderInstalledClause } from './lib/authority-record.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- APEX:CURRENT-HEAD START -->';
const END = '<!-- APEX:CURRENT-HEAD END -->';
const RESUME_START = '<!-- APEX:RESUME-STATUS START -->';
const RESUME_END = '<!-- APEX:RESUME-STATUS END -->';
const STATUS_START = '<!-- APEX:WORKSPACE-STATUS START -->';
const STATUS_END = '<!-- APEX:WORKSPACE-STATUS END -->';
const FILES = ['CLAUDE.md', 'AGENTS.md', 'CODEX.md'];
const CDT_OFFSET_MS = 5 * 60 * 60 * 1000;
export const DURABLE_STATUS_FILES = [
  '.apex/AGENTS.md',
  '.apex/MEMORY.md',
  'handoff/CAMPAIGN-LIVE-STATE.md',
];
export const PERSONA_FILE = '.apex/persona.json';
export const MEMORY_STATUS_PATHS = [...FILES, ...DURABLE_STATUS_FILES, PERSONA_FILE];

export function formatCdtDate(value = new Date()) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(time)) throw new Error('sync-memory-headers: invalid CDT date input');
  return new Date(time - CDT_OFFSET_MS).toISOString().slice(0, 10);
}

export function formatCdtTimestamp(value = new Date()) {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(time)) throw new Error('sync-memory-headers: invalid CDT timestamp input');
  return `${new Date(time - CDT_OFFSET_MS).toISOString().slice(0, -1)}-05:00`;
}

export function readMemoryGroundTruth(rootDir = root, versionOverride) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = String(versionOverride || pkg.version || '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`sync-memory-headers: package.json version "${version}" is not X.Y.Z`);
  }
  const manifestPath = path.join(rootDir, 'release', 'prod', 'latest-prod.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const sourceCommit = String(manifest?.sourceCommit || '').trim().toLowerCase();
      if (String(manifest?.version || '') === version && /^[0-9a-f]{40}$/.test(sourceCommit)) {
        return { version, sha: sourceCommit, source: 'release-manifest' };
      }
    } catch {
                                                                                     
                                                                                       
    }
  }
  const sha = String(execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
  })).trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error(`sync-memory-headers: git returned invalid HEAD "${sha}"`);
  }
  return { version, sha, source: 'git-head-fallback' };
}

export function buildBlock(version, sha, dateISO = formatCdtDate()) {
  return [
    START,
    `**► CURRENT SHIPPED HEAD = v${version} @ ${sha}** _(auto-synced ${dateISO} from package.json + the published manifest sourceCommit; git HEAD is used only before publication. Do NOT hand-edit this block. Full shipped ledger: ROADMAP-DONE.md.)_`,
    END,
  ].join('\n');
}

export function buildResumeBlock(version, sha, dateISO = formatCdtDate(), record = null) {
                                                                              
                                                                               
                                                                                  
                                                                                
                                                             
  return [
    RESUME_START,
    `**► AUTHORITATIVE RESUME STATUS = v${version} @ ${sha}** _(auto-reconciled ${dateISO} from the published release sourceCommit; this machine-managed line supersedes older version/SHA claims below.)_`,
    `_${renderInstalledClause(record)}_`,
    RESUME_END,
  ].join('\n');
}

export function buildWorkspaceStatusBlock(version, sha, dateISO = formatCdtDate()) {
  return [
    STATUS_START,
    `**► AUTHORITATIVE WORKSPACE STATUS = v${version} @ ${sha}** _(auto-reconciled ${dateISO}; package.json + the published manifest sourceCommit supersede older version/SHA claims below.)_`,
    STATUS_END,
  ].join('\n');
}

                                                                                    
                                                                                    
                                                           
export function applyBlock(source, block) {
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  const text = source.replace(/\r\n/g, '\n');
  const startIdx = text.indexOf(START);
  const endIdx = text.indexOf(END);
  let out;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    out = text.slice(0, startIdx) + block + text.slice(endIdx + END.length);
  } else {
    const lines = text.split('\n');
    let insertAt = 0;
    for (let i = 0; i < lines.length; i += 1) {
      if (/^#\s+\S/.test(lines[i])) { insertAt = i + 1; break; }
    }
    const before = lines.slice(0, insertAt).join('\n');
    const after = lines.slice(insertAt).join('\n');
    out = `${before}\n\n${block}\n${after.startsWith('\n') ? after.slice(1) : after}`;
  }
  return out.replace(/\n/g, nl);
}

                                                                                
                                                                                  
                                                                               
export function applyResumeBlock(source, block) {
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  const text = source.replace(/\r\n/g, '\n');
  const startIdx = text.indexOf(RESUME_START);
  const endIdx = text.indexOf(RESUME_END);
  let out;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    out = text.slice(0, startIdx) + block + text.slice(endIdx + RESUME_END.length);
  } else {
    const heading = /^##\s+.*(?:NEXT SESSION|CURRENT DURABLE STATUS).*$/im.exec(text);
    if (!heading || heading.index == null) return source;
    const lineEnd = text.indexOf('\n', heading.index);
    const insertAt = lineEnd === -1 ? text.length : lineEnd + 1;
    out = `${text.slice(0, insertAt)}\n${block}\n${text.slice(insertAt).replace(/^\n/, '')}`;
  }
  return out.replace(/\n/g, nl);
}

export function applyWorkspaceStatusBlock(source, block) {
  const nl = source.includes('\r\n') ? '\r\n' : '\n';
  const text = source.replace(/\r\n/g, '\n');
  const startIdx = text.indexOf(STATUS_START);
  const endIdx = text.indexOf(STATUS_END);
  let out;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    out = text.slice(0, startIdx) + block + text.slice(endIdx + STATUS_END.length);
  } else {
    const heading = /^#\s+.*$/m.exec(text);
    const lineEnd = heading?.index == null ? -1 : text.indexOf('\n', heading.index);
    const insertAt = lineEnd === -1 ? 0 : lineEnd + 1;
    out = `${text.slice(0, insertAt)}${insertAt ? '\n' : ''}${block}\n${text.slice(insertAt).replace(/^\n/, '')}`;
  }
  return out.replace(/\n/g, nl);
}

function atomicWrite(filePath, content) {
  const tmp = `${filePath}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
}

export function inspectMemoryFreshness(rootDir = root, truth = readMemoryGroundTruth(rootDir), options = {}) {
  const issues = [];
  const checkManagedBlock = (name, text, start, end, label) => {
    const startIdx = text.indexOf(start);
    const endIdx = text.indexOf(end);
    if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
      issues.push(`${name} is missing ${label}`);
      return;
    }
    const block = text.slice(startIdx, endIdx);
    const found = block.match(/(?:CURRENT SHIPPED HEAD|AUTHORITATIVE RESUME STATUS|AUTHORITATIVE WORKSPACE STATUS) = v(\d+\.\d+\.\d+) @ ([0-9a-f]{7,40})/i);
    if (!found) {
      issues.push(`${name} ${label} does not contain version + git SHA`);
      return;
    }
    if (found[1] !== truth.version || found[2].toLowerCase() !== truth.sha) {
      issues.push(
        `${name} ${label} is v${found[1]} @ ${found[2]} but ground truth is ` +
        `v${truth.version} @ ${truth.sha} (${truth.source || 'explicit'})`,
      );
    }
  };
  for (const name of FILES) {
    const filePath = path.join(rootDir, name);
    if (!fs.existsSync(filePath)) {
      issues.push(`${name} is missing`);
      continue;
    }
    const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    checkManagedBlock(name, text, START, END, 'CURRENT-HEAD block');
    checkManagedBlock(name, text, RESUME_START, RESUME_END, 'RESUME-STATUS block');
  }
  for (const name of DURABLE_STATUS_FILES) {
    const filePath = path.join(rootDir, name);
    if (!fs.existsSync(filePath)) {
      if (options.requireAllDurable) issues.push(`${name} is missing`);
      continue;
    }
    const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    checkManagedBlock(name, text, STATUS_START, STATUS_END, 'WORKSPACE-STATUS block');
  }
  const personaPath = path.join(rootDir, PERSONA_FILE);
  if (!fs.existsSync(personaPath)) {
    if (options.requireAllDurable) issues.push(`${PERSONA_FILE} is missing`);
  } else {
    try {
      const persona = JSON.parse(fs.readFileSync(personaPath, 'utf8'));
      const status = persona?._apexGroundTruth;
      if (status?.version !== truth.version || String(status?.sha || '').toLowerCase() !== truth.sha) {
        issues.push(
          `${PERSONA_FILE} ground truth is v${status?.version || '?'} @ ${status?.sha || '?'} but expected ` +
          `v${truth.version} @ ${truth.sha} (${truth.source || 'explicit'})`,
        );
      }
    } catch (error) {
      issues.push(`${PERSONA_FILE} is invalid JSON (${error?.message || error})`);
    }
  }
  return { ok: issues.length === 0, issues, truth };
}

export function syncMemoryHeaders(rootDir = root, version, sha) {
  const truth = readMemoryGroundTruth(rootDir, version);
  if (sha != null) {
    const supplied = String(sha).trim().toLowerCase();
    if (!/^[0-9a-f]{7,40}$/.test(supplied)) throw new Error(`sync-memory-headers: invalid git HEAD "${sha}"`);
    truth.sha = supplied;
    truth.source = 'explicit-release-commit';
  }
  const block = buildBlock(truth.version, truth.sha);
  const resumeBlock = buildResumeBlock(truth.version, truth.sha, undefined, readAuthorityRecord(rootDir));
  const workspaceStatusBlock = buildWorkspaceStatusBlock(truth.version, truth.sha);
  const changed = [];
  for (const name of FILES) {
    const filePath = path.join(rootDir, name);
    if (!fs.existsSync(filePath)) continue;
    const before = fs.readFileSync(filePath, 'utf8');
    const after = applyResumeBlock(applyBlock(before, block), resumeBlock);
    if (after !== before) {
      atomicWrite(filePath, after);
      changed.push(name);
    }
  }
  for (const name of DURABLE_STATUS_FILES) {
    const filePath = path.join(rootDir, name);
    if (!fs.existsSync(filePath)) continue;
    const before = fs.readFileSync(filePath, 'utf8');
    const after = applyWorkspaceStatusBlock(before, workspaceStatusBlock);
    if (after !== before) {
      atomicWrite(filePath, after);
      changed.push(name);
    }
  }
  const personaPath = path.join(rootDir, PERSONA_FILE);
  if (fs.existsSync(personaPath)) {
    const before = fs.readFileSync(personaPath, 'utf8');
    const persona = JSON.parse(before);
    const current = persona?._apexGroundTruth;
    if (current?.version !== truth.version || String(current?.sha || '').toLowerCase() !== truth.sha) {
      persona._apexGroundTruth = {
        version: truth.version,
        sha: truth.sha,
        reconciledAt: formatCdtTimestamp(),
      };
      atomicWrite(personaPath, `${JSON.stringify(persona, null, 2)}\n`);
      changed.push(PERSONA_FILE);
    }
  }
  return { ...truth, changed };
}

                                                                             
                                                                        
export function reconcileMemoryHeaders(rootDir = root) {
  const truth = readMemoryGroundTruth(rootDir);
  const before = inspectMemoryFreshness(rootDir, truth);
  if (before.ok) return { ...truth, changed: [], reconciled: false };
  const synced = syncMemoryHeaders(rootDir, truth.version, truth.sha);
  const after = inspectMemoryFreshness(rootDir, truth);
  if (!after.ok) throw new Error(`sync-memory-headers: reconcile incomplete (${after.issues.join('; ')})`);
  return { ...synced, reconciled: true };
}

                                                                                 
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = syncMemoryHeaders();
  console.log(
    result.changed.length
      ? `sync-memory-headers: set memory status = v${result.version} @ ${result.sha} in ${result.changed.join(', ')}`
      : `sync-memory-headers: all memory status blocks already at v${result.version} @ ${result.sha}`,
  );
}
