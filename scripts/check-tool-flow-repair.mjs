                                                                      
                                                                         
                                                                                
                                                                                
                                                                             
                                                         










import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-toolflow-'));
try {
  const outfile = join(tmp, 'lifecycle.mjs');
  await build({
    entryPoints: [join(root, 'electron/subagentLifecycle.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  const L = await import(pathToFileURL(outfile).href);

  for (const fn of ['repairToolFlow', 'hasDanglingToolUse', 'closeDanglingToolUse']) {
    if (typeof L[fn] !== 'function') fail(`subagentLifecycle.ts must export ${fn}`);
  }
  if (typeof L.ORPHAN_TOOL_RESULT_PLACEHOLDER !== 'string' || !L.ORPHAN_TOOL_RESULT_PLACEHOLDER)
    fail('subagentLifecycle.ts must export ORPHAN_TOOL_RESULT_PLACEHOLDER');
  if (failures) process.exit(1);

  const resultsOf = (msg) => (Array.isArray(msg?.content) ? msg.content : [])
    .filter((b) => b && b.type === 'tool_result');
  const idsOf = (msg) => resultsOf(msg).map((b) => String(b.tool_use_id ?? ''));

                                                                                         
                                                                          
  {
    const thread = [
      { role: 'user', content: 'build the thing' },
      { role: 'assistant', content: [
        { type: 'text', text: 'working on it' },
        { type: 'tool_use', id: 'toolu_A', name: 'bash', input: {} },
        { type: 'tool_use', id: 'toolu_B', name: 'read_file', input: {} },
      ] },
      { role: 'user', content: 'Your previous reply was interrupted after useful partial work. Continue exactly where it stopped.' },
    ];
    const r = L.repairToolFlow(thread);
    if (r.length !== 4) fail(`incident: expected 4 messages after repair, got ${r.length}`);
    else if (r[2].role !== 'user' || idsOf(r[2]).join(',') !== 'toolu_A,toolu_B')
      fail('incident: inserted message must be a user turn carrying tool_results for toolu_A,toolu_B in order');
    else if (r[3].content !== thread[2].content)
      fail('incident: the resume continuation text must survive unchanged after the inserted results');
    else ok('incident shape: mid-transcript dangle gets a results message inserted before the resume text');
    if (L.hasDanglingToolUse(thread)) fail('incident: hasDanglingToolUse must be FALSE here (that blindness WAS the bug this guard locks)');
    else ok('incident shape: tail-only check provably blind to it (the 400 root cause)');
  }

                                                                                   
                                                                          
  {
    const thread = [
      { role: 'assistant', content: [
        { type: 'tool_use', id: 'toolu_A', name: 'bash', input: {} },
        { type: 'tool_use', id: 'toolu_B', name: 'grep', input: {} },
      ] },
      { role: 'user', content: [
        { type: 'text', text: 'steer: also check the tests' },
        { type: 'tool_result', tool_use_id: 'toolu_A', content: 'A done' },
      ] },
    ];
    const r = L.repairToolFlow(thread);
    if (r.length !== 2) fail(`partial: expected 2 messages, got ${r.length}`);
    const c = Array.isArray(r[1]?.content) ? r[1].content : [];
    const kinds = c.map((b) => b.type).join(',');
    if (idsOf(r[1]).sort().join(',') !== 'toolu_A,toolu_B')
      fail('partial: missing id toolu_B must get a synthesized interrupted result');
    else if (!kinds.startsWith('tool_result,tool_result'))
      fail(`partial: tool_results must be hoisted before other blocks (got ${kinds})`);
    else if (!c.some((b) => b.type === 'text' && /steer/.test(String(b.text))))
      fail('partial: the folded steer text must survive');
    else if (resultsOf(r[1]).find((b) => b.tool_use_id === 'toolu_A')?.content !== 'A done')
      fail('partial: the COMPLETED result for toolu_A must be kept verbatim, not replaced');
    else ok('partial results: completed kept, missing synthesized, results hoisted first, steer text preserved');
  }

                                                                                 
                                                                              
  {
    const thread = [
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_GONE', content: 'stale' }] },
      { role: 'assistant', content: 'hello' },
    ];
    const r = L.repairToolFlow(thread);
    if (resultsOf(r[0]).length !== 0) fail('orphan: the stale tool_result must be stripped');
    else if (!(Array.isArray(r[0].content) && r[0].content.some((b) => b.type === 'text' && b.text === L.ORPHAN_TOOL_RESULT_PLACEHOLDER)))
      fail('orphan: an emptied user message must keep the placeholder text block (never vanish)');
    else ok('orphan tool_results stripped; emptied message keeps a placeholder');
  }

                                                                                 
                                                                     
  {
    const thread = [
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_T', name: 'bash', input: {} }] },
    ];
    const r = L.repairToolFlow(thread, [{ type: 'tool_result', tool_use_id: 'toolu_T', content: 'salvaged' }]);
    if (r.length !== 2 || idsOf(r[1]).join(',') !== 'toolu_T')
      fail('tail: a dangling tail must still be closed with a results message');
    else if (resultsOf(r[1])[0]?.content !== 'salvaged')
      fail('tail: a salvaged completed result must be used instead of the synthesized interrupted marker');
    else ok('tail dangle closed; salvaged results win over synthesized');
  }

                                                                        
  {
    const thread = [
      { role: 'user', content: 'q' },
      { role: 'assistant', content: [
        { type: 'text', text: 't' },
        { type: 'tool_use', id: 'toolu_V', name: 'bash', input: {} },
      ] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_V', content: 'r' }] },
      { role: 'assistant', content: 'done' },
    ];
    const r = L.repairToolFlow(thread);
    if (JSON.stringify(r) !== JSON.stringify(thread))
      fail('no-op: a valid thread must round-trip byte-identically');
    else ok('valid thread round-trips unchanged');
  }

                                                                                
                                                               
  {
    const thread = [
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'a', input: {} }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_2', name: 'b', input: {} }] },
      { role: 'user', content: 'continue' },
    ];
    const r = L.repairToolFlow(thread);
    const shape = r.map((m) => `${m.role}:${idsOf(m).join('+') || (Array.isArray(m.content) ? 'blocks' : 'text')}`).join(' | ');
    if (r.length !== 5 || idsOf(r[1]).join(',') !== 'toolu_1' || idsOf(r[3]).join(',') !== 'toolu_2')
      fail(`double: each dangling assistant turn needs its own results message (got ${shape})`);
    else ok('back-to-back dangles each repaired independently');
  }

                                                                                     
                                                                                 
                                                                                 
                                                                              
                                                          
  {
    const midLoop = [
      { role: 'user', content: 'improvement' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_r1', name: 'web_search', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_r1', content: 'ok' }] },
      { role: 'assistant', content: [
        { type: 'text', text: 'continuing' },
        { type: 'tool_use', id: 'toolu_01DXyxhuPGQvgBcawHeQ7nBL', name: 'read_file', input: {} },
        { type: 'tool_use', id: 'toolu_01TDGqZaKbaiYcYHw3GGxWB2', name: 'grep', input: {} },
      ] },
    ];
    const violations = L.toolFlowViolations(midLoop);
    if (violations.length !== 1 || violations[0].kind !== 'unresolved_tool_use' || violations[0].index !== 3)
      fail(`mid-loop: the unresolved assistant turn must be reported once at its own index (got ${JSON.stringify(violations)})`);
    else if (violations[0].ids.join(',') !== 'toolu_01DXyxhuPGQvgBcawHeQ7nBL,toolu_01TDGqZaKbaiYcYHw3GGxWB2')
      fail('mid-loop: the receipt must name BOTH unresolved tool ids');
    else ok('mid-loop dangle (the second incident) is detected with its index and both ids');
    const repairedMid = L.repairToolFlow(midLoop);
    if (L.toolFlowViolations(repairedMid).length !== 0)
      fail('mid-loop: the repaired transcript must have zero violations');
    else ok('mid-loop dangle repairs to a provably valid flow');
                                                                         
    if (L.toolFlowViolations(midLoop.slice(0, 3)).length !== 0)
      fail('a valid prefix must report zero violations (no false receipts)');
    else ok('valid transcripts report zero violations');
  }

                                                                           
  {
    const main = readFileSync(join(root, 'electron/main.ts'), 'utf8');
    if (!/messages = repairToolFlow\(messages as Array<\{ role: string; content: unknown \}>\) as typeof messages;/.test(main))
      fail('main.ts: the interactive Claude send seam must repair the whole incoming transcript (the 400 fix)');
    else ok('wiring: interactive send seam repairs the incoming transcript');
    if (!/const resumeMessages = repairToolFlow\(conv\.messages/.test(main))
      fail('main.ts: message_subagent resume must repair the replayed history');
    else ok('wiring: worker resume repairs the replayed history');
    if (!/const repaired = repairToolFlow\(messages, \(currentRoundToolResults \|\| \[\]\)/.test(main))
      fail('main.ts: persistWorkerConversation must repair with the salvaged round results');
    else ok('wiring: worker persistence repairs with salvaged round results');
                                                                             
                                                                               
                                                                                 
                                                        





    const stream = main.slice(main.indexOf('async function callClaudeStream'));
    const streamBody = stream.slice(0, stream.indexOf('\nasync function ') + 1 || stream.length);
    if (!/const trimmedForWire = clearStaleToolResults\(pruneOldScreenshots\(bodyMessages, 2\)\)/.test(streamBody)
      || !/body\.messages = normalizeAnthropicReplayMessages\([\s\S]{0,120}repairToolFlow\(trimmedForWire\)/.test(streamBody))
      fail('callClaudeStream must repair the outbound body LAST, after every send-time transform (every provider request, every round, every caller)');
    else ok('wiring: callClaudeStream repairs every outbound Anthropic body last');
    if (!/const flowViolations = toolFlowViolations\(trimmedForWire\)/.test(streamBody)
      || !/kind: 'tool-flow-repaired-at-wire'/.test(streamBody))
      fail('a wire repair must record a durable receipt naming the violating index/ids (never a silent mask)');
    else ok('observability: a wire repair records the violating message index and tool ids');
  }

                                                                                 
                                                                            
  {
    const src = readFileSync(join(root, 'electron/subagentLifecycle.ts'), 'utf8');
    if (!/out\.push\(\{ role: 'user', content: pending\.map\(synthFor\) \} as unknown as M\);\s*\n\s*pending = \[\];\s*\n\s*\/\/ fall through/.test(src))
      fail('mutation anchor: the mid-thread insert block must exist in repairToolFlow (source drifted; re-aim this guard)');
    else ok('mutation anchor: mid-thread insert block present in source');
  }
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`check-tool-flow-repair: ${failures} FAILURE(S)`); process.exit(1); }
console.log('check-tool-flow-repair: ALL PASS (mid-transcript dangle repair + wiring locked)');
