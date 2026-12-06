                                                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const models = read('src/lib/models.ts');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function section(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    failures.push(`cannot locate ${label}`);
    return '';
  }
  return source.slice(from, to);
}

const hostNotice = section(main, 'function providerHostNotice(', 'function orchestratorWorkflowBlock(', 'providerHostNotice');
const enriched = section(main, 'function enrichedCodexPayload(', 'async function callClaudeStream(', 'enrichedCodexPayload');
const routed = section(main, 'async function callClaudeStream(', 'function formatStopDetailsForUser(', 'callClaudeStream provider routing');
const transcript = section(main, 'private historyInputsForPayload(', 'private lastUserText(', 'provider-switch transcript builder');

                                                                            
                                                                        
need(hostNotice.includes("provider === 'xai'"), 'providerHostNotice must branch explicitly for xAI/Grok');
need(hostNotice.includes('an xAI agent running as the MAIN agent in Apex.'), 'xAI/Grok MAIN-agent identity anchor is missing');
need(hostNotice.includes('an OpenAI GPT/Codex agent running as the MAIN agent in Apex.'), 'OpenAI/Codex MAIN-agent identity anchor is missing');
need(hostNotice.includes('Apex is a dual-provider AI desktop app with first-class browser, code editor, and chat panels.'), 'Apex host-orientation anchor is missing');
need(enriched.includes('providerHostNotice(payload)') && enriched.includes('providerWorkspaceBlock(payload)') && enriched.includes('providerRuntimeBlock(payload)'), 'enriched provider payload must compose host, workspace, and runtime blocks');
need(/routedProvider === 'openai'[\s\S]*?enrichedCodexPayload\(payload\)/.test(routed), 'OpenAI/Codex route must use the enriched Apex payload');
need(/routedProvider === 'xai'[\s\S]*?const xaiPayload = enrichedCodexPayload\(payload\)[\s\S]*?system:\s*xaiPayload\.system[\s\S]*?turnContext:\s*xaiPayload\.providerTurnContext/.test(routed),
  'xAI/Grok route must use both the stable enriched system and volatile per-turn context');

                                                                          
need(transcript.includes("block.type === 'tool_use'"), 'provider-switch transcript builder must handle tool_use blocks');
need(transcript.includes("block.type === 'tool_result'"), 'provider-switch transcript builder must handle tool_result blocks');
need(transcript.includes('[tool_use name=') && transcript.includes('[tool_result'), 'provider-switch transcript must serialize tool calls and results');

                                                        
                                                                        
                                                                             
                                                                          
                                                                         
                 
need(routed.includes('resolveClaudeInferenceCredential()'),
  'Claude route must select its credential through the shared resolver');
need(/headers\['x-api-key'\] = apiKey;/.test(routed),
  'Claude route must authenticate with the encrypted Console API key when present');
