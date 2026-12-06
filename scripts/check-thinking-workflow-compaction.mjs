                                                        
                                                                                   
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
const types = read('src/types.ts');
const effort = read('src/lib/effort.ts');
const chat = read('src/components/ChatPane.tsx');
const preload = read('electron/preload.ts');
const app = read('src/App.tsx');
const thinkSel = read('src/components/chat/ThinkingSelector.tsx');
const workflowPanel = read('src/components/WorkflowPanel.tsx');
const compactionOverlay = read('src/components/CompactionOverlay.tsx');

                                                                              
assert(/'ultracode'/.test(types) && /export type Effort =/.test(types), 'Effort union must include ultracode');
assert(/'minimal'/.test(types), 'Effort union must include minimal (OpenAI back-compat)');
assert(/'ascend'/.test(types) && /'ascended'/.test(types), 'Effort union must include canonical ascend and legacy ascended alias');
assert(/effortLevelsForProvider/.test(effort) && /effortLevelsForModel/.test(effort), 'effort lib must be provider-aware');
assert(/normalizeEffortForProvider/.test(effort), 'effort lib must snap efforts across providers');
assert(/id: 'ultracode'/.test(effort) && /tier: 'ultra'/.test(effort), 'Claude ladder must end in the ultra-tier ultracode');
assert(/id: 'ascend'/.test(effort) && /tier: 'ascend'/.test(effort), 'OpenAI ladder must include the Ascend orchestration tier');
                                                                           
                                                                        

assert(/if \(eff === 'ultracode'\) eff = ultraLeadEffort\(payload\.ultraEffort, 'max'\);/.test(main), 'ultracode must default the lead to max API effort while honoring an explicit choice');
                                                                        
                                        
assert(/let MAX_ROUNDS: number = Infinity;/.test(main), 'the tool-round budget must be unlimited (Infinity) for every effort, ultracode included');
                                                    
assert(/<ThinkingSelector/.test(chat), 'ChatPane must render the ThinkingSelector slider');
                                                        
                                                                                   
assert(/tier === 'ultra'/.test(thinkSel) && /isTeamTier/.test(thinkSel), 'ThinkingSelector must treat ultracode as a distinct team tier');
                                                                        
assert(/role="radiogroup"/.test(thinkSel) && /role="radio"/.test(thinkSel), 'ThinkingSelector must be an a11y radiogroup');

                                                                              
assert(/export interface WorkflowEvent/.test(main), 'main must define WorkflowEvent');
assert(/function emitWorkflowEvent/.test(main), 'main must emit workflow events');
assert(/'workflow:event'/.test(main) && /'workflow:event'/.test(preload), 'workflow:event channel must be wired main+preload');
assert(/workflow:\s*\{/.test(preload) && /onEvent:/.test(preload), 'preload must expose window.api.workflow.onEvent');
assert(/workflow:recent/.test(main) && /recent:/.test(preload), 'workflow recent backfill must be wired');
assert(/opts\.workflow/.test(main) || /workflow\?: SubagentWorkflowMeta/.test(main), 'runSubagent must accept workflow meta');
assert(/wfEmit\('start'\)/.test(main) && /wfEmit\('done'/.test(main) && /wfEmit\('tool'/.test(main), 'runSubagent must emit start/tool/done');
assert(/workflow: \{/.test(main), 'spawn tools must pass workflow meta to runSubagent');
assert(/WorkflowPanel/.test(app), 'App must mount the WorkflowPanel');
assert(/window\.api\.workflow\.onEvent/.test(workflowPanel), 'WorkflowPanel must subscribe to live events');

                                                                              
assert(/cab:compaction-state/.test(chat), 'ChatPane must dispatch compaction-state events');
assert(/reason: 'auto'/.test(chat) || /reason === 'auto'/.test(chat), 'auto-compaction path must exist');
assert(/autoCompactThreshold/.test(chat) && /autoCompactDisabled/.test(chat), 'auto-compaction must be threshold-driven + opt-out');
                                                                                           
                                                                                        
assert(/dispatchEvent\(new CustomEvent\('cab:compact-current', \{[\s\S]{0,120}detail: \{ reason: 'auto', sessionId: candidate\.id \}/.test(chat), 'threshold cross must fire targeted auto compaction');
assert(/CompactionOverlay/.test(app), 'App must mount the CompactionOverlay');
assert(/cab:compaction-state/.test(compactionOverlay), 'CompactionOverlay must listen to compaction-state');
assert(/apexCompact/.test(compactionOverlay), 'CompactionOverlay must carry the compaction FX keyframes');

if (!process.exitCode) {
  console.log('thinking + workflow + compaction contract OK');
}
