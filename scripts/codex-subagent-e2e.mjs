                                                                            
                                                                                  
                                                                             
                                                                      
                                                                                
const PORT = process.argv[2] || '9444';

function parseApexSpawnResult(spawnResults) {
  if (!Array.isArray(spawnResults) || spawnResults.length !== 1) {
    return { ok: false, error: `expected exactly one spawn_subagents result, got ${spawnResults?.length || 0}` };
  }
  let body;
  try { body = JSON.parse(String(spawnResults[0]?.result || '')); } catch {
    return { ok: false, error: 'spawn_subagents result was not JSON' };
  }
  const job = Array.isArray(body?.results) ? body.results[0] : null;
  const spawnResultJobId = typeof job?.job_id === 'string' ? job.job_id : '';
  const spawnResultAgentId = typeof job?.agent_id === 'string' ? job.agent_id : '';
  const spawnResultWorkerOk = typeof job?.result === 'string' && job.result.trim() === 'WORKER_OK';
  const ok = body?.count === 1 && body?.ok_count === 1 && body.results.length === 1
    && job?.status === 'done' && !!spawnResultJobId && !!spawnResultAgentId && spawnResultWorkerOk;
  return { ok, body, spawnResultJobId, spawnResultAgentId, spawnResultWorkerOk, error: ok ? null : 'Apex job registry result was incomplete or did not contain exact WORKER_OK' };
}

const list = await (await fetch(`http://localhost:${PORT}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
if (!page) { console.error('FAIL: no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
await send('Runtime.enable');
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result?.value;
};

await new Promise((r) => setTimeout(r, 1500));

                        
const hasApi = await evalJs('!!(window.api && window.api.claude && window.api.claude.chat)');
console.log('window.api.claude.chat present:', hasApi);
if (!hasApi) { console.error('FAIL: no window.api'); process.exit(1); }

                                                                                      
const status = await evalJs('window.api.openai.status().then(s => JSON.stringify(s)).catch(e => "ERR:"+e)');
console.log('openai.status():', status);

                                                                               
                                                                              
                                                                         
const driver = `
(async () => {
  const requestId = 'e2e_' + Date.now().toString(36);
  const sid = 'e2e_session_' + Date.now().toString(36);
  const toolUses = [];
  const toolResults = [];
  const workflowEvents = [];
  let output = '';
  let error = '';
  const offs = [
    window.api.claude.onChunk(requestId, t => { output += t || ''; }),
    window.api.claude.onToolUse(requestId, i => { toolUses.push({ name: i && i.name, input: i && i.input }); }),
    window.api.claude.onToolResult(requestId, i => { toolResults.push({ name: i && i.name, result: typeof (i&&i.result)==='string' ? i.result : JSON.stringify(i && i.result) }); }),
    window.api.claude.onError(requestId, e => { error = e || error; }),
  ];
  if (window.api.workflow && window.api.workflow.onEvent) {
    offs.push(window.api.workflow.onEvent(e => { if (e && e.parentSessionId === sid) workflowEvents.push(e); }));
  }
  const prompt = "Use the spawn_subagents tool RIGHT NOW with wait:true and a single task: { model: 'gpt-5.5', prompt: \\"Reply with exactly the token WORKER_OK and nothing else.\\" }. After the tool returns, reply with the worker's result verbatim.";
  let result;
  try {
    const p = window.api.claude.chat({
      requestId, model: 'gpt-5.5', provider: 'openai', cwd: '',
      latestUserText: prompt,
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 800, effort: 'low', sessionId: sid,
      enableTools: true, permissionMode: 'bypassPermissions',
    });
    const to = new Promise((res) => setTimeout(() => res({ ok:false, error:'timeout_180s' }), 180000));
    result = await Promise.race([p, to]);
  } catch (e) { result = { ok:false, error: String(e) }; }
  let workflowRecent = [];
  try { workflowRecent = await window.api.workflow.recent(sid); } catch {}
  offs.forEach(o => { try { o(); } catch {} });
  const spawnResults = toolResults.filter(r => /spawn_subagent/i.test(r.name||''));
  return JSON.stringify({
    ok: !!(result && result.ok),
    requestError: (result && result.error) || error || null,
    toolNames: toolUses.map(t => t.name),
    spawnResults,
    saw404: /404|not_found|model: gpt-5\\.5/i.test(JSON.stringify(spawnResults)),
    workflowEvents,
    workflowRecent: Array.isArray(workflowRecent) ? workflowRecent : [],
    outputTail: output.slice(-400),
  }, null, 2);
})()
`;
const res = await evalJs(driver);
console.log('\n=== ORCHESTRATOR+WORKER E2E ===');
console.log(typeof res === 'string' ? res : JSON.stringify(res, null, 2));

let parsed = null;
try { parsed = JSON.parse(res); } catch {}
if (parsed) {
  const allWorkflow = [...(parsed.workflowEvents || []), ...(parsed.workflowRecent || [])];
  const nativeCollaboration = allWorkflow.some((e) => e?.agentType === 'codex-native' || /Unmanaged Codex worker activity/i.test(`${e?.title || ''} ${e?.text || ''}`))
    || (parsed.toolNames || []).some((name) => /^(?:subAgent|collab|multi_agent)/i.test(String(name || '')) && !/^spawn_subagents?$/i.test(String(name || '')));
  const phasesByAgent = new Map();
  for (const event of allWorkflow) {
    if (!event?.agentId || event.agentType === 'codex-native') continue;
    const phases = phasesByAgent.get(event.agentId) || new Set();
    phases.add(event.phase);
    phasesByAgent.set(event.agentId, phases);
  }
  const spawnProof = parseApexSpawnResult(parsed.spawnResults);
  const spawnResultJobId = spawnProof.spawnResultJobId || '';
  const spawnResultAgentId = spawnProof.spawnResultAgentId || '';
  const spawnResultWorkerOk = spawnProof.spawnResultWorkerOk === true;
  const spawnedAgentPhases = phasesByAgent.get(spawnResultAgentId) || new Set();
  if (nativeCollaboration) { console.error('\nFAIL: native Codex collaboration surfaced outside the Apex registry'); process.exit(1); }
  if (parsed.saw404) { console.error('\nFAIL: worker still hit Anthropic 404 (model: gpt-5.5), fix NOT working'); process.exit(1); }
  if (!parsed.ok || parsed.requestError) { console.error(`\nFAIL: orchestrator request failed: ${parsed.requestError || 'unknown error'}`); process.exit(1); }
  if (!spawnProof.ok || !spawnResultJobId || !spawnResultAgentId || !spawnResultWorkerOk) { console.error(`\nFAIL: ${spawnProof.error || 'missing Apex spawn proof'}`); process.exit(1); }
  if (!spawnedAgentPhases.has('start') || !spawnedAgentPhases.has('done')) { console.error(`\nFAIL: spawned workflow agent ${spawnResultAgentId} did not emit both start and done`); process.exit(1); }
  console.log(`\nPASS: Apex job ${spawnResultJobId} ran on the Codex bridge, its exact registry agent ${spawnResultAgentId} emitted start+done, exact WORKER_OK returned`);
  process.exit(0);
}
console.error('FAIL: could not parse driver result'); process.exit(1);
