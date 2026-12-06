#!/usr/bin/env node
import fs from 'node:fs';

const FILE = new URL('../electron/interactiveTerminal.ts', import.meta.url);
const source = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');

function slice(text, startText, endText) {
  const start = text.indexOf(startText);
  if (start < 0) return '';
  const end = text.indexOf(endText, start + startText.length);
  return text.slice(start, end < 0 ? text.length : end);
}

function violations(text) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const delay = Number(/const PERSIST_DEBOUNCE_MS = (\d+)/.exec(text)?.[1] || 0);
  const schedule = slice(text, 'private schedulePersist()', '/**\n   * Write current state out NOW');
  const persist = slice(text, 'private persist()', 'private pruneHistory');
  const resize = slice(text, 'resize(owner:', 'wait(owner:');
  const dispose = slice(text, 'disposeAll(): void', '\n  }\n}');

  need(delay >= 50 && delay <= 2000, 'resize persistence debounce must stay bounded between 50ms and 2s');
  need(/setTimeout\(\(\) =>[\s\S]*this\.persist\(\)/.test(schedule), 'debounce timer must eventually persist');
  need(/\.unref\?\.\(\)/.test(schedule), 'geometry persistence must not keep Apex alive');
  need(/if \(this\.persistTimer\)[\s\S]*clearTimeout\(this\.persistTimer\)/.test(persist), 'a real persist must cancel the pending debounce');
  need(/this\.schedulePersist\(\)/.test(resize), 'resize must schedule one coalesced write');
  need(!/this\.persist\(\)/.test(resize), 'resize must not fsync synchronously');
  need(/this\.flushPersist\(\)/.test(dispose), 'shutdown must flush the last in-memory geometry');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['resize became synchronous', 'this.schedulePersist();', 'this.persist();'],
  ['shutdown flush removed', 'this.flushPersist();', 'void this.persistTimer;'],
  ['timer no longer writes', 'this.persistTimer = null;\n      this.persist();', 'this.persistTimer = null;'],
  ['debounce made unbounded', 'const PERSIST_DEBOUNCE_MS = 250', 'const PERSIST_DEBOUNCE_MS = 30000'],
];
for (const [label, from, to] of mutants) {
  if (!source.includes(from)) failures.push(`mutation setup failed: ${label}`);
  else if (violations(source.replace(from, to)).length === 0) failures.push(`mutation survived: ${label}`);
}

if (failures.length) {
  console.error('terminal persistence guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`terminal persistence guard passed (debounced resize + shutdown flush; ${mutants.length}/${mutants.length} mutations killed)`);
