                                                                              
                                                                               
                                                                                   
                                                                      
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portal = fs.readFileSync(path.join(root, 'electron', 'mobilePortal.ts'), 'utf8').replace(/\r\n/g, '\n');
const app = fs.readFileSync(path.join(root, 'mobile-portal', 'web', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const need = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); fails++; } };

                                                                                        
need(/const HEARTBEAT_MS\s*=/.test(portal), 'desktop must define a HEARTBEAT_MS interval');
need(/private startHeartbeat\(ws: WebSocket, generation: number\)/.test(portal) && /private stopHeartbeat\(\)/.test(portal), 'desktop must have start/stopHeartbeat');
need(/this\.startHeartbeat\(ws, generation\)/.test(portal), 'startPing must start the heartbeat');
need(/this\.stopHeartbeat\(\)/.test(portal), 'stopPing must stop the heartbeat (no leaked interval)');
                                                                                   
                                                             
const hb = portal.slice(portal.indexOf('private startHeartbeat'), portal.indexOf('private stopHeartbeat'));
need(/s\.streaming\s*\|\|\s*\(s\.workersActive/.test(hb), 'heartbeat must only push for WORKING sessions (streaming || workersActive>0)');
need(/hbAt:\s*now/.test(hb) && /workersActive:/.test(hb), 'heartbeat frame must carry hbAt + workersActive');
need(/t:\s*'session\.updated'/.test(hb), 'heartbeat must ride on session.updated (phone already handles it)');

                                                                       
need(/f\.hbAt\s*!=\s*null/.test(app), 'phone must read f.hbAt from session.updated');
need(/state\._hbRecv\s*=\s*Date\.now\(\)/.test(app), 'phone must record heartbeat receive time');
need(/function livenessLabel\(\)/.test(app), 'phone must have livenessLabel() recency');
need(/reconnecting/.test(app), 'liveness must flip to "reconnecting…" when heartbeats stop');
need(/function ensureLivenessTicker\(\)/.test(app) && /clearInterval\(_liveTicker\)/.test(app), 'phone must have a self-stopping liveness ticker');
                                                                                     
const badge = app.slice(app.indexOf('function agentsBadgeNode'), app.indexOf('function agentsBadgeNode') + 2400);
need(/count <= 0 && !working/.test(badge), 'agents strip must show during a streaming turn, not only when workers>0');
need(/id:\s*'agents-age'/.test(app), 'agents strip must carry the live "agents-age" recency element');

if (fails) { console.error(`check-mobile-heartbeat: FAIL (${fails})`); process.exit(1); }
console.log('check-mobile-heartbeat: PASS (desktop push + phone recency + reconnect flip)');
