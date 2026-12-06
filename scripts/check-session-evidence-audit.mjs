import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const auditPath = path.join(root, '.agent', '20260810-runtime-permission-incident', 'SESSION-AUDIT.md');
const source = fs.readFileSync(auditPath, 'utf8');

function section(text, start, end) {
  const from = text.indexOf(start);
  if (from < 0) return '';
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? text.length : to);
}

function rows(text) {
  return text.split(/\r?\n/).filter((line) => /^\|/.test(line) && !/^\|[-: ]+\|/.test(line));
}

function verify(text) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(text.includes('Scope: metadata and host error receipts only. No prompt, attachment, token, or private transcript content is copied here.'),
    'audit must retain its privacy boundary');

  const ledger = section(text, '## Source ledger', '## Apex session matrix');
  const ledgerRows = rows(ledger).slice(1);
  need(ledgerRows.length === 9, `source ledger has ${ledgerRows.length} rows instead of 9`);
  for (const line of ledgerRows) {
    need(/`[a-f0-9]{64}`/.test(line), `source ledger row lacks a SHA-256 receipt: ${line}`);
  }

  const sessions = section(text, '## Apex session matrix', '## Host failure family matrix');
  const declared = /All 17 saved sessions declare `bypassPermissions`\. Five are unarchived\. All five unarchived transcript files are non-empty/.test(sessions);
  need(declared, 'session count and five-unarchived declaration must agree');
  const sessionRows = rows(sessions).filter((line) => /^\| `local_/.test(line));
  need(sessionRows.length === 5, `session matrix has ${sessionRows.length} active rows instead of 5`);
  for (const line of sessionRows) {
    need(/\d[\d,]* bytes/.test(line) && /SHA `[a-f0-9]{64}`/.test(line), `session row lacks byte and hash receipt: ${line}`);
  }

  const failuresSection = section(text, '## Host failure family matrix', '## P4 post-repair closure receipts');
  const observedIds = rows(failuresSection).map((line) => /^\| (A\d+) \|/.exec(line)?.[1]).filter(Boolean);
  need(JSON.stringify(observedIds) === JSON.stringify(Array.from({ length: 11 }, (_, i) => `A${i + 1}`)),
    `host failure matrix ids diverged: ${observedIds.join(',')}`);

  const disposition = section(text, '## Whole incident family disposition', '## Authority decision matrix');
  const dispositionRows = rows(disposition).filter((line) => /^\| A\d+ \|/.test(line));
  const dispositionIds = dispositionRows.map((line) => /^\| (A\d+) \|/.exec(line)?.[1]);
  need(JSON.stringify(dispositionIds) === JSON.stringify(Array.from({ length: 11 }, (_, i) => `A${i + 1}`)),
    `whole-incident disposition ids diverged: ${dispositionIds.join(',')}`);
  for (const line of dispositionRows) {
    const status = line.split('|').at(-2)?.trim() || '';
    need(/^fixed(?:\b| )/.test(status), `incident family is not fixed: ${line}`);
    need(!/pending|unknown|open/i.test(line), `incident disposition retains an open qualifier: ${line}`);
  }

  const claude = section(text, '## Claude Code session matrix', '## P1 conclusions and limits');
  need(text.includes('`7313f8550d1f9741970fd96e5b2b25dca36f6fdf3f558f509d6e57c90ca28650`'),
    'Claude evidence source hash is missing');
  need((claude.match(/401/g) || []).length === 2, 'Claude evidence must retain both exact 401 receipts');
  need(/operator/.test(claude) && /Re-authenticate|Authentication must be restored/.test(claude), 'Claude OAuth blocker must remain truthfully external');
  need(text.includes('historical recovery exhausted'), 'irrecoverable historical zero-byte limit must remain explicit');
  return failures;
}

const failures = verify(source);
const mutations = [
  ['wrong active count', (text) => text.replace('Five are unarchived', 'Six are unarchived')],
  ['missing Claude source hash', (text) => text.replace('7313f8550d1f9741970fd96e5b2b25dca36f6fdf3f558f509d6e57c90ca28650', '0'.repeat(64))],
  ['reopened A7', (text) => text.replace('| A7 | Context delivery is byte-bounded', '| A7 | OPEN Context delivery is byte-bounded')],
];
let killed = 0;
for (const [label, mutate] of mutations) {
  const mutant = mutate(source);
  if (mutant === source || verify(mutant).length === 0) failures.push(`${label} mutant survived`);
  else killed++;
}

if (failures.length) {
  console.error(`check:session-evidence-audit FAILED (${failures.length} findings; ${killed} mutations killed)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`check:session-evidence-audit passed (9 sources, 5 active sessions, 11 incident families; ${killed} mutations killed)`);
