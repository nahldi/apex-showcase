                                                   
                                                                                   
import fs from 'node:fs';
import ts from 'typescript';

const FILE = 'src/components/ChatPane.tsx';
const fail = (m) => { throw new Error(`check-turn-progress-placement: ${m}`); };
const source = fs.readFileSync(FILE, 'utf8');

const parse = (text) => ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

                                                                              
                                                     
                                                                              

function findStripRender(sf) {
  let found = null;
  const walk = (node) => {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(sf) === 'TurnProgressIndicator') {
      if (found) fail('expected exactly one <TurnProgressIndicator/> render site');
      found = node;
    }
    node.forEachChild(walk);
  };
  walk(sf);
  return found;
}

function attrText(opening, sf) {
  return opening.attributes.properties
    .map((a) => (a.name ? a.name.getText(sf) : ''))
    .join(' ');
}

                                                                                 
function assertPlacement(sf) {
  const render = findStripRender(sf);
  if (!render) fail('no <TurnProgressIndicator/> render site found in the message row');

                                                                          
                                                     
  let gate = render.parent;
  while (gate && !ts.isJsxExpression(gate)) gate = gate.parent;
  if (!gate || !gate.expression) fail('render site is not inside a JSX expression container');
  const gateText = gate.expression.getText(sf).replace(/\s+/g, ' ');
  if (!/!isUser/.test(gateText)) fail(`render site must stay gated on !isUser (saw: ${gateText.slice(0, 120)})`);
  if (!/m\.streaming/.test(gateText)) fail(`render site must stay gated on m.streaming (saw: ${gateText.slice(0, 120)})`);

                                                                             
                                       
  const column = gate.parent;
  if (!column || !ts.isJsxElement(column)) fail('render site must sit directly inside the message column element');

  let bodyIndex = -1;
  let stripIndex = -1;
  column.children.forEach((child, i) => {
    if (child === gate) stripIndex = i;
    if (ts.isJsxElement(child)) {
      const attrs = child.openingElement.attributes.properties;
      const isArticle = attrs.some(
        (a) =>
          ts.isJsxAttribute(a) &&
          a.name.getText(sf) === 'role' &&
          /article/.test(a.initializer ? a.initializer.getText(sf) : ''),
      );
      if (isArticle) bodyIndex = i;
    }
  });

  if (bodyIndex < 0) fail('could not locate the role="article" message body in the message column');
  if (stripIndex < 0) fail('could not locate the strip among the message column children');
  if (stripIndex < bodyIndex) {
    fail(
      `strip renders ABOVE the message body (strip child #${stripIndex}, body child #${bodyIndex}) — ` +
        'it must render after the body closes so it sits at the live bottom edge',
    );
  }

                                                                                 
                                                                            
  const later = column.children.slice(stripIndex + 1).filter((c) => !(ts.isJsxText(c) && !c.getText(sf).trim()));
  for (const sibling of later) {
    const text = sibling.getText(sf).replace(/\s+/g, ' ');
    if (/role="article"/.test(text)) fail('a second article body renders after the strip');
  }

                                                                          
  let component = null;
  const walk = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.name.text === 'TurnProgressIndicator') component = node;
    node.forEachChild(walk);
  };
  walk(sf);
  if (!component) fail('TurnProgressIndicator component declaration not found');
  let hasHook = false;
  const walkComponent = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (/\bdata-turn-progress\b/.test(attrText(node, sf))) hasHook = true;
    }
    node.forEachChild(walkComponent);
  };
  walkComponent(component);
  if (!hasHook) fail('the strip root must keep the data-turn-progress attribute');

  const componentText = component.getText(sf);
  if (/\bmb-2\b/.test(componentText)) fail('strip must not keep the mb-2 top-side margin');
  if (!/\bmt-2\b/.test(componentText)) fail('strip must use mt-2 now that it hangs below the message body');
}

