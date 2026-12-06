#!/usr/bin/env node
import fs from 'node:fs';

const FILE = new URL('../electron/brainTool.ts', import.meta.url);
const source = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');

function functionSlice(text, signature, nextSignature) {
  const start = text.indexOf(signature);
  if (start < 0) return '';
  const end = nextSignature ? text.indexOf(nextSignature, start + signature.length) : -1;
  return text.slice(start, end >= 0 ? end : text.length);
}

function violations(text) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const register = functionSlice(text, 'function registerVaultInObsidianJson', 'function ensureObsidianVault');
  const logs = functionSlice(text, 'const LOG_MAX_BYTES', '/** Actions that must not touch');
  const open = functionSlice(text, "if (action === 'open')", "if (action === 'ingest')");

  need(!!register, 'Obsidian registration function must be extractable');
  need(/let originalText: string \| null = null/.test(register), 'registration must retain the exact pre-merge bytes');
  need(!/open:\s*false/.test(register), 'registration must not close unrelated Obsidian vaults');
  need(/flag: 'wx'/.test(register) && /apex-backup/.test(register), 'first rewrite must create a non-overwriting backup');
  need(/if \(!fs\.existsSync\(backupPath\)\) throw error/.test(register), 'backup failure must abort the config rewrite');
  need(/fs\.readFileSync\(jsonPath, 'utf8'\) !== originalText/.test(register), 'concurrent Obsidian changes must abort the merge');
  need(/fs\.writeFileSync\(tmp, next,[\s\S]*flag: 'wx'/.test(register) && /fs\.renameSync\(tmp, jsonPath\)/.test(register), 'config replacement must be temp-first and atomic');

  need(/const LOG_MAX_BYTES = 256 \* 1024/.test(logs), 'brain log byte cap must remain explicit');
  need(/LOG_MAX_ENTRY_BYTES/.test(logs) && /boundedLogEntry\(line\)/.test(logs), 'one oversized log entry must be bounded');
  need(/size \+ incomingBytes <= LOG_MAX_BYTES/.test(logs), 'rotation must consider the incoming entry before appending');
  need(/Math\.min\(size, LOG_MAX_BYTES\)/.test(logs), 'the rolled window must be bounded even for a legacy oversized log');
  need(/rotateLogIfNeeded\(file, Buffer\.byteLength\(entry, 'utf8'\)\)/.test(logs), 'every append must pass its byte cost through the rotator');

  need(/child\.on\('spawn'/.test(open) && /child\.on\('error'/.test(open), 'Obsidian exe success must wait for spawn and failure must observe error');
  need(/setTimeout\(\(\) => finish\(false\), 2500\)/.test(open), 'Obsidian launch proof must be time-bounded');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['other vaults closed', 'const priorEntry = vaults[selectedId];', "vaults.other = { open: false };\n    const priorEntry = vaults[selectedId];"],
  ['backup failure ignored', 'if (!fs.existsSync(backupPath)) throw error;', 'void error;'],
  ['incoming bytes omitted', 'size + incomingBytes <= LOG_MAX_BYTES', 'size <= LOG_MAX_BYTES'],
  ['spawn proof removed', "child.on('spawn'", "child.on('close'"],
];
for (const [label, from, to] of mutants) {
  if (!source.includes(from)) failures.push(`mutation setup failed: ${label}`);
  else if (violations(source.replace(from, to)).length === 0) failures.push(`mutation survived: ${label}`);
}

if (failures.length) {
  console.error('brain open safety guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`brain open safety guard passed (safe merge + backup + bounded log + honest spawn; ${mutants.length}/${mutants.length} mutations killed)`);
