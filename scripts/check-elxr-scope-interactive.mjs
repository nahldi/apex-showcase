                                                                              
                                                                                
                                                                              
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const chatPane = readFileSync(path.join(root, 'src', 'components', 'ChatPane.tsx'), 'utf8');

const fail = (message) => {
  console.error(`check-elxr-scope-interactive: FAIL — ${message}`);
  process.exit(1);
};

const helperMatch = main.match(
  /function resolveToolScope\(\s*sessionAppView: string \| undefined,\s*sessionFound: boolean,\s*headlessOptIn: boolean,?\s*\): ToolScope \{([\s\S]*?)\n\}/,
);
if (!helperMatch) fail('pure resolveToolScope helper is missing');

let resolveToolScope;
try {
  resolveToolScope = new Function(
    'sessionAppView',
    'sessionFound',
    'headlessOptIn',
    helperMatch[1],
  );
} catch (error) {
  fail(`could not execute resolveToolScope: ${error instanceof Error ? error.message : String(error)}`);
}

const cases = [
  ['new interactive normal session ignores marker opt-in', undefined, true, true, 'normal'],
  ['interactive ELXR session stays ELXR', 'elxr', true, false, 'elxr'],
  ['new interactive ELXR session stays ELXR', 'elxr', true, true, 'elxr'],
  ['interactive VANTAGE session stays VANTAGE', 'vantage', true, false, 'vantage'],
  ['unresolved headless session honors marker opt-in', undefined, false, true, 'elxr'],
];

for (const [label, appView, sessionFound, headlessOptIn, expected] of cases) {
  try {
    assert.equal(resolveToolScope(appView, sessionFound, headlessOptIn), expected);
  } catch {
    fail(`${label}: expected ${expected}`);
  }
}

const scopeMatch = main.match(
  /function toolScopeForSession\([^)]*\): ToolScope \{([\s\S]*?)\n\}/,
);
if (!scopeMatch) fail('toolScopeForSession is missing');
const scopeBody = scopeMatch[1];

if (!/sessionFound\s*=\s*Boolean\(s\)/.test(scopeBody)) {
  fail('store lookup must record whether a real session was resolved');
}
if (!/if\s*\(!sessionFound && opts\?\.authoritative\)\s*\{[\s\S]*sessionAppView\s*=\s*opts\.appViewHint;[\s\S]*sessionFound\s*=\s*true;[\s\S]*\}/.test(scopeBody)) {
  fail('an unresolved authoritative interactive turn must override marker fallback');
}
if (!/resolveToolScope\(\s*sessionAppView,\s*sessionFound,\s*!sessionFound\s*&&\s*isElxrHeadlessOptIn\(ws\),?\s*\)/.test(scopeBody)) {
  fail('marker fallback must be short-circuited when an interactive session exists');
}
if (!/s\?\.appView === 'elxr'[\s\S]*markElxrHome\(ws\)[\s\S]*return 'elxr'/.test(scopeBody)) {
  fail('interactive ELXR session must still mark its home and resolve ELXR');
}

                                                                               
                                                                              
                                                                 
const injectionsStart = main.indexOf('// B3: at SESSION START');
const injectionsEnd = main.indexOf('// ALWAYS-on cross-session recall', injectionsStart);
if (injectionsStart === -1 || injectionsEnd === -1) {
  fail('session-start live-state injection region is missing');
}
const injections = main.slice(injectionsStart, injectionsEnd);
const authoritativePayloadHint = String.raw`\{\s*appViewHint:\s*payload\.appView,\s*authoritative:\s*true\s*\}`;
if (!new RegExp(String.raw`if\s*\(\(userTurns <= 1 \|\| \(payload as any\)\.internalResume\) && toolScopeForSession\(sid, ws,\s*${authoritativePayloadHint}\) === 'elxr'\)`).test(injections)) {
  fail('ELXR live-state injection must require interactive-aware ELXR scope');
}
if (!new RegExp(String.raw`if\s*\(userTurns <= 1 && ws && toolScopeForSession\(sid, ws,\s*${authoritativePayloadHint}\) !== 'elxr'\)`).test(injections)) {
  fail('normal workspace live-state injection must exclude interactive-aware ELXR scope');
}
if (/isElxrWorkspace\(ws\)/.test(injections)) {
  fail('session-start live-state injections must not route from the workspace marker directly');
}

if (!new RegExp(String.raw`filterToolsForSessionScope\(baseToolDefs,\s*payload\.sessionId,\s*payload\.cwd,\s*${authoritativePayloadHint}\)`).test(main)) {
  fail('interactive tool filtering must pass the authoritative appView hint');
}
if (!/toolScopeForSession\(\s*turnPayload\.sessionId,\s*turnPayload\.cwd,\s*\{\s*appViewHint:\s*turnPayload\.appView,\s*authoritative:\s*true\s*\}\s*\) === 'elxr'/.test(main)) {
  fail('interactive ELXR work-mandate gating must pass cwd and the authoritative appView hint');
}
if (!/function filterToolsForSessionScope[\s\S]*?toolScopeForSession\(sessionId, cwd, opts\)/.test(main)) {
  fail('tool filtering must forward scope options');
}

const chatCalls = [...chatPane.matchAll(/window\.api\.claude\.chat\(\{([\s\S]*?)\n\s*\}(?: as [^;]+)?\);/g)];
if (chatCalls.length < 2 || !chatCalls.slice(0, 2).every((match) => /\bappView:\s*(?:s|session|fresh)\.appView\b/.test(match[1]))) {
  fail('both renderer chat payloads must carry their session appView');
}

console.log(`check-elxr-scope-interactive: OK (${cases.length} behavior cases + 12 wiring checks)`);
