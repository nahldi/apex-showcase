#!/usr/bin/env node

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, truncateSync, writeFileSync, writeSync } from 'node:fs';
import { open as openFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(join(tmpdir(), 'apex-lab-bounded-read-'));
let failures = 0;
const fail = (message) => { failures += 1; console.error(`FAIL: ${message}`); };
const ok = (message) => console.log(`  ok: ${message}`);

try {
  const source = readFileSync(join(root, 'electron', 'tools', 'labEngines.ts'), 'utf8');
  if (/readFile\(path\.join\(labDir, 'out', 'result\.txt'\)/.test(source)) {
    fail('Ghidra result.txt still uses an unbounded readFile');
  } else if (!/readAnalyzerTextBounded\(resultPath, ANALYZER_TEXT_CAP_BYTES, \{/.test(source)) {
    fail('preserved Ghidra result is not wired through the bounded reader');
  } else {
    ok('preserved Ghidra result is wired through the bounded reader');
  }
  if (/resultA\.trim\(\)\s*[!=]==?\s*b\.result\.trim\(\)/.test(source)) {
    fail('Ghidra diff still compares capped text prefixes');
  } else if (!/a\.resultHash\s*===\s*b\.resultHash/.test(source)) {
    fail('Ghidra diff does not compare full streamed artifact hashes');
  } else {
    ok('Ghidra equality uses full streamed artifact hashes');
  }
  if (!source.includes('not observed in partial analyzer output') || !source.includes('analyzer_partial: analyzerPartial')) {
    fail('single-run summaries do not expose partial analyzer truth');
  } else if (!/analyzerPreviewResult\(decompiled, 60_000, analyzerPartial\)/.test(source)) {
    fail('bounded response preview can still slice away its partial marker');
  } else {
    ok('single-run summaries and response previews preserve partial truth');
  }
  if (!source.includes('symbols_preview_truncated:') || !source.includes('a_only_truncated:') || !source.includes('b_only_truncated:')) {
    fail('capped symbol and diff arrays do not expose truncation metadata');
  } else if (!source.includes('timed_out: a.timedOut || !!b?.timedOut')) {
    fail('B-side analyzer timeout is not included in returned timeout truth');
  } else {
    ok('capped arrays and both analyzer timeout sides expose explicit metadata');
  }
  if (!source.includes('analyzerProcessSucceeded(a.code, a.timedOut)')
    || !source.includes('analyzerProcessSucceeded(b.code, b.timedOut)')
    || !source.includes('analyzer_exit_codes:')) {
    fail('process exit status is not part of analyzer completeness and returned metadata');
  } else {
    ok('process exit status gates analyzer completeness and is returned');
  }
  if (/diffAgainst \? \[path\.join\(labDir, 'out', 'result-b\.txt'\)\]/.test(source)) {
    fail('artifact list still fabricates a B path');
  } else if (!source.includes('b?.resultPath')) {
    fail('artifact list does not use the actual preserved B path');
  } else {
    ok('artifact list contains only actual preserved paths');
  }

  const bundle = join(temp, 'lab-engines.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'tools', 'labEngines.ts')],
    outfile: bundle,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const {
    analyzerPreview,
    analyzerPreviewResult,
    analyzerProcessSucceeded,
    parseSymbols,
    preserveAnalyzerResult,
    readAnalyzerTextBounded,
  } = await import(pathToFileURL(bundle).href);

  if (!analyzerProcessSucceeded(0, false) || analyzerProcessSucceeded(1, false)
    || analyzerProcessSucceeded(null, false) || analyzerProcessSucceeded(0, true)) {
    fail('analyzer process success predicate accepts timeout/null/nonzero exits');
  } else {
    ok('timeout, null, and nonzero analyzer exits cannot claim success');
  }

  const small = join(temp, 'small.txt');
  writeFileSync(small, 'small analyzer result', 'utf8');
  const smallResult = await readAnalyzerTextBounded(small, 64);
  const smallHash = createHash('sha256').update('small analyzer result').digest('hex');
  if (smallResult.text !== 'small analyzer result' || smallResult.truncated || smallResult.size !== 21 || !smallResult.stable || smallResult.sha256 !== smallHash) {
    fail('small artifact changed or was marked truncated');
  } else {
    ok('small artifacts remain byte-complete with a full digest');
  }

  const huge = join(temp, 'huge.txt');
  const fd = openSync(huge, 'w');
  try {
    writeSync(fd, Buffer.from('PREFIX-THAT-MUST-SURVIVE', 'utf8'));
    truncateSync(huge, 256 * 1024 * 1024);
  } finally {
    closeSync(fd);
  }

  const cap = 4096;
  const originalAllocUnsafe = Buffer.allocUnsafe;
  let largestAllocation = 0;
  Buffer.allocUnsafe = function trackedAllocUnsafe(size) {
    largestAllocation = Math.max(largestAllocation, Number(size));
    return originalAllocUnsafe(size);
  };
  let hugeResult;
  try {
    hugeResult = await readAnalyzerTextBounded(huge, cap);
  } finally {
    Buffer.allocUnsafe = originalAllocUnsafe;
  }

  if (!hugeResult.truncated || hugeResult.size !== 256 * 1024 * 1024) {
    fail('large sparse artifact was not reported as truncated with its on-disk size');
  } else if (!hugeResult.text.startsWith('PREFIX-THAT-MUST-SURVIVE')) {
    fail('bounded read lost the artifact prefix');
  } else if (!hugeResult.text.includes('[APEX: analyzer output truncated; complete artifact saved separately on disk]')) {
    fail('bounded read omitted the explicit truncation marker');
  } else if (Buffer.byteLength(hugeResult.text, 'utf8') > cap + 128) {
    fail('bounded result exceeded the configured cap plus marker');
  } else if (largestAllocation > 128 * 1024) {
    fail(`streaming reader allocated an unexpectedly large ${largestAllocation}-byte buffer`);
  } else {
    ok('256 MiB artifact is streamed with bounded buffers and returns a marked prefix');
  }

  const utf8Split = join(temp, 'utf8-split.txt');
  writeFileSync(utf8Split, Buffer.from([0x41, 0x42, 0x43, 0xc3, 0xa9]));
  const utf8Result = await readAnalyzerTextBounded(utf8Split, 4);
  if (!utf8Result.truncated || utf8Result.text.includes('\uFFFD') || !utf8Result.text.startsWith('ABC')) {
    fail('UTF-8 split at the byte cap produced a replacement character or lost the complete prefix');
  } else {
    ok('UTF-8 split at the cap retains only complete code points');
  }

  const cappedPreview = analyzerPreview('X'.repeat(1000), 256, false);
  if (!cappedPreview.startsWith('[APEX: PARTIAL analyzer preview;') || cappedPreview.length > 256) {
    fail('preview-owned character cap was not marked partial within its output limit');
  } else {
    ok('preview-owned character caps are marked partial');
  }
  const noticeConsumesCapacity = analyzerPreviewResult('Y'.repeat(256), 256, true);
  if (!noticeConsumesCapacity.truncated || noticeConsumesCapacity.text.length > 256) {
    fail('partial notice capacity was omitted from preview truncation metadata');
  } else {
    ok('partial notice capacity participates in preview truncation metadata');
  }
  const parsedSymbols = parseSymbols('== SYMBOLS ==\nalpha @ 0x1\nbeta @ 0x2\n[APEX: analyzer output truncated]\n');
  if (parsedSymbols.length !== 2 || parsedSymbols.some((item) => item.includes('[APEX:'))) {
    fail('analyzer status marker leaked into parsed symbol inventory');
  } else {
    ok('analyzer status markers are excluded from symbol inventories');
  }

  const samePrefixA = join(temp, 'same-prefix-a.txt');
  const samePrefixB = join(temp, 'same-prefix-b.txt');
  writeFileSync(samePrefixA, `${'P'.repeat(128)}A`, 'utf8');
  writeFileSync(samePrefixB, `${'P'.repeat(128)}B`, 'utf8');
  const prefixA = await readAnalyzerTextBounded(samePrefixA, 64);
  const prefixB = await readAnalyzerTextBounded(samePrefixB, 64);
  if (!prefixA.truncated || !prefixB.truncated || prefixA.sha256 === prefixB.sha256) {
    fail('same-prefix artifacts with different suffixes were not distinguished by full hashes');
  } else {
    ok('same-prefix artifacts with different suffixes have different full hashes');
  }

  const lab = join(temp, 'lab');
  const out = join(lab, 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'result.txt'), 'complete A', 'utf8');
  const savedA = await preserveAnalyzerResult(lab, 'a');
  writeFileSync(join(out, 'result.txt'), 'complete B', 'utf8');
  const savedB = await preserveAnalyzerResult(lab, 'b');
  if (readFileSync(savedA, 'utf8') !== 'complete A' || readFileSync(savedB, 'utf8') !== 'complete B') {
    fail('preserving B deleted or overwrote the complete A artifact');
  } else {
    ok('complete A and B artifacts remain at stable separate paths');
  }

  const mutating = join(temp, 'mutating.txt');
  const mutationFd = openSync(mutating, 'w');
  try {
    writeSync(mutationFd, Buffer.from('MUTATION-PREFIX', 'utf8'));
    truncateSync(mutating, 8 * 1024 * 1024);
  } finally {
    closeSync(mutationFd);
  }
  const probeHandle = await openFile(mutating, 'r');
  const handlePrototype = Object.getPrototypeOf(probeHandle);
  const originalCreateReadStream = handlePrototype.createReadStream;
  await probeHandle.close();
  let mutated = false;
  let mutationError;
  handlePrototype.createReadStream = function createMutatingReadStream(options) {
    const stream = originalCreateReadStream.call(this, options);
    if (!mutated) {
      stream.once('data', () => {
        try {
          truncateSync(mutating, 2 * 1024 * 1024);
          mutated = true;
        } catch (error) {
          mutationError = error;
        }
      });
    }
    return stream;
  };
  let mutationResult;
  try {
    mutationResult = await readAnalyzerTextBounded(mutating, 1024);
  } finally {
    handlePrototype.createReadStream = originalCreateReadStream;
  }
  if (mutationError) {
    fail(`mutation fixture failed: ${mutationError instanceof Error ? mutationError.message : String(mutationError)}`);
  } else if (!mutated || !mutationResult.stable || mutationResult.size !== 2 * 1024 * 1024) {
    fail('artifact mutation was not detected and retried to a stable truthful snapshot');
  } else {
    ok('mid-read mutation is detected and retried to a stable snapshot');
  }

  const replaced = join(temp, 'replaced.txt');
  const replacedOld = join(temp, 'replaced-old.txt');
  writeFileSync(replaced, `${'O'.repeat(1024 * 1024)}-old`, 'utf8');
  let pathReplaced = false;
  let replacementError;
  handlePrototype.createReadStream = function createReplacingReadStream(options) {
    const stream = originalCreateReadStream.call(this, options);
    if (!pathReplaced) {
      stream.once('data', () => {
        try {
          renameSync(replaced, replacedOld);
          writeFileSync(replaced, 'replacement-path-content', 'utf8');
          pathReplaced = true;
        } catch (error) {
          replacementError = error;
        }
      });
    }
    return stream;
  };
  let replacementResult;
  try {
    replacementResult = await readAnalyzerTextBounded(replaced, 128);
  } finally {
    handlePrototype.createReadStream = originalCreateReadStream;
  }
  const replacementHash = createHash('sha256').update('replacement-path-content').digest('hex');
  if (replacementError) {
    fail(`path replacement fixture failed: ${replacementError instanceof Error ? replacementError.message : String(replacementError)}`);
  } else if (!pathReplaced || !replacementResult.stable || replacementResult.text !== 'replacement-path-content' || replacementResult.sha256 !== replacementHash) {
    fail('pathname replacement was not detected and retried against the new inode');
  } else {
    ok('pathname replacement is detected and retried against the current inode');
  }

  const retryRead = join(temp, 'retry-read.txt');
  writeFileSync(retryRead, 'retry succeeded', 'utf8');
  let streamAttempts = 0;
  handlePrototype.createReadStream = function createFailingReadStream(options) {
    streamAttempts += 1;
    if (streamAttempts === 1) {
      return {
        async *[Symbol.asyncIterator]() {
          throw new Error('injected stream read failure');
        },
      };
    }
    return originalCreateReadStream.call(this, options);
  };
  let retryResult;
  try {
    retryResult = await readAnalyzerTextBounded(retryRead, 128);
  } finally {
    handlePrototype.createReadStream = originalCreateReadStream;
  }
  if (streamAttempts !== 2 || !retryResult.stable || retryResult.text !== 'retry succeeded') {
    fail('transient stream read error did not retry once and recover');
  } else {
    ok('transient stream read errors retry once and recover');
  }

  const policyLimited = await readAnalyzerTextBounded(samePrefixA, 16, { maxHashBytes: 64, timeoutMs: 1000 });
  if (policyLimited.hashComplete || policyLimited.sha256 || !policyLimited.text.includes('bounded I/O policy')) {
    fail('bounded I/O policy did not disable exact comparison truthfully');
  } else {
    ok('hash byte policy bounds I/O and disables exact comparison truthfully');
  }

  const exactHashCap = join(temp, 'exact-hash-cap.txt');
  writeFileSync(exactHashCap, 'H'.repeat(64), 'utf8');
  const exactHashResult = await readAnalyzerTextBounded(exactHashCap, 16, { maxHashBytes: 64, timeoutMs: 1000 });
  if (!exactHashResult.hashComplete || !exactHashResult.sha256) {
    fail('artifact exactly equal to the hash byte cap was marked incomplete');
  } else {
    ok('artifact exactly at the hash byte cap retains a complete digest');
  }

  const stalled = join(temp, 'stalled.txt');
  writeFileSync(stalled, 'stalled stream fixture', 'utf8');
  let rejectStalled;
  handlePrototype.createReadStream = function createStalledReadStream() {
    return {
      [Symbol.asyncIterator]() {
        return {
          next() {
            return new Promise((_resolve, reject) => { rejectStalled = reject; });
          },
          return() { return Promise.resolve({ done: true }); },
        };
      },
      destroy(error) { rejectStalled?.(error); },
    };
  };
  const stalledStarted = Date.now();
  let stalledResult;
  try {
    stalledResult = await readAnalyzerTextBounded(stalled, 16, { timeoutMs: 100 });
  } finally {
    handlePrototype.createReadStream = originalCreateReadStream;
  }
  if (Date.now() - stalledStarted > 1000 || stalledResult.hashComplete || !/exceeded 100ms/.test(stalledResult.error || '')) {
    fail('stalled stream was not destroyed by the real wall-time bound');
  } else {
    ok('stalled stream is destroyed by the real wall-time bound');
  }

  const unstableThenError = join(temp, 'unstable-then-error.txt');
  const unstableThenOld = join(temp, 'unstable-then-error-old.txt');
  writeFileSync(unstableThenError, 'first inode', 'utf8');
  let unstableAttempts = 0;
  handlePrototype.createReadStream = function createUnstableThenFailingReadStream(options) {
    unstableAttempts += 1;
    if (unstableAttempts === 1) {
      const stream = originalCreateReadStream.call(this, options);
      stream.once('data', () => {
        renameSync(unstableThenError, unstableThenOld);
        writeFileSync(unstableThenError, 'replacement inode', 'utf8');
      });
      return stream;
    }
    return {
      async *[Symbol.asyncIterator]() {
        throw new Error('second pass read failed');
      },
      destroy() {},
    };
  };
  let unstableErrorResult;
  try {
    unstableErrorResult = await readAnalyzerTextBounded(unstableThenError, 64, { timeoutMs: 1000 });
  } finally {
    handlePrototype.createReadStream = originalCreateReadStream;
  }
  if (unstableAttempts !== 2 || unstableErrorResult.stable || unstableErrorResult.hashComplete
    || !/second pass read failed/.test(unstableErrorResult.error || '')
    || !unstableErrorResult.text.includes('could not be read reliably')) {
    fail('failed retry after an unstable first pass hid the final read error');
  } else {
    ok('failed retry after an unstable first pass surfaces an explicit error');
  }

  const controller = new AbortController();
  controller.abort();
  const aborted = await readAnalyzerTextBounded(huge, 16, { signal: controller.signal, timeoutMs: 1000 });
  if (aborted.hashComplete || aborted.stable || !aborted.error) {
    fail('aborted artifact collection did not stop with an explicit error state');
  } else {
    ok('artifact collection honors cancellation with an explicit error state');
  }

  const clamped = await readAnalyzerTextBounded(small, Number.POSITIVE_INFINITY);
  if (clamped.text !== 'small analyzer result') fail('non-finite caller cap was not safely normalized');
  else ok('non-finite caller cap is safely normalized');
} catch (error) {
  fail(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  rmSync(temp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n${failures} lab-engine bounded-read check(s) failed.`);
  process.exit(1);
}
console.log('\nLab-engine bounded-read checks passed.');
