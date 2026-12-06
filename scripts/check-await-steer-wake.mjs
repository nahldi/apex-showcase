                                                                                      
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const pkg = readFileSync(join(root, 'package.json'), 'utf8').replace(/\r\n/g, '\n');

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = from < 0 ? -1 : source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
}

function occurrences(source, needle) {
  return source.split(needle).length - 1;
}

function validate(source, packageSource) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };

  const pendingHelper = section(
    source,
    'function operatorInputPendingForSession',
    '// Request ids whose agentic LOOP is currently live',
  );
  need(!!pendingHelper, 'session-scoped operator-input predicate is missing');
  need(
    pendingHelper.includes('const requestId = sessionId ? sessionLiveRequest.get(sessionId) : undefined;'),
    'operator input is not resolved through the session-scoped live-request map',
  );
  need(
    pendingHelper.includes('pendingSteers.get(requestId)') &&
      pendingHelper.includes('pendingAgentNotes.get(requestId)') &&
      pendingHelper.includes('hasFreshPendingAgentNotes(requestId)'),
    'operator-input predicate does not observe both pending steers and fresh agent notes',
  );

  const awaitBlock = section(source, "if (name === 'await_subagents')", "if (name === 'message_subagent')");
  need(!!awaitBlock, 'await_subagents production block is missing');
  need(
    awaitBlock.includes("const waitSessionId = String(sessionId || '');") &&
      awaitBlock.includes("const waitRequestId = sessionLiveRequest.get(waitSessionId) || '';"),
    'await_subagents does not bind the exact current session/request pair',
  );
  need(
    awaitBlock.includes('const inputPending = operatorInputPendingForSession(waitSessionId);'),
    'await_subagents does not yield to input for its bound session',
  );
  need(
    awaitBlock.includes('hasPendingCompactionYield(waitSessionId, waitRequestId)') &&
      awaitBlock.includes('consumeCompactionYield(waitSessionId, waitRequestId)'),
    'await_subagents does not check and consume compaction yield for the exact session/request pair',
  );
  need(
    occurrences(awaitBlock, 'hasPendingCompactionYield(waitSessionId, waitRequestId)') === 1 &&
      occurrences(awaitBlock, 'consumeCompactionYield(waitSessionId, waitRequestId)') === 1,
    'await_subagents must consume the exact live session/request compaction yield exactly once',
  );
  need(
    awaitBlock.includes("const allTerminal = targets.every((job) => job.status !== 'queued' && job.status !== 'running');") &&
      awaitBlock.includes('if (allTerminal || Date.now() - start > timeoutMs || inputPending || yieldPending)'),
    'await_subagents does not release its shared wait for terminal jobs, timeout, input, or exact compaction yield',
  );
  need(
    awaitBlock.includes("if (inputPending) returnedEarly = 'operator-input-pending';") &&
      awaitBlock.includes("if (yieldPending) returnedEarly = 'compaction-requested';"),
    'await_subagents does not report the exact wake reason',
  );
  need(
    awaitBlock.includes("const finishedTargets = targets.filter((job) => job.status !== 'queued' && job.status !== 'running');"),
    'await_subagents does not derive result ownership from finished jobs only',
  );
  need(
    /if \(!returnedEarly\) \{[\s\S]{0,180}?for \(const job of finishedTargets\) job\.notified = true;[\s\S]{0,140}?dropQueuedAgentNotesForJobs\(sessionId, finishedTargets\.map\(\(job\) => job\.id\)\);/.test(awaitBlock),
    'await_subagents must claim finished jobs only when the wait did not yield early',
  );
  need(
    !awaitBlock.includes('for (const job of targets) job.notified = true;') &&
      !awaitBlock.includes('dropQueuedAgentNotesForJobs(sessionId, targets.map((job) => job.id));'),
    'await_subagents claims or drops delivery for still-running jobs',
  );
  need(
    awaitBlock.includes("...(returnedEarly ? { returned_early: returnedEarly } : {}),"),
    'await_subagents response lacks the machine-readable wake reason',
  );

  const messageBlock = section(source, "if (name === 'message_subagent')", "if (name === 'ask_user'");
  need(!!messageBlock, 'message_subagent production block is missing');
  need(
    messageBlock.includes("const waitSessionId = String(sessionId || '');") &&
      messageBlock.includes("const waitRequestId = sessionLiveRequest.get(waitSessionId) || '';"),
    'message_subagent does not bind the exact current session/request pair',
  );
  need(
    messageBlock.includes('operatorInputPendingForSession(waitSessionId)') &&
      messageBlock.includes('hasPendingCompactionYield(waitSessionId, waitRequestId)') &&
      messageBlock.includes('consumeCompactionYield(waitSessionId, waitRequestId)'),
    'message_subagent does not yield on input/compaction for the exact session/request pair',
  );
  need(
    occurrences(messageBlock, 'hasPendingCompactionYield(waitSessionId, waitRequestId)') === 1 &&
      occurrences(messageBlock, 'consumeCompactionYield(waitSessionId, waitRequestId)') === 1,
    'message_subagent must consume the exact live session/request compaction yield exactly once',
  );
  need(
    messageBlock.includes('const winner = await Promise.race([') &&
      messageBlock.includes("returned_early: earlyReason"),
    'message_subagent blocking resume does not return the exact wake reason',
  );
  need(
    messageBlock.includes('if (returnedEarly) {') &&
      messageBlock.includes('await deliverSubagentResult(job);') &&
      occurrences(messageBlock, 'if (!returnedEarly) job.notified = true;') === 1 &&
      !messageBlock.includes('dropQueuedAgentNotesForJobs('),
    'message_subagent detached completion does not preserve queued delivery ownership',
  );
  need(
    packageSource.includes('"check:await-steer-wake": "node scripts/check-await-steer-wake.mjs"'),
    'check:await-steer-wake is not registered in package.json',
  );

  return errors;
}

