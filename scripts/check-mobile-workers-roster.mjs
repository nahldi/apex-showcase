                                                                               
                                                                           
                                                                             
                                                                               
                                                                                
                                                                               
                                                                             
                                                                                  
                                                                              
                                                                                
import fs from 'node:fs';
const fail = (m) => { console.error('check-mobile-workers-roster: FAIL - ' + m); process.exit(1); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');

                                                                                    
                                                                             
need(app, /function reconcileWorkersRoster\(sessionId, workers\)/, 'reconcileWorkersRoster(sessionId, workers) must exist');
need(app, /!Array\.isArray\(workers\)\) return;/, 'reconcileWorkersRoster must no-op when workers is absent (older desktop fallback)');
need(app, /let agent = runtimeState\.agents\[id\];[\s\S]*?runtimeState\.agents\[id\] = agent;[\s\S]*?runtimeState\.agentOrder\.push\(id\);/,
  'roster rows must be find-or-created in the shared state.agents id keyspace');
need(app, /if \(worker\.model && !agent\.model\) agent\.model = worker\.model;/,
  'seed must fill model without clobbering live-known model');
need(app, /if \(worker\.mode && !agent\.effort\) agent\.effort = worker\.mode;/,
  'seed must map roster mode onto the effort meta line without clobbering live effort');
need(app, /if \(worker\.title && \(!agent\.label \|\| agent\.label === 'Agent'\)\) agent\.label = worker\.title;/,
  'seed must adopt the worker title only when no live label is known');
need(app, /if \(worker\.phase === 'done' \|\| worker\.phase === 'error'\) \{[\s\S]{0,140}settleWorkerTerminal\(runtime, sessionId, id, ''\);/,
  'a done/error snapshot must settle the row through the shared terminal path');

                                                                          
                                                                                  
need(app, /reconcileWorkersRoster\(id, meta\.workers\);/, 'openChat must reconcile the roster from the session-meta snapshot IMMEDIATELY on (re)open');
need(app, /reconcileWorkersRoster\(f\.sessionId, \(f\.meta && f\.meta\.workers\) \|\| f\.workers\);/, 'session.history must reconcile the roster from the open snapshot');
need(app, /if \(om\) reconcileWorkersRoster\(om\.id, om\.workers\);/, 'sessions.list.result must refresh the open chat roster from list meta');
need(app, /if \(Array\.isArray\(f\.workers\)\) \{[\s\S]{0,360}const liveWorkers = reconcileWorkersRoster\(f\.sessionId, f\.workers\);[\s\S]{0,100}s\.workers = liveWorkers;[\s\S]{0,100}s\.workersActive = liveWorkers\.length;/,
  'session.updated must reconcile a pushed roster before storing its live projection');

                                                                                   
need(app, /else if \(f\.workersActive != null\) \{[\s\S]{0,260}const nextCount = Math\.max\(0, Number\(f\.workersActive\) \|\| 0\);[\s\S]{0,260}: nextCount;/,
  'workersActive count fallback must remain and stay monotonic after local settlement');
need(app, /function openWorkersActive\(\)/, 'openWorkersActive() count fallback must remain');

                                                                               
                                                                     
need(app, /runtime\.refreshAgentsBadge\(\);\s*\n\s*if \(runtimeState\._agentsSheetOpen\) runtime\.fillAgentsSheet\(\);/,
  'seeding must repaint the agents badge + open sheet through the runtime boundary');

                                                                           
need(app, /if \(thread\.childElementCount < state\.messages\.length\) \{/, 'renderThreadIncremental must append-reconcile (no full innerHTML wipe on appended messages)');
need(app, /m\._dirty = true;/, "case 'steer' must flag the settled pre-steer assistant for in-place repaint");
need(app, /if \(nextAssistantId == null\) next\._provisional = true;/, 'an id-less steer segment must be marked provisional');
need(app, /rekeyAssistantMessage\(tail, f\.msgId\);\s*\n\s*delete tail\._provisional;/, 'ensureAssistant must ADOPT the provisional steer segment by id instead of duplicating it');

console.log('check-mobile-workers-roster: PASS');
