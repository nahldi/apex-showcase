import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const selected = process.argv.includes('--case')
  ? process.argv[process.argv.indexOf('--case') + 1]
  : 'all';

if (!['all', 'sidechat', 'elxr'].includes(selected)) {
  console.error(`unknown case: ${selected}`);
  process.exit(2);
}

const failures = [];
const read = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

function findNamedFunction(source, name, fileName) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let match = null;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) match = node;
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return match ? match.getText(sourceFile) : null;
}

function loadNamedFunction(source, name, fileName, globals = {}) {
  const declaration = findNamedFunction(source, name, fileName);
  if (!declaration) return null;
  const output = ts.transpileModule(
    `${declaration}\nmodule.exports = { ${name} };`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName,
    },
  ).outputText;
  const sandbox = { module: { exports: {} }, exports: {}, ...globals };
  vm.runInNewContext(output, sandbox, { filename: `${fileName}.guard.cjs` });
  return sandbox.module.exports[name];
}

function sideChatProblems(source) {
  const problems = [];
  if (!/role="dialog"/.test(source)) problems.push('dialog role missing');
  if (!/aria-modal="false"/.test(source)) problems.push('non-modal dialog semantics missing');
  if (!/addEventListener\(\s*['"]keydown['"]\s*,\s*onSideChatKeyDown\s*,\s*true\s*\)/.test(source)) {
    problems.push('capture-phase Escape listener missing');
  }
  if (!/removeEventListener\(\s*['"]keydown['"]\s*,\s*onSideChatKeyDown\s*,\s*true\s*\)/.test(source)) {
    problems.push('capture-phase Escape listener cleanup missing');
  }
  if (!/function onSideChatKeyDown\(event: KeyboardEvent\)\s*\{\s*handleSideChatEscape\(event, onClose\);\s*\}/.test(source)) {
    problems.push('Escape listener is disconnected from its tested handler');
  }

  const handler = loadNamedFunction(source, 'handleSideChatEscape', 'SideChat.tsx');
  if (!handler) {
    problems.push('handleSideChatEscape helper missing');
    return problems;
  }

  const calls = [];
  const escapeEvent = {
    key: 'Escape',
    preventDefault: () => calls.push('prevent'),
    stopImmediatePropagation: () => calls.push('stop'),
  };
  const handled = handler(escapeEvent, () => calls.push('close'));
  if (handled !== true) problems.push('Escape was not reported handled');
  if (calls.join(',') !== 'prevent,stop,close') {
    problems.push(`Escape ownership order was ${calls.join(',') || 'empty'}`);
  }

  const ignoredCalls = [];
  const ignored = handler(
    {
      key: 'Enter',
      preventDefault: () => ignoredCalls.push('prevent'),
      stopImmediatePropagation: () => ignoredCalls.push('stop'),
    },
    () => ignoredCalls.push('close'),
  );
  if (ignored !== false || ignoredCalls.length !== 0) problems.push('non-Escape key was consumed');
  return problems;
}

function runSideChat() {
  const source = read('src/components/chat/SideChat.tsx');
  const actual = sideChatProblems(source);
  if (actual.length) failures.push(...actual.map((problem) => `SideChat: ${problem}`));

  const mutants = [
    {
      name: 'aria-modal removal',
      source: source.replace(/\s*aria-modal="false"/, ''),
    },
    {
      name: 'Escape propagation leak',
      source: source.replace('event.stopImmediatePropagation();', ''),
    },
    {
      name: 'bubble-phase Escape listener',
      source: source.replace("window.addEventListener('keydown', onSideChatKeyDown, true);", "window.addEventListener('keydown', onSideChatKeyDown);")
        .replace("window.removeEventListener('keydown', onSideChatKeyDown, true);", "window.removeEventListener('keydown', onSideChatKeyDown);"),
    },
    {
      name: 'disconnected Escape handler',
      source: source.replace('handleSideChatEscape(event, onClose);', 'void event;'),
    },
  ];
  for (const mutant of mutants) {
    if (mutant.source === source) {
      failures.push(`SideChat: ${mutant.name} mutant did not modify source`);
      continue;
    }
    if (sideChatProblems(mutant.source).length === 0) failures.push(`SideChat: ${mutant.name} mutant survived`);
  }

  if (!actual.length && !failures.some((failure) => failure.startsWith('SideChat:'))) {
    console.log('SideChat UI edge guard: PASS (Escape owned, semantics explicit, 4 mutants caught)');
  }
}

class GuardCustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
}

function elxrProblems(source, partsSource) {
  const problems = [];
  if (/cab:navigate-browser/.test(source)) problems.push('direct browser navigation event remains');
  if (!/dispatchElxrReportOpen\(url\)/.test(source)) problems.push('report callback does not use single-dispatch helper');

  const rowStart = partsSource.indexOf('export function ReportRow(');
  const rowEnd = partsSource.indexOf('const GROUP_ACCENT', rowStart);
  const rowSource = rowStart >= 0 && rowEnd > rowStart ? partsSource.slice(rowStart, rowEnd) : '';
  if (!rowSource) {
    problems.push('ReportRow source region missing');
  } else {
    const rowOpenHandlers = (rowSource.match(/\bonClick=/g) || []).length;
    if (rowOpenHandlers !== 1) problems.push(`ReportRow exposes ${rowOpenHandlers} click handlers`);
    const listItem = rowSource.match(/<li\b[^>]*>/s)?.[0] || '';
    if (/\bonClick=/.test(listItem)) problems.push('ReportRow parent list item is clickable');
    if (!/onClick=\{\(\) => onOpen\(url\)\}/.test(rowSource)) problems.push('report button does not own the one open action');
  }

  const openReport = loadNamedFunction(
    source,
    'dispatchElxrReportOpen',
    'ElxrView.tsx',
    { CustomEvent: GuardCustomEvent },
  );
  if (!openReport) {
    problems.push('dispatchElxrReportOpen helper missing');
    return problems;
  }

  const events = [];
  const target = { dispatchEvent: (event) => { events.push(event); return true; } };
  const opened = openReport('https://reports.example/item-1', target);
  if (opened !== true) problems.push('valid report URL was not reported opened');
  if (events.length !== 1) problems.push(`report click dispatched ${events.length} events`);
  if (events[0]?.type !== 'cab:appview-open-browser') problems.push('report click used the wrong event channel');
  if (events[0]?.detail?.url !== 'https://reports.example/item-1') problems.push('report click lost its URL');

  const beforeBlank = events.length;
  const blankOpened = openReport('   ', target);
  if (blankOpened !== false || events.length !== beforeBlank) problems.push('blank report URL dispatched an event');
  return problems;
}

function runElxr() {
  const source = read('src/components/elxr/ElxrView.tsx');
  const partsSource = read('src/components/elxr/parts.tsx');
  const actual = elxrProblems(source, partsSource);
  if (actual.length) failures.push(...actual.map((problem) => `ELXR: ${problem}`));

  const firstDispatch = "target.dispatchEvent(new CustomEvent('cab:appview-open-browser', { detail: { url: normalizedUrl } }));";
  const mutants = [
    {
      name: 'duplicate dispatch',
      source: source.replace(firstDispatch, `${firstDispatch}\n  ${firstDispatch}`),
      partsSource,
    },
    {
      name: 'wrong navigation channel',
      source: source.replaceAll('cab:appview-open-browser', 'cab:navigate-browser'),
      partsSource,
    },
    {
      name: 'blank URL acceptance',
      source: source.replace("if (!normalizedUrl) return false;", ''),
      partsSource,
    },
    {
      name: 'parent report click handler',
      source,
      partsSource: partsSource.replace('<li className=', '<li onClick={() => onOpen(url)} className='),
    },
  ];
  for (const mutant of mutants) {
    if (mutant.source === source && mutant.partsSource === partsSource) {
      failures.push(`ELXR: ${mutant.name} mutant did not modify source`);
      continue;
    }
    if (elxrProblems(mutant.source, mutant.partsSource).length === 0) failures.push(`ELXR: ${mutant.name} mutant survived`);
  }

  if (!actual.length && !failures.some((failure) => failure.startsWith('ELXR:'))) {
    console.log('ELXR UI edge guard: PASS (one dispatch, blank blocked, 4 mutants caught)');
  }
}

if (selected === 'all' || selected === 'sidechat') runSideChat();
if (selected === 'all' || selected === 'elxr') runElxr();

if (failures.length) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  process.exit(1);
}
