import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const alias = read('electron/codexToolAlias.ts');
const imageTransport = read('electron/codexDynamicImageTransport.ts');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/handleCodexDynamicToolCall/.test(main), 'Codex bridge must handle item/tool/call dynamically');
assert(/dynamicToolCatalogForPayload/.test(main), 'Codex bridge must build dynamic tool definitions for app-server thread starts');
assert(/return buildCodexDynamicToolCatalog\(offerable, CODEX_EAGER_DYNAMIC_TOOL_NAMES\);/.test(main), 'the payload catalog must delegate to the shared production builder in electron/codexToolAlias.ts');

function sourceSection(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
}

function openAiOfferContracts(source) {
  const topologyAt = source.indexOf('const scopedTools = filterMainOrchestratorOnlyTools(');
  const scopeAt = source.indexOf('filterToolsForSessionScope((TOOL_DEFS as Array<any>), payload.sessionId, payload.cwd, { appViewHint: payload.appView, authoritative: true })');
  const workerAt = source.indexOf('payload.workerExecution,', scopeAt);
  const recursiveFilterAt = source.indexOf(".filter((tool) => String(tool?.name || '') !== 'ask_codex')", workerAt);
  const buildAt = source.indexOf('return buildCodexDynamicToolCatalog(offerable, CODEX_EAGER_DYNAMIC_TOOL_NAMES);', recursiveFilterAt);
  return topologyAt >= 0 && scopeAt > topologyAt && workerAt > scopeAt
    && recursiveFilterAt > workerAt && buildAt > recursiveFilterAt;
}

const openAiCatalog = sourceSection(main, 'private dynamicToolCatalogForPayload(payload: ChatPayload)', 'private toolCatalogFingerprint');
assert(openAiOfferContracts(openAiCatalog),
  'the OpenAI dynamic catalog must authoritatively scope the global catalog, remove worker topology controls, then remove ask_codex before offering tools');
assert(!openAiOfferContracts(openAiCatalog.replace('payload.workerExecution,', 'false,')),
  'mutation tooth: the OpenAI recognizer must reject removal of worker topology isolation');
assert(!openAiOfferContracts(openAiCatalog.replace(".filter((tool) => String(tool?.name || '') !== 'ask_codex')", '')),
  'mutation tooth: the OpenAI recognizer must reject removal of recursive ask_codex filtering');
assert(/name:\s*'ask_codex'/.test(main), 'ask_codex must remain registered globally for Claude and xAI callers');

function xaiSurfaceContracts(source) {
  const mcpAt = source.indexOf('const mcpDefs = collectMcpToolDefs(payload.sessionId, payload.mcpAllowlist);');
  const topologyAt = source.indexOf('const baseToolDefs = filterMainOrchestratorOnlyTools(', mcpAt);
  const scopeAt = source.indexOf('filterToolsForSessionScope(TOOL_DEFS, payload.sessionId, payload.cwd, { appViewHint: payload.appView, authoritative: true }) as typeof TOOL_DEFS', topologyAt);
  const workerAt = source.indexOf('payload.workerExecution,', scopeAt);
  const composeAt = source.indexOf('xaiTools = (mcpDefs.length ? [...baseToolDefs, ...mcpDefs] : baseToolDefs)', workerAt);
  return mcpAt >= 0 && topologyAt > mcpAt && scopeAt > topologyAt
    && workerAt > scopeAt && composeAt > workerAt && !source.includes("!== 'ask_codex'");
}

const xaiBranch = sourceSection(main, "if (routedProvider === 'xai')", "if (routedProvider === 'moonshot' || routedProvider === 'local')");
assert(xaiSurfaceContracts(xaiBranch),
  'the xAI request surface must authoritatively scope the global catalog, preserve ask_codex, and remove main-orchestrator-only controls from workers');
assert(!xaiSurfaceContracts(xaiBranch.replace('filterToolsForSessionScope(TOOL_DEFS,', 'filterToolsForSessionScope([],')),
  'mutation tooth: the xAI recognizer must reject replacement of the global tool catalog');
