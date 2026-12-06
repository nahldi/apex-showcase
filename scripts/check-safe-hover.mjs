#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'src/lib/useSafeHover.ts');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-safe-hover-'));

async function bundleImport(label, mutation = null) {
  let mutationRan = false;
  const result = await build({
    entryPoints: [sourcePath],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    plugins: mutation ? [{
      name: 'safe-hover-mutation',
      setup(api) {
        api.onLoad({ filter: /useSafeHover\.ts$/ }, (args) => {
          const source = fs.readFileSync(args.path, 'utf8');
          const changed = mutation(source);
          assert.notEqual(changed, source, 'safe-hover mutation anchor is stale');
          mutationRan = true;
          return { contents: changed, loader: 'ts' };
        });
      },
    }] : [],
  });
  assert.equal(mutationRan, Boolean(mutation), 'safe-hover mutation must run exactly when requested');
  const outfile = path.join(scratch, `${label}.mjs`);
  fs.writeFileSync(outfile, result.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

try {
  const source = fs.readFileSync(sourcePath, 'utf8');
  assert.match(source, /export function isPointerHeadingToRect\s*\(/);
  assert.match(source, /export function pointInTriangle\s*\(/);
  assert.match(source, /export function useSafeHover\s*(?:<|\()/);
  assert.match(source, /removeEventListener\('pointermove'/);
  assert.match(source, /clearTimeout\(/);

  const production = await bundleImport('production');
  const panel = { left: 200, top: 100, right: 320, bottom: 260 };
  assert.equal(production.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 190, y: 170 }, panel), true);
  assert.equal(production.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 120, y: 90 }, panel), false);
  assert.equal(production.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 150, y: 150 }, panel), false);
  assert.equal(production.pointInTriangle({ x: 2, y: 2 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }), true);
  assert.equal(production.pointInTriangle({ x: 9, y: 9 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }), false);
  assert.equal(production.pointInTriangle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }), false);

  const mutant = await bundleImport('mutant', (source) => source.replace(
    'return pointInTriangle(cur, prev, a, b);',
    'return false;',
  ));
  assert.equal(mutant.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 190, y: 170 }, panel), false,
    'the mutation tooth must kill a production geometry regression');

  console.log('check-safe-hover: PASS (production geometry, cleanup contract, 1 mutant killed)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
