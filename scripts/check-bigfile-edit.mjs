#!/usr/bin/env node
                                                                         
                                                                 
                                                                           
                                                                              
                                                                               
                                                                           
                                                                       

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(join(tmpdir(), 'apex-bigfile-edit-'));
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const okMsg = (message) => console.log('  ok:', message);
const expect = (condition, message) => (condition ? okMsg(message) : fail(message));

async function bundleImport(mutate) {
  const entry = join(root, 'electron/bigFileEdit.ts');
  const outfile = join(temp, `bigfile-${Math.random().toString(36).slice(2)}.mjs`);
  const options = { outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' };
  if (mutate) {
    const source = readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
    const patched = mutate(source);
    if (patched === source) throw new Error('negative mutation did not change the source');
    options.stdin = { contents: patched, resolveDir: dirname(entry), sourcefile: entry, loader: 'ts' };
  } else {
    options.entryPoints = [entry];
  }
  await build(options);
  return import(pathToFileURL(outfile).href);
}

                                                                               
const N = 45000;
const filler = 'the quick brown fox jumps over the lazy dog padding segment here';
const baseLines = [];
for (let i = 0; i < N; i++) baseLines.push(`L${String(i).padStart(6, '0')}: ${filler} ${i}`);
baseLines[39999] = 'UNIQUE_ANCHOR_TARGET marker line for the anchored edit test';
baseLines[40000] = 'SECOND_LINE_AFTER_ANCHOR content';
baseLines[40001] = 'THIRD_LINE_AFTER_ANCHOR content';
baseLines[100] = 'DUPLICATE_MARKER occurrence one';
baseLines[20000] = 'DUPLICATE_MARKER occurrence two';
baseLines[44000] = 'DUPLICATE_MARKER occurrence three';
const FIXTURE = baseLines.join('\n') + '\n';

let fixtureSeq = 0;
function freshFixture() {
  const p = join(temp, `main-${fixtureSeq++}.ts`);
  writeFileSync(p, FIXTURE, 'utf8');
  return p;
}
const policy = () => ({ trustedRoots: [temp] });
const MAXB = 12 * 1024 * 1024;

try {
  expect(Buffer.byteLength(FIXTURE) >= 3 * 1024 * 1024, `fixture is >= 3MB (${(Buffer.byteLength(FIXTURE) / 1048576).toFixed(2)}MB)`);

  const mod = await bundleImport();
  expect(typeof mod.resolveAnchoredSplice === 'function', 'exports resolveAnchoredSplice');
  expect(typeof mod.applyAnchoredEdit === 'function', 'exports applyAnchoredEdit');

                                                                               
  const small = 'a\nb\nc\nd\n';
  const insAfter = mod.resolveAnchoredSplice(small, { anchor: { start_text: 'b' }, action: 'insert_after', content: 'X' });
  expect(insAfter.ok && insAfter.after === 'a\nb\nX\nc\nd\n', 'insert_after splices below the anchor line');
  const insBefore = mod.resolveAnchoredSplice(small, { anchor: { start_text: 'c' }, action: 'insert_before', content: 'Y' });
  expect(insBefore.ok && insBefore.after === 'a\nb\nY\nc\nd\n', 'insert_before splices above the anchor line');
  const repEnd = mod.resolveAnchoredSplice(small, { anchor: { start_text: 'b' }, action: 'replace_range', end_line: 3, content: 'Z' });
  expect(repEnd.ok && repEnd.after === 'a\nZ\nd\n', 'replace_range end_line removes the inclusive range');
  const repText = mod.resolveAnchoredSplice(small, { anchor: { line: 1 }, action: 'replace_range', end_text: 'c', content: 'Q' });
  expect(repText.ok && repText.after === 'Q\nd\n', 'replace_range end_text + line anchor removes through end_text line');
  const delRange = mod.resolveAnchoredSplice(small, { anchor: { start_text: 'b' }, action: 'replace_range', end_line: 2, content: '' });
  expect(delRange.ok && delRange.after === 'a\nc\nd\n', 'replace_range with empty content deletes the range');

                                                                               
  const dupSmall = 'x\ndup\ny\ndup\nz\n';
  const amb = mod.resolveAnchoredSplice(dupSmall, { anchor: { start_text: 'dup' }, action: 'insert_after', content: 'M' });
  expect(!amb.ok && amb.occurrences === 2, 'ambiguous anchor fails closed with the occurrence count');
  const disamb = mod.resolveAnchoredSplice(dupSmall, { anchor: { start_text: 'dup', occurrence: 2 }, action: 'insert_after', content: 'M' });
  expect(disamb.ok && disamb.after === 'x\ndup\ny\ndup\nM\nz\n', 'occurrence selects the Nth match');
  const notFound = mod.resolveAnchoredSplice(small, { anchor: { start_text: 'nope' }, action: 'insert_after', content: 'M' });
  expect(!notFound.ok && /not found/i.test(notFound.error), 'missing anchor fails closed');
  const badRange = mod.resolveAnchoredSplice(small, { anchor: { line: 1 }, action: 'replace_range', content: 'M' });
  expect(!badRange.ok && /end_line or end_text/.test(badRange.error), 'replace_range without an end fails closed');

                                                                               
  const f1 = freshFixture();
  const a1 = mod.applyAnchoredEdit(f1, { anchor: { start_text: 'UNIQUE_ANCHOR_TARGET' }, action: 'insert_after', content: 'INSERTED_AFTER_LINE' }, policy(), MAXB);
  expect(a1.summary.anchorLine === 40000, 'apply resolves the unique anchor at line 40000');
  expect(a1.before === FIXTURE, 'atomic apply returns the complete prior content for undo');
  const out1 = readFileSync(f1, 'utf8').split('\n');
  expect(out1[39999].startsWith('UNIQUE_ANCHOR_TARGET') && out1[40000] === 'INSERTED_AFTER_LINE', 'insert_after wrote the block right below the anchor on disk');

  const f2 = freshFixture();
  const a2 = mod.applyAnchoredEdit(f2, { anchor: { start_text: 'UNIQUE_ANCHOR_TARGET' }, action: 'replace_range', end_line: 40002, content: 'REPLACED_BLOCK_ONE\nREPLACED_BLOCK_TWO' }, policy(), MAXB);
  expect(a2.summary.removedLines === 3 && a2.summary.addedLines === 2, 'replace_range summary reports -3/+2 lines');
  const out2 = readFileSync(f2, 'utf8');
  expect(!out2.includes('UNIQUE_ANCHOR_TARGET') && out2.includes('REPLACED_BLOCK_ONE\nREPLACED_BLOCK_TWO'), 'replace_range rewrote lines 40000-40002 on disk');

                                                                                
  const f3 = freshFixture();
  const before3 = readFileSync(f3);
  let threwAmbiguous = false;
  try { mod.applyAnchoredEdit(f3, { anchor: { start_text: 'DUPLICATE_MARKER' }, action: 'insert_after', content: 'NOPE' }, policy(), MAXB); }
  catch (e) { threwAmbiguous = /ambiguous|3 occurrences/i.test(String(e.message)); }
  expect(threwAmbiguous, 'ambiguous anchor throws on the apply path');
  expect(Buffer.compare(before3, readFileSync(f3)) === 0, 'ambiguous anchor leaves the file byte-identical (fail closed)');

  const f3b = freshFixture();
  const a3b = mod.applyAnchoredEdit(f3b, { anchor: { start_text: 'DUPLICATE_MARKER', occurrence: 3 }, action: 'insert_before', content: 'DISAMB_OK' }, policy(), MAXB);
  expect(a3b.summary.anchorLine === 44001, 'occurrence=3 targets the third duplicate on the apply path');

                                                                               
  const outsideDir = mkdtempSync(join(tmpdir(), 'apex-bigfile-outside-'));
  const outsideFile = join(outsideDir, 'outside.ts');
  writeFileSync(outsideFile, FIXTURE, 'utf8');
  const outsideBefore = readFileSync(outsideFile);
  let threwOutside = false;
  try { mod.applyAnchoredEdit(outsideFile, { anchor: { start_text: 'UNIQUE_ANCHOR_TARGET' }, action: 'insert_after', content: 'HACK' }, policy(), MAXB); }
  catch { threwOutside = true; }
  expect(threwOutside, 'out-of-workspace path is denied (trustedRoots excludes it)');
  expect(Buffer.compare(outsideBefore, readFileSync(outsideFile)) === 0, 'denied out-of-workspace target is left untouched');
  rmSync(outsideDir, { recursive: true, force: true });

                                                                               
  const f4 = freshFixture();
  let threwOversize = false;
  try { mod.applyAnchoredEdit(f4, { anchor: { line: 1 }, action: 'insert_after', content: 'X' }, policy(), 1024); }
  catch { threwOversize = true; }
  expect(threwOversize, 'file over the maxBytes ceiling fails closed');
  expect(readFileSync(f4, 'utf8') === FIXTURE, 'oversize-denied file stays unchanged');

                                                                                 
  const mutAmb = await bundleImport((s) => s.replace('if (hits.length > 1) {', 'if (false) {'));
  const teeth1 = mutAmb.resolveAnchoredSplice(dupSmall, { anchor: { start_text: 'dup' }, action: 'insert_after', content: 'M' });
  expect(teeth1.ok === true, 'TEETH: disabling the ambiguity guard makes a dup anchor silently apply (assertion bites)');

                                                                                 
  const mutRange = await bundleImport((s) => s.replace(
    'const endOffset = endLine + 1 < lineCount ? starts[endLine + 1] : before.length;',
    'const endOffset = startOffset;'));
  const teeth2 = mutRange.resolveAnchoredSplice(small, { anchor: { start_text: 'b' }, action: 'replace_range', end_line: 3, content: 'Z' });
  expect(teeth2.ok && teeth2.after !== repEnd.after, 'TEETH: corrupting the range end offset changes replace_range output (assertion bites)');

                                                                               
  const main = readFileSync(join(root, 'electron/main.ts'), 'utf8');
  const pathScope = readFileSync(join(root, 'electron/pathScope.ts'), 'utf8');
  const sourceSection = (source, start, end) => {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    return from >= 0 && to > from ? source.slice(from, to) : '';
  };
  expect(main.includes("from './bigFileEdit.js'"), 'main imports the bigFileEdit module');
  expect(main.includes("name: 'edit_file_anchored'"), 'main registers the edit_file_anchored tool schema');
  expect(main.includes("if (name === 'edit_file_anchored') {"), 'main dispatches edit_file_anchored');
  expect(main.includes('applyAnchoredEdit(requestedPath, spec, agentMutationPolicy()'), 'dispatch applies through the secure mutation policy');
  expect(main.includes("pushFileUndo({ path: editedPath, before, tool: 'edit_file_anchored'"), 'anchored edit registers an undo entry');
  expect(main.includes("new Set(['write_file', 'edit_file', 'edit_file_anchored', 'bash', 'shell_exec'])"), 'edit_file_anchored is scope-gated');
  expect(main.includes("if (t === 'edit_file_anchored') {"), 'dry_run_op previews edit_file_anchored');
  expect(main.includes("toolName === 'edit_file_anchored'"), 'acceptEdits auto-allows edit_file_anchored');

                                                                              
  const dryRunSource = sourceSection(main, "if (name === 'dry_run_op') {", "if (name === 'auth_scope_create')");
  const editPreviewSource = sourceSection(dryRunSource, "if (t === 'edit_file') {", "if (t === 'edit_file_anchored') {");
  const anchoredPreviewSource = sourceSection(dryRunSource, "if (t === 'edit_file_anchored') {", "return \`error: unsupported tool for dry_run_op:");
  const previewHelperSource = sourceSection(dryRunSource, 'const previewEditTarget =', "if (t === 'edit_file') {");
  const previewCapSource = sourceSection(previewHelperSource, 'if (stat.size > AGENT_TEXT_EDIT_MAX_BYTES)', 'return { canonicalPath: canonical.path };');
  const resolvedAt = previewHelperSource.indexOf('const resolvedPath = resolveAgentPath(rawPath);');
  const readScopeAt = previewHelperSource.indexOf('const denied = assertAgentReadAccess(resolvedPath);');
  const readScopeRefusalAt = previewHelperSource.indexOf('if (denied) return JSON.stringify({ ok: false');
  const previewStatAt = previewHelperSource.indexOf('fs.statSync(canonical.path)');
  expect(
    resolvedAt >= 0 && readScopeAt > resolvedAt && readScopeRefusalAt > readScopeAt && previewStatAt > readScopeRefusalAt,
    'dry_run edit previews refuse out-of-read-scope paths before stat or read',
  );
  expect(
    previewCapSource.includes('ok: false') &&
      previewCapSource.includes('would_apply: false') &&
      previewCapSource.includes('file too large to preview'),
    'dry_run edit previews refuse >12MB files with the existing JSON error shape before read',
  );
  expect(
    dryRunSource.includes('const previewEditTarget = (rawPath: string, tool: string)') &&
      dryRunSource.includes('canonicalAgentMutationTarget(resolveAgentPath(rawPath))'),
    'dry_run edit previews resolve through the real canonical mutation scope',
  );
  expect(
    dryRunSource.includes('fs.statSync(canonical.path)') &&
      dryRunSource.includes('stat.size > AGENT_TEXT_EDIT_MAX_BYTES') &&
      dryRunSource.includes('file too large to preview'),
    'dry_run edit previews reject files above the shared edit ceiling before reading',
  );
  expect(
    editPreviewSource.includes('previewEditTarget(p, t)') &&
      editPreviewSource.includes("fs.readFileSync(preview.canonicalPath, 'utf-8')"),
    'edit_file dry_run uses the scoped, capped canonical preview target',
  );
  expect(
    anchoredPreviewSource.includes('previewEditTarget(p, t)') &&
      anchoredPreviewSource.includes("fs.readFileSync(preview.canonicalPath, 'utf-8')"),
    'edit_file_anchored dry_run uses the scoped, capped canonical preview target',
  );

                                                                               
  const secureEdit = sourceSection(pathScope, 'export function secureEditTextFile(', '/** Delete through a validated same-directory quarantine generation. */');
  const writeBound = sourceSection(pathScope, 'function writeBoundFile(', 'interface BoundFileBackup');
  expect(
    secureEdit.includes("uniqueStagePath(opened.canonicalPath, 'edit')") &&
      secureEdit.includes("fs.openSync(stageCheck.canonicalPath, 'wx+', 0o600)"),
    'secureEditTextFile writes to an exclusive same-directory temporary file',
  );
  expect(
    secureEdit.includes('writeBoundFile(stageFd, after)') &&
      writeBound.includes('fs.fsyncSync(fd)'),
    'secureEditTextFile fsyncs the complete temporary generation before publication',
  );
  expect(
    secureEdit.includes('fs.renameSync(stagePath, targetCheck.canonicalPath)'),
    'secureEditTextFile atomically renames the temporary generation over the target',
  );
  expect(
    secureEdit.includes('cleanupBoundStage(stagePath, stageIdentity)') &&
      secureEdit.includes('finally'),
    'secureEditTextFile cleans its temporary file on every exit path',
  );
  expect(
    !secureEdit.includes('writeBoundFile(fd, after)'),
    'secureEditTextFile never truncates the original generation in place',
  );

                                                                              
  const approval = readFileSync(join(root, 'electron/actionApproval.ts'), 'utf8');
  expect(approval.includes("edit_file_anchored: 'workspace-write'"), 'actionApproval classifies edit_file_anchored as workspace-write');
  expect(approval.includes("new Set(['write_file', 'edit_file', 'edit_file_anchored'])"), 'FILE_WRITE_TOOLS includes edit_file_anchored');
  expect(approval.includes("'write_file', 'edit_file', 'edit_file_anchored']"), 'MODIFY_ALLOWED_TOOLS includes edit_file_anchored');

                                                                               
  expect(main.includes('if (fact.length > 900)') && main.includes('max 900 chars'), 'remember cap raised to 900');
  expect(main.includes('if (text.length > 900)'), 'memory_core append cap raised to 900');
  expect(!main.includes('fact.length > 600') && !main.includes('text.length > 600'), 'no stale 600-char remember/memory_core caps remain');

  if (failures) throw new Error(`${failures} assertion(s) failed`);
  console.log('check:bigfile-edit OK');
} catch (error) {
  console.error('check:bigfile-edit FAILED:', error.message);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
