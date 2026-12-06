                                                                          
                                                                               
                                                                                           
import fs from 'node:fs';
import ts from 'typescript';

const fail = (m) => { throw new Error(`check-ascend-effort: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const pkg = read('package.json');
const types = read('src/types.ts');
const effort = read('src/lib/effort.ts');
const selector = read('src/components/chat/ThinkingSelector.tsx');
const chat = read('src/components/ChatPane.tsx');
const main = read('electron/main.ts');
const customize = read('src/components/CustomizeModal.tsx');
const settings = read('src/components/SettingsPage.tsx');
const templates = read('src/components/SessionTemplatesModal.tsx');
const evalHarness = read('src/components/AgentEvalHarnessModal.tsx');
const slash = read('src/lib/slashCommands.ts');
const sessions = read('src/stores/sessions.ts');
const mobile = read('mobile-portal/web/app.js');

                                                                                 
                                                                                
const mainAst = ts.createSourceFile('electron/main.ts', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const floorDependencies = new Set(['explicitProviderForModelMain', 'providerForModelMain', 'orchestratorWorkerModelFloor']);
const floorSource = mainAst.statements
  .filter((node) => ts.isFunctionDeclaration(node) && node.name && floorDependencies.has(node.name.text))
  .map((node) => node.getText(mainAst))
  .join('\n');
function compileWorkerFloor(source) {
  const moduleSource = ts.transpileModule(`${source}\nmodule.exports = { orchestratorWorkerModelFloor };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', moduleSource)(module, module.exports);
  return module.exports.orchestratorWorkerModelFloor;
}

const evaluatedWorkerFloor = compileWorkerFloor(floorSource);
if (typeof evaluatedWorkerFloor !== 'function') fail('must be able to evaluate orchestratorWorkerModelFloor from main.ts');
if (evaluatedWorkerFloor('grok-4.3', true) !== 'grok-4.3') fail('orchestrator worker floor must preserve the verified Grok 4.3 fallback');
if (evaluatedWorkerFloor('grok-4.5', true) !== 'grok-4.5') fail('orchestrator worker floor must preserve an explicitly requested unverified Grok id');
if (evaluatedWorkerFloor('grok-5.0', true) !== 'grok-5.0') fail('orchestrator worker floor must preserve a future live-discovered Grok id');
if (evaluatedWorkerFloor('grok-4.3', false) !== 'grok-4.3') fail('ordinary non-orchestrator spawning must preserve an explicitly selected older Grok model');
const xaiUpgradeMutant = floorSource.replace(
  "if (provider === 'moonshot' || provider === 'xai') return model;",
  "if (provider === 'moonshot') return model;\n  if (provider === 'xai') return 'grok-4.5';",
);
if (xaiUpgradeMutant === floorSource) fail('mutation setup could not replace the xAI preservation branch');
if (compileWorkerFloor(xaiUpgradeMutant)('grok-4.3', true) === 'grok-4.3') {
  fail('mutation survived: orchestrator xAI floor can still upgrade the verified fallback to an unavailable model');
}

need(pkg, /"check:ascend-effort": "node scripts\/check-ascend-effort\.mjs"/,
  'package.json must expose check:ascend-effort');
no(pkg, /check:ascended-effort/, 'old check:ascended-effort package script must be gone');

need(types, /export type Effort = [^;]*'ascend'[^;]*'ascended'/,
  'Effort union must include canonical ascend and legacy ascended alias');
need(effort, /\{[^{}]*id: 'ascend'[^{}]*name: 'Ascend'[^{}]*tier: 'ascend'[^{}]*\}/,
  'OpenAI effort ladder must include canonical Ascend as the top Apex tier');
need(effort, /ascend:\s*5,[\s\S]{0,60}ascended:\s*5,[\s\S]{0,80}max:\s*6/,
  'cross-provider effort scale must place Ascend above xhigh and preserve legacy alias parity');
need(effort, /function normalizeEffortAlias[\s\S]{0,220}raw === 'ascended'[\s\S]{0,80}return 'ascend'/,
  'shared effort helper must normalize legacy ascended to ascend');
need(sessions, /normalizeEffortAlias\(s\.effort\)/,
  'session load must migrate persisted ascended values to ascend');
need(sessions, /setEffort\(id, effort\)[\s\S]{0,120}normalizeEffortAlias\(effort\)/,
  'setEffort must canonicalize remote/UI effort values');

                                         
                                                                                   
const indexCss = read('src/index.css');
need(selector, /tier === 'ultra' \|\| active\?\.tier === 'ascend'/, 'ThinkingSelector must treat Ascend as a team tier');
need(selector, /lvl\.tier === 'ultra' \|\| lvl\.tier === 'ascend'/, 'Ascend rows must carry the team badge');
need(indexCss, /--tier-codex-rgb/, 'Ascend (Codex provider family) must have its own accent tokens distinct from Claude clay');
no(chat, /ASCEND_ORCHESTRATOR_PROMPT/,
  'ChatPane must not duplicate the canonical main-process Ascend workflow');
need(main, /function orchestratorWorkflowBlock\(payload: ChatPayload\): string \{[\s\S]{0,700}const tier = provider === 'openai' && effort === 'ascend'/,
  'main must gate the canonical workflow to OpenAI Ascend');
need(main, /CEO-ORCHESTRATOR MAIN agent in Apex[\s\S]{0,420}2 Fable\/Opus \+ 2 GPT-5\.6 \+ 4 Grok = 8 concurrent workers, plus 2 Kimi workers = 10 total[\s\S]{0,140}each provider lane capped independently/,
  'canonical Ascend workflow must advertise the enforced provider partition');
no(main, /8 workers PER PROVIDER/,
  'canonical Ascend workflow must not advertise the retired flat provider limit');

need(main, /function normalizeEffortMain\(effort: unknown\): string[\s\S]{0,180}return id === 'ascended' \? 'ascend' : id;/,
  'main process must normalize ascended to ascend');
need(main, /if \(effort === 'ultracode' \|\| effort === 'max' \|\| effort === 'ascend'\) return 'xhigh';/,
  'Codex provider effort must map Ascend to xhigh');
                                         
                                                                                   
need(main, /let MAX_ROUNDS: number = Infinity;/,
  'agent round budget must be unlimited for every effort (no per-tier ceiling; Ascend included)');
need(main, /orchestrator tiers \(Ascend on GPT, Ultracode on Claude\) run up to 2 Fable\/Opus \+ 2 GPT-5\.6 \+ 4 Grok = 8 concurrent workers, plus 2 Kimi workers = 10 total[\s\S]{0,140}each provider lane capped independently/,
  'spawn_subagents tool description must state the partitioned 2 + 2 + 4 + 2 worker cap');
need(main, /const ORCH_WORKER_CAPS:[\s\S]{0,180}claude:\s*2,[\s\S]{0,50}openai:\s*2,[\s\S]{0,50}xai:\s*4,[\s\S]{0,50}moonshot:\s*2/,
  'orchestrator worker cap map must preserve the exact Claude 2, OpenAI 2, xAI 4, Moonshot 2 partition');
need(main, /function queuedWorkerCapacityError[\s\S]{0,4000}const provider = orchestratorWorkerProvider\(job\.provider \|\| 'claude'\);[\s\S]{0,800}const earlierProviderQueued =[\s\S]{0,500}const cap = orchestratorWorkerCap\(provider\);[\s\S]{0,500}providerRunning \+ earlierProviderQueued >= cap/,
  'queued admission must enforce provider capacity in durable FIFO order');
need(main, /function admitAndLaunchQueuedSubagent[\s\S]{0,4500}const capacityBeforeGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,1800}const capacityAfterGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,500}launchSubagentJob\(/,
  'both spawn surfaces must share the FIFO capacity gate before and after async admission');
no(main, /const ORCH_WORKERS_PER_PROVIDER/, 'retired flat per-provider cap constant must stay gone');
no(main, /const TEAM_CAP = 10;/, 'the old flat 10-total TEAM_CAP must be gone');
if (evaluatedWorkerFloor('gpt-5.5', true) !== 'gpt-5.6-sol') fail('orchestrator worker floor must upgrade older OpenAI workers to GPT-5.6 Sol');
if (evaluatedWorkerFloor('claude-haiku-4-5', true) !== 'claude-opus-5') fail('orchestrator worker floor must upgrade lesser Claude workers to Opus 5');
if (evaluatedWorkerFloor('claude-opus-5', true) !== 'claude-opus-5') fail('orchestrator worker floor must preserve Opus 5');
if (evaluatedWorkerFloor('claude-fable-5', true) !== 'claude-fable-5') fail('orchestrator worker floor must preserve selectable Fable 5');
if (evaluatedWorkerFloor('claude-opus-4-8', true) !== 'claude-opus-4-8') fail('orchestrator worker floor must preserve explicitly pinned Opus 4.8');
if (evaluatedWorkerFloor('kimi-k3', true) !== 'kimi-k3') fail('orchestrator worker floor must preserve Kimi K3');
if (evaluatedWorkerFloor('kimi-k2.7-code', true) !== 'kimi-k2.7-code') fail('orchestrator worker floor must preserve current Kimi coding models');
need(main, /ascendParent \? 'gpt-5\.6-sol' : 'claude-opus-5'/,
  'Ascend subagents default to GPT-5.6 Sol; Claude orchestrator workers default to Opus 5');
need(main, /ascendParent \? 'xhigh' : ultracodeParent \? 'high' : ''/,
  'Ascend subagents default child effort to xhigh; Ultracode to high');
no(main, /const PER_POOL = 4;/, 'old per-provider-pool cap must not remain');

                                                                                   
                                                                                 
                                                                                  
                                                                               
                                                                             
                                                                                 
                                                                                
                                                                                    
                                      
need(customize, /import \{[\s\S]{0,400}effortLevelsForModel[\s\S]{0,400}\} from '\.\.\/lib\/effort'/,
  'Customize modal must import effortLevelsForModel to derive the effort ladder');
need(customize, /value=\{normalizeEffortAlias\(c\.defaultEffort\)[\s\S]{0,900}const levels = effortLevelsForModel\(c\.defaultModel\)/,
  'Customize default-effort select must derive options from effortLevelsForModel (so Ascend appears for OpenAI models) + canonicalize via normalizeEffortAlias');
need(settings, /import \{[\s\S]{0,500}effortLevelsForModel[\s\S]{0,500}\} from '\.\.\/lib\/effort'/,
  'SettingsPage must import effortLevelsForModel to derive the effort ladder');
need(settings, /value=\{normalizeEffortAlias\(defaultEffort\)[\s\S]{0,900}const levels = effortLevelsForModel\(defaultModel\)/,
  'Settings default-effort select must derive options from effortLevelsForModel (so Ascend appears for OpenAI models) + canonicalize via normalizeEffortAlias');
need(templates, /ascend:\s*'Ascend'[\s\S]{0,80}ascended:\s*'Ascend'/,
  'Session template label map must include Ascend and legacy alias label');
need(evalHarness, /\['low', 'medium', 'high', 'xhigh', 'ascend', 'max'\]/,
  'Agent eval harness must include Ascend');
need(slash, /raw === 'ascended' \? 'ascend' : raw/,
  'slash command effort parser must accept legacy ascended as ascend');
need(mobile, /id: 'ascend'[\s\S]{0,80}name: 'Ascend'/,
  'mobile site Codex fallback efforts must include Ascend');
need(mobile, /function canonicalEffort\(id\)[\s\S]{0,120}id === 'ascended' \? 'ascend' : id/,
  'mobile site must normalize legacy ascended');

console.log('check-ascend-effort: OK');
