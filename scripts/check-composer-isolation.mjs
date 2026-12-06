import fs from 'node:fs';
import ts from 'typescript';

const PANE = 'src/components/ChatPane.tsx';
const fail = (message) => { throw new Error(`check-composer-isolation: ${message}`); };
const source = fs.readFileSync(PANE, 'utf8');

function parse(text) {
  return ts.createSourceFile(PANE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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

function memoizedComponents(sf) {
  const names = new Set();
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && ts.isCallExpression(node.initializer) && node.initializer.expression.getText(sf) === 'memo') {
      names.add(node.name.text);
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return names;
}

function jsxTagName(node, sf) {
  const tag = ts.isJsxSelfClosingElement(node) ? node.tagName : node.openingElement.tagName;
  return tag.getText(sf);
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

function analyze(text) {
  const sf = parse(text);
  const shell = findFunction(sf, 'ChatPaneShell');
  if (!shell?.body) fail('ChatPaneShell function not found');

  const memoNames = memoizedComponents(sf);
  const memoListNodes = [];
  const rawTextState = [];
  const historyHydrationCalls = [];

  const visit = (node) => {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) && memoNames.has(jsxTagName(node, sf))) {
      const opening = ts.isJsxSelfClosingElement(node) ? node : node.openingElement;
      if (/MessageList/.test(jsxTagName(node, sf))) memoListNodes.push(opening);
    }
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer
      && ts.isCallExpression(node.initializer) && node.initializer.expression.getText(sf) === 'useState') {
      const stateName = node.name.elements[0]?.name?.getText(sf) || '';
      const initial = node.initializer.arguments[0];
      if (/input|composer.*text|text.*composer/i.test(stateName)
        && (!initial || ts.isStringLiteralLike(initial))) rawTextState.push(stateName);
    }
    if (ts.isCallExpression(node) && memberCallName(node) === 'ensureFullHistory') {
      historyHydrationCalls.push(node);
    }
    node.forEachChild(visit);
  };
  shell.body.forEachChild(visit);

  if (memoListNodes.length !== 1) {
    fail(`ChatPaneShell must render exactly one memoized MessageList, found ${memoListNodes.length}`);
  }

  const unstable = [];
  for (const attr of memoListNodes[0].attributes.properties) {
    if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer)) continue;
    const expr = attr.initializer.expression;
    if (expr && (ts.isArrowFunction(expr) || ts.isObjectLiteralExpression(expr) || ts.isArrayLiteralExpression(expr))) {
      unstable.push(attr.name.getText(sf));
    }
  }
  if (unstable.length) fail(`memoized MessageList has unstable inline props: ${unstable.join(', ')}`);
  if (rawTextState.length) fail(`ChatPaneShell still declares raw composer text state: ${rawTextState.join(', ')}`);

  const wholeTranscriptConsumers = {
    exportSession: 'sessionToExportContent(',
    sendCore: 'const frameId =',
    onCompact: 'const msgs = (useSessions.getState().sessions.find',
    onShowContext: 'for (let i = (s.messages',
  };
  for (const [name, readAnchor] of Object.entries(wholeTranscriptConsumers)) {
    const fn = findFunction(sf, name);
    if (!fn?.body) fail(`${name} whole-transcript consumer not found`);
    const awaited = [];
    const inspectConsumer = (node) => {
      if (ts.isCallExpression(node) && memberCallName(node) === 'ensureFullHistory' && isAwaited(node)) {
        awaited.push(node);
      }
      node.forEachChild(inspectConsumer);
    };
    fn.body.forEachChild(inspectConsumer);
    if (!awaited.length) fail(`${name} must await ensureFullHistory before reading the transcript`);
    const fnText = fn.getText(sf);
    const readAt = fnText.indexOf(readAnchor);
    const awaitAt = Math.min(...awaited.map((call) => call.getStart(sf) - fn.getStart(sf)));
    if (readAt < 0) fail(`${name} whole-transcript read anchor not found: ${readAnchor}`);
    if (awaitAt >= readAt) fail(`${name} reads whole-transcript state before hydration finishes`);
  }
  if (historyHydrationCalls.length < 5) {
    fail(`ChatPane must keep hydration gates for export, prompts, compaction, context usage, and search; found ${historyHydrationCalls.length}`);
  }
  const unawaitedHistoryHydration = historyHydrationCalls.filter((call) => !isAwaited(call));
  if (unawaitedHistoryHydration.length) {
    fail(`every ChatPane ensureFullHistory call must be awaited; found ${unawaitedHistoryHydration.length} unawaited`);
  }

  if (!/if \(!findRe \|\| \(session\?\.msgWindowStart \|\| 0\) > 0\) return \[\]/.test(text)) {
    fail('find-in-conversation must hide incomplete result counts until full-history hydration finishes');
  }

  const exportFn = findFunction(sf, 'exportSession');
  const exportText = exportFn?.getText(sf) || '';
  if (!/sessionToExportContent\(hydrated,\s*format\)/.test(exportText)
    || !/safeFilename\(hydrated\.title,/.test(exportText)) {
    fail('exportSession must build both content and filename from the hydrated session');
  }
}

analyze(source);

const mutations = [
  {
    label: 'remove MessageList memoization',
    mutate(text) {
      const from = 'const MessageList = memo(function MessageList(';
      if (!text.includes(from)) fail(`mutation setup missing: ${from}`);
      return text.replace(from, 'const MessageList = notMemo(function MessageList(');
    },
  },
  {
    label: 'pass an inline object to MessageList',
    mutate(text) {
      const from = '<MessageList\n';
      if (!text.includes(from)) fail(`mutation setup missing: ${JSON.stringify(from)}`);
      return text.replace(from, '<MessageList\n          mutationProbe={{ enabled: true }}\n');
    },
  },
  {
    label: 'restore raw input state inside ChatPaneShell',
    mutate(text) {
      const from = 'function ChatPaneShell({ registerCommandFocus, sessionIdOverride, splitLabel, onCloseSplit, onOpenDashboard }: Props) {';
      if (!text.includes(from)) fail(`mutation setup missing: ${from}`);
      return text.replace(from, `${from}\n  const [input, setInput] = useState('');`);
    },
  },
  {
    label: 'remove full-history await from export',
    mutate(text) {
      const from = 'await useSessions.getState().ensureFullHistory(liveSession.id);';
      if (!text.includes(from)) fail(`mutation setup missing: ${from}`);
      return text.replace(from, 'useSessions.getState().ensureFullHistory(liveSession.id);');
    },
  },
];

for (const mutation of mutations) {
  const mutated = mutation.mutate(source);
  let caught = null;
  try { analyze(mutated); } catch (error) { caught = error; }
  if (!caught) fail(`mutation survived: ${mutation.label}`);
}

console.log(`composer isolation guard passed (10 assertions, ${mutations.length} mutations)`);
