   
                          
  
                                                                    
                                                                          
                                                                              
                                                                         
  
                                             
   
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = process.cwd();
const fail = (msg) => {
  console.error(`check-xai-responses: FAIL - ${msg}`);
  process.exit(1);
};
const must = (cond, msg) => {
  if (!cond) fail(msg);
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

                                                                              
                              
                                                                              
const src = read('electron/xaiResponses.ts');
const main = read('electron/main.ts');
must(/export const XAI_RESPONSES_ENDPOINT\s*=\s*'https:\/\/api\.x\.ai\/v1\/responses'/.test(src), 'endpoint must be Responses, not Chat Completions');
must(!/chat\/completions/.test(src), 'helper must not reference chat/completions');
must(/export const XAI_RESPONSES_STORE\s*=\s*false/.test(src), 'store:false constant required');
must(/from '\.\/toolSchemaSanitize\.js'/.test(src) || /from "\.\/toolSchemaSanitize\.js"/.test(src), 'must import sanitizeTopLevelToolSchema via toolSchemaSanitize');
must(/sanitizeTopLevelToolSchema/.test(src), 'must call sanitizeTopLevelToolSchema');
must(/response\.reasoning_text\.delta/.test(src), 'must handle response.reasoning_text.delta');
must(/response\.reasoning_summary_text\.delta/.test(src), 'must handle response.reasoning_summary_text.delta');
must(/response\.output_text\.delta/.test(src), 'must handle response.output_text.delta');
must(/call_id/.test(src), 'must preserve call_id');
must(/store:\s*XAI_RESPONSES_STORE|store:\s*false/.test(src), 'request defaults must force store:false');
must(/export function reduceXaiResponsesEvent/.test(src), 'reduceXaiResponsesEvent must be exported');
must(/export function assembleXaiResponsesFinal/.test(src), 'assembleXaiResponsesFinal must be exported');
must(/export function normalizeXaiResponsesTools/.test(src), 'normalizeXaiResponsesTools must be exported');
must(/export function applyXaiResponsesRequestDefaults/.test(src), 'applyXaiResponsesRequestDefaults must be exported');
must(/export function mapXaiResponsesUsage/.test(src), 'mapXaiResponsesUsage must be exported');

                                                                             
                                                                              
                                                                                
const mainAst = ts.createSourceFile('electron/main.ts', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const functionSource = (name) => {
  const node = mainAst.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  return node ? main.slice(node.getStart(mainAst), node.end) : '';
};
const liveXai = functionSource('xaiChat');
const liveXaiLegacy = functionSource('xaiChatCompletionsLegacy');
const imageHelpersStart = main.indexOf('const XAI_INPUT_IMAGE_MAX_COUNT');
const imageHelpersEnd = main.indexOf('async function xaiChat', imageHelpersStart);
const liveImageHelpers = imageHelpersStart >= 0 && imageHelpersEnd > imageHelpersStart
  ? main.slice(imageHelpersStart, imageHelpersEnd)
  : '';
const routeStart = main.indexOf("if (routedProvider === 'xai')");
const routeEnd = main.indexOf('\n  const settings =', routeStart);
const liveRoute = routeStart >= 0 && routeEnd > routeStart ? main.slice(routeStart, routeEnd) : '';
function liveSeamOk(xai, route) {
  return xai.includes('XAI_RESPONSES_ENDPOINT')
    && !xai.includes('/v1/chat/completions')
    && xai.includes('createXaiResponsesAccumulator(')
    && xai.includes('reduceXaiResponsesEvent(')
    && xai.includes('assembleXaiResponsesFinal(')
    && xai.includes('parseXaiResponsesSseDataLine(')
    && xai.includes('normalizeXaiResponsesTools(')
    && xai.includes('applyXaiResponsesRequestDefaults(')
    && xai.includes('promptCacheKey')
    && xai.includes('turnContext')
    && xai.includes('xaiChatCompletionsLegacy(args)')
    && route.includes('xaiChat({');
}
must(liveSeamOk(liveXai, liveRoute), 'P1-1: live xaiChat/router must execute the Responses adapter (helper-only wiring is forbidden)');
must(!liveSeamOk(liveXai.replace('XAI_RESPONSES_ENDPOINT', "'https://api.x.ai/v1/chat/completions'"), liveRoute), 'P2-4: endpoint mutation must break the live-seam guard');
must(!liveSeamOk(liveXai.replace('reduceXaiResponsesEvent(', 'detachedReducer('), liveRoute), 'P2-4: reducer mutation must break the live-seam guard');
must(!liveSeamOk(liveXai, liveRoute.replace('xaiChat({', 'detachedXaiChat({')), 'P2-4: router mutation must break the live-seam guard');
must(/xaiContentBlockImageUrls\(\[b\], supportsImages\)/.test(liveXai) && /type:\s*'input_image'/.test(liveXai),
  'Responses adapter must carry sanitized direct user image blocks as input_image');
must(/xaiContentBlockImageUrls\(\[blk\], supportsImages\)/.test(liveXaiLegacy) && /type:\s*'image_url'/.test(liveXaiLegacy),
  'legacy adapter must carry sanitized direct user image blocks as image_url');

                                                                              
                                                                  
                                                                              
function transpileTs(rel) {
  const source = read(rel);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
                                                                                  
                                                
    },
    fileName: rel,
  });
  return outputText;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-xai-responses-'));
