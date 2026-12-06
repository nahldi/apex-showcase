import fs from 'node:fs';
import ts from 'typescript';

const CONSUMERS = [
  { file: 'src/components/LeftRailSessions.tsx', functions: ['exportSession', 'exportWorkbenchSession'] },
  { file: 'src/components/SessionsBar.tsx', functions: ['exportSession', 'exportWorkbenchSession'] },
];

const fail = (message) => { throw new Error(`check-transcript-consumers: ${message}`); };

function parse(file, text) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function findFunction(sf, name) {
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    node.forEachChild(visit);
  };
  visit(sf);
  return found;
}

function memberCallName(call) {
  if (!ts.isCallExpression(call)) return '';
  const expression = call.expression;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return ts.isIdentifier(expression) ? expression.text : '';
}

function isAwaited(call) {
  let current = call.parent;
  while (current && (ts.isParenthesizedExpression(current) || ts.isPropertyAccessExpression(current))) {
    current = current.parent;
  }
  return !!current && ts.isAwaitExpression(current);
}

function analyzeFile(file, text) {
  const sf = parse(file, text);
  const config = CONSUMERS.find((entry) => entry.file === file);
  if (!config) fail(`unknown consumer file: ${file}`);
  for (const name of config.functions) {
    const fn = findFunction(sf, name);
    if (!fn?.body) fail(`${file}:${name} whole-transcript consumer not found`);
    const awaited = [];
    const reads = [];
    const inspect = (node) => {
      if (ts.isCallExpression(node) && memberCallName(node) === 'ensureFullHistory' && isAwaited(node)) awaited.push(node);
      if (ts.isCallExpression(node) && memberCallName(node) === 'sessionToExportContent') reads.push(node);
      node.forEachChild(inspect);
    };
    fn.body.forEachChild(inspect);
    if (awaited.length !== 1) fail(`${file}:${name} must await ensureFullHistory exactly once before reading the transcript; found ${awaited.length}`);
    if (reads.length !== 1) fail(`${file}:${name} must have exactly one whole-transcript export read; found ${reads.length}`);
    if (awaited[0].getStart(sf) >= reads[0].getStart(sf)) fail(`${file}:${name} reads whole-transcript state before hydration finishes`);
    const firstArg = reads[0].arguments[0]?.getText(sf) || '';
    if (firstArg !== 'hydrated') fail(`${file}:${name} must export the post-hydration session, found ${firstArg || 'no argument'}`);
  }
}

const sources = new Map(CONSUMERS.map(({ file }) => [file, fs.readFileSync(file, 'utf8')]));
for (const [file, source] of sources) analyzeFile(file, source);

const mutations = [];
for (const { file, functions } of CONSUMERS) {
  for (const name of functions) {
    mutations.push(
      {
        label: `${file}:${name}: remove await`, file, name,
        mutate(fnText) {
          const from = 'await useSessions.getState().ensureFullHistory(id);';
          if (!fnText.includes(from)) fail(`mutation setup missing: ${file}:${name}: ${from}`);
          return fnText.replace(from, 'useSessions.getState().ensureFullHistory(id);');
        },
      },
      {
        label: `${file}:${name}: move hydration after read`, file, name,
        mutate(fnText) {
          const hydrate = 'try { await useSessions.getState().ensureFullHistory(id); } catch {}';
          const readLine = name === 'exportSession'
            ? 'const content = sessionToExportContent(hydrated, format);'
            : "const content = sessionToExportContent(hydrated, 'workbench');";
          if (!fnText.includes(hydrate) || !fnText.includes(readLine)) fail(`mutation setup missing: ${file}:${name}: hydration/read anchor`);
          return fnText.replace(hydrate, '').replace(readLine, `${readLine}\n    ${hydrate}`);
        },
      },
    );
  }
}

for (const mutation of mutations) {
  const source = sources.get(mutation.file);
  const sf = parse(mutation.file, source);
  const fn = findFunction(sf, mutation.name);
  if (!fn) fail(`mutation function missing: ${mutation.label}`);
  const mutatedFn = mutation.mutate(fn.getText(sf));
  const mutatedSource = source.slice(0, fn.getStart(sf)) + mutatedFn + source.slice(fn.getEnd());
  let caught = null;
  try { analyzeFile(mutation.file, mutatedSource); } catch (error) { caught = error; }
  if (!caught) fail(`mutation survived: ${mutation.label}`);
}

console.log(`transcript consumer guard passed (8 assertions, ${mutations.length} mutations)`);
