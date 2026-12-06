#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOKEN_PREFIX = '--apex-owner-token=';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function fail(message) {
  console.error(`owned guard wrapper: ${message}`);
  process.exitCode = 1;
}

const [tokenArgument, targetArgument, ...guardArguments] = process.argv.slice(2);
const ownerToken = String(tokenArgument || '').startsWith(TOKEN_PREFIX)
  ? String(tokenArgument).slice(TOKEN_PREFIX.length).toLowerCase()
  : '';

if (!/^[0-9a-f]{32,64}$/.test(ownerToken)) {
  fail('missing or invalid owner token');
} else if (!targetArgument) {
  fail('missing guard target');
} else {
  const target = path.resolve(root, String(targetArgument));
  const insideRoot = target.startsWith(`${root}${path.sep}`);
  let stat = null;
  try { stat = fs.lstatSync(target); } catch {}
  if (!insideRoot || !stat?.isFile() || stat.isSymbolicLink()) {
    fail('guard target must be a regular non-link file inside the repository');
  } else {
    process.argv = [process.execPath, target, ...guardArguments];
    try {
      await import(pathToFileURL(target).href);
    } catch (error) {
      fail(error?.stack || error?.message || error);
    }
  }
}
