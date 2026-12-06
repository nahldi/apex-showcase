   
                                                                        
                                                                         
                                                                         
   
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const fail = (message) => {
  console.error(`check-doom-loop: FAIL - ${message}`);
  process.exit(1);
};
const must = (condition, message) => { if (!condition) fail(message); };
const main = fs.readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const ast = ts.createSourceFile('electron/main.ts', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const functionSource = (name) => {
  const node = ast.statements.find((statement) =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  return node ? main.slice(node.getStart(ast), node.end) : '';
};

const windowMatch = main.match(/const\s+DOOM_LOOP_WINDOW_SIZE\s*=\s*(\d+)/);
const thresholdMatch = main.match(/const\s+DOOM_LOOP_IDENTICAL_THRESHOLD\s*=\s*(\d+)/);
must(windowMatch && Number(windowMatch[1]) >= 6 && Number(windowMatch[1]) <= 12,
  'detector must keep a small (~8 call) sliding window');
must(thresholdMatch && Number(thresholdMatch[1]) >= 4,
  'identical-call threshold must stay at least 4');

const observe = functionSource('observeDoomLoopCall');
must(observe, 'observeDoomLoopCall helper must exist');
must(observe.includes('stableToolCacheJson(input)') && observe.includes("crypto.createHash('sha256')"),
  'arguments must use a stable SHA-256 hash');
must(observe.includes('toolName') && observe.includes('argsHash'),
  'signature must include both tool name and argument hash');

const resetStart = observe.indexOf('previousSignature !== signature');
const resetWindow = resetStart >= 0 ? observe.slice(resetStart, resetStart + 320) : '';
must(resetStart >= 0 && resetWindow.includes('state.recent.length = 0') && resetWindow.includes('state.warnedSignature = null'),
  'different tool/args must immediately reset the run and warning state');
must(observe.includes('state.recent.slice(-DOOM_LOOP_WINDOW_SIZE)') || observe.includes('state.recent.shift()'),
  'recent-call history must be bounded by the sliding-window constant');
must(observe.includes('identicalCount < DOOM_LOOP_IDENTICAL_THRESHOLD'),
  'advisory must require the configured identical-call threshold');
const onceCheck = observe.indexOf('state.warnedSignature === signature');
const onceSet = observe.indexOf('state.warnedSignature = signature');
must(onceCheck >= 0 && onceSet > onceCheck,
  'same detected loop must be warned only once');
must(/Notice:.*identical args.*result is not changing/s.test(observe),
  'helper must return a short non-fatal strategy-switch advisory');
must(!/\bthrow\b|\.abort\s*\(|\bprocess\.exit\b|\breturn\s+false\b/.test(observe),
  'detector helper must not throw, abort, exit, or deny execution');

const dispatchAnchor = main.indexOf('// Run all tool_use blocks in parallel.');
const dispatchEnd = main.indexOf("} else if (stopReason === 'pause_turn')", dispatchAnchor);
const dispatch = dispatchAnchor >= 0 && dispatchEnd > dispatchAnchor
  ? main.slice(dispatchAnchor, dispatchEnd)
  : '';
must(dispatch, 'shared Claude/xAI tool-dispatch block must exist');
const observeAt = dispatch.indexOf('observeDoomLoopCall(');
const runToolAt = dispatch.indexOf('await awaitAbortable(runTool(');
must(observeAt >= 0 && runToolAt > observeAt,
  'detector must observe immediately before the still-unconditional abort-aware runTool call');
must(dispatch.includes('roundDoomAdvisories.push(doomAdvisory)') && dispatch.includes('...roundDoomAdvisories'),
  'one-time advisory must be appended to the next conversation round');
must(!/if\s*\(doomAdvisory\)[^{]{0,40}(?:return|continue|break|throw)/s.test(dispatch),
  'advisory branch must not return, continue, break, or throw before dispatch');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
must(pkg.scripts?.['check:doom-loop'] === 'node scripts/check-doom-loop.mjs',
  'package.json must register check:doom-loop');

console.log('check-doom-loop: PASS');
