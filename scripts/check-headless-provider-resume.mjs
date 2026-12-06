import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failed = false;

function check(condition, message) {
  if (condition) return;
  failed = true;
  console.error(`FAIL: ${message}`);
}

const metaContract = main.slice(main.indexOf('function readSessionMeta'), main.indexOf('function headlessResumeSystem'));
for (const field of ['provider', 'effort', 'system', 'goal', 'permissionMode', 'fableAutoFallback']) {
  check(new RegExp(`${field}\\?:`).test(metaContract), `session metadata must preserve ${field}`);
}
check(/provider:\s*resumeProvider/.test(main) && /providerState:\s*meta\.providerState/.test(main), 'headless resume must preserve provider identity and state');
check(/effort:\s*meta\.effort/.test(main) && /system:\s*headlessResumeSystem\(meta\)/.test(main), 'headless resume must preserve effort, system, and goal');
check(/permissionMode:\s*meta\.permissionMode/.test(main) && /fableAutoFallback:\s*meta\.fableAutoFallback/.test(main), 'headless resume must preserve permissions and fallback policy');
check(/function mayAdoptHeadlessFallbackModel/.test(main), 'headless fallback adoption must be provider-gated');
check(/providerForPayloadMain\(payload\) !== 'claude'/.test(main), 'GPT/Grok parents must reject Claude fallback mutation');
check(/function providerOrchestratorTurnInput\(payload: ChatPayload, resumed: boolean\)/.test(main), 'resumed OpenAI CEO block must use the per-turn seam');
check(/const replacingPriorOpenAIThread = !resumed && !!payload\.providerState\?\.openai\?\.codexThreadId/.test(main), 'only a linked replacement thread must retain its one CEO input');
check(/const resumedOpenAI = provider === 'openai'/.test(main) && /const orchestratorWorkflow = resumedOpenAI \? '' : orchestratorWorkflowBlock/.test(main), 'fresh/resumed OpenAI paths must contain exactly one CEO block');

if (failed) process.exit(1);
console.log('headless provider resume contract OK');
