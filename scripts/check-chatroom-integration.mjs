#!/usr/bin/env node
                                                                                
                                                                            
                                                                                
                                                                                 
                                                                           
                                            
import fs from 'node:fs';

let failed = 0;
const need = (cond, msg) => { if (cond) { console.log(`  ok: ${msg}`); } else { console.error(`  FAIL: ${msg}`); failed++; } };

const cp = fs.readFileSync('src/components/ChatPane.tsx', 'utf8');
const pb = fs.existsSync('src/components/ParticipantBar.tsx')
  ? fs.readFileSync('src/components/ParticipantBar.tsx', 'utf8') : '';

                                                                                                                                                            
need(/from '\.\.\/lib\/participants'/.test(cp), 'CI-01 ChatPane imports the participants lib');
need(/from '\.\.\/lib\/chatroomLoop'/.test(cp), 'CI-01 ChatPane imports the chatroomLoop lib');

                                                                                               
need(/resolveTurnTargets\(/.test(cp), 'CI-02 sendCore resolves per-turn targets (resolveTurnTargets)');
need(/projectHistoryFor\(/.test(cp), 'CI-02 history is projected per-target (projectHistoryFor)');
need(/chatroomPreamble\(/.test(cp), 'CI-02 the chatroom preamble is appended to system');

                                                                                       
need(/authorId:/.test(cp), 'CI-03 assistant messages are stamped with authorId');

                                                                                         
need(/planNextWake\(/.test(cp), 'CI-04 the auto-wake planner is invoked after a turn');
need(/stopChatroomChain\(/.test(cp), 'CI-04 a stop path halts the chatroom chain');
                                                                             
                                                                            
need(!/while\s*\(\s*true\s*\)[^]*fireChatroomTurn/.test(cp), 'CI-04 no unbounded while(true) around chatroom turns');

                                                                                           
                                                                        
                                                                         
need(/liveTurnPart\s*\?/.test(cp), 'CI-05 payload model/provider gated on liveTurnPart (null = legacy)');
need(/chatroomOn\s*\?/.test(cp), 'CI-05 history/system projection gated on chatroomOn (false = legacy)');
                                                                               
                                            
need(/participants[^]{0,40}\.length/.test(cp), 'CI-05 activation is gated on the participants roster length');

                                                                                                      
need(/ParticipantBar/.test(cp), 'CI-06 ChatPane renders the ParticipantBar');
need(pb.length > 0, 'CI-06 ParticipantBar.tsx exists');
need(/chatMode/.test(pb) && /(All respond|mention)/i.test(pb), 'CI-06 ParticipantBar has the all/mention mode toggle');
need(/agentWake/.test(cp), 'CI-06 wake-marker messages render as a compact chip (agentWake)');

if (failed) { console.error(`check-chatroom-integration: ${failed} check(s) FAILED`); process.exit(1); }
console.log('check-chatroom-integration: all checks passed');
