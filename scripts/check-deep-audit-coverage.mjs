#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const receiptPath = path.join(root, 'docs', 'audit-2026-08-13-post-v651.json');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function readFrozenTree(base) {
  return execFileSync('git', ['ls-tree', '-r', '--name-only', base], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 * 1024 * 1024,
  }).split(/\r?\n/).filter(Boolean);
}

function computedSliceCounts(files, slices) {
  const assigned = new Set();
  const counts = new Map();
  const scripts = files.filter((file) => file.startsWith('scripts/'));
  for (const slice of slices) {
    let selected = [];
    if (slice.kind === 'prefix') selected = files.filter((file) => file.startsWith(slice.value));
    if (slice.kind === 'prefixes') selected = files.filter((file) => slice.values.some((value) => file.startsWith(value)));
    if (slice.kind === 'script_range') {
      const first = scripts.indexOf(slice.first);
      const last = scripts.indexOf(slice.last);
      if (first < 0 || last < first) throw new Error(`${slice.id} has an invalid script boundary`);
      selected = scripts.slice(first, last + 1);
    }
    if (slice.kind === 'remainder') selected = files.filter((file) => !assigned.has(file));
    for (const file of selected) {
      if (assigned.has(file)) throw new Error(`${slice.id} overlaps ${file}`);
      assigned.add(file);
    }
    counts.set(slice.id, selected.length);
  }
  return { counts, assigned };
}

export function validateAuditReceipt(receipt, files) {
  const failures = [];
  const fail = (message) => failures.push(message);
  if (receipt.schemaVersion !== 1) fail('schemaVersion must be 1');
  if (!/^[0-9a-f]{40}$/.test(receipt.frozenBase ?? '')) fail('frozenBase must be a full commit');
  if (files.length !== receipt.trackedTotal) fail(`tracked total ${files.length} != ${receipt.trackedTotal}`);
  if (!Array.isArray(receipt.slices) || receipt.slices.length !== 10) fail('exactly ten tracked slices are required');
  try {
    const { counts, assigned } = computedSliceCounts(files, receipt.slices ?? []);
    for (const slice of receipt.slices ?? []) {
      if (slice.status !== 'complete') fail(`${slice.id} is not complete`);
      if (slice.unread !== 0) fail(`${slice.id} has unread units`);
      if (slice.audited !== slice.total) fail(`${slice.id} audited count is incomplete`);
      if (counts.get(slice.id) !== slice.total) fail(`${slice.id} tree count ${counts.get(slice.id)} != ${slice.total}`);
    }
    if (assigned.size !== files.length) fail(`${files.length - assigned.size} tracked files are unassigned`);
    if ((receipt.slices ?? []).reduce((sum, slice) => sum + slice.total, 0) !== receipt.trackedTotal) fail('slice totals do not equal trackedTotal');
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const live = new Map((receipt.liveSlices ?? []).map((slice) => [slice.id, slice.status]));
  for (const id of ['L1', 'L2', 'L3']) if (live.get(id) !== 'complete') fail(`${id} live slice is not complete`);
  const lanes = new Map((receipt.externalLanes ?? []).map((lane) => [lane.model, lane]));
  if (lanes.get('claude-opus')?.status !== 'attempted_no_report') fail('Claude Opus attempt receipt is missing');
  if (lanes.get('grok-4.6')?.status !== 'attempted_no_report') fail('Grok 4.6 attempt receipt is missing');
  if (lanes.get('gpt')?.status !== 'complete' || lanes.get('gpt')?.covered !== receipt.trackedTotal) fail('GPT fallback coverage is incomplete');
  if (receipt.independentReview?.status !== 'complete' || receipt.independentReview?.p0 !== 0) fail('independent P1 refutation is incomplete');
  const closure = receipt.closure ?? {};
  if (closure.status !== 'closed') fail('audit closure status is not closed');
  if (!/^[0-9a-f]{40}$/.test(closure.verifiedAgainstCommit ?? '')) fail('audit closure is not bound to a full commit');
  if (closure.verifiedClosed !== 50 || closure.rejected !== 1) fail('audit closure finding counts drifted');
  if (closure.openP0 !== 0 || closure.openP1 !== 0 || closure.openP2 !== 0) fail('audit closure reports open code findings');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} CDT$/.test(closure.verifiedAtCdt ?? '')) fail('audit closure timestamp is not labeled CDT');
  const findings = receipt.findings ?? [];
  const ids = new Set();
  for (const finding of findings) {
    if (ids.has(finding.id)) fail(`duplicate finding ${finding.id}`);
    ids.add(finding.id);
    if (!/^((S10|S[1-9])|L[1-3])-F\d{3}$/.test(finding.id ?? '')) fail(`invalid finding id ${finding.id}`);
    if (!['P0', 'P1', 'P2'].includes(finding.severity)) fail(`${finding.id} has invalid severity`);
    if (!['reproduced', 'rejected', 'fixed', 'verified'].includes(finding.status)) fail(`${finding.id} is not dispositioned`);
  }
  if (findings.length !== 51) fail(`expected 51 findings, got ${findings.length}`);
  if (findings.filter((finding) => finding.severity === 'P0').length !== 0) fail('P0 findings remain');
  if (findings.filter((finding) => finding.severity === 'P1').length !== 11) fail('P1 finding count drifted');
  if (findings.filter((finding) => finding.status === 'rejected').length !== 1) fail('rejected finding count drifted');
  return failures;
}

function expectMutation(name, receipt, files) {
  const failures = validateAuditReceipt(receipt, files);
  if (failures.length === 0) throw new Error(`${name} mutation escaped`);
}

const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
const files = readFrozenTree(receipt.frozenBase);
const failures = validateAuditReceipt(receipt, files);
try {
  execFileSync('git', ['merge-base', '--is-ancestor', receipt.closure.verifiedAgainstCommit, 'HEAD'], {
    cwd: root,
    timeout: 10_000,
    stdio: 'ignore',
  });
} catch {
  failures.push('audit closure commit is not an ancestor of HEAD');
}
if (failures.length > 0) {
  console.error(`check-deep-audit-coverage: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const wrongTotal = clone(receipt);
wrongTotal.slices[0].total -= 1;
expectMutation('wrong-total', wrongTotal, files);
const unread = clone(receipt);
unread.slices[1].unread = 1;
expectMutation('unread-unit', unread, files);
const candidate = clone(receipt);
candidate.findings[0].status = 'candidate';
expectMutation('candidate-finding', candidate, files);
const duplicate = clone(receipt);
duplicate.findings[1].id = duplicate.findings[0].id;
expectMutation('duplicate-finding', duplicate, files);
const livePending = clone(receipt);
livePending.liveSlices[2].status = 'pending';
expectMutation('pending-live-slice', livePending, files);
const noGrok = clone(receipt);
noGrok.externalLanes = noGrok.externalLanes.filter((lane) => lane.model !== 'grok-4.6');
expectMutation('missing-external-lane', noGrok, files);
const openClosure = clone(receipt);
openClosure.closure.openP1 = 1;
expectMutation('open-closure', openClosure, files);

console.log(`check-deep-audit-coverage: PASS (${files.length} files, 10 tracked slices, 3 live slices, ${receipt.findings.length} findings, SHA-bound closure, 7 mutants killed)`);
