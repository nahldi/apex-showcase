                                                                           
                                                                                                  
                                                                                   
                                                                                    
                                                                                    
                                                                                     
import fs from 'node:fs';
const fail = (m) => { throw new Error('check-thinking-rounds-connectors: FAIL — ' + m); };
const read = (p) => fs.readFileSync(p, 'utf-8');

const main = read('electron/main.ts');
const effort = read('src/lib/effort.ts');
const selector = read('src/components/chat/ThinkingSelector.tsx');
const insight = read('src/components/chat/MessageInsight.tsx');
const pane = read('src/components/ChatPane.tsx');

                                                                               
                                                                                   
                                                                                
                                                                                 
if (!/let MAX_ROUNDS: number = Infinity;/.test(main))
  fail('the interactive loop must default MAX_ROUNDS to Infinity (no round wall for any effort)');
                                                                               
if (!/agentRoundCap[\s\S]{0,120}rc <= 0 \? Infinity : Math\.max\(10/.test(main))
  fail('agentRoundCap settings override must still be honored (>0 = hard cap, else unlimited)');
                                                                     
if (!/MAX_PAUSE_TURN_STREAK/.test(main)) fail('empty-loop guard (MAX_PAUSE_TURN_STREAK) must remain');
                                                                            
                                                                           
if (!/pauseTurnTotalCap\s*=\s*Number\.isFinite\(MAX_ROUNDS\)/.test(main))
  fail('a finite pause-turn total fallback must guard the unlimited (Infinity) case');

                                                                     
if (!/short\?:/.test(effort)) fail('EffortLevel.short field missing');
if (!/id:\s*'ultracode'[\s\S]{0,80}short:\s*'Ultra'/.test(effort)) fail("ultracode must define short: 'Ultra'");

                                                      
                                                                                   
if (!/\.short \|\| \w+\.name/.test(selector)) fail('compact labels must use short||name');
                                                                                
                                                                                  
if (/\.apex-think-track > button \{ position: relative/.test(read('src/index.css')))
  fail('index.css must NOT set position:relative on the tick buttons (breaks absolute positioning into a diagonal)');

                                                                                       
if (/transform:\s*pos\.placeAbove/.test(insight)) fail('popover must not anchor via pos.placeAbove translate (caused the off-screen clip)');
if (!/offsetHeight/.test(insight)) fail('popover must measure its real height (offsetHeight) to clamp');
if (!/window\.innerHeight - popH - margin/.test(insight)) fail('popover top must be clamped within the viewport');

                                                                                 
                                                                                    
                                                                                   
if (!/function MiniSwitch\(/.test(pane)) fail('MiniSwitch toggle component missing');
if (!/const toggleConnector =/.test(pane)) fail('toggleConnector missing');
if (!/window\.api\.mcp\.start\(name\)[\s\S]{0,60}window\.api\.mcp\.stop\(name\)/.test(pane)) fail('flyout connector toggle must drive global mcp.start/mcp.stop (not a per-session gate)');
if (!/onStatusChanged/.test(pane)) fail('flyout must subscribe to mcp.onStatusChanged for live running state');

console.log('check-thinking-rounds-connectors: OK');
