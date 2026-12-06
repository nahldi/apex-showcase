import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';

const main = readFileSync(resolve(import.meta.dirname, '..', 'electron/main.ts'), 'utf8');
const between = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
};

function failures(source) {
  const companionBlock = between(source, 'type CompanionBounds', 'function appIconPath');
  const helper = between(source, 'function registerCompanionShortcut', 'function toggleQuickWindow');
  const settings = between(source, "if (typeof data.globalShortcut === 'string')", 'return true;');
  const approval = between(source, "ipcMain.handle('companion:reply-approval'", "ipcMain.handle('companion:open-main'");
  const checks = [
    ['shortcut identity is tracked', source.includes('registeredCompanionShortcut')],
    ['new shortcut registers before the prior binding is removed', helper.indexOf('globalShortcut.register(next') >= 0 && helper.indexOf('globalShortcut.unregister(previous)') > helper.indexOf('globalShortcut.register(next') && !helper.includes('unregisterAll')],
    ['failed replacement retains the prior binding', helper.includes('if (!ok)') && helper.includes('registeredCompanionShortcut = previous')],
    ['settings do not unregister unrelated shortcuts', settings.includes('registerCompanionShortcut') && !settings.includes('unregisterAll')],
    ['window restores through a matching display clamp', source.includes('screen.getDisplayMatching(persisted)') && source.includes('workArea') && source.includes('Math.min') && source.includes('Math.max')],
    ['fresh window targets the active cursor display', source.includes('screen.getDisplayNearestPoint(screen.getCursorScreenPoint())')],
    ['approval is request-bound', approval.includes('payload?.requestId') && approval.includes('resolvePermissionResponse(requestId')],
    ['capture source enumeration is absent from Companion', !companionBlock.includes('desktopCapturer') && !companionBlock.includes('getSources(')],
  ];
  return checks.filter(([, ok]) => !ok).map(([label]) => label);
}

const failed = failures(main);
for (const label of failed) console.error(`not ok - ${label}`);
if (failed.length) process.exit(1);

const helperSource = between(main, 'function registerCompanionShortcut', 'function toggleQuickWindow');
const buildShortcutHarness = (candidate) => {
  const compiled = ts.transpileModule(candidate, {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function('globalShortcut', 'toggleQuickWindow', 'initial', `
  let registeredCompanionShortcut = initial;
  ${compiled}
  return { run: registerCompanionShortcut, current: () => registeredCompanionShortcut };
`);
};
const events = [];
const failingApi = {
  isRegistered: (value) => value === 'Old',
  register: (value) => { events.push(`register:${value}`); return false; },
  unregister: (value) => events.push(`unregister:${value}`),
};
const failedSwap = buildShortcutHarness(helperSource)(failingApi, () => {}, 'Old');
assert.equal(failedSwap.run('New'), false);
assert.equal(failedSwap.current(), 'Old');
assert.deepEqual(events, ['register:New'], 'failed registration must leave the old binding untouched');

events.length = 0;
const successApi = {
  isRegistered: (value) => value === 'Old',
  register: (value) => { events.push(`register:${value}`); return true; },
  unregister: (value) => events.push(`unregister:${value}`),
};
const successfulSwap = buildShortcutHarness(helperSource)(successApi, () => {}, 'Old');
assert.equal(successfulSwap.run('New'), true);
assert.equal(successfulSwap.current(), 'New');
assert.deepEqual(events, ['register:New', 'unregister:Old'], 'replacement must be transactional');

const mutants = [
  ['settings unregisters everything', main.replace('if (!registerCompanionShortcut(accel)) {', 'globalShortcut.unregisterAll(); if (false) {')],
  ['matching-display clamp removed', main.replace('screen.getDisplayMatching(persisted)', 'screen.getPrimaryDisplay()')],
  ['approval loses request binding', main.replace('resolvePermissionResponse(requestId', "resolvePermissionResponse('foreign-request'")],
  ['old shortcut removed before registration', main.replace('const ok = globalShortcut.register(next, toggleQuickWindow);', 'if (previous) globalShortcut.unregister(previous); const ok = globalShortcut.register(next, toggleQuickWindow);')],
  ['failed replacement clears old binding', main.replace('registeredCompanionShortcut = previous;', 'registeredCompanionShortcut = null;')],
];
for (const [name, mutant] of mutants) {
  if (mutant === main || failures(mutant).length === 0) throw new Error(`mutant survived: ${name}`);
}
console.log(`Companion shortcut safety: green (${mutants.length} mutants killed)`);