need(/Authorization['"]?\s*\]?\s*=\s*`Bearer/.test(routed)
  && routed.includes('oauth-2025-04-20')
  && routed.includes('CLAUDE_CODE_SYSTEM_PREFIX'),
  'Claude route must carry the CLI identity and Claude Code prefix on the OAuth path');
need(routed.includes('const composedToolDefs = mcpDefs.length ? [...baseToolDefs, ...mcpDefs] : baseToolDefs;')
  && routed.includes('body.tools = composedToolDefs;')
  && routed.includes('accessToken ? filterOAuthSubscriptionTools(TOOL_DEFS) : TOOL_DEFS'),
  'Claude route must compose the tool catalog with the OAuth extra-usage filter');

                                                                            
                                                                             
                                                                           
                                                                          
                                                                        
                                                               
need(hostNotice.includes('BROWSER (you own it):'), 'provider host notice must carry the browser-ownership block');
need(hostNotice.includes('ARE your browser'), 'browser-ownership block must state the browser_* tools ARE the agent\'s browser');
need(hostNotice.includes('ALWAYS available in this session: there are no browser instances to launch, attach, count, or wait for'),
  'browser-ownership block must preempt the browser-instances mental model');
need(hostNotice.includes('Never report that no browser is available, never ask the operator to open the Browser panel'),
  'browser-ownership block must forbid deferring browsing to the operator');
need(hostNotice.includes('browser_navigate') && hostNotice.includes('browser_click_selector'),
  'browser-ownership block must name the drive verbs (browser_navigate / browser_click_selector)');
need(hostNotice.includes('use browser_screenshot, browser_get_text, browser_get_html, or browser_observe without navigating first'),
  'live-tab orientation (read the visible tab without navigating) must remain');
                                                                             
                                                                             
const eagerSet = section(main, 'const CODEX_EAGER_DYNAMIC_TOOL_NAMES = new Set([', ']);', 'CODEX_EAGER_DYNAMIC_TOOL_NAMES');
for (const tool of ['browser_screenshot', 'browser_get_text', 'browser_observe', 'browser_navigate', 'browser_click_selector']) {
  need(eagerSet.includes(`'${tool}'`), `Codex eager dynamic-tool set must include ${tool}`);
}

                                                                               
                                                                         
                                                                              
                                                                          
                                                                
need(hostNotice.includes('PERSISTENCE (finish the work in this turn):'), 'provider host notice must carry the persistence / turn-completion block');
need(hostNotice.includes('Never end your turn by announcing what you will do next'), 'persistence block must forbid ending a turn on an announced next step');
need(hostNotice.includes('execute it in this same turn with your tools'), 'persistence block must require executing announced steps in the same turn');
need(hostNotice.includes('call the ask_user tool for a blocking answer rather than trailing off'), 'persistence block must route genuine blockers to ask_user instead of trailing off');
need(hostNotice.includes('Never end a turn with empty output'), 'persistence block must forbid empty-output turns');

                                                                          
need(/if \(\/\^xai\$\/i\.test\(id\)\) return 'xai';/.test(models), "providerForModel must map bare 'xai' to xai");
need(models.includes("if (/^grok/i.test(id)) return 'xai';"), "guarded /^grok/i provider derivation must remain verbatim");
need(/if \(\/\^\(gpt-\|o\\d\|chatgpt\|codex\|openai\)\/i\.test\(id\)\) return 'openai';/.test(models), 'providerForModel must derive OpenAI/Codex model ids before the Claude fallback');

                                                                             
                                                                            
                                                                             
function fnSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) { failures.push(`cannot locate function ${name}`); return ''; }
  const braceAt = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceAt; i < source.length; i++) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) return source.slice(start, i + 1); }
  }
  failures.push(`unbalanced braces extracting ${name}`);
  return '';
}
const stripTsTypes = (src) => src
  .replace(/ as any\[\]/g, '')
  .replace(/\(b: any\)/g, '(b)')
  .replace(/\(payload: Pick<ChatPayload, 'model' \| 'provider'>\)/g, '(payload)')
  .replace(/\(payload: ChatPayload\)/g, '(payload)')
  .replace(/\(systemBlocks: any\[\], payload: ChatPayload\)/g, '(systemBlocks, payload)')
  .replace(/\(model: string \| undefined \| null\)/g, '(model)')
  .replace(/\(effort: unknown\)/g, '(effort)')
  .replace(/\): AIProvider \| null \{/g, ') {')
  .replace(/\): AIProvider \{/g, ') {')
  .replace(/\): string \{/g, ') {')
  .replace(/\): ChatPayload \{/g, ') {')
                                                    
  .replace(/\(text: string\)/g, '(text)')
  .replace(/\(haystack: string, tag: string\)/g, '(haystack, tag)')
  .replace(/\(systemBlocks: any\[\], text: string, extra\?: Record<string, unknown>\)/g, '(systemBlocks, text, extra)')
  .replace(/\(existing: string \| undefined, text: string\)/g, '(existing, text)')
  .replace(/\): string \| null \{/g, ') {')
  .replace(/\): boolean \{/g, ') {')
  .replace(/\): void \{/g, ') {')
  .replace(/const providerContextBlocks: ProviderContextBlock\[\] =/g, 'const providerContextBlocks =')
  .replace(/\(\s*id: string,\s*text: string,\s*maxChars: number,\s*mode: ProviderContextBlock\['mode'\] = 'changed',\s*\): ProviderContextBlock/g, "(id, text, maxChars, mode = 'changed')");
                                                                                
                                                                            
