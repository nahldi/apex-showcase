                                                                
                                                                               
                                                                               
                                                                
import fs from 'node:fs';

let main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failures = 0;

function assert(cond, msg) {
  if (!cond) {
    console.error(`FAIL: ${msg}`);
    failures += 1;
  }
}

function fixtureName() {
  const arg = process.argv.find((value) => value.startsWith('--fixture='));
  return process.env.APEX_GUARD_FIXTURE_MUTATION || (arg ? arg.slice('--fixture='.length) : '');
}

function matchingBrace(source, openAt) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const fixture = fixtureName();
if (fixture === 'missing-browser-eval-timeout') {
  const handlerAt = main.indexOf("if (name === 'browser_wait_for')");
  const fixtureOpen = handlerAt < 0 ? -1 : main.indexOf('{', handlerAt);
  const fixtureClose = fixtureOpen < 0 ? -1 : matchingBrace(main, fixtureOpen);
  const fixtureBody = fixtureOpen >= 0 && fixtureClose > fixtureOpen ? main.slice(fixtureOpen, fixtureClose + 1) : '';
  if (!fixtureBody.includes('waitForEvalTimedOut')) throw new Error('fixture setup failed: browser wait timeout marker not found');
  main = `${main.slice(0, fixtureOpen)}${fixtureBody.replaceAll('waitForEvalTimedOut', 'fixtureEvalTimedOut')}${main.slice(fixtureClose + 1)}`;
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

const idx = main.indexOf("if (name === 'browser_wait_for')");
assert(idx > 0, 'browser_wait_for handler must exist');
const bodyOpen = idx < 0 ? -1 : main.indexOf('{', idx);
const bodyClose = bodyOpen < 0 ? -1 : matchingBrace(main, bodyOpen);
assert(bodyOpen > idx && bodyClose > bodyOpen, 'browser_wait_for handler must have a parseable block');
const body = bodyOpen >= 0 && bodyClose > bodyOpen ? main.slice(bodyOpen + 1, bodyClose) : '';

assert(/Promise\.race\(\[\s*target\.executeJavaScript\(predicate, true\)/.test(body), 'browser_wait_for must race executeJavaScript against a local timeout');
assert(/waitForEvalTimedOut/.test(body), 'browser_wait_for must detect page-eval timeout distinctly');
assert(/waitForEvalAborted/.test(body), 'browser_wait_for must detect abort while page evaluation is pending');
assert(/removeEventListener\('abort'/.test(body), 'browser_wait_for must remove abort listeners after each evaluation');
assert(/page JavaScript evaluation stalled/.test(body), 'browser_wait_for timeout error must explain page-eval stall');

if (failures) {
  console.error(`\ncheck-browser-wait-for-timeout FAILED (${failures})`);
  process.exit(1);
}

console.log('check-browser-wait-for-timeout: OK');
