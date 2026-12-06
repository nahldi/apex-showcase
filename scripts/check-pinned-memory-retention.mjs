#!/usr/bin/env node
                                                                                          
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-pinned-memory-'));
let failures = 0;

const expect = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}`);
    failures++;
  }
};

try {
  const fnStart = main.indexOf('function newestCompleteMemoryEntries(');
  const fnEnd = main.indexOf('\nconst newestProjectMemoryCache', fnStart);
  expect(fnStart >= 0 && fnEnd > fnStart, 'memory truncation function is extractable');

  if (fnStart >= 0 && fnEnd > fnStart) {
    const outfile = join(tmp, 'memory.mjs');
    await build({
      stdin: {
        contents: `${main.slice(fnStart, fnEnd)}\nexport { newestCompleteMemoryEntries };\n`,
        sourcefile: 'newest-memory.ts',
        loader: 'ts',
      },
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    const { newestCompleteMemoryEntries } = await import(pathToFileURL(outfile).href);

    const pinnedA = '- 📌 RULE A: always finish the active task';
    const pinnedB = '- 📌 RULE B: never publish without verification';
    const ordinary = Array.from(
      { length: 16 },
      (_, index) => `- ordinary-${String(index).padStart(2, '0')} ${'x'.repeat(28)}`,
    );
    const memory = ['# Project memory', '', pinnedA, pinnedB, ...ordinary].join('\n');
    const capped = newestCompleteMemoryEntries(memory, 230);

    expect(capped.includes(pinnedA), 'oldest pinned rule A is retained');
    expect(capped.includes(pinnedB), 'oldest pinned rule B is retained');
    expect(capped.indexOf(pinnedA) < capped.indexOf(pinnedB), 'pinned rules retain original order');
    expect(capped.includes(ordinary.at(-1)), 'newest non-pinned entry still fills remaining budget');
    expect(!capped.includes(ordinary[0]), 'old non-pinned entry is dropped');

    const pinsOnly = newestCompleteMemoryEntries(memory, 30);
    expect(pinsOnly.includes(pinnedA) && pinsOnly.includes(pinnedB), 'all pins survive even when pins exceed the cap');
    expect(!pinsOnly.includes(ordinary.at(-1)), 'no non-pinned entry is added when pins exhaust the cap');
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck:pinned-memory-retention FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:pinned-memory-retention passed');