const namedBlockRuntimeSrc = [
  "const NAMED_SYSTEM_BLOCK_TAGS = ['operator_standing_orders', 'post_compaction_recall'];",
  stripTsTypes(fnSource(main, 'namedSystemBlockTag')),
  stripTsTypes(fnSource(main, 'systemTextHasNamedBlock')),
  stripTsTypes(fnSource(main, 'pushSystemBlockOnce')),
  stripTsTypes(fnSource(main, 'systemBlockOnceIn')),
].join('\n');
const orchestratorRuntimeSrc = [
  fnSource(main, 'explicitProviderForModelMain'),
  fnSource(main, 'providerForPayloadMain'),
  fnSource(main, 'normalizeEffortMain'),
  fnSource(main, 'orchestratorWorkflowBlock'),
].map(stripTsTypes).join('\n');
let orchestratorBlockFn = null;
try {
  orchestratorBlockFn = new Function(`${orchestratorRuntimeSrc}\nreturn orchestratorWorkflowBlock;`)();
} catch (err) {
  failures.push(`orchestratorWorkflowBlock could not be extracted/evaluated: ${err.message}`);
}
if (orchestratorBlockFn) {
  const count = (haystack, needle) => haystack.split(needle).length - 1;
  const gptAscend = orchestratorBlockFn({ model: 'gpt-5.5', provider: 'openai', effort: 'ascend', enableTools: true });
  const grokUltra = orchestratorBlockFn({ model: 'grok-4.3', provider: 'xai', effort: 'ultracode', enableTools: true });
  const claudeUltra = orchestratorBlockFn({ model: 'claude-opus-4-8', provider: 'claude', effort: 'ultracode', enableTools: true });
                                                           
  need(count(gptAscend, '<orchestrator_workflow>') === 1 && count(gptAscend, '</orchestrator_workflow>') === 1,
    'OpenAI + ascend must produce exactly one <orchestrator_workflow> block');
  need(gptAscend.includes('ASCEND'), 'OpenAI + ascend block must name its ASCEND tier');
                                           
  need(orchestratorBlockFn({ model: 'gpt-5.5', provider: 'openai', effort: 'xhigh', enableTools: true }) === '',
    'OpenAI + xhigh must produce NO orchestrator block');
                                        
  need(count(grokUltra, '<orchestrator_workflow>') === 1 && count(grokUltra, '</orchestrator_workflow>') === 1,
    'xAI + ultracode must produce exactly one <orchestrator_workflow> block');
  need(grokUltra.includes('ULTRACODE'), 'xAI + ultracode block must name its ULTRACODE tier');
                                        
  need(orchestratorBlockFn({ model: 'grok-4.3', provider: 'xai', effort: 'max', enableTools: true }) === '',
    'xAI + max must produce NO orchestrator block');
                                                                             
                                                              
  need(count(claudeUltra, '<orchestrator_workflow>') === 1 && count(claudeUltra, '</orchestrator_workflow>') === 1,
    'Claude + ultracode must produce exactly one shared <orchestrator_workflow> block');
  need(orchestratorBlockFn({ model: 'claude-opus-4-8', provider: 'claude', effort: 'high', enableTools: true }) === '',
    'Claude + high must produce NO orchestrator block');
  need(orchestratorBlockFn({ model: 'claude-fable-5', provider: 'claude', effort: 'ultracode', enableTools: true }) === '',
    'Fable + ultracode must preserve the existing no-extra-preamble gate');
                                                                               
  need(orchestratorBlockFn({ model: 'gpt-5.5', provider: 'openai', effort: 'ascend' }) === '',
    'tools-disabled payloads must get NO orchestrator block');
                                                                         
  for (const anchor of [
    'CEO-ORCHESTRATOR',
    'DELEGATE BY DEFAULT; do not grind solo',
    'split independent lanes into sharply briefed workers',
    'Worker limits are ceilings, not quotas',
    'The main agent owns plan, integration, and completion',
    'backed by verifying the REAL artifact yourself',
    'keep working while background workers run',
    'Do not perform repeated edits/builds personally while viable worker lanes exist',
    'spawn_subagents / spawn_subagent',
  ]) {
    need(gptAscend.includes(anchor), `orchestrator block missing required anchor: ${anchor}`);
    need(grokUltra.includes(anchor), `xAI orchestrator block missing required anchor: ${anchor}`);
    need(claudeUltra.includes(anchor), `Claude orchestrator block missing required anchor: ${anchor}`);
  }
  for (const routingAnchor of ['GPT-5.6/Codex first', 'Opus 5', 'Fable 5', 'Grok 4.3', 'different family than the builder']) {
    need(gptAscend.includes(routingAnchor), `orchestrator block missing model-routing guidance: ${routingAnchor}`);
    need(grokUltra.includes(routingAnchor), `xAI orchestrator block missing model-routing guidance: ${routingAnchor}`);
    need(claudeUltra.includes(routingAnchor), `Claude orchestrator block missing model-routing guidance: ${routingAnchor}`);
  }
                                                                               
                                                                              
                                                               
  const normalizeTier = (block) => block.replace(/\b(?:ASCEND|ULTRACODE)\b/g, '<TOP_TIER>');
  const leadModel = String.raw`(?:Claude|Opus(?:\s+\d+(?:\.\d+)*)?|Fable(?:\s+\d+(?:\.\d+)*)?|Anthropic|GPT(?:-\d+(?:\.\d+)*)?|Codex|OpenAI|Grok(?:\s+\d+(?:\.\d+)*)?|xAI)`;
  const leadIdentityPatterns = [
    new RegExp(String.raw`\b(?:you|the main agent|this session's main agent)\s+(?:are|is)\s+(?:already\s+)?(?:(?:an?|the)\s+)?${leadModel}\b`, 'i'),
    new RegExp(String.raw`\b(?:(?:an?|the)\s+)?${leadModel}\s+(?:lead|main agent|orchestrator)\b`, 'i'),
    new RegExp(String.raw`\b(?:you|the (?:main agent|lead|orchestrator)|this session's (?:main agent|lead|orchestrator))\b[^.\n]{0,32}\b(?:as|is|are|powered by)\s+(?:(?:an?|the)\s+)?${leadModel}\b`, 'i'),
  ];
  const directiveParityFailures = (openaiBlock, xaiBlock) => {
    const issues = [];
    if (normalizeTier(openaiBlock) !== normalizeTier(xaiBlock)) {
      issues.push('OpenAI and xAI orchestrator directives must be identical except for their tier labels');
    }
    for (const [label, block] of [['OpenAI', openaiBlock], ['xAI', xaiBlock]]) {
      if (leadIdentityPatterns.some((pattern) => pattern.test(block))) {
        issues.push(`${label} orchestrator directive must not assign the lead a provider/model identity`);
      }
    }
    return issues;
  };
  for (const issue of directiveParityFailures(gptAscend, grokUltra)) failures.push(issue);
  for (const issue of directiveParityFailures(gptAscend, claudeUltra)) failures.push(issue.replace('xAI', 'Claude'));
  for (const identityProbe of ['You are Claude.', 'You are Fable 5.', 'The main agent is GPT-5.6.', 'You are running as Grok 4.3.']) {
    need(directiveParityFailures(`${gptAscend}\n${identityProbe}`, `${grokUltra}\n${identityProbe}`)
      .some((issue) => issue.includes('provider/model identity')),
    `orchestrator guard self-test must reject lead identity: ${identityProbe}`);
  }
  need(directiveParityFailures(`${gptAscend}\nOpenAI-only lead rule.`, grokUltra)
    .some((issue) => issue.includes('identical except for their tier labels')),
  'orchestrator guard self-test must reject provider-specific lead language in only one variant');
}

                                                                              
                                                                               
                                                                               
                                                                         