assertPlacement(parse(source));

                                                                               
function mutateStripAboveBody(text) {
  const sf = parse(text);
  const render = findStripRender(sf);
  let gate = render.parent;
  while (gate && !ts.isJsxExpression(gate)) gate = gate.parent;
  const column = gate.parent;
  const body = column.children.find(
    (c) =>
      ts.isJsxElement(c) &&
      c.openingElement.attributes.properties.some(
        (a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'role' && /article/.test(a.initializer?.getText(sf) ?? ''),
      ),
  );
  const gateText = text.slice(gate.getStart(sf), gate.getEnd());
  const withoutStrip = text.slice(0, gate.getStart(sf)) + text.slice(gate.getEnd());
  const shift = gate.getEnd() - gate.getStart(sf);
  const bodyStart = body.getStart(sf) < gate.getStart(sf) ? body.getStart(sf) : body.getStart(sf) - shift;
  return withoutStrip.slice(0, bodyStart) + gateText + '\n      ' + withoutStrip.slice(bodyStart);
}

const abovePlacementMutant = mutateStripAboveBody(source);
if (abovePlacementMutant === source) fail('mutation setup failed: could not relocate the strip above the body');
let placementMutantCaught = null;
try {
  assertPlacement(parse(abovePlacementMutant));
} catch (err) {
  placementMutantCaught = err;
}
if (!placementMutantCaught) fail('mutation survived: the guard accepts the strip rendering above the message body');

                                                                              
                                                                
                                                                              

const WANTED = new Set([
  'LAST_OUTPUT_WARN_MS',
  'LONG_WAIT_TOOLS',
  'LONG_WAIT_TOOL_SET',
  'isLongWaitToolCall',
  'longWaitDetail',
  'fmtDuration',
  'TurnProgressIndicator',
]);

function extractStripSource(text) {
  const sf = parse(text);
  const chunks = [];
  for (const stmt of sf.statements) {
    let name = null;
    if (ts.isFunctionDeclaration(stmt) && stmt.name) name = stmt.name.text;
    else if (ts.isVariableStatement(stmt)) {
      const decl = stmt.declarationList.declarations[0];
      if (decl && ts.isIdentifier(decl.name)) name = decl.name.text;
    }
    if (name && WANTED.has(name)) chunks.push(stmt.getText(sf).replace(/^export\s+/, ''));
  }
  if (chunks.length !== WANTED.size) {
    fail(`expected ${WANTED.size} strip declarations in ${FILE}, extracted ${chunks.length}`);
  }
  return chunks.join('\n\n');
}

function compileStrip(stripSource) {
  const js = ts.transpileModule(
    `${stripSource}\nmodule.exports = { TurnProgressIndicator, LONG_WAIT_TOOLS, isLongWaitToolCall, longWaitDetail };`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
      },
      fileName: 'strip.tsx',
    },
  ).outputText;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  };
  const useState = (init) => [typeof init === 'function' ? init() : init, () => {}];
  const useEffect = () => {};
  const module = { exports: {} };
  new Function('module', 'exports', 'React', 'useState', 'useEffect', js)(
    module,
    module.exports,
    React,
    useState,
    useEffect,
  );
  return module.exports;
}

const NOW = 1_800_000_000_000;
const NINE_MIN_SIX = 546_000;

function renderStrip(strip, message) {
  const realNow = Date.now;
  Date.now = () => NOW;
  try {
    return strip.TurnProgressIndicator({ message });
  } finally {
    Date.now = realNow;
  }
}