assert(!xaiSurfaceContracts(xaiBranch.replace('payload.workerExecution,', 'false,')),
  'mutation tooth: the xAI recognizer must reject removal of worker topology isolation');
assert(/namespace:\s*CODEX_DYNAMIC_TOOL_NAMESPACE/.test(alias), 'Codex dynamic tools must be namespaced consistently (electron/codexToolAlias.ts)');
assert(/inputSchema:\s*\(tool as any\)\.input_schema/.test(alias), 'Codex dynamic tools must convert Anthropic input_schema to app-server inputSchema (electron/codexToolAlias.ts)');
assert(/deferLoading:\s*!eagerCanonicalNames\.has\(apexName\)/.test(alias), 'Codex dynamic tools must defer non-core schemas keyed off the CANONICAL name (electron/codexToolAlias.ts)');
assert(/capabilities:\s*\{[\s\S]*experimentalApi:\s*true/.test(main), 'Codex app-server initialize must declare experimentalApi before using dynamicTools');
assert(/const catalog = this\.dynamicToolCatalogForPayload\(payload\);[\s\S]*const offeredDynamicTools = catalog\.tools;[\s\S]*thread\/start[\s\S]*dynamicTools:\s*offeredDynamicTools/.test(main), 'Codex thread/start must advertise the lease-built dynamic tool catalog (the same offered set the catalog fingerprint and reverse map are captured from)');
                                                                              
                                                                            
                                                                              
                                                                     
assert((main.match(/apexNameByOfferedName:\s*catalog\.apexNameByOfferedName/g) || []).length === 1, 'the ensureThread START path must carry the offer-bound reverse map from the catalog actually sent');
assert(/apexNameByOfferedName:\s*offerBoundAliasMap/.test(main), 'the ensureThread RESUME path must carry the offer-bound map (persisted offer-time aliases preferred over recompute)');
assert(/apexNameByOfferedName:\s*threadLease\.apexNameByOfferedName/.test(main), 'the active Codex turn must carry the lease reverse map for dynamic-call decoding');
const dynamicHandlerStart = main.indexOf('private async handleCodexDynamicToolCall');
const dynamicHandlerEnd = main.indexOf('private rendererDynamicCallId', dynamicHandlerStart);
const dynamicHandler = main.slice(dynamicHandlerStart, dynamicHandlerEnd);
const decodeAt = dynamicHandler.indexOf('const toolName = this.knownApexToolName(params.namespace, params.tool, active)');
const recursiveRejectAt = dynamicHandler.indexOf("if (toolName === 'ask_codex')");
const allowlistAt = dynamicHandler.indexOf('!allowed.includes(toolName)');
const countAt = dynamicHandler.indexOf('active.toolCallCount = (active.toolCallCount || 0) + 1');
const dispatchAt = dynamicHandler.indexOf('await awaitAbortable(runTool(');
assert(decodeAt >= 0 && allowlistAt > decodeAt && countAt > allowlistAt && dispatchAt > countAt,
  'dynamic calls must decode offered->canonical, recheck allowlist, increment the cap, then dispatch the abortable tool');
assert(recursiveRejectAt > decodeAt && recursiveRejectAt < allowlistAt && recursiveRejectAt < countAt && recursiveRejectAt < dispatchAt,
  'a resumed OpenAI thread must reject recursive ask_codex before allowlists, counters, hooks, or dispatch');
assert(/return resolveCodexDynamicToolCall\(namespace, offeredTool, active\?\.apexNameByOfferedName\);/.test(main), 'knownApexToolName must delegate to the shared offer-bound resolver');
assert(/return apexNameByOfferedName\.get\(offered\) \?\? null;/.test(alias), 'the shared resolver must resolve ONLY via the offer-bound map (no heuristic candidates, no identity fallback)');
assert(!/rawTool\.replace\(\/\^apex\[\._:-\]\/i/.test(main), 'the old heuristic candidate-name resolver must be gone');
assert(!/Dynamic client tools are not exposed by Apex yet/.test(main), 'Codex dynamic tool calls must not return the old unsupported stub');
assert(/knownApexToolName/.test(main), 'Codex bridge must validate dynamic tool names against Apex TOOL_DEFS');
assert(/runTool\(\s*toolName,\s*input,\s*active\.payload\.permissionMode/.test(main), 'Codex dynamic tools must reuse existing runTool with the active permission mode');
assert(/active\.payload\.sessionId,\s*active\.ac\.signal/.test(main), 'Codex dynamic tools must preserve session-scoped tool state and cancellation');
assert(/codexDynamicToolResponse/.test(main), 'Codex dynamic tools must convert Apex tool results into app-server response items');
assert(/type:\s*'inputText'/.test(main), 'Codex dynamic tool text output must use protocol inputText items');
const dynamicResponseStart = main.indexOf('private codexDynamicToolResponse');
const dynamicResponseEnd = main.indexOf('private codexDynamicToolContentItems', dynamicResponseStart);
const dynamicResponse = main.slice(dynamicResponseStart, dynamicResponseEnd);
assert(/contentItems:\s*responseItems/.test(dynamicResponse) && !/inputImage|imageUrl/.test(dynamicResponse),
  'Codex DynamicToolResponse must be text-only; nested images are provider-invalid');
assert(!/contentItems:\s*\[\{\s*type:\s*'text'/.test(main), 'Codex dynamic tool responses must not use invalid type:text items');
assert(/TOOL_IMAGE_SENTINEL/.test(main) && /imageUrl/.test(main), 'Codex dynamic tools must retain screenshot data for separate delivery');
assert(/completeCodexDynamicToolDelivery\([\s\S]*persistSidecar:[\s\S]*sendResponse:[\s\S]*injectImages:/.test(main),
  'Codex dynamic handler must persist sidecar then send text before image injection');
assert(/request\('turn\/steer', \{ threadId, expectedTurnId: turnId, input: images \}, 15_000\)/.test(imageTransport),
  'Codex dynamic images must use top-level turn/steer with expectedTurnId');
assert(/success:\s*!toolFailed\(result\)/.test(main), 'Codex dynamic tool success flag must reflect existing tool failure detection');
assert(/Unsupported Codex dynamic tool/.test(main), 'Codex dynamic tools must reject unknown tool names explicitly');

                                                                         
                                                                     
                                                                             
                                                         
assert(/if \(callId\) return pending\.some\(\(p\) => p\.id === callId\) \? callId : '';/.test(main), 'a supplied but unmatched callId must resolve to no renderer association (no heuristic fallback)');
assert(!/pending\.length > 64/.test(main), 'the lossy 64-entry pending-call cap must stay gone (it evicted still-active calls and misassociated images)');

                                                                            
                                                                       
assert(/ephemeral:\s*!payload\.persistThread/.test(main), 'new Codex threads must be ephemeral unless the caller explicitly retains them');
assert((main.match(/persistThread:\s*true/g) || []).length === 1, 'exactly one path may opt into durable Codex thread persistence');
assert(/const codexPayload = provider === 'openai' \? \{ \.\.\.enrichedCodexPayload\((?:withNewestCompleteProjectMemory\(payload\)|payload)\), persistThread: true \}/.test(main), 'the durable opt-in must live on the interactive chat path');

                                                                               
                                                                         
assert(/scopedTools\.filter\(\(tool\) => allowed\.includes/.test(main), 'Codex offer-time tools must be filtered by the agent allowlist');
assert(/!allowed\.includes\(toolName\)/.test(main), 'Codex dynamic calls must recheck the allowlist at call time');
assert(/active\.toolCallCount \|\| 0\) >= toolCallCap/.test(main), 'Codex dynamic calls must check maxToolCalls before dispatch');
assert(countAt >= 0 && dispatchAt > countAt, 'Codex dynamic toolCallCount must increment before the tool executes');

                                                                               
                                                                                
                                                                            
                                                                              
                                                         
assert(/Provider generation\/tool\/cancel regression coverage/.test(done) && /dynamicTools/.test(done), 'ROADMAP-DONE must record Codex dynamic tool registration evidence');
assert(/Codex dynamic tool dispatcher and registration/.test(memory), 'CODEX memory must retain Codex dynamic tool registration resume facts');

if (!process.exitCode) {
  console.log('Codex dynamic tools contract OK');
}
