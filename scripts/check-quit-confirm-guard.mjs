#!/usr/bin/env node
                                                                               
                                                                                  
                                                                       
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const pkgUrl = new URL('../package.json', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'));

function functionText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function appListenerText(source, eventName) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText(sf) === 'app' &&
      node.expression.name.text === 'on' &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === eventName &&
      node.arguments[1]
    ) {
      found.push(source.slice(node.arguments[1].getStart(sf), node.arguments[1].end));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found.join('\n');
}

function inspect(source, packageJson = pkg) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const menu = functionText(source, 'installAppMenu');
  const quit = functionText(source, 'requestUserQuit');
  const beforeQuit = appListenerText(source, 'before-quit');
  const willQuit = appListenerText(source, 'will-quit');

  need(!/\{\s*role:\s*['"]quit['"][^}]*CommandOrControl\+Q[^}]*\}/s.test(menu),
    "bare role: 'quit' Ctrl+Q entry must be gone");
  need(/label:\s*['"]Quit Apex['"][\s\S]*?accelerator:\s*['"]CommandOrControl\+Q['"][\s\S]*?click:\s*\(\)\s*=>\s*\{\s*void requestUserQuit\(\);\s*\}/.test(menu),
    'Ctrl+Q must call requestUserQuit from the explicit Quit Apex item');

  need(!!quit, 'requestUserQuit helper must exist');
  need(/activeStreams\.size/.test(quit), 'requestUserQuit must read activeStreams.size');
  need(/subagentJobs\.values\(\)/.test(quit) && /\.status\s*===\s*['"]running['"]/.test(quit),
    'requestUserQuit must count running subagentJobs');
  need(/bgProcesses\.values\(\)/.test(quit) && /\.exitCode\s*===\s*null/.test(quit),
    'requestUserQuit must count alive bgProcesses via exitCode');

  need(/buttons:\s*\[\s*['"]Cancel['"]\s*,\s*['"]Quit anyway['"]\s*\]/.test(quit),
    'quit prompt must put Cancel first');
  need(/defaultId:\s*0/.test(quit), 'quit prompt defaultId must be 0');
  need(/cancelId:\s*0/.test(quit), 'quit prompt cancelId must be 0');
  need(/noLink:\s*true/.test(quit), 'quit prompt must use noLink');
  need(/dialog\.showMessageBox\(win\s*,/.test(quit), 'quit prompt must be parented to the main window');

  const fastPath = /if\s*\(\s*turnsStreaming\s*===\s*0\s*&&\s*workersRunning\s*===\s*0\s*&&\s*backgroundProcessesAlive\s*===\s*0\s*\)\s*\{\s*app\.quit\(\);\s*return;\s*\}/.exec(quit);
  need(!!fastPath && quit.indexOf(fastPath[0]) < quit.indexOf('dialog.showMessageBox'),
    'zero-work fast path must call app.quit before any dialog');
  need(/catch\s*\([^)]*\)\s*\{[\s\S]*?app\.quit\(\);[\s\S]*?\}\s*$/.test(quit),
    'requestUserQuit catch fallback must call app.quit');
  need(/if\s*\(\s*response\s*===\s*1\s*\)\s*\{\s*app\.quit\(\);\s*\}/.test(quit),
    'prompted quit must call app.quit only for Quit anyway');
  need(/flightLog\([^\n]*user quit prompt shown counts:/.test(quit),
    'quit prompt decision must log the shown live counts');
  need(/flightLog\([^\n]*user quit choice=/.test(quit),
    'quit prompt decision must log quit or cancelled');

  need(!/dialog\.showMessageBox/.test(beforeQuit), 'before-quit must not contain showMessageBox');
  need(!/dialog\.showMessageBox/.test(willQuit), 'will-quit must not contain showMessageBox');
  need(packageJson.scripts?.['check:quit-confirm-guard'] === 'node scripts/check-quit-confirm-guard.mjs',
    'package script check:quit-confirm-guard must be registered');
  return failures;
}

const positive = inspect(main);
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive Ctrl+Q confirmation contract');

function mutateQuit(source, search, replacement) {
  const current = functionText(source, 'requestUserQuit');
  const changed = current.replace(search, replacement);
  return current && changed !== current ? source.replace(current, changed) : source;
}

const mutations = [
  {
    name: 'explicit menu item reverted to bare quit role',
    mutate: (source) => source.replace(
      /\{\s*label:\s*'Quit Apex',[\s\S]*?click:\s*\(\)\s*=>\s*\{\s*void requestUserQuit\(\);\s*\},?\s*\}/,
      "{ role: 'quit', accelerator: 'CommandOrControl+Q' }",
    ),
    catches: "bare role: 'quit'",
  },
  {
    name: 'active stream count removed',
    mutate: (source) => mutateQuit(source, 'activeStreams.size', '0'),
    catches: 'activeStreams.size',
  },
  {
    name: 'running worker registry read removed',
    mutate: (source) => mutateQuit(source, 'subagentJobs.values()', '[].values()'),
    catches: 'running subagentJobs',
  },
  {
    name: 'background-process alive field removed',
    mutate: (source) => mutateQuit(source, '.exitCode === null', '.exitedAt === undefined'),
    catches: 'alive bgProcesses',
  },
  {
    name: 'Cancel removed from first button',
    mutate: (source) => mutateQuit(source, "buttons: ['Cancel', 'Quit anyway']", "buttons: ['Quit anyway', 'Cancel']"),
    catches: 'Cancel first',
  },
  {
    name: 'safe default changed',
    mutate: (source) => mutateQuit(source, 'defaultId: 0', 'defaultId: 1'),
    catches: 'defaultId',
  },
  {
    name: 'safe cancel id changed',
    mutate: (source) => mutateQuit(source, 'cancelId: 0', 'cancelId: 1'),
    catches: 'cancelId',
  },
  {
    name: 'native link-style buttons restored',
    mutate: (source) => mutateQuit(source, 'noLink: true', 'noLink: false'),
    catches: 'noLink',
  },
  {
    name: 'main-window prompt parent removed',
    mutate: (source) => mutateQuit(source, 'dialog.showMessageBox(win,', 'dialog.showMessageBox('),
    catches: 'parented to the main window',
  },
  {
    name: 'idle fast-path quit removed',
    mutate: (source) => mutateQuit(
      source,
      /if \(turnsStreaming === 0 && workersRunning === 0 && backgroundProcessesAlive === 0\) \{\n\s*app\.quit\(\);\n\s*return;\n\s*\}/,
      'if (turnsStreaming === 0 && workersRunning === 0 && backgroundProcessesAlive === 0) { return; }',
    ),
    catches: 'zero-work fast path',
  },
  {
    name: 'error fallback quit removed',
    mutate: (source) => mutateQuit(
      source,
      /(catch \([^)]*\) \{[\s\S]{0,180}?)app\.quit\(\);/,
      '$1return;',
    ),
    catches: 'catch fallback',
  },
  {
    name: 'confirmation choice gate reversed',
    mutate: (source) => mutateQuit(source, 'if (response === 1)', 'if (response === 0)'),
    catches: 'only for Quit anyway',
  },
  {
    name: 'prompt-shown lifecycle log removed',
    mutate: (source) => mutateQuit(source, /\s*flightLog\([^\n]*user quit prompt shown counts:[^\n]+\);/, ''),
    catches: 'shown live counts',
  },
  {
    name: 'choice lifecycle log removed',
    mutate: (source) => mutateQuit(source, /\s*flightLog\([^\n]*user quit choice=[^\n]+\);/, ''),
    catches: 'log quit or cancelled',
  },
  {
    name: 'dialog leaked into before-quit',
    mutate: (source) => source.replace("app.on('before-quit', (event) => {", "app.on('before-quit', (event) => { void dialog.showMessageBox({ message: 'bad' });"),
    catches: 'before-quit',
  },
  {
    name: 'dialog leaked into will-quit',
    mutate: (source) => source.replace("app.on('will-quit', () => {", "app.on('will-quit', () => { void dialog.showMessageBox({ message: 'bad' });"),
    catches: 'will-quit',
  },
];

for (const mutation of mutations) {
  const changed = mutation.mutate(main);
  if (changed === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = inspect(changed);
  if (!failures.some((failure) => failure.includes(mutation.catches))) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

const pkgMutation = structuredClone(pkg);
delete pkgMutation.scripts['check:quit-confirm-guard'];
if (!inspect(main, pkgMutation).some((failure) => failure.includes('must be registered'))) {
  console.error('FAIL: mutation escaped guard: package registration removed');
  process.exit(1);
}
console.log('  ok: mutation caught: package registration removed');
console.log('check-quit-confirm-guard: PASS');
