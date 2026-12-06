                                                                           
                                                                            
                                                                              
                                       
  
                                                                              
                                                                               
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => {
  console.error(`check-agentic-loop: FAIL - ${msg}`);
  process.exit(1);
};
const read = (rel) => {
  const p = path.join(root, rel);
  if (!existsSync(p)) fail(`missing file ${rel}`);
  return readFileSync(p, 'utf8');
};
const must = (cond, msg) => {
  if (!cond) fail(msg);
};
const has = (src, re, msg) => must(re.test(src), msg);

                                                                            
const ld = read('src/lib/loopDriver.ts');
has(ld, /export function startLoop\s*\(/, 'loopDriver must export startLoop');
has(ld, /export function stopLoop\s*\(/, 'loopDriver must export stopLoop');
has(ld, /export function isLooping\s*\(/, 'loopDriver must export isLooping');
has(ld, /export function loopStatus\s*\(/, 'loopDriver must export loopStatus');

                                                                            
                                                                             
                                                                           
                                                               
function safetyCapFailures(source) {
  const failures = [];
  if (!/\bst\.iterations\s*>=\s*st\.maxIterations\b/.test(source)) {
    failures.push('loopDriver must stop on the exact iteration boundary');
  }
  if (!/Date\.now\(\)\s*-\s*st\.startedAt\s*>=\s*st\.maxRuntimeMs\b/.test(source)) {
    failures.push('loopDriver must compare elapsed wall-clock time to maxRuntimeMs');
  }
  return failures;
}

const liveSafetyFailures = safetyCapFailures(ld);
must(liveSafetyFailures.length === 0, liveSafetyFailures.join('; '));

const badRuntimeMetric = ld.replace(
  'Date.now() - st.startedAt >= st.maxRuntimeMs',
  'st.startedAt >= st.maxRuntimeMs',
);
must(badRuntimeMetric !== ld, 'runtime-cap negative mutation anchor must exist');
must(safetyCapFailures(badRuntimeMetric).length > 0, 'runtime-cap equal-metric mutation must be killed');

const badIterationBoundary = ld.replace(
  'st.iterations >= st.maxIterations',
  'st.iterations > st.maxIterations',
);
must(badIterationBoundary !== ld, 'iteration-cap negative mutation anchor must exist');
must(safetyCapFailures(badIterationBoundary).length > 0, 'iteration-cap strict-greater mutation must be killed');

                                                                            
has(ld, /stopRegex/, 'loopDriver must support a stop-condition regex (stopRegex)');
has(ld, /stopCondition/, 'loopDriver must accept a stopCondition option');
has(ld, /stopRegex\.test\(/, 'loopDriver must test the last assistant content against stopRegex');
has(
  ld,
  /role\s*===\s*'assistant'/,
  'loopDriver must read the last assistant message (role === assistant)',
);
has(
  ld,
  /last(\s*&&\s*|\.)\s*(last\.)?error|\.error\)/,
  'loopDriver must auto-stop when the last assistant message .error is set',
);
must(
  /last\.error/.test(ld),
  'loopDriver must inspect the last assistant message .error to auto-stop on a failing turn',
);

                                                                            
has(
  ld,
  /queueDrain\.registerTurnEndedObserver\s*\(/,
  'loopDriver must register a queueDrain turn-ended observer (self-wiring, no ChatPane hook)',
);
has(ld, /export function onTurnEnded\s*\(/, 'loopDriver must expose onTurnEnded (the observer)');

                                                                            
const qd = read('src/lib/queueDrain.ts');
has(
  qd,
  /export function registerTurnEndedObserver\s*\(/,
  'queueDrain must export registerTurnEndedObserver',
);
                                                                      
const notifyIdx = qd.indexOf('export function notifyTurnEnded');
must(notifyIdx > -1, 'queueDrain must define notifyTurnEnded');
const notifyBody = qd.slice(notifyIdx, notifyIdx + 800);
has(
  notifyBody,
  /turnEndedObservers/,
  'notifyTurnEnded must iterate the turn-ended observers',
);
has(notifyBody, /try\s*\{[\s\S]*fn\(sessionId\)[\s\S]*\}\s*catch/, 'notifyTurnEnded must call each observer inside a try/catch');

                                                                            
const sc = read('src/lib/slashCommands.ts');
has(sc, /import \* as loopDriver from '\.\/loopDriver'/, 'slashCommands must import loopDriver');
has(sc, /loopDriver\.startLoop\(/, 'slashCommands /loop must call loopDriver.startLoop');
has(sc, /loopDriver\.stopLoop\(/, 'slashCommands /loop must call loopDriver.stopLoop');
has(sc, /'\/loop stop'|\/loop stop/, "slashCommands must handle '/loop stop'");
has(
  sc,
  /sub\s*===\s*'stop'/,
  "slashCommands /loop must branch on a 'stop' subcommand",
);
                                                                     
const loopIdx = sc.indexOf("name: '/loop'");
must(loopIdx > -1, "slashCommands must still define the '/loop' command");
const loopBlock = sc.slice(loopIdx, loopIdx + 1400);
must(
  !/cab:autonomous-audit-template/.test(loopBlock),
  '/loop must no longer dispatch the autonomous-audit routine template (that is /proactive and /autonomous-audit)',
);
                                                     
has(sc, /name: '\/proactive'/, '/proactive alias must still exist');
has(sc, /name: '\/autonomous-audit'/, '/autonomous-audit must still exist');

                                                                            
const noFancyDashes = (rel, src) => {
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (code === 0x2014 || code === 0x2013) {
      const line = src.slice(0, i).split('\n').length;
      fail(`${rel} contains an em/en dash (U+${code.toString(16)}) at line ${line}; use a plain hyphen or colon`);
    }
  }
};
noFancyDashes('src/lib/loopDriver.ts', ld);
noFancyDashes('scripts/check-agentic-loop.mjs', readFileSync(fileURLToPath(import.meta.url), 'utf8'));

console.log('check:agentic-loop OK');
