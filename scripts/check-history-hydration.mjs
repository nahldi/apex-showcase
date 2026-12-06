                                                                              
                                                                               
                                                                            
                                                  
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const production = {
  sessions: read('src/stores/sessions.ts'),
  chat: read('src/components/ChatPane.tsx'),
  app: read('src/App.tsx'),
  main: read('electron/main.ts'),
};

function sourceFile(file, source) {
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function nodeName(node) {
  if (!node?.name) return '';
  if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) return node.name.text;
  return '';
}

function namedCallable(ast, name) {
  const found = [];
  const visit = (node) => {
    if (
      (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node))
      && nodeName(node) === name
      && node.body
    ) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return found;
}

function memberCallName(call) {
  if (!ts.isCallExpression(call)) return '';
  const expression = call.expression;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return ts.isIdentifier(expression) ? expression.text : '';
}

function descendants(node, predicate) {
  const found = [];
  const visit = (child) => {
    if (predicate(child)) found.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function memberCalls(node, name) {
  return descendants(node, (child) => ts.isCallExpression(child) && memberCallName(child) === name);
}

function isAwaited(call) {
  let current = call.parent;
  while (
    current
    && (ts.isParenthesizedExpression(current) || ts.isPropertyAccessExpression(current))
  ) current = current.parent;
  return !!current && ts.isAwaitExpression(current);
}

function returnsIdentifier(node, identifier, conditionalBranch) {
  if (!ts.isReturnStatement(node) || !node.expression) return false;
  if (ts.isIdentifier(node.expression)) return node.expression.text === identifier;
  return !!conditionalBranch
    && ts.isConditionalExpression(node.expression)
    && ts.isIdentifier(node.expression[conditionalBranch])
    && node.expression[conditionalBranch].text === identifier;
}

function inspect(sources) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const sessionsAst = sourceFile('sessions.ts', sources.sessions);
  const chatAst = sourceFile('ChatPane.tsx', sources.chat);
  const appAst = sourceFile('App.tsx', sources.app);
  const mainAst = sourceFile('main.ts', sources.main);
  const one = (ast, name) => {
    const matches = namedCallable(ast, name);
    need(matches.length === 1, `${name} must have exactly one callable declaration`);
    return matches[0];
  };

  const windowCaps = descendants(
    mainAst,
    (node) => (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === 'MESSAGE_WINDOW_CAP'
    ),
  );
  need(
    windowCaps.length === 1
      && !!windowCaps[0].initializer
      && ts.isNumericLiteral(windowCaps[0].initializer)
      && Number(windowCaps[0].initializer.text) > 0
      && Number(windowCaps[0].initializer.text) <= 1000,
    'main must keep cold-open session history behind a finite MESSAGE_WINDOW_CAP of at most 1000',
  );

  const setActive = one(sessionsAst, 'setActive');
  if (setActive) {
    need(memberCalls(setActive, 'ensureFullHistory').length === 0,
      'setActive must not hydrate the entire transcript when a session opens');
    const openRangeCalls = memberCalls(setActive, 'hydrateOlderMessages');
    need(openRangeCalls.every((call) => call.arguments.length >= 2),
      'setActive must not request an unbounded older-message range when a session opens');
    need(descendants(setActive, (node) => returnsIdentifier(node, 's')).length >= 1,
      'setActive must preserve root state identity when the active session has no unread change');
  }

  const hydrateOlder = one(sessionsAst, 'hydrateOlderMessages');
  if (hydrateOlder) {
    need(memberCalls(hydrateOlder, 'hydrateOlder').length === 1,
      'hydrateOlderMessages must fetch one explicit older range from the disk store');
    need(memberCalls(hydrateOlder, 'mergeHydratedMessageRange').length === 1,
      'hydrateOlderMessages must merge the fetched range idempotently');
    need(descendants(hydrateOlder, (node) => returnsIdentifier(node, 'st', 'whenFalse')).length >= 1,
      'hydrateOlderMessages must return the prior Zustand state when the merge changed nothing');
  }

  const ensureFull = one(sessionsAst, 'ensureFullHistory');
  if (ensureFull) {
    const calls = memberCalls(ensureFull, 'hydrateOlderMessages');
    need(calls.length === 1 && calls[0].arguments.length === 1 && isAwaited(calls[0]),
      'ensureFullHistory must explicitly await an unbounded hydrateOlderMessages(id) call');
  }

  for (const name of ['saveCheckpoint', 'forkSession', 'forkSessionFromMessage']) {
    const consumer = one(sessionsAst, name);
    if (!consumer) continue;
    const calls = memberCalls(consumer, 'ensureFullHistory');
    need(calls.length >= 1 && calls.some(isAwaited),
      `${name} must await ensureFullHistory before reading or copying messages`);
  }

  const onCompact = one(chatAst, 'onCompact');
  if (onCompact) {
    const calls = memberCalls(onCompact, 'ensureFullHistory');
    need(calls.length >= 1 && calls.some(isAwaited),
      'compaction must await ensureFullHistory before rewriting the transcript');
  }

  const appFullCalls = descendants(
    appAst,
    (node) => ts.isCallExpression(node) && memberCallName(node) === 'ensureFullHistory',
  );
  const mobileFullCalls = appFullCalls.filter((call) =>
    call.arguments.length === 1 && call.arguments[0].getText(appAst) === 'payload?.sessionId'
  );
  const mobileHistoryCalls = mobileFullCalls.filter((call) => {
    let current = call.parent;
    while (current) {
      if (ts.isIfStatement(current) && current.expression.getText(appAst) === 'wantFull && !prepared') return true;
      current = current.parent;
    }
    return false;
  });
  need(mobileHistoryCalls.length >= 1 && mobileHistoryCalls.some(isAwaited),
    'the full mobile transcript path must await ensureFullHistory before reading messages');

  const chatFullCalls = descendants(
    chatAst,
    (node) => ts.isCallExpression(node) && memberCallName(node) === 'ensureFullHistory',
  );
  need(chatFullCalls.length >= 5,
    'ChatPane must retain explicit full-history paths for export, prompts, compaction, context usage, and search');
  const searchHydrationCalls = chatFullCalls.filter((call) =>
    call.arguments.length === 1
    && ts.isIdentifier(call.arguments[0])
    && call.arguments[0].text === 'id'
  );
  need(searchHydrationCalls.some(isAwaited),
    'transcript search must await ensureFullHistory before exposing its result count');

  return failures;
}

const productionFailures = inspect(production);
if (productionFailures.length) {
  console.error('check-history-hydration: FAIL');
  for (const failure of productionFailures) console.error('  - ' + failure);
  process.exit(1);
}

const mutations = [
  {
    name: 'cold-open message cap removed',
    file: 'main',
    from: 'const MESSAGE_WINDOW_CAP = 500;',
    to: 'const MESSAGE_WINDOW_CAP = 0;',
  },
  {
    name: 'full hydration restored at open',
    file: 'sessions',
    from: '  setActive(id) {\n',
    to: '  setActive(id) {\n    void get().ensureFullHistory(id);\n',
  },
  {
    name: 'unbounded range hydration restored at open',
    file: 'sessions',
    from: '  setActive(id) {\n',
    to: '  setActive(id) {\n    void get().hydrateOlderMessages(id);\n',
  },
  {
    name: 'same-session selection wakes subscribers',
    file: 'sessions',
    from: 'if (s.activeId === id && !hasUnread) return s;',
    to: 'if (s.activeId === id && !hasUnread) return { activeId: id, sessions: s.sessions };',
  },
  {
    name: 'ensureFullHistory reduced to one bounded page',
    file: 'sessions',
    from: 'await get().hydrateOlderMessages(id);',
    to: 'await get().hydrateOlderMessages(id, 200);',
  },
  {
    name: 'checkpoint no longer awaits full history',
    file: 'sessions',
    from: 'await get().ensureFullHistory(sessionId);',
    to: 'get().ensureFullHistory(sessionId);',
  },
  {
    name: 'fork no longer awaits full history',
    file: 'sessions',
    from: 'await get().ensureFullHistory(id);',
    to: 'get().ensureFullHistory(id);',
  },
  {
    name: 'branch no longer awaits full history',
    file: 'sessions',
    from: '  async forkSessionFromMessage(id, messageId) {\n    try {\n      await get().ensureFullHistory(id);',
    to: '  async forkSessionFromMessage(id, messageId) {\n    try {\n      get().ensureFullHistory(id);',
  },
  {
    name: 'no-op hydration wakes subscribers',
    file: 'sessions',
    from: 'return changed ? { sessions } : st;',
    to: 'return { sessions };',
  },
  {
    name: 'compaction no longer awaits full history',
    file: 'chat',
    from: "        await useSessions.getState().ensureFullHistory(s.id);\n      } catch {\n        if (reason === 'manual')",
    to: "        useSessions.getState().ensureFullHistory(s.id);\n      } catch {\n        if (reason === 'manual')",
  },
  {
    name: 'search loses its full-history await',
    file: 'chat',
    from: 'try { await useSessions.getState().ensureFullHistory(id); } catch {}',
    to: 'try { useSessions.getState().ensureFullHistory(id); } catch {}',
  },
  {
    name: 'full mobile sync no longer awaits hydration',
    file: 'app',
    from: 'if (wantFull && !prepared) {\n            try {\n              await useSessions.getState().ensureFullHistory(payload?.sessionId);',
    to: 'if (wantFull && !prepared) {\n            try {\n              useSessions.getState().ensureFullHistory(payload?.sessionId);',
  },
];

let killed = 0;
for (const mutation of mutations) {
  const original = production[mutation.file];
  if (!original.includes(mutation.from)) {
    console.error(`check-history-hydration: FAIL mutation anchor missing: ${mutation.name}`);
    process.exit(1);
  }
  const mutant = { ...production, [mutation.file]: original.replace(mutation.from, mutation.to) };
  if (inspect(mutant).length === 0) {
    console.error(`check-history-hydration: FAIL mutation survived: ${mutation.name}`);
    process.exit(1);
  }
  killed += 1;
}

console.log(`check-history-hydration: OK (${killed} mutations killed)`);