function textOf(node) {
  if (node == null || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return (node.children || []).map(textOf).join('');
}

                                                                        
function statusLine(tree) {
  const span = (tree.children || []).find((c) => c && c.type === 'span' && /font-mono/.test(c.props?.className || ''));
  if (!span) fail('could not find the strip status line span in the rendered tree');
  return textOf(span);
}

function scenario(strip, { name, toolCalls, silenceMs = NINE_MIN_SIX }) {
  const tree = renderStrip(strip, {
    id: 'm1',
    role: 'assistant',
    content: '',
    ts: NOW - silenceMs,
    streaming: true,
    lastObservableAt: NOW - silenceMs,
    toolCalls,
  });
  if (!tree || tree.props?.['data-turn-progress'] !== true) fail(`${name}: rendered strip lost data-turn-progress`);
  return { className: String(tree.props.className || ''), text: statusLine(tree), name };
}

const WARN_RE = /border-warn|bg-warn|text-warn/;
const ORIGINAL_QUIET_TEXT = 'no output for 9m 6s - turn still active';

                                                        
function assertWording(text) {
  const strip = compileStrip(extractStripSource(text));

  if (!Array.isArray(strip.LONG_WAIT_TOOLS)) fail('LONG_WAIT_TOOLS must be a module-level exported array');
  for (const required of ['await_subagents', 'check_subagents', 'spawn_subagents', 'message_subagent', 'bash', 'shell_exec']) {
    if (!strip.LONG_WAIT_TOOLS.includes(required)) fail(`LONG_WAIT_TOOLS must include ${required}`);
  }

                                                                                   
  const longWait = scenario(strip, {
    name: 'await_subagents in flight',
    toolCalls: [{ id: 't1', name: 'await_subagents', inProgress: true, input: { job_ids: ['a', 'b', 'c'] } }],
  });
  if (WARN_RE.test(longWait.className)) fail('a healthy await_subagents wait must not use warn styling');
  if (longWait.text !== 'waiting on await_subagents (3 jobs) - 9m 6s') {
    fail(`long-wait wording regressed: ${JSON.stringify(longWait.text)}`);
  }

                                                                               
  const unknown = scenario(strip, {
    name: 'unknown tool in flight',
    toolCalls: [{ id: 't1', name: 'frobnicate', inProgress: true, input: {} }],
  });
  if (!WARN_RE.test(unknown.className)) fail('genuine silence under an unknown tool must keep the warn styling');
  if (unknown.text !== ORIGINAL_QUIET_TEXT) fail(`genuine-silence wording regressed: ${JSON.stringify(unknown.text)}`);

                                                    
  const idle = scenario(strip, { name: 'no tool calls', toolCalls: [] });
  if (!WARN_RE.test(idle.className)) fail('silence with nothing in flight must keep the warn styling');
  if (idle.text !== ORIGINAL_QUIET_TEXT) fail(`idle-silence wording regressed: ${JSON.stringify(idle.text)}`);

                                                   
  const bashDone = scenario(strip, {
    name: 'finished bash',
    toolCalls: [{ id: 't1', name: 'bash', inProgress: false, input: {} }],
  });
  if (!WARN_RE.test(bashDone.className)) fail('a FINISHED bash call must not suppress the warn signal');
  const bashRunning = scenario(strip, {
    name: 'running bash',
    toolCalls: [{ id: 't1', name: 'bash', inProgress: true, input: {} }],
  });
  if (WARN_RE.test(bashRunning.className)) fail('a still-running bash call must keep the calm styling');
  if (bashRunning.text !== 'waiting on bash - 9m 6s') fail(`bash wording regressed: ${JSON.stringify(bashRunning.text)}`);

                                                   
  const live = scenario(strip, {
    name: 'below threshold',
    silenceMs: 10_000,
    toolCalls: [{ id: 't1', name: 'await_subagents', inProgress: true, input: { job_ids: ['a'] } }],
  });
  if (WARN_RE.test(live.className)) fail('a 10s gap must not be warn-styled');
  if (live.text !== 'live - output 10s ago') fail(`sub-threshold wording regressed: ${JSON.stringify(live.text)}`);

                                              
  const detail = strip.longWaitDetail({ id: 't', name: 'bash', input: { command: 'rm -rf /secret' } });
  if (detail !== '') fail('longWaitDetail must not surface raw tool args');
}

assertWording(source);

                                                                              
const mutants = [
  {
    label: 'quiet ignores the long-wait branch',
    from: 'const quiet = overThreshold && !longWait;',
    to: 'const quiet = overThreshold;',
  },
  {
    label: 'long-wait ignores whether the tool is still in flight',
    from: 'if (!tc || !tc.inProgress) return false;',
    to: 'if (!tc) return false;',
  },
  {
    label: 'await_subagents dropped from the long-wait set',
    from: "  'await_subagents',\n",
    to: '',
  },
  {
    label: 'every tool treated as a long wait (kills the genuine-silence signal)',
    from: 'const longWait = overThreshold && isLongWaitToolCall(lastTool);',
    to: 'const longWait = overThreshold;',
  },
];

for (const mutant of mutants) {
  if (!source.includes(mutant.from)) fail(`mutation setup failed: could not find ${JSON.stringify(mutant.from)}`);
  const mutated = source.replace(mutant.from, mutant.to);
  if (mutated === source) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try {
    assertWording(mutated);
  } catch (err) {
    caught = err;
  }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
}

console.log('check-turn-progress-placement: OK');
console.log(`  placement: strip renders after the role="article" body, gated on !isUser && m.streaming, keeps data-turn-progress, uses mt-2`);
console.log(`  placement mutation killed: ${placementMutantCaught.message}`);
console.log(`  wording: long-wait tools stay calm ("waiting on <tool>"), genuine silence keeps "${ORIGINAL_QUIET_TEXT}"`);
console.log(`  wording mutations killed: ${mutants.length}`);
