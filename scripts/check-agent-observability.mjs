                                
  
                                                                                 
                                                                                   
                                                                            
                                                                            
                                                                      
  
                                                                                
                                                                                    
                                                                          
import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const app = read('src/App.tsx');
const panel = read('src/components/WorkflowPanel.tsx');
const browserPane = read('src/components/BrowserPane.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');

                                                                                 
assert(/AsyncLocalStorage/.test(main), 'must import/use AsyncLocalStorage');
assert(/const agentExecContext = new AsyncLocalStorage<ActingAgent>\(\)/.test(main), 'agentExecContext ALS must exist');
assert(/function getActingAgent\(/.test(main), 'getActingAgent() accessor must exist');
assert(/return await agentExecContext\.run\(ctx, async/.test(main), 'runSubagent body must run inside the acting-agent context');

                                                                            
assert(
  /const acting = getActingAgent\(\);\s*\n\s*if \(acting\) \{/.test(main),
  'getOrCreateSessionWebContents must route acting agents to a headless slot first',
);
assert(/const agentWc = headlessAgentTab\(slot, acting\);\s*recordBrowserToolTarget\(agentWc, sessionId\);\s*return agentWc;/.test(main), 'acting agents must get their own background tab and record its target receipt');
assert(/`agent:\$\{acting\.agentId\}`/.test(main), 'acting agent without sessionId must still get an isolated (agent-keyed) slot');
assert(
                                                                                   
                                                                                     
                                                                                
  /if \(\s*!getActingAgent\(\) &&\s*!operatorBrowserBusy\(sessionId\) &&\s*visiblePaneUsable\(\)/.test(main),
  'browser_navigate renderer-ack (visible pane) path must skip for acting agents, a busy operator, and a minimized/hidden window (visiblePaneUsable)',
);

                                                                        
assert(/function agentOwnedTabs\(/.test(main), 'agentOwnedTabs (per-agent tab view) must exist');
assert(/openedByAgentId === agentId/.test(main), 'agentOwnedTabs must filter by openedByAgentId');
assert(/const owned = \(\) => agentOwnedTabs\(slot, actingTabs\.agentId\)/.test(main), 'sub-agent tab ops must use the per-agent owned view');

                                                            
assert(/function scheduleAgentTabCleanup\(/.test(main), 'scheduleAgentTabCleanup (TTL reap) must exist');
assert(/scheduleAgentTabCleanup\(parentSessionId \|\| `agent:\$\{ctx\.agentId\}`, ctx\.agentId, 120_000\)/.test(main), 'runSubagent finally must schedule tab cleanup on a short grace');

                                                                              
assert(/'browser'/.test(main) && /phase: 'start' \| 'thinking' \| 'text' \| 'tool' \| 'tool_result' \| 'browser'/.test(main), 'WorkflowEvent phase must include browser');
assert(/toolInput\?: string;/.test(main), 'WorkflowEvent.toolInput must exist');
assert(/toolResult\?: string;/.test(main), 'WorkflowEvent.toolResult must exist');
assert(/callId\?: number;/.test(main), 'WorkflowEvent.callId must exist (pairs tool↔result)');
assert(/wfEmit\('tool_result'/.test(main), 'runSubagent must emit tool_result events');
assert(/function emitAgentBrowserActivity\(/.test(main), 'emitAgentBrowserActivity must exist');

                                                                  
assert(/function scheduleBgTabsMirror\(/.test(main), 'scheduleBgTabsMirror must exist');
assert(/'browser:bg-tabs'/.test(main), 'main must push browser:bg-tabs to renderer');
assert(/openedByAgentId\?: string;/.test(main), 'HeadlessTab must carry openedByAgentId');
assert(/onBgTabs:/.test(preload), 'preload must expose browserTabs.onBgTabs');
assert(/previewTabOwners\?: \(string \| null\)\[\]/.test(types), 'Session.previewTabOwners must exist');
assert(/onBgTabs\(\(\{ sessionId, tabs: bgTabs \}\)/.test(app), 'App must subscribe to onBgTabs');
assert(
  /if \(!existingOwners\[i\]\) \{[\s\S]{0,180}nextTabs\.push\(u\);[\s\S]{0,100}nextOwners\.push\(null\)/.test(app) &&
    /if \(nextTabs\.indexOf\(t\.url\) === -1\) \{[\s\S]{0,180}nextOwners\.push\(t\.openedByLabel \|\| null\)/.test(app),
  'bg-tab merge must preserve operator-owned tabs and only add unique agent snapshot tabs',
);

                                                      
assert(/previewTabOwners/.test(browserPane), 'BrowserPane must read previewTabOwners');
assert(/Opened by agent:/.test(browserPane), 'BrowserPane must show an owner badge tooltip');

                                                                          
assert(/interface ToolCall \{/.test(panel) && /result\?: string;/.test(panel), 'WorkflowPanel must model tool calls with results');
assert(/toolsByCall/.test(panel), 'WorkflowPanel must pair tool↔result by callId');
assert(/uniqueBrowserPages/.test(panel), 'WorkflowPanel must list the agent browser pages');
assert(/onJumpToUrl/.test(panel), 'WorkflowPanel must support jump-to-URL');

                                                                            
assert(/import GlobalAgentRoster from '\.\/GlobalAgentRoster'/.test(sessionsBar), 'SessionsBar must import the live GlobalAgentRoster');
assert(/<GlobalAgentRoster \/>/.test(sessionsBar), 'GlobalAgentRoster must be mounted in the horizontal toolbar');
assert(/<GlobalAgentRoster vertical \/>/.test(sessionsBar), 'GlobalAgentRoster must be mounted in the vertical toolbar');

                                                  
assert(/sub-agent finished with no text output/.test(main), 'spawn_subagent must explain an empty result instead of returning blank');

if (!process.exitCode) {
  console.log('agent observability contract OK');
}
