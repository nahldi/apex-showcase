                                                                                   
                                                                               
                                                
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:workflow-session-attribution FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const wf = read('src/components/WorkflowPanel.tsx');

                                                                                        
if (!/import \{ useSessions[^}]*\} from '\.\.\/stores\/sessions'/.test(wf)) fail('WorkflowPanel must import useSessions (live session titles)');
if (!/const sessions = useSessions\(\(s\) => s\.sessions(?:, sessionsListEqual)?\)/.test(wf)) fail('WorkflowPanel must subscribe to the session list (live rename)');
if (!/const splitSessionId = useSessions\(\(s\) => s\.splitSessionId\)/.test(wf)) fail('WorkflowPanel must read splitSessionId (split-view ordering)');
if (!/const titleFor =/.test(wf)) fail('WorkflowPanel must resolve a live title per owning session (titleFor)');

                                                                                    
                                                                                  
                                                                                 
if (!/Backfill EVERY session's recent events/.test(wf)) fail('backfill must take EVERY session events (not scoped to the active session)');
if (!/Accept EVERY session's events/.test(wf)) fail('the live stream must accept EVERY session events (grouped, not filtered to active)');

                                                                              
if (!/const key = a\.parentSessionId \|\| OTHER_KEY/.test(wf)) fail('agents must be grouped by parentSessionId (owning session)');
if (!/const groups = useMemo\(/.test(wf)) fail('WorkflowPanel must build grouped-by-session groups');

                                                                                   
if (!/const aActive = ka === sessionId/.test(wf) || !/return aActive \? -1 : 1/.test(wf)) fail('the active session group must sort first');
if (!/const aSplit = ka === splitSessionId/.test(wf) || !/return aSplit \? -1 : 1/.test(wf)) fail('the split session group must sort right after the active one');

                                                                             
if (!/sessionLabel=\{group\.title\}/.test(wf)) fail('each agent card must receive its owning session label (attribution chip)');
if (!/sessionLabel\?: string/.test(wf)) fail('the agent card must accept a sessionLabel prop');
if (!/\{sessionLabel &&/.test(wf)) fail('the agent card must render the sessionLabel chip when present');

                                                                                  
if (!/onClick=\{\(\) => toggleGroup\(group\.key\)\}/.test(wf)) fail('each session group must have a collapsible header (toggleGroup)');
if (!/\{group\.title\}/.test(wf)) fail('the group header must show the live session title');

                                                                         
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(read('scripts/check-workflow-session-attribution.mjs'))) fail('this guard contains an em/en dash');

console.log('check:workflow-session-attribution OK');
