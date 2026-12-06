import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failed = false;

function check(condition, message) {
  if (condition) return;
  failed = true;
  console.error(`FAIL: ${message}`);
}

function functionSource(name) {
  const start = main.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const brace = main.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < main.length; i++) {
    if (main[i] === '{') depth++;
    else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1);
  }
  return '';
}

check(/activatedSkillsBySession/.test(main) && /activationKey = skillActivationIdentity\(found\)/.test(main) && /return `\$\{found\.origin\}:\$\{found\.name\}@\$\{Math\.trunc\(found\.mtime\)\}`/.test(main), 'skill activation must be per session and keyed by exact origin+name+mtime');
check(/page_chars/.test(main) && /already-loaded/.test(main) && /page="\$\{page\}\/\$\{pageCount\}"/.test(main), 'skill_read must support paging and compact repeats');
check(/loadedSkillsLedgerBlock/.test(main) && /loaded_skills_ledger/.test(main), 'workers must inherit the loaded-skill ledger');
check(/function newestCompleteMemoryEntries/.test(main), 'worker MEMORY injection must select complete newest entries');
check(/function withNewestCompleteProjectMemory/.test(main) && /payload = withNewestCompleteProjectMemory\(payload\)/.test(main), 'all provider turns must refresh project memory at the main-process boundary');
check(/if \(nextBlock < 0\) return payload;/.test(main), 'memory refresh must preserve later system blocks when no safe boundary exists');
check(/const pool = matching\.length \? matching : \(key \? \[\] : eps\)/.test(main), 'episode lookup must not fall back across workspaces');
check(/pendingNotes\?: string\[\]/.test(main) && /transferPendingSubagentSteers/.test(main), 'worker cancellation must transfer pending notes');
check(/String\(task\?\.model \|\| agent\?\.model \|\| defaultWorkerModel\(ascendParent\)\)/.test(main), 'plural queued handles must resolve custom-agent models before admission');
const singularWait = main.slice(main.indexOf("if (name === 'spawn_subagent')"), main.indexOf("if (name === 'note_get')"));
check(/const job = preallocateQueuedSubagentJob\(prompt, model, opts, sessionId, maxChars\)[\s\S]*queueSubagentLaunch\(job, prompt, model, permissionMode, opts, sessionId, maxChars, orchestratorParent\)[\s\S]*if \(input\.wait === true\)/.test(singularWait), 'singular wait:true must wait only after the durable queued handle is visible');
check(/SUBAGENT_SNAPSHOT_MAX_BYTES/.test(main) && /hydrateSubagentSnapshot/.test(main), 'worker conversations/jobs must have a bounded durable snapshot');
check(/function workerModelFactsBlock\(/.test(main), 'workers must receive one provider-neutral model facts block');
const runSubagentPrompt = main.slice(main.indexOf('async function runSubagent('), main.indexOf('  const ac = new AbortController();', main.indexOf('async function runSubagent(')));
check(/workerModelFactsBlock\(activeWorkerModel, opts\.effort\)/.test(runSubagentPrompt),
  'runSubagent must live-wire model/context/top-tier facts into every provider worker prompt');
check(/const previousFacts = workerModelFactsBlock\(activeWorkerModel, opts\.effort\)[\s\S]{0,500}workerModelFactsBlock\(activeWorkerModel, opts\.effort\)/.test(main),
  'provider failover must refresh model facts while preserving the logical worker');
const workerFacts = functionSource('workerModelFactsBlock');
check(/CLAUDE_MODELS_MAIN/.test(workerFacts) && /OPENAI_FALLBACK_MODELS_MAIN/.test(workerFacts) && /XAI_MODELS_MAIN/.test(workerFacts),
  'worker model facts must derive from all three production model catalogs');
check(/PROVEN provider usage-cap/.test(workerFacts) && /Never infer a cap/.test(workerFacts),
  'worker model facts must prohibit speculative tier step-down');

                                                                                
                                                                                   
                                                          
check(/async function runSubagent\([\s\S]*?const payload: ChatPayload = \{[\s\S]*?workerExecution:\s*true/.test(main),
  'worker calls must identify themselves at the provider boundary');
check(/if \(payload\.sessionId && !payload\.workerExecution\) \{[\s\S]*?sessionLiveModel\.set/.test(main),
  'worker execution must not overwrite parent sessionLiveModel truth');
check(/if \(payload\.sessionId && !payload\.workerExecution\) \{[\s\S]*?recordFableFallback/.test(main),
  'worker fallback must not write an interactive parent fallback record');
check(/if \(payload\.sessionId && !payload\.workerExecution\) \{[\s\S]*?broadcastCab\('cab:model-fell-back'/.test(main),
  'worker fallback must not switch the parent session model');

try {
  const source = functionSource('newestCompleteMemoryEntries')
    .replace('memory: string, maxChars: number', 'memory, maxChars')
    .replace('): string {', ') {')
    .replace(/: string\[\]/g, '');
  const selectNewest = new Function(`${source}; return newestCompleteMemoryEntries;`)();
  const sample = '# Project memory\n\n- oldest: ' + 'x'.repeat(80) + '\n- middle: keep whole\n- newest: keep newest whole';
  const selected = selectNewest(sample, 80);
  check(selected.includes('- newest: keep newest whole'), 'memory selector must keep the newest complete entry');
  check(!selected.includes('- oldest:'), 'memory selector must not spend its bound on the oldest prefix');
  check(!/newest: keep newest who$/.test(selected), 'memory selector must never cut a selected entry');
} catch (error) {
  check(false, `production memory selector must execute in the guard: ${error.message}`);
}

if (failed) process.exit(1);
console.log('worker skill + memory reliability contract OK');
