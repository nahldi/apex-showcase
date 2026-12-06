#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const closeoutPath = path.join(root, '.agent', '20260802-finish-total-verify', 'CLOSEOUT.md');
const source = fs.readFileSync(closeoutPath, 'utf8').replace(/\r\n/g, '\n');

const expected = [
  ...Array.from({ length: 15 }, (_, i) => `R-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 16 }, (_, i) => `S-${i + 1}`),
  ...Array.from({ length: 20 }, (_, i) => `A-${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 12 }, (_, i) => `B${i + 1}`),
  ...Array.from({ length: 8 }, (_, i) => `C${i + 1}`),
  'W-1a', 'W-1b', 'W-1c', 'W-1d', 'W-2', 'W-3a', 'W-3b', 'W-3c',
  'W-4a', 'W-5a', 'W-5b', 'W-6', 'W-6b',
  'UI-P1a', 'UI-P1c', 'UI-P1d', 'UI-P2b',
  'AUDIT-RENDERER-UI-DOC',
];

function parse(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line);
    if (!m || m[1] === 'ID' || /^-+$/.test(m[1])) continue;
    rows.push({ id: m[1].trim(), status: m[2].trim(), proof: m[3].trim() });
  }
  return rows;
}

function violations(text, checkDisk = true) {
  const failures = [];
  const rows = parse(text);
  const counts = new Map();
  for (const row of rows) counts.set(row.id, (counts.get(row.id) || 0) + 1);

  for (const id of expected) {
    if (!counts.has(id)) failures.push('missing closeout row: ' + id);
    else if (counts.get(id) !== 1) failures.push('duplicate closeout row: ' + id);
  }
  for (const id of counts.keys()) {
    if (!expected.includes(id)) failures.push('unexpected closeout row: ' + id);
  }
  if (rows.length !== expected.length) failures.push(`row count is ${rows.length}, expected ${expected.length}`);

  const closed = new Set(['FIXED', 'KILLED', 'SUPERSEDED']);
  for (const row of rows) {
    if (!closed.has(row.status)) failures.push(`${row.id} is not closed: ${row.status}`);
    if (!row.proof || /^(?:OPEN|PENDING|PARTIAL|UNCERTAIN|STILL_LIVE)$/i.test(row.proof)) {
      failures.push(row.id + ' has no closed proof');
    }
    if (!checkDisk) continue;
    for (const rel of row.proof.match(/scripts\/check-[A-Za-z0-9_-]+\.mjs/g) || []) {
      if (!fs.existsSync(path.join(root, rel))) failures.push(`${row.id} proof is missing: ${rel}`);
    }
    const sourceRef = /source:([^\s|]+)/.exec(row.proof)?.[1];
    if (sourceRef && !fs.existsSync(path.join(root, sourceRef))) failures.push(`${row.id} source proof is missing: ${sourceRef}`);
  }

  if (!/Count:\s*89\s*\/\s*89 closed; 0 open\./.test(text)) failures.push('summary must state exactly 89/89 closed and 0 open');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['reopened row', source.replace('| R-01 | FIXED |', '| R-01 | OPEN |')],
  ['omitted row', source.replace(/^\| R-02 \|.*\n/m, '')],
  ['duplicate row', source.replace(/^\| R-03 \|.*$/m, (line) => line + '\n' + line)],
  ['missing proof', source.replace('| R-04 | FIXED | scripts/check-honesty-pending.mjs |', '| R-04 | FIXED | PENDING |')],
];
for (const [label, mutant] of mutants) {
  if (mutant === source) failures.push('mutation setup failed: ' + label);
  else if (violations(mutant, false).length === 0) failures.push('mutation survived: ' + label);
}

if (failures.length) {
  console.error('total verify closeout FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`total verify closeout passed (${expected.length}/${expected.length} closed, 0 open; ${mutants.length}/${mutants.length} mutations killed)`);
