import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const main = readFileSync(resolve('electron/main.ts'), 'utf8');

function calls(source) {
  const needle = 'filterToolsForSessionScope(';
  const found = [];
  let cursor = 0;
  while ((cursor = source.indexOf(needle, cursor)) >= 0) {
    const start = cursor;
    let depth = 0;
    let quote = '';
    let escaped = false;
    let end = -1;
    for (let i = cursor + needle.length - 1; i < source.length; i++) {
      const ch = source[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
      if (ch === '(') depth++;
      if (ch === ')' && --depth === 0) { end = i + 1; break; }
    }
    if (end < 0) throw new Error('unterminated filterToolsForSessionScope call');
    found.push({ start, text: source.slice(start, end) });
    cursor = end;
  }
  return found;
}

function violations(source) {
  const found = calls(source);
  const errors = [];
  if (found.length !== 4) errors.push(`expected 4 filterToolsForSessionScope call sites, found ${found.length}`);
  found.forEach((call, index) => {
    if (!/\{[\s\S]*?appViewHint:\s*payload\.appView[\s\S]*?authoritative:\s*true[\s\S]*?\}/.test(call.text)) {
      errors.push(`call site ${index + 1} is not authoritative with appViewHint`);
    }
  });
  return errors;
}

const errors = violations(main);
if (errors.length) {
  console.error('check-tool-scope-authoritative: FAIL');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const first = calls(main)[0];
const changed = first.text.replace(/,\s*\{\s*appViewHint:\s*payload\.appView,\s*authoritative:\s*true\s*\}/, '');
if (changed === first.text) throw new Error('authoritative-removal mutation setup failed');
const mutant = main.slice(0, first.start) + changed + main.slice(first.start + first.text.length);
if (!violations(mutant).some((error) => error.includes('call site 1'))) {
  throw new Error('authoritative-removal mutation escaped');
}

console.log('check-tool-scope-authoritative: PASS (4/4 call sites authoritative; removal mutation rejected)');
