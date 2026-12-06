                                                                         
                                                                             
                                                                                
                                                                                   
                         
import fs from 'node:fs';

const fail = (m) => { console.error(`check-mobile-session-access: FAIL — ${m}`); process.exit(1); };
const read = (f) => fs.readFileSync(f, 'utf8');
const need = (s, re, m) => { if (!re.test(s)) fail(m); };

const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));

                         
need(types, /export interface PortalAccessItem \{[\s\S]{0,400}enabled: boolean;[\s\S]{0,120}available: boolean;[\s\S]{0,120}viewOnly: boolean;[\s\S]{0,160}scope\?: 'session' \| 'global';/,
  'PortalAccessItem contract must carry enabled/available/viewOnly/scope');
need(types, /export interface PortalSessionAccess \{[\s\S]{0,400}skills: PortalAccessCategory;[\s\S]{0,160}connectors: PortalAccessCategory;[\s\S]{0,160}tools: PortalAccessCategory;/,
  'PortalSessionAccess must cover skills, connectors, tools');

                         
need(portal, /getSessionAccess\?: \(sessionId: string\) => Promise<PortalSessionAccess>;/,
  'PortalDeps must declare getSessionAccess');
need(portal, /setSessionAccess\?: \(sessionId: string, kind: string, id: string, enabled: boolean\) => Promise<PortalSessionAccessSetResult>;/,
  'PortalDeps must declare setSessionAccess');
need(portal, /case 'session\.access': \{[\s\S]{0,700}this\.deps\.getSessionAccess\(sid\)[\s\S]{0,300}'session\.access\.result'/,
  "portal must handle 'session.access' -> session.access.result");
need(portal, /case 'session\.access\.set': \{[\s\S]{0,900}this\.deps\.setSessionAccess\(sid, kind, id, enabled\)[\s\S]{0,300}'session\.access\.result'/,
  "portal must handle 'session.access.set' -> session.access.result");
                                                                                  
                                                                    
need(portal, /const id = String\(\(f as any\)\.itemId \|\| \(f as any\)\.accessId \|\| ''\);/,
  "session.access.set must read the item id from f.itemId, not f.id (reqId collision)");
                                                  
need(portal, /if \(!this\.deps\.getSessionAccess\) \{[\s\S]{0,200}supported: false/,
  'session.access must degrade to supported:false when the dep is absent');

                                                           
need(main, /async function buildPortalSessionAccess\(sessionId: string\): Promise<PortalSessionAccess> \{/,
  'buildPortalSessionAccess must exist');
need(main, /listInstalledSkills\(600, sid, ws\)/, 'skills view must read the real installed-skill catalog');
need(main, /skillLedgerRows\(sid\)/, 'skills view must read the real per-session activation ledger');
need(main, /readJson<\{ servers\?: MCPServer\[\] \}>\(mcpConfigFile/, 'connectors view must read the real MCP config');
need(main, /mcpProcesses\.get\(srv\.name\)/, 'connectors view must reflect real running state');
need(main, /readSessionMeta\(sid\)/, 'tools view must read the real per-session permission mode / tools-enabled');

                                                                                 
                                                                                 
const skillsBlock = main.slice(main.indexOf('let skillItems'), main.indexOf('let connectorItems'));
need(skillsBlock, /viewOnly: s\.origin !== 'user'/, 'only user skills may expose the real desktop toggle');
need(skillsBlock, /scope: \(s\.origin === 'user' \? 'global' : 'session'\)/, 'user-skill toggle must be honestly scoped global');
const toolsBlock = main.slice(main.indexOf('let toolItems'), main.indexOf('let pluginItems'));
if (/viewOnly: false/.test(toolsBlock)) fail('tools must be view-only from the relay (no in-bounds setter)');
const connBlock = main.slice(main.indexOf('let connectorItems'), main.indexOf('let toolItems'));
need(connBlock, /viewOnly: false,/, 'connectors must be the real toggle (viewOnly:false)');
need(connBlock, /scope: 'global' as const,/, 'connector toggle must be honestly scoped global');

                                                                                 
                                                            
need(main, /async function applyPortalSessionAccess\(sessionId: string, kind: string, id: string, enabled: boolean\): Promise<PortalSessionAccessSetResult> \{/,
  'applyPortalSessionAccess must exist');
need(main, /if \(k === 'connector' \|\| k === 'mcp'\) \{/, 'setter must handle the connector kind');
need(main, /await startMcpServer\(srv, \{ interactive: true \}\)/, 'connector enable must call the real startMcpServer');
need(main, /stopMcpServer\(srv\.name\)/, 'connector disable must call the real stopMcpServer');
need(main, /if \(k === 'skill'\)[\s\S]{0,1000}setSkillEnabled\(entry\.name, enabled\)/, 'user skills must call the real setSkillEnabled path');
need(main, /if \(k === 'plugin'\)[\s\S]{0,1100}setPluginEnabled\(safeName, enabled\)/, 'plugins must call the real setPluginEnabled path');
need(main, /if \(k === 'app'\) return \{ ok: false, error: 'view-only:/, 'saved apps must be refused as view-only');
need(main, /no real toggle for kind '" \+ kind \+ "' \(view-only\)/, 'setter must honestly refuse view-only kinds');
need(main, /getSessionAccess: \(sessionId: string\) => buildPortalSessionAccess/, 'getSessionAccess dep must be wired');
need(main, /setSessionAccess: \(sessionId: string, kind: string, id: string, enabled: boolean\) => applyPortalSessionAccess/, 'setSessionAccess dep must be wired');

if (pkg.scripts?.['check:mobile-session-access'] !== 'node scripts/check-mobile-session-access.mjs') {
  fail('package.json must register check:mobile-session-access');
}
console.log('check-mobile-session-access: OK — truthful user-skill/plugin/connector global toggles + project/bundled-skill/app/tool view-only state');
