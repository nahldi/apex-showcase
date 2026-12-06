import fs from 'node:fs';
import ts from 'typescript';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const exportLib = read('src/lib/export.ts');
const app = read('src/App.tsx');
const slash = read('src/lib/slashCommands.ts');
const palette = read('src/components/CommandPalette.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const leftRail = read('src/components/LeftRailSessions.tsx');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const pkg = read('package.json');

assert(/export type ExportFormat = 'md' \| 'json' \| 'workbench'/.test(exportLib), 'export lib must define workbench export format');
assert(/ANTHROPIC_WORKBENCH_URL = 'https:\/\/console\.anthropic\.com\/workbench'/.test(exportLib), 'export lib must pin the Workbench URL');
assert(/sessionToWorkbenchRequest/.test(exportLib), 'export lib must serialize Workbench request payloads');
assert(/sessionToExportContent/.test(exportLib), 'export lib must provide shared sessionToExportContent helper');
assert(/messageToWorkbenchContent/.test(exportLib), 'export lib must serialize each message content for Workbench');
assert(/source:\s*\{\s*type:\s*'base64'[\s\S]*media_type:\s*a\.mediaType[\s\S]*data:\s*a\.data/.test(exportLib), 'Workbench payload must preserve image attachments as Anthropic image blocks');
assert(/<file name="\$\{escapeXmlAttr\(a\.name\)\}">/.test(exportLib), 'Workbench payload must preserve text attachments as file text blocks');
assert(/s\.messages[\s\S]*role: m\.role[\s\S]*messages,/.test(exportLib), 'Workbench payload must preserve message roles');
assert(/model: s\.model/.test(exportLib) && /max_tokens/.test(exportLib), 'Workbench payload must include model and max_tokens');
assert(!/metadata:/.test(exportLib), 'Workbench request JSON must not include unsupported top-level metadata');

assert(/exportCurrent\(format: ExportFormat/.test(app), 'App export handler must accept ExportFormat');
assert(/sessionToExportContent\(session,\s*format\)/.test(app), 'App must use shared export helper');
assert(/clipboard\.writeText\(content\)/.test(app), 'Workbench export must copy payload to clipboard');
assert(/detail:\s*\{\s*url:\s*ANTHROPIC_WORKBENCH_URL,\s*sessionId:\s*session\.id\s*\}/.test(app), 'Workbench export must navigate with a scoped browser event');
assert(/exportWorkbench/.test(app), 'App command handlers must expose Workbench export');

assert(/exportSession: \(format: ExportFormat\)/.test(slash), 'Slash context must accept ExportFormat');
assert(/\/workbench/.test(slash) && /exportSession\('workbench'\)/.test(slash), 'Slash commands must expose /workbench export');
assert(/workbench/.test(slash.match(/name: '\/export'[\s\S]*?\n  \},/)?.[0] || ''), '/export help must mention workbench format');

assert(/exportWorkbench: \(\) => void/.test(palette), 'Command palette handlers must include Workbench export');
assert(/Export current session to Anthropic Workbench/.test(palette), 'Command palette must expose Workbench export');

function isAwaited(node) {
  let current = node.parent;
  while (current && (ts.isParenthesizedExpression(current) || ts.isPropertyAccessExpression(current))) current = current.parent;
  return !!current && ts.isAwaitExpression(current);
}

function workbenchExportProblems(source, fileName) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let exportFunction = null;
  const findFunction = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'exportWorkbenchSession') exportFunction = node;
    node.forEachChild(findFunction);
  };
  findFunction(sourceFile);
  if (!exportFunction?.body) return ['exportWorkbenchSession function missing'];
  let hydration = null;
  let serialize = null;
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const expression = node.expression.getText(sourceFile);
      if (expression.endsWith('.ensureFullHistory')) hydration = node;
      if (expression === 'sessionToExportContent') serialize = node;
    }
    node.forEachChild(visit);
  };
  exportFunction.body.forEachChild(visit);
  const problems = [];
  if (!hydration || !isAwaited(hydration)) problems.push('Workbench export must await full-history hydration');
  const args = serialize?.arguments || [];
  if (!serialize || args[0]?.getText(sourceFile) !== 'hydrated' || args[1]?.getText(sourceFile) !== "'workbench'") {
    problems.push('Workbench export must serialize the hydrated session through the shared helper');
  }
  if (hydration && serialize && hydration.getStart(sourceFile) >= serialize.getStart(sourceFile)) {
    problems.push('Workbench export must hydrate before serializing');
  }
  return problems;
}

const workbenchSources = [['SessionsBar', sessionsBar], ['LeftRailSessions', leftRail]];
for (const [name, src] of workbenchSources) {
  assert(/Export to Workbench/.test(src), `${name} must expose a Workbench export context-menu item`);
  for (const problem of workbenchExportProblems(src, `${name}.tsx`)) assert(false, `${name}: ${problem}`);
  assert(/clipboard\.writeText\(content\)/.test(src), `${name} must copy Workbench JSON to clipboard`);
  assert(/ANTHROPIC_WORKBENCH_URL/.test(src), `${name} must open Workbench after export`);
}

function replaceLast(source, from, to) {
  const at = source.lastIndexOf(from);
  return at < 0 ? source : source.slice(0, at) + to + source.slice(at + from.length);
}

const hydrationAnchor = 'await useSessions.getState().ensureFullHistory(id)';
const orderedAnchor = `    try { await useSessions.getState().ensureFullHistory(id); } catch {}
    const hydrated = useSessions.getState().sessions.find((x) => x.id === id) || fallback;
    const content = sessionToExportContent(hydrated, 'workbench');`;
const reordered = `    const hydrated = useSessions.getState().sessions.find((x) => x.id === id) || fallback;
    const content = sessionToExportContent(hydrated, 'workbench');
    try { await useSessions.getState().ensureFullHistory(id); } catch {}`;
const workbenchMutations = workbenchSources.flatMap(([name, source]) => [
  [
    `${name} serializes the fallback tail`,
    source,
    source.replace("sessionToExportContent(hydrated, 'workbench')", "sessionToExportContent(fallback, 'workbench')"),
  ],
  [
    `${name} drops the hydration await`,
    source,
    replaceLast(source, hydrationAnchor, 'useSessions.getState().ensureFullHistory(id)'),
  ],
  [
    `${name} serializes before hydration`,
    source,
    source.replace(orderedAnchor, reordered),
  ],
]);
for (const [label, source, mutant] of workbenchMutations) {
  assert(mutant !== source && workbenchExportProblems(mutant, label).length > 0, `mutation survived: ${label}`);
}

assert(/format: ExportFormat/.test(preload), 'Preload exporter must accept ExportFormat');
assert(/saveSession: \(payload: \{ format: ExportFormat/.test(types), 'Types must expose ExportFormat in exporter API');
assert(/"check:workbench-export": "node scripts\/check-workbench-export\.mjs"/.test(pkg), 'package.json must register check:workbench-export');

console.log(`workbench export contract OK (${workbenchMutations.length} mutations)`);