const errors = validate(main, pkg);

function mutationMustFail(label, mutate, expected) {
  const changed = mutate(main);
  if (changed === main) {
    errors.push('mutation anchor stale: ' + label);
    return;
  }
  if (!validate(changed, pkg).some((error) => error.includes(expected))) {
    errors.push('mutation escaped guard: ' + label);
  }
}

mutationMustFail(
  'await exact request correlation removed',
  (text) => {
    const block = section(text, "if (name === 'await_subagents')", "if (name === 'message_subagent')");
    return text.replace(block, block.replace(
      'consumeCompactionYield(waitSessionId, waitRequestId)',
      'consumeCompactionYield(waitSessionId, \'\')',
    ));
  },
  'exact session/request pair',
);
mutationMustFail(
  'await release ignores compaction yield',
  (text) => text.replace(
    'if (allTerminal || Date.now() - start > timeoutMs || inputPending || yieldPending)',
    'if (allTerminal || Date.now() - start > timeoutMs || inputPending)',
  ),
  'does not release its shared wait',
);
mutationMustFail(
  'await consumes compaction yield twice',
  (text) => {
    const block = section(text, "if (name === 'await_subagents')", "if (name === 'message_subagent')");
    return text.replace(block, block.replace(
      'consumeCompactionYield(waitSessionId, waitRequestId)',
      'consumeCompactionYield(waitSessionId, waitRequestId) && consumeCompactionYield(waitSessionId, waitRequestId)',
    ));
  },
  'exactly once',
);
mutationMustFail(
  'early yield claims finished jobs',
  (text) => text.replace(
    'if (!returnedEarly) {\n        for (const job of finishedTargets) job.notified = true;',
    'if (true) {\n        for (const job of finishedTargets) job.notified = true;',
  ),
  'only when the wait did not yield early',
);
mutationMustFail(
  'still-running targets marked notified',
  (text) => text.replace(
    'for (const job of finishedTargets) job.notified = true;',
    'for (const job of targets) job.notified = true;',
  ),
  'claims or drops delivery for still-running jobs',
);
mutationMustFail(
  'message exact request correlation removed',
  (text) => {
    const block = section(text, "if (name === 'message_subagent')", "if (name === 'ask_user'");
    return text.replace(block, block.replace(
      'hasPendingCompactionYield(waitSessionId, waitRequestId)',
      'hasPendingCompactionYield(waitSessionId, \'\')',
    ));
  },
  'exact session/request pair',
);
mutationMustFail(
  'message consumes compaction yield twice',
  (text) => {
    const block = section(text, "if (name === 'message_subagent')", "if (name === 'ask_user'");
    return text.replace(block, block.replace(
      'consumeCompactionYield(waitSessionId, waitRequestId)',
      'consumeCompactionYield(waitSessionId, waitRequestId) && consumeCompactionYield(waitSessionId, waitRequestId)',
    ));
  },
  'exactly once',
);
mutationMustFail(
  'message early yield claims unfinished job',
  (text) => text.replace(
    'if (!returnedEarly) job.notified = true;',
    'job.notified = true;',
  ),
  'preserve queued delivery ownership',
);
mutationMustFail(
  'session scoping removed',
  (text) => text.replace(
    'const requestId = sessionId ? sessionLiveRequest.get(sessionId) : undefined;',
    'const requestId = sessionLiveRequest.values().next().value;',
  ),
  'session-scoped live-request map',
);

if (errors.length) {
  for (const error of errors) console.error('FAIL:', error);
  process.exit(1);
}

console.log('await steer wake: ok (exact live session/request yield-once + unfinished-job ownership; 9/9 mutations caught)');
