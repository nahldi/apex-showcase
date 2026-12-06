#!/usr/bin/env node
                                                       
  
                                                                            
                                                                              
                                                                              
                                                                                
                                                                                
                                                                          
  
                                
                                                                              
                                                                              
                                                                               
                                                                     
                                                      
                                                                             
                                                                        
  
                                                                                 
                                                                       
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');

                                                                                
                                                                         
                                                                               
function balancedBlock(src, from, label) {
  const open = src.indexOf('{', from);
  if (open === -1) throw new Error(`${label}: no block body found`);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i === -1) break; continue; }
    if (c === '/' && n === '*') { const end = src.indexOf('*/', i + 2); i = end === -1 ? src.length : end + 1; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      i++;
      for (; i < src.length; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === quote) break;
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  throw new Error(`${label}: unbalanced block`);
}

function locate(src, re, label) {
  const m = re.exec(src);
  if (!m) throw new Error(`${label}: anchor not found (${re})`);
  return { index: m.index, end: m.index + m[0].length, match: m };
}

function check(src) {
                                                                             
  const sig = /function teardownEmbed\s*\(([^)]*)\)\s*(:\s*[^{]+)?\{/.exec(src);
  if (!sig) throw new Error('teardownEmbed not found');
  const ret = (sig[2] || '').replace(/^:\s*/, '').trim();
  if (!ret) throw new Error('teardownEmbed must DECLARE a result type — an unannotated teardown is how ok:true became a lie');
  if (/^(void|undefined|never)$/.test(ret)) throw new Error(`teardownEmbed returns ${ret}: it cannot report whether the guest was actually torn down`);

  const body = balancedBlock(src, sig.index, 'teardownEmbed');
  if (/\breturn\s*;/.test(body)) throw new Error('teardownEmbed still has a bare `return;` — an unknown embed id must be REPORTED, not silently swallowed');
  if (!/found:\s*false/.test(body)) throw new Error('teardownEmbed must report found:false for an unknown embed id');
  if (!/found:\s*true/.test(body)) throw new Error('teardownEmbed must report found:true when the embed existed');
  if (!/\balreadyExited\b/.test(body)) throw new Error('teardownEmbed must report whether the guest had already exited');
  if (!/\bkillIssued\b/.test(body)) throw new Error('teardownEmbed must report whether a kill was actually issued for the guest');
  if (!/treeKillPid\(e\.ownerPid\)/.test(body)) throw new Error('teardownEmbed must still tree-kill the actual window owner on the kill path');

                                                                             
  const h = locate(src, /ipcMain\.handle\(\s*'embed:close'/, "ipcMain.handle('embed:close')");
  const handler = balancedBlock(src, h.end, 'embed:close handler');
  const call = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?teardownEmbed\s*\(/.exec(handler);
  if (!call) throw new Error("embed:close must KEEP teardownEmbed's result — it cannot answer honestly if it throws the outcome away");
  const v = call[1];
  const branch = new RegExp(`!\\s*${v}\\.(?:found|ok)\\b`);
  if (!branch.test(handler)) throw new Error(`embed:close must branch on ${v}.found / ${v}.ok before answering`);
                                                                            
  const foundBranch = new RegExp(`!\\s*${v}\\.found\\b[^;]*;`).exec(handler);
  if (!foundBranch) throw new Error(`embed:close must handle the unknown-id case (!${v}.found) with a real answer`);
  if (!/ok:\s*false/.test(foundBranch[0])) throw new Error('embed:close must return ok:false for an unknown embed id — an id main never had was NOT closed');
  if (!/return\s*\{\s*ok:\s*false[^}]*error/.test(handler)) throw new Error('embed:close must return { ok: false, error } when the close did not happen');
  const okTrue = /return\s*\{\s*ok:\s*true\s*\}/.exec(handler);
  if (!okTrue) throw new Error('embed:close must still return { ok: true } on the success path');
  if (okTrue.index < call.index) throw new Error('embed:close returns ok:true BEFORE consulting the teardown result — that is the unconditional lie this guard exists to stop');

                                                                             
  if (!/for \(const \[id\] of Array\.from\(embeds\.entries\(\)\)\) \{ try \{ teardownEmbed\(id, true\)/.test(src)) {
    throw new Error('before-quit must still tree-kill EVERY embed guest (teardownEmbed(id, true) for each entry)');
  }
}

check(SOURCE);

                                                                              
const mutations = [
  ['teardownEmbed loses its return type', 'function teardownEmbed(id: string, killProc: boolean): EmbedTeardownResult {', 'function teardownEmbed(id: string, killProc: boolean) {'],
  ['unknown id silently swallowed again', "if (!e) return { ok: false, found: false", 'if (!e) return; const _dead = { ok: false, found: false'],
  ['teardown stops reporting the kill', 'killIssued', 'killIssuedX', true],
  ['embed:close answers ok:true for an id it never had', '!r.found) return { ok: false', '!r.found) return { ok: true'],
  ['embed:close loses every failure answer', 'ok: false', 'ok: true', true],
  ['embed:close stops branching on the result', '!r.found', 'false'],
  ['quit-time teardown weakened to a style restore', 'teardownEmbed(id, true); } catch {} }', 'teardownEmbed(id, false); } catch {} }'],
  ['teardown stops killing the window owner', 'treeKillPid(e.ownerPid)', 'void e.ownerPid'],
];

let caught = 0;
for (const [name, from, to, all] of mutations) {
  const mutated = all ? SOURCE.split(from).join(to) : SOURCE.replace(from, to);
  if (mutated === SOURCE) throw new Error(`useless mutation anchor (${name}): ${from}`);
  let detected = false;
  try { check(mutated); } catch { detected = true; }
  if (!detected) throw new Error(`NO TEETH: mutation survived — ${name}`);
  caught++;
}

console.log(`check-embed-close-honest: PASS (embed:close reports real failure; ${caught} mutations caught)`);