const orchestratorTurnInputRuntimeSrc = [
  fnSource(main, 'explicitProviderForModelMain'),
  fnSource(main, 'providerForPayloadMain'),
  fnSource(main, 'normalizeEffortMain'),
  fnSource(main, 'orchestratorWorkflowBlock'),
  fnSource(main, 'providerOrchestratorTurnInput'),
].map((src) => stripTsTypes(src).replace(/\(payload: ChatPayload, resumed: boolean\)/g, '(payload, resumed)')).concat([namedBlockRuntimeSrc]).join('\n');
let orchestratorTurnInputFn = null;
try {
  orchestratorTurnInputFn = new Function(`
    const operatorStandingOrdersBlock = () => '<operator_standing_orders>orders</operator_standing_orders>';
    const postCompactionRecallBlock = () => '<post_compaction_recall>recall</post_compaction_recall>';
    ${orchestratorTurnInputRuntimeSrc}
    return providerOrchestratorTurnInput;
  `)();
} catch (err) {
  failures.push(`providerOrchestratorTurnInput could not be extracted/evaluated: ${err.message}`);
}
if (orchestratorTurnInputFn) {
  try {
    const prior = { model: 'gpt-5.6-sol', provider: 'openai', effort: 'ascended', enableTools: true, providerState: { openai: { codexThreadId: 'prior-thread' } } };
    const ordinaryResume = orchestratorTurnInputFn(prior, true);
    const linkedReplacement = orchestratorTurnInputFn(prior, false);
    need(ordinaryResume.length === 0,
      'ordinary resumed OpenAI turns must not repeat immutable governance input');
    need(linkedReplacement.filter((item) => item?.text?.startsWith('<orchestrator_workflow>')).length === 1,
      'a linked replacement thread must recover exactly one orchestrator directive input');
    need(orchestratorTurnInputFn({ model: 'gpt-5.6-sol', provider: 'openai', effort: 'ascend', enableTools: true }, false).length === 0,
      'genuinely fresh OpenAI threads must not duplicate thread/start developerInstructions');
    need(orchestratorTurnInputFn({ model: 'grok-4.5', provider: 'xai', effort: 'ultracode', enableTools: true }, true).length === 0,
      'xAI must receive its orchestrator directive through enriched system context, not the Codex replacement seam');
    need(orchestratorTurnInputFn({ model: 'claude-opus-4-8', provider: 'claude', effort: 'ultracode', enableTools: true, providerState: { openai: { codexThreadId: 'prior-thread' } } }, false).length === 0,
      'Claude turns must never receive the provider-routed replacement directive');
  } catch (err) {
    failures.push(`providerOrchestratorTurnInput execution failed: ${err.message}`);
  }
}
const codexRunChatTurn = section(main, 'private async runChatTurn(', 'private async ensureThread(', 'Codex runChatTurn');
need(/const fabricView = await prepareContextFabricTurn\(\s*payload,\s*payload\.messages[\s\S]{0,180}?threadLease\.startedNew,\s*threadId,\s*\)/.test(codexRunChatTurn),
  'Codex runChatTurn must prepare the durable Context Fabric view before provider input assembly');
