#!/usr/bin/env node
                                                                               
                                                                            
                                                                           
                                    
  
                                                                               
                                                                             
                     
  
                                                                          
                                                                       
  
                                   
                                     
                                      
                                                  
                                                       
                                                          
                                       
                                                                         
                                        
                                                      
                                                    
import fs from 'node:fs';
import path from 'node:path';

const userData = path.join(process.env.APPDATA || '', 'Apex');
const discoveryFile = path.join(userData, 'agent-control.json');

function die(message, code = 1) {
  console.error(`apexctl: ${message}`);
  process.exit(code);
}

function discover() {
  if (!fs.existsSync(discoveryFile)) {
    die('agent-control.json not found. Is Apex running with Agent Control enabled (settings.agentControlEnabled)?');
  }
  const info = JSON.parse(fs.readFileSync(discoveryFile, 'utf8'));
  if (!info?.port || !info?.token) die('agent-control.json is malformed');
  return info;
}

async function call(pathname, body) {
  const { port, token } = discover();
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-apex-control-token': token,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) die(`HTTP ${res.status} from control server: ${(await res.text()).slice(0, 400)}`);
  return res.json();
}

async function cmd(verb, args = {}) {
  const out = await call('/cmd', { verb, args });
  if (out && out.ok === false) die(`${verb} failed: ${out.error || 'unknown'}`);
  return out?.result;
}

async function evalJs(expression) {
  const out = await call('/eval', { js: expression });
  if (out && out.ok === false) die(`eval failed: ${out.error || 'unknown'}`);
  return out?.result !== undefined ? out.result : out;
}

const [, , verb, ...args] = process.argv;
const print = (v) => console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));

switch (verb) {
  case 'state':
    print(await call('/state'));
    break;
  case 'version':
    print(await cmd('version'));
    break;
  case 'sessions':
    print(await cmd('sessions'));
    break;
  case 'tail':
    if (!args[0]) die('usage: apexctl tail <sessionId> [n]');
    print(await cmd('tail', { sessionId: args[0], n: Number(args[1] || 8) }));
    break;
  case 'send':
    if (!args[0] || !args[1]) die('usage: apexctl send <sessionId> "<text>"');
    print(await cmd('send', { sessionId: args[0], text: args[1] }));
    break;
  case 'wait': {
    if (!args[0]) die('usage: apexctl wait <sessionId> [timeoutMs]');
    const timeout = Number(args[1] || 180000);
    const startedAt = Date.now();
    let lastCount = -1;
    let stableTicks = 0;
    for (;;) {
      const t = await cmd('tail', { sessionId: args[0], n: 4 });
      const messages = t?.messages || [];
      const last = messages[messages.length - 1];
                                                                             
                                                                              
      if (last && last.role === 'assistant') {
        const size = (last.text || '').length;
        if (size === lastCount) stableTicks += 1; else { stableTicks = 0; lastCount = size; }
        if (stableTicks >= 2) { print(t); break; }
      }
      if (Date.now() - startedAt > timeout) die(`timed out after ${timeout}ms`, 2);
      await new Promise((r) => setTimeout(r, 2000));
    }
    break;
  }
  case 'providers':
    print(await cmd('providers'));
    break;
  case 'update-status':
    print(await cmd('update-status'));
    break;
  case 'update-stage':
    print(await cmd('update-stage'));
    break;
  case 'update-apply':
    print(await cmd('update-apply'));
    break;
  case 'errors':
    print(await cmd('errors', { n: Number(args[0] || 10) }));
    break;
  case 'screenshot': {
    const out = args[0] || path.join(process.env.TEMP || '.', `apexctl-shot-${Date.now()}.png`);
    const res = await call('/screenshot', {});
    const b64 = res?.base64;
    if (!b64) die(`screenshot response had no image: ${JSON.stringify(res).slice(0, 200)}`);
    fs.writeFileSync(out, Buffer.from(String(b64), 'base64'));
    print({ ok: true, file: out });
    break;
  }
  case 'eval':
    if (!args[0]) die('usage: apexctl eval "<expression>"');
    print(await evalJs(args[0]));
    break;
  default:
    die('verbs: state | version | sessions | tail | send | wait | providers | update-status | update-stage | update-apply | errors | screenshot | eval');
}
