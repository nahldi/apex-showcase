#!/usr/bin/env node
                                                                           
                                                   
  
                                                                            
                                                                           
                                                                           





  
                          
                                                                             
                                                                                
                                             
                                                                    
                                                                               
                                                                             
                                                                    
                                                                               
                                                                         
                                                            
                                                                             
  
                                                                            
                                                                             
                                                                               
                       
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');

   
                                                                              
                                                                               
                                                                                
                                                                           
   
function indexSource(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const fns = new Map();
  const listeners = new Map();                                                          
  let row = '';
  let scan = '';
  const stack = [];

  const visit = (node) => {
    let pushed = false;
    if (ts.isFunctionDeclaration(node) && node.name) {
      const name = node.name.text;
      if (!fns.has(name)) fns.set(name, source.slice(node.getStart(sf), node.end));
      stack.push(name);
      pushed = true;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const key = `${stack[stack.length - 1] || ''}|${node.expression.name.text}|${node.arguments[0].text}`;
      const text = source.slice(node.arguments[1].getStart(sf), node.arguments[1].end);
      listeners.set(key, (listeners.get(key) || '') + text);
    }
    if (!row && ts.isObjectLiteralExpression(node)) {
      const text = source.slice(node.getStart(sf), node.end);
      if (/\.\.\.redactConnector\(/.test(text)) row = text;
    }
                                                                          
                                                                                   
                                                                         
    if (!scan && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const inner = node.expression.expression;
      if (ts.isCallExpression(inner) && /^startMcpServer\(/.test(source.slice(inner.getStart(sf), inner.end))) {
        const text = source.slice(node.getStart(sf), node.end);
        if (/autostart/.test(text)) scan = text;
      }
    }
    ts.forEachChild(node, visit);
    if (pushed) stack.pop();
  };
  visit(sf);
  return { fns, listeners, row, scan, source };
}

                                                  
function functionText(index, name) {
  return (typeof index === 'string' ? indexSource(index) : index).fns.get(name) || '';
}

   
                                                                                
                                                                              
                                              
   
function listenerText(index, scopeFn, calleeName, literal) {
  const idx = typeof index === 'string' ? indexSource(index) : index;
  if (scopeFn !== null) return idx.listeners.get(`${scopeFn}|${calleeName}|${literal}`) || '';
  const suffix = `|${calleeName}|${literal}`;
  for (const [key, text] of idx.listeners) if (key.endsWith(suffix)) return text;
  return '';
}

function inspect(input) {
  const index = typeof input === 'string' ? indexSource(input) : input;
  const source = index.source;
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };

  const record = functionText(index, 'recordMcpStartFailure');
  const clear = functionText(index, 'clearMcpStartFailure');
  const info = functionText(index, 'mcpStartInfo');
  const statusFn = functionText(index, 'mcpConnectorStatus');
  const noteAttempt = functionText(index, 'noteMcpStartAttempt');
  const degrade = functionText(index, 'markMcpDegraded');
  const start = functionText(index, 'startMcpServerCore');
  const respawn = functionText(index, 'scheduleMcpRespawn');

                                                                                  
  need(!!record, 'recordMcpStartFailure helper must exist');
  need(/recordAppError\(/.test(record),
    'recordMcpStartFailure must write the durable app error log via recordAppError');
  need(/tool:\s*`mcp:\$\{name\}`/.test(record),
    'durable error-log record must name the failing server');
  need(/lastStartError\s*=\s*reason\s*\|\|/.test(record),
    'recordMcpStartFailure must store the real underlying reason as lastStartError');
  need(/if\s*\(\s*!\s*s\.errorLogged\s*\)/.test(record) && /s\.errorLogged\s*=\s*true/.test(record),
    'durable error-log record must be gated once per outage by errorLogged');
  need(/markMcpDegraded\(\s*name\s*,[\s\S]*?retrying:\s*o\.retrying/.test(record),
    'recordMcpStartFailure must mark degraded and forward the real retrying state');

                                                                                 
  need(!!degrade, 'markMcpDegraded must exist');
  need(/notified:\s*prev\?\.notified\s*===\s*true/.test(degrade),
    'markMcpDegraded must carry the notified flag across an outage so retries cannot re-notify');
  need(/if\s*\(\s*!state\.retrying\s*&&\s*!state\.notified\s*\)/.test(degrade),
    'notification must fire only once and only when the outage is terminal (not retrying)');
  need(/state\.notified\s*=\s*true;[\s\S]{0,200}pushAppNotification\(/.test(degrade),
    'markMcpDegraded must set notified before pushing the notification');

                                              
  need(!!info, 'mcpStartInfo helper must exist');
                                                                                   
                                                                                 
  for (const field of ['lastStartError', 'lastStartAttemptAt', 'startAttempts']) {
    need(new RegExp(`${field}: s\\?\\.${field}`).test(info), `mcpStartInfo must expose ${field}`);
  }
  need(/lastStartError:\s*s\?\.lastStartError\s*\?\?\s*null/.test(info),
    'mcpStartInfo lastStartError must be string|null');
  need(!!statusFn, 'mcpConnectorStatus helper must exist');
  need(/'dormant'/.test(statusFn) && /'failed'/.test(statusFn),
    'mcpConnectorStatus must distinguish dormant from failed');
  need(/srv\.autostart\s*===\s*false/.test(statusFn),
    'mcpConnectorStatus must decide dormancy from the autostart flag');
  need(/lastStartError\)\s*return\s*'failed'/.test(statusFn),
    'a recorded start error must read as failed, not dormant');
  need(/mcpAutostartScanDone/.test(statusFn),
    'mcpConnectorStatus must not call an autostart server failed before the boot scan ran');

  const row = index.row;
  need(!!row, 'connector_control list row must exist');
  for (const field of ['running:', 'ready:', 'tools:']) {
    need(row.includes(field), `connector_control list row must keep the existing ${field} field`);
  }
  need(/status:\s*mcpConnectorStatus\(/.test(row),
    'connector_control list row must expose the explicit status field');
  need(/\.\.\.mcpStartInfo\(/.test(row),
    'connector_control list row must expose lastStartError/lastStartAttemptAt/startAttempts');

  const statusHandler = listenerText(index, null, 'handle', 'mcp:status');
  need(!!statusHandler, 'mcp:status IPC handler must exist');
  need(/\.\.\.mcpStartInfo\(/.test(statusHandler),
    'mcp:status rows must expose the start-health fields the Settings UI reads');
  need(/status:\s*mcpConnectorStatus\(/.test(statusHandler),
    'mcp:status rows must expose the explicit status field');
  need(/degraded:\s*mcpDegradedInfo\(/.test(statusHandler),
    'mcp:status must keep the existing degraded field');

                                                                            
  need(!!clear, 'clearMcpStartFailure helper must exist');
  need(/lastStartError\s*=\s*null/.test(clear) && /errorLogged\s*=\s*false/.test(clear),
    'clearMcpStartFailure must clear lastStartError and re-arm the once-gates');
  need(/clearMcpDegraded\(name\)/.test(clear),
    'clearMcpStartFailure must drop the degraded banner too');
  need(!!start, 'startMcpServer must exist');
  need(/opts\?\.interactive[\s\S]{0,220}clearMcpStartFailure\(srv\.name\)/.test(start),
    'an explicit interactive start must clear the failed state (no permanent poisoning)');
  need(/proc\.ready\s*=\s*true;[\s\S]{0,400}clearMcpStartFailure\(srv\.name\)/.test(start),
    'a successful stdio start must clear the failed state');
  need(!!noteAttempt && /startAttempts\s*\+=\s*1/.test(noteAttempt),
    'noteMcpStartAttempt must count every start attempt');
  need(/noteMcpStartAttempt\(srv\.name\)/.test(start),
    'startMcpServer must record every start attempt');

                            
  const spawnCatch = /catch\s*\(err\)\s*\{[^}]*recordMcpStartFailure\(\s*srv\.name\s*,\s*`spawn failed/.test(start);
  need(spawnCatch, 'a stdio spawn throw must record a start failure');
  need(/recordMcpStartFailure\(\s*srv\.name\s*,\s*`handshake failed/.test(start),
    'a stdio initialize/tools handshake failure must record a start failure');
  need(/const retrying = mcpIntentionalStop\.has\(srv\.name\)\s*\?\s*false\s*:\s*scheduleMcpRespawn\(srv\)/.test(start),
    'a handshake failure must get the bounded respawn budget instead of dying silently');

                                            
  const exitHandler = listenerText(index, 'startMcpServerCore', 'on', 'exit');
  need(!!exitHandler, 'stdio child exit handler must exist');
  need(/\(code,\s*signal\)/.test(exitHandler),
    'exit handler must receive the exit code and signal for a real reason');
  need(/const retrying = scheduleMcpRespawn\(srv\)/.test(exitHandler),
    'exit handler must use the scheduleMcpRespawn result rather than discarding it');
  need(/recordMcpStartFailure\(/.test(exitHandler),
    'a mid-session crash of a ready server must be recorded, not just console-warned');
  need(/signal\s*\?/.test(exitHandler) && /code\s*\?\?/.test(exitHandler),
    'mid-session crash reason must carry the signal or exit code');
                                                                                
                                                                      
                                                                            
                                                                                 
                                                                                 
                                           
  need(!!respawn && /attempts > 3/.test(respawn),
    'scheduleMcpRespawn must keep its bounded fast budget');
  need(!!respawn && (/return false/.test(respawn) || /return slowPending;/.test(respawn)),
    'scheduleMcpRespawn must report give-up to callers rather than swallowing it');
  if (respawn && /return slowPending;/.test(respawn)) {
    need(/const slowPending = scheduleMcpSlowRecovery\(srv\);/.test(respawn),
      'the exhausted-budget answer must come from the slow-recovery scheduler, not a hardcoded value');
    need(/if \(used >= MCP_SLOW_RECOVERY_MAX\) return false;/.test(main),
      'the slow-recovery lane must report false once its own bounded budget is spent');
  }

                            
  const scan = index.scan;
  need(!!scan, 'boot autostart scan must call startMcpServer(srv).then(...)');
  need(/recordMcpStartFailure\(/.test(scan),
    'a boot autostart failure must be recorded durably, not only console.warn');
  need(/mcpAutostartScanDone\s*=\s*true/.test(source),
    'the boot autostart scan must mark itself done so status cannot false-report failed');

  return failures;
}

const baseIndex = indexSource(main);
const positive = inspect(baseIndex);
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive autostart-visibility contract');

                                                                               
                                                                                  
                                                 
function mutateFn(source, fnName, search, replacement) {
  const current = functionText(baseIndex, fnName);
  if (!current) return source;
  const changed = current.replace(search, replacement);
  return changed !== current ? source.replace(current, changed) : source;
}

const mutations = [
  {
    name: 'durable error-log write removed',
    mutate: (s) => mutateFn(s, 'recordMcpStartFailure', /recordAppError\(/, 'console.warn('),
    catches: 'durable app error log',
  },
  {
    name: 'once-per-outage log gate removed',
    mutate: (s) => mutateFn(s, 'recordMcpStartFailure', 'if (!s.errorLogged)', 'if (true)'),
    catches: 'gated once per outage',
  },
  {
    name: 'real reason dropped from recorded state',
    mutate: (s) => mutateFn(s, 'recordMcpStartFailure', /lastStartError = reason \|\| /, "lastStartError = 'error'; void ("),
    catches: 'real underlying reason',
  },
  {
    name: 'degraded marking loses the retrying state',
    mutate: (s) => mutateFn(s, 'recordMcpStartFailure', 'retrying: o.retrying', 'retrying: false'),
    catches: 'forward the real retrying state',
  },
  {
    name: 'notification once-flag no longer carried across an outage',
    mutate: (s) => mutateFn(s, 'markMcpDegraded', 'notified: prev?.notified === true', 'notified: false'),
    catches: 'carry the notified flag',
  },
  {
    name: 'notification fires while still retrying',
    mutate: (s) => mutateFn(s, 'markMcpDegraded', 'if (!state.retrying && !state.notified)', 'if (!state.notified)'),
    catches: 'only when the outage is terminal',
  },
  {
    name: 'lastStartError no longer nullable in the public shape',
    mutate: (s) => mutateFn(s, 'mcpStartInfo', /lastStartError: s\?\.lastStartError \?\? null/, "lastStartError: s?.lastStartError ?? ''"),
    catches: 'lastStartError must be string|null',
  },
  {
    name: 'startAttempts dropped from the public shape',
    mutate: (s) => mutateFn(s, 'mcpStartInfo', /startAttempts: s\?\.startAttempts/, 'attempts: s?.startAttempts'),
    catches: 'must expose startAttempts',
  },
  {
    name: 'failed autostart collapses back into dormant',
    mutate: (s) => mutateFn(s, 'mcpConnectorStatus', /lastStartError\) return 'failed'/, "lastStartError) return 'dormant'"),
    catches: 'must read as failed',
  },
  {
    name: 'status fabricates failure before the boot scan ran',
    mutate: (s) => mutateFn(s, 'mcpConnectorStatus', /mcpAutostartScanDone/, 'false'),
    catches: 'before the boot scan ran',
  },
  {
    name: 'connector_control row loses the explicit status',
    mutate: (s) => s.replace(/status: mcpConnectorStatus\(s, proc\), /, ''),
    catches: 'connector_control list row must expose the explicit status',
  },
  {
    name: 'connector_control row loses the start-health fields',
    mutate: (s) => s.replace(/\.\.\.mcpStartInfo\(s\.name\), /, ''),
    catches: 'lastStartError/lastStartAttemptAt/startAttempts',
  },
  {
    name: 'connector_control row drops the existing tools field',
    mutate: (s) => s.replace(/tools: proc\?\.ready \? proc\.tools\.length : 0, /, ''),
    catches: 'must keep the existing tools:',
  },
  {
    name: 'mcp:status stops exposing start health',
    mutate: (s) => {
      const handler = listenerText(baseIndex, null, 'handle', 'mcp:status');
      return handler ? s.replace(handler, handler.replace(/\.\.\.mcpStartInfo\([^)]*\), /g, '')) : s;
    },
    catches: 'mcp:status rows must expose the start-health fields',
  },
  {
    name: 'recovery clear no longer re-arms the once-gates',
    mutate: (s) => mutateFn(s, 'clearMcpStartFailure', /errorLogged = false/, 'errorLogged = true'),
    catches: 're-arm the once-gates',
  },
  {
    name: 'explicit start no longer clears the failed state',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /clearMcpStartFailure\(srv\.name\); mcpRespawnAttempts/, 'mcpRespawnAttempts'),
    catches: 'explicit interactive start must clear',
  },
  {
    name: 'successful start no longer clears the failed state',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /\n\s*clearMcpStartFailure\(srv\.name\); \/\/ recovered/, ''),
    catches: 'successful stdio start must clear',
  },
  {
    name: 'spawn throw goes silent again',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /recordMcpStartFailure\(srv\.name, `spawn failed[^\n]*\n/, ''),
    catches: 'stdio spawn throw must record',
  },
  {
    name: 'handshake failure goes silent again',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /recordMcpStartFailure\(srv\.name, `handshake failed[^\n]*\n/, ''),
    catches: 'handshake failure must record',
  },
  {
    name: 'handshake failure loses its respawn budget',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /const retrying = mcpIntentionalStop\.has\(srv\.name\) \? false : scheduleMcpRespawn\(srv\);/, 'const retrying = false;'),
    catches: 'bounded respawn budget',
  },
  {
    name: 'exit handler discards the respawn result again',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /const retrying = scheduleMcpRespawn\(srv\);/, 'scheduleMcpRespawn(srv);'),
    catches: 'rather than discarding it',
  },
  {
    name: 'mid-session crash stops being recorded',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', /recordMcpStartFailure\(srv\.name, `server \$\{why\}`[^\n]*\n/, ''),
    catches: 'mid-session crash of a ready server',
  },
  {
    name: 'exit handler loses the exit code and signal',
    mutate: (s) => mutateFn(s, 'startMcpServerCore', "child.on('exit', (code, signal) => {", "child.on('exit', () => {"),
    catches: 'exit code and signal',
  },
  {
    name: 'respawn budget give-up no longer reported to callers',
                                                                               
                                                                                 
    mutate: (s) => mutateFn(s, 'scheduleMcpRespawn', /return slowPending;/, 'return true;'),
    catches: 'report give-up to callers',
  },
  {
    name: 'boot autostart failure back to console.warn only',
    mutate: (s) => {
      const scan = baseIndex.scan;
      return scan ? s.replace(scan, scan.replace(/recordMcpStartFailure\(/g, 'void (')) : s;
    },
    catches: 'boot autostart failure must be recorded durably',
  },
  {
    name: 'boot scan never marks itself done',
    mutate: (s) => s.replace(/mcpAutostartScanDone = true;/, 'void 0;'),
    catches: 'must mark itself done',
  },
];

let caught = 0;
for (const mutation of mutations) {
  const changed = mutation.mutate(main);
  if (changed === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = inspect(changed);
  if (!failures.some((failure) => failure.includes(mutation.catches))) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  caught += 1;
  console.log('  ok: mutation caught:', mutation.name);
}

console.log(`check-mcp-autostart-visibility: PASS (${caught}/${mutations.length} mutations caught)`);