need(/const assembledTurnInput = \[\s*\.\.\.providerOrchestratorTurnInput\(payload,\s*!threadLease\.startedNew\),\s*\.\.\.this\.inputForPayload\(payload,\s*\{\s*includeHistory:\s*threadLease\.startedNew && !fabricView\.available\s*\}\),\s*\];[\s\S]*?const turnInput = \(payload\.codexImageQuarantine[\s\S]*?: sanitizePayloadImageItems\(assembledTurnInput\)\)/.test(codexRunChatTurn),
  'Codex input must order replacement directive and fallback history before final sanitization');
need(/input:\s*turnInput[\s\S]{0,400}additionalContext:[\s\S]{0,180}'apex\.context_fabric': \{ value: fabricView\.block, kind: 'application' \}/.test(codexRunChatTurn),
  'turn/start must send guarded user input and Fabric only as application context');
const codexInputForPayload = section(main, 'private inputForPayload(', 'private historyInputsForPayload(', 'Codex inputForPayload');
need(/inputs\.push\(\.\.\.history\)[\s\S]*?providerTurnContext[\s\S]*?inputs\.push\(\{ type: 'text', text: providerTurnContext/.test(codexInputForPayload),
  'Codex must place volatile provider context after replay history and before the current turn');
                                                                            
                                                                            
const enrichedFull = fnSource(main, 'enrichedCodexPayload');
need((enrichedFull.match(/orchestratorWorkflowBlock\(payload\)/g) || []).length === 1,
  'enrichedCodexPayload must call orchestratorWorkflowBlock(payload) exactly once');
need(/payload\.system\?\.trim\(\),\s*orchestratorWorkflow\]/.test(enrichedFull),
  'orchestrator block must be appended AFTER payload.system in the merged join');
need(/const stableSystem = \[hostNotice, wsLine, runtimeBlock, personaBlk, autoActivatedSkills, skillCatalog, payload\.system\?\.trim\(\), orchestratorWorkflow\]/.test(enrichedFull),
  'provider stable system must exclude volatile plans/ledger/recall');
need(/const providerContextBlocks: ProviderContextBlock\[\] = \[[\s\S]*?boundedContextBlock\('time'[\s\S]*?boundedContextBlock\('todo'[\s\S]*?boundedContextBlock\('actions'[\s\S]*?boundedContextBlock\('loaded_skills'[\s\S]*?boundedContextBlock\('recall'[\s\S]*?boundedContextBlock\('live_state'[\s\S]*?boundedContextBlock\('recent_sessions'/.test(enrichedFull),
  'provider bounded delta context must carry time, plans, ledger, skills ledger, recall, live state, and recent sessions in priority order');
need(/recallEpisodes\(query, 3, cxWs \|\| undefined\)/.test(enrichedFull) && /providerTurnContext/.test(enrichedFull),
  'GPT/Grok enrichment must perform per-turn workspace-scoped episodic recall and return it out-of-system');
const appendFull = fnSource(main, 'appendOrchestratorWorkflowBlock');
need(/appendOrchestratorWorkflowBlock\(systemBlocks,\s*payload\)/.test(routed),
  'Claude branch must compose its orchestrator block through the shared append helper');
need(!routed.includes('<ultra_workflow>') && !routed.includes('CEO-ORCHESTRATOR'),
  'Claude branch must not retain a divergent inline orchestrator directive');

let composeFns = null;
try {
  const composeRuntimeSrc = [
    fnSource(main, 'explicitProviderForModelMain'),
    fnSource(main, 'providerForPayloadMain'),
    fnSource(main, 'normalizeEffortMain'),
    fnSource(main, 'orchestratorWorkflowBlock'),
    appendFull,
    enrichedFull,
  ].map(stripTsTypes).concat([namedBlockRuntimeSrc]).join('\n');
  composeFns = new Function(`
    const readSessionWorkspaceDir = () => '';
    const providerHostNotice = () => '<apex_host />';
    const providerWorkspaceBlock = () => '';
    const providerRuntimeBlock = () => '';
    const providerTimeBlock = () => '';
    const buildPersonaBlock = () => '';
    const resolveNearestWorkspaceDir = (value) => value;
    const isElxrWorkspace = () => false;
    const buildWorkspaceLiveState = () => '';
    const recentEpisodesForWorkspace = () => [];
    const lastTodos = new Map();
    const todoKeyFor = () => '';
    const sessionHasRetainedActionLedger = () => false;
    const buildCompactionActionLedger = () => '';
    const buildSkillCatalogBlock = () => '';
    const buildSkillCatalogBlockForSession = () => '';
    const composeProviderTurnContext = () => ({ text: '', chars: 0, clipped: [], dropped: [] });
    const clipProviderContextBlock = (text) => ({ text, clipped: false });
    const boundedProviderSharedContext = (text) => text;
    const wrapProviderTurnContext = (text) => text || undefined;
    const sessionCompactionMetadata = () => ({ count: 0, at: 0 });
    const selectProviderContextDelta = (blocks) => ({
      changedIds: blocks.filter((block) => block.text).map((block) => block.id),
      fingerprints: Object.fromEntries(blocks.map((block) => [block.id, block.text])),
    });
    const flightLog = () => {};
    const PROVIDER_TURN_CONTEXT_MAX_CHARS = 16_000;
    ${composeRuntimeSrc}
    return { enrichedCodexPayload, appendOrchestratorWorkflowBlock };
  `)();
} catch (err) {
  failures.push(`orchestrator payload composers could not be extracted/evaluated: ${err.message}`);
}
if (composeFns) {
  const high = composeFns.enrichedCodexPayload({ model: 'gpt-5.6-sol', provider: 'openai', effort: 'ascend', enableTools: true, messages: [], system: 'PAYLOAD_SYSTEM' });
  const low = composeFns.enrichedCodexPayload({ model: 'gpt-5.6-sol', provider: 'openai', effort: 'xhigh', enableTools: true, messages: [], system: 'PAYLOAD_SYSTEM' });
  need((high.system.match(/<orchestrator_workflow>/g) || []).length === 1,
    'composed GPT Ascend payload must contain exactly one orchestrator block');
  need(high.system.indexOf('PAYLOAD_SYSTEM') < high.system.indexOf('<orchestrator_workflow>'),
    'composed GPT Ascend payload must append the orchestrator block after payload.system');
  need(!low.system.includes('<orchestrator_workflow>'),
    'composed GPT xhigh payload must contain no orchestrator block');

  const prefix = "You are Claude Code, Anthropic's official CLI for Claude.";
  const claudeHighBlocks = [{ type: 'text', text: prefix }];
  composeFns.appendOrchestratorWorkflowBlock(claudeHighBlocks,
    { model: 'claude-opus-4-8', provider: 'claude', effort: 'ultracode', enableTools: true });
  const claudeLowBlocks = [{ type: 'text', text: prefix }];
  composeFns.appendOrchestratorWorkflowBlock(claudeLowBlocks,
    { model: 'claude-opus-4-8', provider: 'claude', effort: 'high', enableTools: true });
  need(claudeHighBlocks.filter((block) => block.text?.startsWith('<orchestrator_workflow>')).length === 1,
    'composed Claude Ultracode payload must contain exactly one shared orchestrator block');
  need(claudeHighBlocks.filter((block) => block.text === prefix).length === 1,
    'composed Claude Ultracode payload must preserve exactly one byte-identical prefix');
  need(claudeLowBlocks.length === 1 && claudeLowBlocks[0].text === prefix,
    'composed Claude high payload must contain no orchestrator block');
}

if (failures.length) {
  console.error('check-dualprov-parity: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('check-dualprov-parity: OK');
