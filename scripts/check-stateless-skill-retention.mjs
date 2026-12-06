import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

function extractFunction(source, name) {
  const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(found, `${name} must exist`);
  return found.getText(ast);
}

const fnSource = extractFunction(main, 'autoActivateSkillBlocks');
const activations = new Map();
let ledgerMarks = 0;
const skills = [
  { name: 'always-one', origin: 'apex', mode: 'always', mtime: 1, enabled: true, globs: [], triggers: [], body: 'ALWAYS_BODY_SENTINEL' },
  { name: 'glob-one', origin: 'workspace', mode: 'glob', mtime: 2, enabled: true, globs: ['src/**/*.ts'], triggers: [], body: 'GLOB_BODY_SENTINEL' },
  { name: 'trigger-one', origin: 'user', mode: 'auto', mtime: 3, enabled: true, globs: [], triggers: ['activate-demo'], body: 'TRIGGER_BODY_SENTINEL' },
];
const context = {
  resolveNearestWorkspaceDir: (value) => value,
  readSessionWorkspaceDir: () => 'C:/workspace',
  workspacePathsTwoLevels: () => ['src/lib/example.ts'],
  listInstalledSkills: () => skills,
  matchSkillGlob: (pattern, relative) => pattern === 'src/**/*.ts' && relative === 'src/lib/example.ts',
  matchSkillTriggers: (triggers, latestUserText) => triggers.includes('activate-demo') && latestUserText.includes('activate-demo'),
  SKILL_ALWAYS_CAP: 8,
  SKILL_TRIGGER_CAP: 3,
  SKILL_AUTO_PROMPT_MAX_CHARS: 120_000,
  readSkillContentFromEntry: (skill) => skill.body,
  activateSkillForSession: (sessionId, skill, body) => {
    const key = `${sessionId}:${skill.name}`;
    const state = activations.get(key) || { readers: new Set(), chars: body.length };
    activations.set(key, state);
    return { state, alreadyRead: state.readers.has('main'), reader: 'main' };
  },
  markSkillRead: (_sessionId, activation) => {
    ledgerMarks++;
    activation.state.readers.add(activation.reader);
  },
  markSkillPageDelivered: (_sessionId, activation) => {
    ledgerMarks++;
    activation.state.readers.add(activation.reader);
  },
};
vm.createContext(context);
const compiledFunction = ts.transpileModule(`${fnSource}\nthis.compose = autoActivateSkillBlocks;`, {
  compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  fileName: 'autoActivateSkillBlocks.ts',
}).outputText;
vm.runInContext(compiledFunction, context);

const occurrences = (text, marker) => String(text).split(marker).length - 1;
for (const provider of ['claude', 'xai', 'headless', 'worker']) {
  const sessionId = `session-${provider}`;
  const first = context.compose(sessionId, 'C:/workspace', '', 'please activate-demo');
  const second = context.compose(sessionId, 'C:/workspace', '', 'please activate-demo');
  for (const marker of ['ALWAYS_BODY_SENTINEL', 'GLOB_BODY_SENTINEL', 'TRIGGER_BODY_SENTINEL']) {
    assert.equal(occurrences(first, marker), 1, `${provider} turn 1 must include ${marker} exactly once`);
    assert.equal(occurrences(second, marker), 1, `${provider} turn 2 must retain ${marker} exactly once`);
  }
}
assert.equal(ledgerMarks, 12, 'three skills across four sessions must record activation exactly once each');

const preInjected = '<skill name="always-one">\nALWAYS_BODY_SENTINEL\n</skill>';
const appended = context.compose('session-preinjected', 'C:/workspace', preInjected);
assert.equal(occurrences(`${preInjected}\n${appended}`, 'ALWAYS_BODY_SENTINEL'), 1,
  'main composition must not duplicate a body already present in renderer system text');

assert.match(main, /autoActivateSkillBlocks\(payload\.sessionId, cxWs, payload\.system, payload\.latestUserText, activeSkillFingerprint\)/,
  'OpenAI/xAI provider composition must pass system text, latest user text, and the fifth-argument fingerprint sink');
assert.match(main, /autoActivateSkillBlocks\(payload\.sessionId, payload\.cwd, userSystem, payload\.latestUserText\)/,
  'Claude/headless/worker composition must pass existing system text + latest user text');
assert.match(fnSource, /skill\.mode === 'auto' && matchSkillTriggers\(skill\.triggers, latestUserText\)/,
  'auto trigger bodies must be selected only through the bounded host matcher');
assert.match(fnSource, /triggerEligible\.slice\(0, SKILL_TRIGGER_CAP\)/,
  'trigger auto-activation must retain its independent hard cap');
assert.doesNotMatch(fnSource, /if \(activation\.alreadyRead\) continue;/,
  'already-read ledger state must not suppress stateless request bodies');
assert.match(fnSource, /if \(!activation\.alreadyRead\)/,
  'ledger/audit writes must remain deduped after bodies become per-request');

console.log('stateless skill retention guard: OK');
