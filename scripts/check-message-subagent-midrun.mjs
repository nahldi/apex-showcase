                                                                           
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

const errors = [];
const need = (ok, message) => { if (!ok) errors.push(message); };

need(
  !main.includes('is still working its current turn; use await_subagents/check_subagents first'),
  'message_subagent still hard-refuses a running worker',
);

const handlerAt = main.indexOf("if (name === 'message_subagent')");
const runningAt = main.indexOf("if (job.status === 'running') {", handlerAt);
const runningEnd = runningAt < 0 ? -1 : main.indexOf('\n      }', runningAt);
const runningBlock = runningAt < 0 || runningEnd < 0 ? '' : main.slice(runningAt, runningEnd + 8);
need(handlerAt >= 0 && runningAt > handlerAt, 'message_subagent running-worker block missing');
need(
  runningBlock.includes('messageSubagentWorker(job.agentId, msg, sessionId'),
  'message_subagent running-worker block does not route to the live steer queue',
);
need(
  main.includes('from the operator or your orchestrator'),
  'drained steer wording is not source-neutral',
);

if (errors.length) {
  for (const error of errors) console.error('FAIL:', error);
  process.exit(1);
}

console.log('message_subagent mid-run steer: ok');
