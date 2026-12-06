import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const moonshotStart = main.indexOf('async function moonshotChat(');
const moonshotEnd = main.indexOf('async function callClaudeStream(', moonshotStart);
assert(moonshotStart >= 0 && moonshotEnd > moonshotStart, 'moonshotChat source boundary is present');
const moonshot = main.slice(moonshotStart, moonshotEnd);
assert(
  main.includes("import { chooseTurnContextPlacement, mergeTurnContext } from './providerTurnOrdering.js';"),
  'main imports the real provider turn-order helper',
);
assert(
  moonshot.includes('chooseTurnContextPlacement(messages[latestHumanUserIndex]?.content)'),
  'moonshotChat chooses placement from the latest human content',
);
assert(
  moonshot.includes("turnContextPlacement === 'before-latest-human'")
    && moonshot.includes("turnContextPlacement === 'after-tool-results'")
    && moonshot.includes('mergeTurnContext(delayedTurnContext, textParts.join'),
  'moonshotChat owns both placement paths and merges delayed context into user text',
);
const toolResultAt = moonshot.indexOf("role: 'tool'");
const delayedContextAt = moonshot.indexOf("turnContextPlacement === 'after-tool-results'");
assert(
  toolResultAt >= 0 && delayedContextAt > toolResultAt,
  'delayed context is assembled only after role:tool messages are emitted',
);
assert(
  !main.slice(main.indexOf('async function xaiChat('), moonshotStart).includes('chooseTurnContextPlacement'),
  'xAI ordering is unchanged',
);

const messageHandlerStart = main.indexOf("if (name === 'message_subagent')");
const messageHandlerEnd = main.indexOf("if (name === 'ask_user')", messageHandlerStart);
const messageHandler = main.slice(messageHandlerStart, messageHandlerEnd);
assert(
  messageHandler.indexOf("job.status === 'queued'") >= 0
    && messageHandler.indexOf("job.status === 'queued'") < messageHandler.indexOf('subagentConversations.get(job.agentId)'),
  'queued jobs return a truthful admission-wait response before conversation lookup',
);
assert(
  messageHandler.includes('waiting for admission; steering is not accepted until it starts'),
  'queued steering response states the real contract',
);
assert(
  pkg.scripts?.['check:kimi-tool-turn-order'] === 'node scripts/check-kimi-tool-turn-order.mjs',
  'package.json registers check:kimi-tool-turn-order',
);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-kimi-turn-order-'));
try {
  const bundled = path.join(tempRoot, 'providerTurnOrdering.mjs');
  await build({
    entryPoints: ['electron/providerTurnOrdering.ts'],
    outfile: bundled,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  const real = await import(`${pathToFileURL(bundled).href}?v=${Date.now()}`);
  const context = '<turn-context>fixture</turn-context>';

  function materialize(latestHumanContent, choose, merge) {
    const placement = choose(latestHumanContent);
    const output = [{ role: 'assistant', tool_calls: [{ id: 'call-1' }] }];
    if (placement === 'before-latest-human') output.push({ role: 'user', content: context });
    if (typeof latestHumanContent === 'string') {
      output.push({ role: 'user', content: latestHumanContent });
      return output;
    }
    const text = [];
    for (const block of latestHumanContent) {
      if (block.type === 'tool_result') output.push({ role: 'tool', tool_call_id: block.tool_use_id, content: block.content });
      else if (block.type === 'text') text.push(block.text);
    }
    const delayed = placement === 'after-tool-results' ? context : '';
    const merged = merge(delayed, text.join('\n'));
    if (merged) output.push({ role: 'user', content: merged });
    return output;
  }

  function contextCount(output) {
    return output.reduce((count, item) => count + (String(item.content || '').split(context).length - 1), 0);
  }

  function contractIssues(choose, merge) {
    const issues = [];
    const mixed = materialize([
      { type: 'tool_result', tool_use_id: 'call-1', content: 'ok' },
      { type: 'text', text: 'steer now' },
    ], choose, merge);
    const pure = materialize('plain latest human', choose, merge);
    if (mixed.map((item) => item.role).join(',') !== 'assistant,tool,user') issues.push('adjacency');
    if (pure.map((item) => item.role).join(',') !== 'assistant,user,user'
      || pure[1]?.content !== context
      || pure[2]?.content !== 'plain latest human') issues.push('pure-text');
    const counts = [contextCount(mixed), contextCount(pure)];
    if (counts.some((count) => count > 1)) issues.push('duplicate-context');
    if (counts.some((count) => count < 1)) issues.push('lost-context');
    if (!String(mixed.at(-1)?.content || '').startsWith(`${context}\n\nsteer now`)) issues.push('delayed-merge');
    return issues;
  }

  assert(contractIssues(real.chooseTurnContextPlacement, real.mergeTurnContext).length === 0,
    'real helper preserves Kimi adjacency and emits context exactly once');
  const mutations = [
    ['adjacency', () => 'before-latest-human', real.mergeTurnContext],
    ['pure-text', () => 'after-tool-results', real.mergeTurnContext],
    ['duplicate-context', real.chooseTurnContextPlacement, (ctx, text) => ctx ? `${ctx}\n${ctx}\n${text}` : text],
    ['lost-context', real.chooseTurnContextPlacement, (_ctx, text) => text],
  ];
  for (const [tooth, choose, merge] of mutations) {
    assert(contractIssues(choose, merge).includes(tooth), `mutation tooth escaped: ${tooth}`);
  }
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log('check-kimi-tool-turn-order: PASS (source-bound Moonshot seam + runtime adjacency/pure-text/exactly-once + 4 mutation teeth)');