const writeTmp = (name, body) => {
  const p = path.join(tmpDir, name);
  fs.writeFileSync(p, body, 'utf8');
  return p;
};

                                                                                   
                                           
function rewriteRelativeImports(js, map) {
                                                                             
  let out = js;
  for (const [spec, abs] of Object.entries(map)) {
    const re = new RegExp(
      `(from\\s+|import\\s*\\(\\s*)(['"])${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\2`,
      'g',
    );
    out = out.replace(re, `$1$2${abs}$2`);
  }
  return out;
}

try {
  const sanitizeJs = transpileTs('electron/toolSchemaSanitize.ts');
  const sanitizePath = writeTmp('toolSchemaSanitize.mjs', sanitizeJs);
  const sanitizeUrl = pathToFileURL(sanitizePath).href;

  let helperJs = transpileTs('electron/xaiResponses.ts');
  helperJs = rewriteRelativeImports(helperJs, {
    './toolSchemaSanitize.js': sanitizeUrl,
  });
  const helperPath = writeTmp('xaiResponses.mjs', helperJs);
  const mod = await import(`${pathToFileURL(helperPath).href}?v=${Date.now()}`);

  const {
    XAI_RESPONSES_ENDPOINT,
    XAI_RESPONSES_STORE,
    clampXaiReasoningEffort,
    normalizeXaiResponsesTools,
    applyXaiResponsesRequestDefaults,
    assertXaiResponsesStoreFalse,
    mapXaiResponsesUsage,
    extractXaiFunctionCall,
    createXaiResponsesAccumulator,
    reduceXaiResponsesEvent,
    reduceXaiResponsesEvents,
    assembleXaiResponsesFinal,
    parseXaiResponsesSseDataLine,
  } = mod;

                                                                                
                                                                                
                                                                                     
                                                                                
                                                     
  {
    const liveSource = `${functionSource('xaiModelSupportsImages')}\n${liveImageHelpers}\n${liveXai}\n;globalThis.__liveXaiChat = xaiChat;`;
    const liveJs = ts.transpileModule(liveSource, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    }).outputText;
    let fetchImpl = null;
    let refreshes = 0;
    const fallbackResult = { stopReason: 'end_turn', stopDetails: null, usage: null, finalContent: [{ type: 'text', text: 'legacy-fallback' }] };
    const liveContext = {
      XAI_RESPONSES_ENDPOINT,
      applyXaiResponsesRequestDefaults,
      assertXaiResponsesStoreFalse,
      assembleXaiResponsesFinal,
      createXaiResponsesAccumulator,
      normalizeXaiResponsesTools,
      parseXaiResponsesSseDataLine,
      reduceXaiResponsesEvent,
      sanitizePayloadImageUrls: (urls) => urls.filter((url) => /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i.test(url) || /^https:\/\//.test(url)),
      isValidPayloadImageUrl: (url) => /^data:image\//.test(url) || /^https:\/\//.test(url),
      contextWindowForModelMain: () => 500_000,
      getXaiAccessToken: async () => 'token-old',
      forceRefreshXaiToken: async () => { refreshes++; return 'token-new'; },
      xaiChatCompletionsLegacy: async () => fallbackResult,
      fetch: (...args) => fetchImpl(...args),
      AbortController,
      TextDecoder,
      TextEncoder,
      JSON,
      console,
      globalThis: {},
    };
    liveContext.globalThis = liveContext;
    vm.createContext(liveContext);
    new vm.Script(liveJs).runInContext(liveContext);
    const liveChat = liveContext.__liveXaiChat;
    const response = (events, status = 200) => {
      const payload = events.map((event) => `data: ${event === '[DONE]' ? '[DONE]' : JSON.stringify(event)}\n\n`).join('');
      let sent = false;
      return {
        status,
        ok: status >= 200 && status < 300,
        text: async () => status >= 400 ? 'fixture error' : '',
        body: status >= 200 && status < 300 ? {
          getReader: () => ({
            read: async () => sent ? { done: true, value: undefined } : (sent = true, { done: false, value: new TextEncoder().encode(payload) }),
            cancel: async () => {},
          }),
        } : null,
      };
    };
    const completedEvents = [
      { type: 'response.reasoning_text.delta', delta: 'think' },
      { type: 'response.output_text.delta', delta: 'working' },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call-main-1', name: 'read_file', arguments: '{"path":"a.ts"}' } },
      { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 10, output_tokens: 3 }, output: [] } },
    ];
    const requests = [];
    fetchImpl = async (url, options) => { requests.push({ url, options, body: JSON.parse(options.body) }); return response(completedEvents); };
    const emitted = [];
    const result = await liveChat({
      model: 'grok-4.5', effort: 'high', system: 'system',
      turnContext: '<apex_turn_context>fresh plan</apex_turn_context>',
      promptCacheKey: 'apex-test-session',
      messages: [
        { role: 'assistant', content: [{ type: 'text', text: 'before tool' }, { type: 'tool_use', id: 'prior-call', name: 'grep', input: { q: 'x' } }] },
        { role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' } },
          { type: 'image', source: { type: 'url', url: 'https://example.test/direct.png' } },
          { type: 'image', source: { type: 'url', url: 'file:///invalid.png' } },
          { type: 'tool_result', tool_use_id: 'prior-call', content: [
            { type: 'text', text: 'prior-result' },
            ...Array.from({ length: 7 }, (_, i) => ({ type: 'image', source: { type: 'url', url: `https://example.test/tool-${i}.png` } })),
          ] },
        ] },
      ],
      tools: [{ name: 'read_file', description: 'read', input_schema: { type: 'object', properties: { path: { type: 'string' } } } }],
      emit: (kind, data) => emitted.push({ kind, data }), ac: new AbortController(), onAccepted: async () => {},
    });
    must(requests.length === 1 && requests[0].url === XAI_RESPONSES_ENDPOINT, 'live adapter must POST the Responses endpoint');
    must(requests[0].body.store === false && requests[0].body.stream === true, 'live adapter request must be streaming + store:false');
    must(requests[0].body.prompt_cache_key === 'apex-test-session', 'live adapter must send the stable prompt cache key');
    must(requests[0].body.input.some((item) => item.role === 'user' && item.content === '<apex_turn_context>fresh plan</apex_turn_context>'), 'live adapter must carry volatile context outside the stable system prefix');
    must(requests[0].body.tools?.[0]?.name === 'read_file' && !requests[0].body.tools?.[0]?.function, 'live adapter must send Responses-native tool schemas');
    must(requests[0].body.input.some((item) => item.type === 'function_call' && item.call_id === 'prior-call'), 'live adapter must replay prior tool_use as function_call');
    must(requests[0].body.input.some((item) => item.type === 'function_call_output' && item.call_id === 'prior-call'), 'live adapter must replay tool_result as function_call_output');
    const visualInput = requests[0].body.input.find((item) => item.role === 'user' && Array.isArray(item.content) && item.content.some((part) => part.type === 'input_image'));
    const visualImages = visualInput?.content?.filter((part) => part.type === 'input_image') || [];
    must(visualImages.length === 8, `live adapter must bound mixed direct+tool image input to 8 (got ${visualImages.length})`);
    must(visualImages.some((part) => part.image_url === 'data:image/png;base64,aGVsbG8=') && visualImages.some((part) => part.image_url === 'https://example.test/direct.png'),
      'live adapter must preserve valid direct base64 + HTTPS images');
    must(!JSON.stringify(requests[0].body).includes('file:///invalid.png'), 'live adapter must drop invalid direct image URLs');
    must(visualInput.content.some((part) => part.type === 'input_text' && part.text === '[8 image(s) supplied for visual context]'),
      'mixed-over-cap image note must truthfully match the final kept count');
    const priorTextIndex = requests[0].body.input.findIndex((item) => item.role === 'assistant' && item.content === 'before tool');
    const priorCallIndex = requests[0].body.input.findIndex((item) => item.type === 'function_call' && item.call_id === 'prior-call');
    must(priorTextIndex >= 0 && priorCallIndex > priorTextIndex, 'live adapter must preserve assistant text-before-tool replay order');
    must(result.stopReason === 'tool_use' && result.finalContent.some((block) => block.type === 'tool_use' && block.id === 'call-main-1'), 'live adapter must return completion-gated tool_use with preserved call_id');
    must(emitted.filter((event) => event.kind === 'tool_use').length === 1, 'live adapter must emit exactly one executable tool event');
    must(emitted.findIndex((event) => event.kind === 'tool_use') > emitted.findIndex((event) => event.kind === 'chunk'), 'tool event must not surface before streamed text/completion processing');

    fetchImpl = async () => response([{ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'unsafe', name: 'write_file', arguments: '{"path":"x"}' } }, '[DONE]']);
    let rejectedNoCompletion = false;
    try {
      await liveChat({ model: 'grok-4.5', messages: [], tools: [], emit: () => {}, ac: new AbortController(), onAccepted: async () => {} });
    } catch (error) { rejectedNoCompletion = /authoritative completion/.test(String(error?.message || error)); }
    must(rejectedNoCompletion, 'live adapter must reject [DONE] without authoritative response.completed (no phantom tool execution)');

    let authCalls = 0;
    refreshes = 0;
    fetchImpl = async () => (++authCalls === 1
      ? response([], 401)
      : response([{ type: 'response.text.delta', delta: 'fallback-alias' }, { type: 'response.done', response: { status: 'completed', usage: { input_tokens: 1, output_tokens: 1 } } }]));
    const authResult = await liveChat({ model: 'grok-4.5', messages: [], tools: [], emit: () => {}, ac: new AbortController(), onAccepted: async () => {} });
    must(authCalls === 2 && refreshes === 1 && authResult.finalContent[0]?.text === 'fallback-alias', 'live adapter must preserve 401 refresh + response.done alias compatibility');

    fetchImpl = async () => response([], 404);
    const downgraded = await liveChat({ model: 'grok-4.5', messages: [], tools: [], emit: () => {}, ac: new AbortController(), onAccepted: async () => {} });
    must(downgraded === fallbackResult, 'live adapter must use the legacy adapter only for an explicit unsupported Responses endpoint');
  }

                                                                              
                                                                               
                                                                                    
  {
    const legacySource = `${functionSource('xaiModelSupportsImages')}\n${liveImageHelpers}\n${liveXaiLegacy}\n;globalThis.__legacyXaiChat = xaiChatCompletionsLegacy;`;
    const legacyJs = ts.transpileModule(legacySource, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    }).outputText;
    const legacyRequests = [];
    const legacyResponse = () => {
      const payload = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 1 } }) + '\n\ndata: [DONE]\n\n';
      let sent = false;
      return {
        status: 200,
        ok: true,
        text: async () => '',
        body: { getReader: () => ({
          read: async () => sent ? { done: true, value: undefined } : (sent = true, { done: false, value: new TextEncoder().encode(payload) }),
          cancel: async () => {},
        }) },
      };
    };
    const legacyContext = {
      normalizeEffortMain: (effort) => effort,
      sanitizePayloadImageUrls: (urls) => urls.filter((url) => /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i.test(url) || /^https:\/\//.test(url)),
      getXaiAccessToken: async () => 'token',
      forceRefreshXaiToken: async () => 'token-new',
      contextWindowForModelMain: () => 500_000,
      fetch: async (url, options) => { legacyRequests.push({ url, body: JSON.parse(options.body) }); return legacyResponse(); },
      AbortController,
      TextDecoder,
      TextEncoder,
      Map,
      Set,
      Date,
      JSON,
      console,
      globalThis: {},
    };
    legacyContext.globalThis = legacyContext;
    vm.createContext(legacyContext);
    new vm.Script(legacyJs).runInContext(legacyContext);
    const legacyChat = legacyContext.__legacyXaiChat;
    const directBlocks = [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' } },
      ...Array.from({ length: 8 }, (_, i) => ({ type: 'image', source: { type: 'url', url: `https://example.test/direct-${i}.png` } })),
      { type: 'image', source: { type: 'url', url: 'file:///invalid.png' } },
    ];
    await legacyChat({ model: 'grok-4.5', messages: [{ role: 'user', content: directBlocks }], tools: [], emit: () => {}, ac: new AbortController(), onAccepted: async () => {} });
    const legacyVisualMessage = legacyRequests[0]?.body?.messages?.find((message) => message.role === 'user' && Array.isArray(message.content));
    const legacyImages = legacyVisualMessage?.content?.filter((part) => part.type === 'image_url') || [];
    must(legacyRequests[0]?.url === 'https://api.x.ai/v1/chat/completions', 'legacy fixture must exercise the real Chat Completions endpoint adapter');
    must(legacyImages.length === 8, `legacy direct images must use the shared 8-image cap (got ${legacyImages.length})`);
    must(legacyImages.some((part) => part.image_url?.url === 'data:image/png;base64,aGVsbG8='), 'legacy adapter must preserve valid direct base64 images');
    must(!JSON.stringify(legacyRequests[0].body).includes('file:///invalid.png'), 'legacy adapter must drop invalid direct image URLs');
    must(legacyVisualMessage.content.some((part) => part.type === 'text' && /image omitted/.test(part.text)), 'legacy adapter must truthfully mark a rejected direct image');

    await legacyChat({
      model: 'grok-3',
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://example.test/gated.png' } }] }],
      tools: [], emit: () => {}, ac: new AbortController(), onAccepted: async () => {},
    });
    must(!JSON.stringify(legacyRequests[1].body).includes('image_url'), 'legacy text-only model gate must emit no image_url parts');
    must(JSON.stringify(legacyRequests[1].body).includes('image omitted'), 'legacy text-only model gate must retain an honest omission marker');
  }

                                                                               
  must(XAI_RESPONSES_ENDPOINT === 'https://api.x.ai/v1/responses', 'runtime endpoint constant');
  must(XAI_RESPONSES_STORE === false, 'runtime store constant must be false');

                                                                               
  must(clampXaiReasoningEffort('low') === 'low', 'effort low');
  must(clampXaiReasoningEffort('medium') === 'medium', 'effort medium');
  must(clampXaiReasoningEffort('high') === 'high', 'effort high');
  must(clampXaiReasoningEffort('xhigh') === 'high', 'effort xhigh→high');
  must(clampXaiReasoningEffort('ultracode') === 'high', 'effort ultracode→high');
  must(clampXaiReasoningEffort('ascend') === 'high', 'effort ascend→high');
  must(clampXaiReasoningEffort('') === 'medium', 'effort empty→medium (grok-build default; efficiency)');
  must(clampXaiReasoningEffort(undefined) === 'medium', 'effort undef→medium (grok-build default; efficiency)');

                                                                               
  {
    const body = applyXaiResponsesRequestDefaults(
      { model: 'grok-4.5', store: true, foo: 1, reasoning_effort: 'high' },
      { effort: 'medium', model: 'grok-4.5', promptCacheKey: 'apex-fixture-key' },
    );
    must(body.store === false, 'applyXaiResponsesRequestDefaults must force store:false even when caller set true');
    must(body.reasoning && body.reasoning.effort === 'medium', 'reasoning.effort stamped (official Responses shape)');
    must(
      !Object.prototype.hasOwnProperty.call(body, 'reasoning_effort'),
      'legacy Chat Completions reasoning_effort must be ABSENT on Responses body',
    );
    must(body.model === 'grok-4.5', 'model stamped');
    must(body.prompt_cache_key === 'apex-fixture-key', 'prompt cache key stamped');
    must(body.foo === 1, 'other fields preserved');
    let threw = false;
    try {
      assertXaiResponsesStoreFalse({ store: true });
    } catch {
      threw = true;
    }
    must(threw, 'assertXaiResponsesStoreFalse must throw when store!==false');
    assertXaiResponsesStoreFalse(body);                  
  }

                                                                               
  {
    const u = mapXaiResponsesUsage({
      input_tokens: 1000,
      output_tokens: 200,
      input_tokens_details: { cached_tokens: 400 },
      output_tokens_details: { reasoning_tokens: 50 },
      context_window: 500_000,
    });
    must(u != null, 'usage mapped');
    must(u.input_tokens === 600, `fresh input = total-cached (got ${u.input_tokens})`);
    must(u.output_tokens === 200, 'output tokens');
    must(u.cache_read_input_tokens === 400, 'cached tokens');
    must(u.thinking_output_tokens === 50, 'reasoning tokens');
    must(u.context_window === 500_000, 'context window');
    must(u.input_tokens_are_fresh === true, 'fresh-input marker');
    must(u.context_entry === 1000, 'entry context is total provider input');
    must(u.context_used === 1200, 'peak context is total input + output');
  }
  {
    const u = mapXaiResponsesUsage({
      prompt_tokens: 10,
      completion_tokens: 5,
      prompt_tokens_details: { cached_tokens: 0 },
    });
    must(u != null && u.input_tokens === 10 && u.output_tokens === 5, 'legacy prompt/completion aliases');
    must(u.cache_read_input_tokens === undefined, 'zero cache omitted');
  }

                                                                               
  {
    const call = extractXaiFunctionCall({
      type: 'function_call',
      call_id: 'call_abc123',
      name: 'write_file',
      arguments: '{"path":"x.txt","content":"hi"}',
    });
    must(call && call.call_id === 'call_abc123', 'call_id preserved');
    must(call.name === 'write_file', 'function name');
    must(call.arguments.includes('x.txt'), 'arguments string kept raw');
  }

                                                                              
                                                                    
                                                                              
  const fixtureEvents = [
    {
      type: 'response.reasoning_text.delta',
      delta: 'First I should inspect the workspace. ',
    },
    {
      type: 'response.reasoning_summary_text.delta',
      delta: 'Then write the proof file.',
    },
    {
      type: 'response.output_text.delta',
      delta: 'Writing the proof now.',
    },
    {
      type: 'response.output_item.done',
      item: {
        type: 'function_call',
        call_id: 'call_live_42',
        name: 'write_file',
        arguments: '{"path":"runtime/workspace/grok-live-proof.txt","content":"GROK_EDIT_OK"}',
      },
    },
    {
      type: 'response.completed',
      response: {
        usage: {
          input_tokens: 1200,
          output_tokens: 80,
          input_tokens_details: { cached_tokens: 300 },
          output_tokens_details: { reasoning_tokens: 25 },
        },
        output: [
                                                                                    
          {
            type: 'function_call',
            call_id: 'call_live_42',
            name: 'write_file',
            arguments: '{"path":"runtime/workspace/grok-live-proof.txt","content":"GROK_EDIT_OK"}',
          },
        ],
      },
    },
  ];

  const { actions, assembly } = reduceXaiResponsesEvents(fixtureEvents);

                     
  const thinkingActions = actions.filter((a) => a.kind === 'thinking');
  const textActions = actions.filter((a) => a.kind === 'text');
  const callActions = actions.filter((a) => a.kind === 'function_call');
  const usageActions = actions.filter((a) => a.kind === 'usage');
  const completedActions = actions.filter((a) => a.kind === 'completed');

  must(thinkingActions.length === 2, `expected 2 thinking deltas, got ${thinkingActions.length}`);
  must(
    thinkingActions.map((a) => a.text).join('') ===
      'First I should inspect the workspace. Then write the proof file.',
    'thinking text concatenation',
  );
  must(textActions.length === 1 && textActions[0].text === 'Writing the proof now.', 'text delta');
  must(callActions.length === 1, `expected 1 function_call action, got ${callActions.length}`);
  must(callActions[0].call.call_id === 'call_live_42', 'stream call_id');
  must(callActions[0].call.name === 'write_file', 'stream function name');
  must(usageActions.length === 1, 'usage action emitted on completed');
  must(usageActions[0].usage.cache_read_input_tokens === 300, 'usage action cache');
  must(usageActions[0].usage.thinking_output_tokens === 25, 'usage action reasoning');
  must(usageActions[0].usage.input_tokens === 900, 'usage action fresh input');
  must(usageActions[0].usage.context_entry === 1200, 'usage action entry context');
  must(usageActions[0].usage.context_used === 1280, 'usage action peak context');
  must(usageActions[0].usage.input_tokens_are_fresh === true, 'usage action fresh marker');
  must(completedActions.length === 1, 'completed action');

                   
  must(assembly.text === 'Writing the proof now.', `assembly text (got ${JSON.stringify(assembly.text)})`);
  must(
    assembly.thinkingText === 'First I should inspect the workspace. Then write the proof file.',
    'assembly thinking',
  );
  must(assembly.functionCalls.length === 1, 'exactly one function call after dedupe harvest');
  must(assembly.functionCalls[0].call_id === 'call_live_42', 'assembly call_id preserved');
  must(assembly.stopReason === 'tool_use', `stopReason tool_use (got ${assembly.stopReason})`);
  must(assembly.finalContent.length === 2, `finalContent = text + tool_use (got ${assembly.finalContent.length})`);
  must(assembly.finalContent[0].type === 'text', 'first block text');
  must(assembly.finalContent[1].type === 'tool_use', 'second block tool_use');
  must(assembly.finalContent[1].id === 'call_live_42', 'tool_use.id === call_id');
  must(assembly.finalContent[1].call_id === 'call_live_42', 'tool_use.call_id preserved');
  must(assembly.finalContent[1].name === 'write_file', 'tool_use.name');
  must(
    assembly.finalContent[1].input &&
      assembly.finalContent[1].input.path === 'runtime/workspace/grok-live-proof.txt' &&
      assembly.finalContent[1].input.content === 'GROK_EDIT_OK',
    'tool_use.input parsed',
  );
  must(assembly.usage && assembly.usage.thinking_output_tokens === 25, 'assembly usage reasoning');
  must(assembly.usage.cache_read_input_tokens === 300, 'assembly usage cache');

                                                                               
  {
    const parsed = parseXaiResponsesSseDataLine(
      'data: {"type":"response.output_text.delta","delta":"hi"}',
    );
    must(parsed && parsed.type === 'response.output_text.delta' && parsed.delta === 'hi', 'SSE data line parse');
    must(parseXaiResponsesSseDataLine('data: [DONE]') === '[DONE]', 'SSE [DONE]');
    must(parseXaiResponsesSseDataLine(': keep-alive') === null, 'SSE comment ignored');
    must(parseXaiResponsesSseDataLine('event: message') === null, 'SSE event line ignored');
  }

                                                                               
  {
    const state = createXaiResponsesAccumulator();
    for (const ev of fixtureEvents) reduceXaiResponsesEvent(state, ev);
    const again = assembleXaiResponsesFinal(state);
    must(again.functionCalls[0].call_id === 'call_live_42', 'incremental call_id');
    must(again.stopReason === 'tool_use', 'incremental stopReason');
    must(again.usage && again.usage.input_tokens === 900, 'incremental usage');
  }

                                                                                  
                                                                                 
                                                                                      
                                                                                 
                                                        
  {
    const dupEvents = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'call_dup_7', name: 'edit_file', arguments: '' } },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_dup_7', name: 'edit_file', arguments: '{"path":"a.ts","old":"x","new":"y"}' } },
      { type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 2 }, output: [ { type: 'function_call', call_id: 'call_dup_7', name: 'edit_file', arguments: '{"path":"a.ts","old":"x","new":"y"}' } ] } },
    ];
    const { actions: dupActions, assembly: dupAsm } = reduceXaiResponsesEvents(dupEvents);
    const dupCalls = dupActions.filter((a) => a.kind === 'function_call');
    must(dupCalls.length === 1, `Finding 4: added+done+harvest must emit ONE function_call action (got ${dupCalls.length})`);
    must(dupCalls[0].call.call_id === 'call_dup_7', 'Finding 4: deduped call_id');
    must(dupCalls[0].call.arguments.includes('a.ts'), 'Finding 4: the emitted action carries the DONE arguments, not the empty added envelope');
    must(dupAsm.functionCalls.length === 1, 'Finding 4: final assembly deduped to one call');
    const toolUses = dupAsm.finalContent.filter((b) => b.type === 'tool_use');
    must(toolUses.length === 1, `Finding 4: exactly one tool_use block (got ${toolUses.length})`);
    must(toolUses[0].input && toolUses[0].input.path === 'a.ts', 'Finding 4: assembled args parsed from the done event');
  }

                                                                                    
                                                                                   
  {
    const evs = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'c9', name: 'read_file', arguments: '' } },
      { type: 'response.function_call_arguments.done', call_id: 'c9', name: 'read_file', arguments: '{"path":"z.ts"}' },
      { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } },
    ];
    const { actions: a9, assembly: asm9 } = reduceXaiResponsesEvents(evs);
    const c9 = a9.filter((a) => a.kind === 'function_call');
    must(c9.length === 1, `Finding 4b: added + arguments.done + completed must emit once (got ${c9.length})`);
    must(c9[0].call.arguments.includes('z.ts'), 'Finding 4b: emitted with the arguments.done payload');
    must(asm9.functionCalls.length === 1, 'Finding 4b: one call assembled');
  }

                                                                                    
  {
    const evs = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'cpre', name: 'x', arguments: '' } },
      { type: 'response.function_call_arguments.done', call_id: 'cpre', name: 'x', arguments: '{"a":1}' },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'cpre', name: 'x', arguments: '{"a":1}' } },
    ];
                                                                          
    const { actions } = reduceXaiResponsesEvents(evs.slice(0, 2));
                                                                                             
    must(actions.filter((a) => a.kind === 'function_call').length === 0, 'round3-3(a): no tool action emitted before authoritative completion');
  }

                                                                                  
  {
    const evs = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'ca', name: 'grep', arguments: '{"q":"x"}' } },
      { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 }, output: [ { type: 'function_call', call_id: 'ca', name: 'grep', arguments: '{"q":"x"}' } ] } },
    ];
    const { actions: aa, assembly: asmA } = reduceXaiResponsesEvents(evs);
    const ca = aa.filter((a) => a.kind === 'function_call');
    must(ca.length === 1, `Finding 4c: an added-only call must be surfaced exactly once by harvest (got ${ca.length})`);
    must(asmA.functionCalls.length === 1, 'Finding 4c: one call assembled from added-only');
  }

                                                                                    
  {
    const evs = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'cf', name: 'delete_all', arguments: '' } },
      { type: 'response.failed', response: { usage: { input_tokens: 3, output_tokens: 0 }, error: { message: 'model error' } } },
    ];
    const { actions, assembly } = reduceXaiResponsesEvents(evs);
    must(actions.filter((a) => a.kind === 'function_call').length === 0, 'P1-B: an added-only call under a hard failure must emit NO function_call action');
    must(assembly.functionCalls.length === 0, 'P1-B: terminal failure must discard the incomplete call (no fake tool_use)');
    must(assembly.finalContent.filter((b) => b.type === 'tool_use').length === 0, 'P1-B: no tool_use block on failure');
    must(assembly.stopReason !== 'tool_use', 'P1-B: failed response must not report a tool_use stop');
  }

                                                                                   
  {
    const evs = [
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'cs', name: 'x', arguments: '{"a":1}' } },
      { type: 'response.completed', response: { status: 'failed', output: [ { type: 'function_call', call_id: 'cs', name: 'x', arguments: '{"a":1}' } ] } },
    ];
    const { assembly } = reduceXaiResponsesEvents(evs);
    must(assembly.functionCalls.length === 0, 'P1-B: a completed frame with a failed status discards all calls');
  }

                                                                                     
                                                                                   
  {
    const evs = [
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'cw', name: 'write_file', arguments: '' } },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'cw', name: 'write_file', arguments: '' } },
      { type: 'response.function_call_arguments.done', call_id: 'cw', name: 'write_file', arguments: '{"path":"real.ts"}' },
      { type: 'response.completed', response: { usage: { input_tokens: 2, output_tokens: 1 } } },
    ];
    const { actions, assembly } = reduceXaiResponsesEvents(evs);
    const calls = actions.filter((a) => a.kind === 'function_call');
    must(calls.length === 1, `P1-B: done(empty)+arguments.done(full) emits exactly one action (got ${calls.length})`);
    must(calls[0].call.arguments.includes('real.ts'), 'P1-B: the emitted action carries the AUTHORITATIVE (arguments.done) args, never the stale empty done args');
    must(assembly.functionCalls.length === 1 && assembly.functionCalls[0].arguments.includes('real.ts'), 'P1-B: assembly carries the authoritative args');
  }

                                                                                            
  {
    const evs = [
      { type: 'response.function_call_arguments.done', call_id: 'cr', name: 'grep', arguments: '{"q":"hi"}' },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'cr', name: 'grep', arguments: '{"q":"hi"}' } },
      { type: 'response.completed', response: {} },
    ];
    const { actions, assembly } = reduceXaiResponsesEvents(evs);
    must(actions.filter((a) => a.kind === 'function_call').length === 1, 'P1-B: arguments.done before output_item.done still emits exactly once');
    must(assembly.functionCalls.length === 1 && assembly.functionCalls[0].arguments.includes('hi'), 'P1-B: full args assembled under reversed order');
  }

                                                                                      
  {
    const evs = [
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'done1', name: 'a', arguments: '{"x":1}' } },
      { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'part1', name: 'b', arguments: '' } },
      { type: 'response.incomplete', response: { usage: { input_tokens: 1, output_tokens: 1 } } },
    ];
    const { actions, assembly } = reduceXaiResponsesEvents(evs);
    must(assembly.functionCalls.length === 0, 'round3-3(c): an incomplete response is NOT authoritative — ALL calls discarded (even a finalized one)');
    must(actions.filter((a) => a.kind === 'function_call').length === 0, 'round3-3(c): no tool action emitted on incomplete');
  }

                                                                                     
  {
    const evs = [
      { type: 'response.completed', response: { status: 'completed', output: [ { type: 'function_call', status: 'in_progress', call_id: 'ip1', name: 'a', arguments: '{"x":1}' } ] } },
    ];
    const { assembly } = reduceXaiResponsesEvents(evs);
    must(assembly.functionCalls.length === 0, 'round3-3(c2): an in-progress output call is not complete -> not assembled even under a completed frame');
  }

                                                                                     
  {
    const evs = [
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'dup', name: 'read_file', arguments: '{"path":"a"}' } },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'dup', name: 'delete_file', arguments: '{"path":"a"}' } },
      { type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } },
    ];
    const { actions, assembly } = reduceXaiResponsesEvents(evs);
    must(assembly.functionCalls.length === 0, 'round3-3(d): a reused id with an inconsistent name is poisoned — never assembled');
    must(actions.filter((a) => a.kind === 'function_call').length === 0, 'round3-3(d): no tool action emitted for a conflicted id');
  }

                                                                                     
  {
    const evs = [
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'bad', name: 'x', arguments: '{not json' } },
      { type: 'response.completed', response: {} },
    ];
    const { assembly } = reduceXaiResponsesEvents(evs);
    must(assembly.functionCalls.length === 0, 'round3-3: a call with unparseable args (id/name/args inconsistency) is not assembled');
  }

                                                                                     
  must(/emittedCalls:\s*Set<string>/.test(src), 'accumulator must carry an emittedCalls dedupe set');
  must(/completeCalls:\s*Set<string>/.test(src), 'accumulator must track COMPLETE calls (added-only is incomplete)');
  must(/conflictedCalls:\s*Set<string>/.test(src), 'round3-3(d): accumulator must track conflicted (reused-id/name) calls');
  must(/completedOk:\s*boolean/.test(src), 'round3-3: accumulator must track authoritative successful completion');
  must(/function noteFunctionCall\(/.test(src) && /function flushCompleteCalls\(/.test(src) && /function isXaiCallValid\(/.test(src), 'single note+flush choke points + id/name/args validator');
                                                                                 
                                                                  
  must(/if \(!state\.completedOk \|\| state\.failedHard \|\| state\.incomplete\) return;/.test(src), 'round3-3(a): flush must emit nothing unless completedOk (never before completion)');
  const noteBody = src.match(/function noteFunctionCall\([\s\S]*?\n\}/)?.[0] || '';
  must(noteBody && !/actions\.push/.test(noteBody), 'round3-3(a): noteFunctionCall must NOT emit a tool action (no eager emit)');
  must(/const functionCalls = state\.completedOk[\s\S]*?conflictedCalls\.has[\s\S]*?isXaiCallValid/.test(src), 'round3-3: assembly gated on completedOk + non-conflicted + valid calls');

                                                                                 
  {
    const { assembly: a2 } = reduceXaiResponsesEvents([
      { type: 'response.output_text.delta', delta: 'hello' },
      {
        type: 'response.completed',
        response: { usage: { input_tokens: 1, output_tokens: 1 } },
      },
    ]);
    must(a2.stopReason === 'end_turn', 'text-only end_turn');
    must(a2.finalContent.length === 1 && a2.finalContent[0].type === 'text', 'text-only finalContent');
    must(a2.functionCalls.length === 0, 'no phantom tools');
  }

                                                                              
  {
    const tools = normalizeXaiResponsesTools([
      {
        name: 'mcp__iphone__drag_and_drop',
        description: 'drag',
        input_schema: {
          type: 'object',
          properties: { points: { type: 'array' }, fromX: { type: 'number' }, toX: { type: 'number' } },
          anyOf: [{ required: ['points'] }, { required: ['fromX', 'toX'] }],
        },
      },
    ]);
    must(tools.length === 1, 'one tool normalized');
    must(tools[0].type === 'function', 'Responses function type');
    must(tools[0].name === 'mcp__iphone__drag_and_drop', 'tool name');
    must(tools[0].parameters && tools[0].parameters.type === 'object', 'parameters object root');
    must(!Object.prototype.hasOwnProperty.call(tools[0].parameters, 'anyOf'), 'root anyOf stripped');
    must(!Object.prototype.hasOwnProperty.call(tools[0].parameters, 'oneOf'), 'no root oneOf');
    must(!Object.prototype.hasOwnProperty.call(tools[0].parameters, 'allOf'), 'no root allOf');
    must(tools[0].parameters.properties && tools[0].parameters.properties.points, 'properties kept');
  }

  console.log(
    'check-xai-responses: OK (endpoint+store:false+effort+usage+reasoning/text/function_call fixtures+call_id+assembly)',
  );
} finally {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
                
  }
}
