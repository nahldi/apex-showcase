                                                                                
                                                                                  
                                                                              
                                                                                          
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-ultracode-effort: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const types = read('src/types.ts');
const effort = read('src/lib/effort.ts');
const main = read('electron/main.ts');

                                                                             
need(types, /export type Effort = [^;]*'ultracode'/, 'Effort union must include ultracode');
need(effort, /\{[^{}]*id: 'ultracode'[^{}]*name: 'Ultracode'[^{}]*tier: 'ultra'[^{}]*\}/,
  'Claude effort ladder must include Ultracode as its top tier (tier "ultra")');
                                                                            
need(effort, /\{[^{}]*id: 'ultracode'[^{}]*desc: '[^']*10-agent team[^']*2 Fable \+ 2 GPT-5\.6 \+ 4 Grok \+ 2 Kimi[^']*'[^{}]*\}/,
  'Ultracode description must advertise the exact partitioned ten-agent team');
need(effort, /ultracode:\s*7/, 'cross-provider effort scale must place Ultracode at the top');

                                                                             
need(main, /if \(eff === 'ultracode'\) eff = ultraLeadEffort\(payload\.ultraEffort, 'max'\);/, 'Ultracode must default the lead to the max API ceiling while honoring an explicit lead choice');
need(main, /let MAX_ROUNDS: number = Infinity;/, 'the agentic round budget must be unlimited (Ultracode included; now unlimited for every effort)');

                                                                              
need(main, /function orchestratorWorkflowBlock\(payload: ChatPayload\): string \{[\s\S]{0,700}const tier = provider === 'openai' && effort === 'ascend'[\s\S]{0,220}effort === 'ultracode'[\s\S]{0,240}provider === 'claude' && \/\^claude-fable-5\//,
  'shared orchestrator helper must gate top tiers and skip Fable on Claude');
need(main, /function appendOrchestratorWorkflowBlock\([\s\S]{0,180}orchestratorWorkflowBlock\(payload\)/,
  'Claude/provider composition must consume the shared orchestrator helper');
need(main, /appendOrchestratorWorkflowBlock\(systemBlocks, payload\);[\s\S]{0,140}\/\/ Per-model hard ceiling/,
  'Claude path must append the shared orchestrator block at the former Ultracode seam');
need(main, /CEO-ORCHESTRATOR MAIN agent in Apex[\s\S]{0,420}2 Fable\/Opus \+ 2 GPT-5\.6 \+ 4 Grok = 8 concurrent workers, plus 2 Kimi workers = 10 total[\s\S]{0,140}each provider lane capped independently/,
  'Ultracode contract must frame it as a CEO-orchestrator using the enforced 2 + 2 + 4 + 2 worker partition');
need(main, /Keep durable memory current AS PART OF THE WORK/, 'Ultracode contract must tell it to master the project + keep durable memory current');
need(main, /DELEGATE BY DEFAULT[\s\S]{0,500}SHARP, fully-engineered brief/,
  'Ultracode contract must instruct delegating independent lanes by default with sharp engineered briefs');
need(main, /catch yourself doing edit after edit while workers sit idle, STOP and delegate/,
  'Ultracode contract must explicitly tell the lead to stop grinding solo and delegate');
need(main, /REPORT EVIDENCE, DON'T CREATE REVIEW LOOPS[\s\S]{0,520}no builder↔critic ping-pong/,
  'Ultracode contract must require evidence-backed completion with bounded review (verify real artifacts yourself; no builder↔critic ping-pong)');
need(main, /set its own plan and finish/,
  'Ultracode workers must be told to set their own plan and complete their task');
need(main, /PERSONALIZE to the operator/, 'Ultracode contract must tell it to personalize + evolve its persona');

                                                                              
need(main, /const ultracodeParent = parentEffort === 'ultracode';/, 'spawn handlers must detect an Ultracode parent');
need(main, /const orchestratorParent = ascendParent \|\| ultracodeParent;/, 'Ultracode shares the per-provider orchestrator cap');
need(main, /const ORCH_WORKER_CAPS:[\s\S]{0,180}claude:\s*2,[\s\S]{0,50}openai:\s*2,[\s\S]{0,50}xai:\s*4,[\s\S]{0,50}moonshot:\s*2/,
  'Ultracode orchestrator must preserve the exact Claude 2, OpenAI 2, xAI 4, Moonshot 2 cap map');
no(main, /const TEAM_CAP = 10;/, 'the old flat 10-total TEAM_CAP must be gone');
need(main, /function queuedWorkerCapacityError[\s\S]{0,4000}orchestratorWorkerProvider\(candidate\.provider \|\| 'claude'\) === provider/,
  'the fresh provider tally must normalize missing providers through the canonical provider bucket');
need(main, /function queuedWorkerCapacityError[\s\S]{0,4000}const earlierProviderQueued =[\s\S]{0,700}const cap = orchestratorWorkerCap\(provider\);[\s\S]{0,500}providerRunning \+ earlierProviderQueued >= cap/,
  'queued spawning must enforce provider capacity in durable FIFO order');
need(main, /function admitAndLaunchQueuedSubagent[\s\S]{0,4500}const capacityBeforeGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,1800}const capacityAfterGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,500}launchSubagentJob\(/,
  'singular and plural spawning must share the FIFO capacity gate around async admission');
                                                                                  
need(main, /const requestedModel = canonicalWorkerModelId\(\s*String\(input\.model \|\| agent\?\.model \|\| defaultWorkerModel\(ascendParent\)\),\s*\);\s*const model = orchestratorWorkerModelFloor\(requestedModel, orchestratorParent\);/,
  'Ultracode sub-agents must canonicalize then floor through the orchestrator worker model helper');
need(main, /ascendParent \? 'xhigh' : ultracodeParent \? 'high' : ''/,
  'Ultracode sub-agents must default to Fable 5 at high effort');

console.log('check-ultracode-effort: OK');
