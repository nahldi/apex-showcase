#!/usr/bin/env node
                             
  
                                                                               
                                                                                
                                                                      
                                                                            
                                                                              
                                                                                
                                                                              
  
                                                                              
                                                                                 
                                                                                 
                                                                      
                                                                              
                                                                
                                                     
                                                                               
                                                                               
                                                                 
                                                                            
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const preloadSrc = fs.readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8');
const mainSrc = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');

                                                                          
                                                                              
function stripLineComments(src) {
  return src
    .split('\n')
    .map((line) => {
                                                                                
                                                                            
                                                          
      const idx = line.indexOf('//');
      if (idx === -1) return line;
                                                                               
                             
      const before = line.slice(0, idx);
      const quotes = (before.match(/['"`]/g) || []).length;
      if (quotes % 2 === 1) return line;                                 
      return before;
    })
    .join('\n');
}

const INVOKE_RE = /ipcRenderer\.(?:invoke|send|sendSync)\(\s*(['"`])([^'"`]+)\1/g;
const HANDLE_RE = /ipcMain\.(?:handle|handleOnce|on|once)\(\s*(['"`])([^'"`]+)\1/g;

                                                                         
function auditInvokeHandlers(preloadText, mainText) {
  const preload = stripLineComments(preloadText);
  const main = stripLineComments(mainText);
  const invoked = new Map();                                
  const handled = new Set();
  let match;
  const invokeRe = new RegExp(INVOKE_RE.source, 'g');
  const handleRe = new RegExp(HANDLE_RE.source, 'g');
  while ((match = invokeRe.exec(preload))) {
    const ch = match[2];
    if (!invoked.has(ch)) {
      const line = preload.slice(0, match.index).split('\n').length;
      invoked.set(ch, line);
    }
  }
  while ((match = handleRe.exec(main))) handled.add(match[2]);
  const dead = [...invoked.keys()].filter((ch) => !handled.has(ch)).sort();
  return { invoked, handled, dead };
}

                                                                   
const { invoked, handled, dead } = auditInvokeHandlers(preloadSrc, mainSrc);

if (dead.length > 0) {
  console.error(`check-dead-ipc: ${dead.length} renderer IPC channel(s) have NO ipcMain handler (buttons that throw):`);
  for (const ch of dead) {
    console.error(`  - '${ch}'  (invoked at electron/preload.ts:${invoked.get(ch)})`);
  }
  console.error('\nEither add an ipcMain.handle/on for the channel in electron/main.ts, or remove the dead renderer call in electron/preload.ts.');
  process.exit(1);
}

                                                                              
                                    
                                                                              

                                                                                  
                                                            
function readDir(dir, exts) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
    }
  };
  walk(dir);
  return out;
}

                                                                              
                                                             
                                                                              

   
                                                                             
                                                                                 
                                                       
   
const BRIDGE_CONSUMER_EXEMPT = new Map([
  ['vantage.fetch', 'Indirect shipped consumer: src/components/vantage/client.ts bridge() returns the namespace, then vantageFetch calls b.fetch.'],
  ['embed.list', 'Dev/runtime CDP consumer: scripts/verify-app-embedding.mjs and verify-apex-in-apex.mjs invoke window.api.embed.list.'],
  ['embed.screenshot', 'Dev/runtime CDP consumer: scripts/verify-embed-see-control.mjs invokes window.api.embed.screenshot.'],
  ['embed.click', 'Dev/runtime CDP consumer: scripts/verify-embed-see-control.mjs invokes window.api.embed.click.'],
  ['embed.type', 'Dev/runtime CDP consumer: scripts/verify-embed-see-control.mjs invokes window.api.embed.type.'],
  ['embed.key', 'Dev/runtime CDP consumer: scripts/verify-embed-see-control.mjs invokes window.api.embed.key.'],
  ['store.getFullMessages', 'Dev/runtime CDP consumer: scripts/verify-s6-live.mjs invokes window.api.store.getFullMessages.'],
  ['openai.signIn', 'Injected renderer E2E consumer: scripts/e2e/eval-signin.js invokes window.api.openai.signIn.'],
]);
for (const [bridge, why] of BRIDGE_CONSUMER_EXEMPT) {
  if (!why || why.length < 30) {
    console.error(`check-dead-ipc: BRIDGE_CONSUMER_EXEMPT entry '${bridge}' must name its real indirect consumer.`);
    process.exit(1);
  }
}

   
                                                      
                                                      
   
const KNOWN_DEAD_BRIDGES = new Set([]);
const knownDeadNames = [...KNOWN_DEAD_BRIDGES];
if (knownDeadNames.join('\n') !== [...knownDeadNames].sort().join('\n')) {
  console.error('check-dead-ipc: KNOWN_DEAD_BRIDGES must remain sorted so the shrink-only debt is reviewable.');
  process.exit(1);
}

function sourceFileFor(rel, text) {
  const ext = path.extname(rel).toLowerCase();
  const kind = ext === '.tsx' ? ts.ScriptKind.TSX
    : ext === '.jsx' ? ts.ScriptKind.JSX
      : ext === '.js' || ext === '.mjs' || ext === '.cjs' ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  return ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
}

function staticPropertyName(name) {
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name) && (ts.isStringLiteral(name.expression) || ts.isNoSubstitutionTemplateLiteral(name.expression))) {
    return name.expression.text;
  }
  return null;
}

function unwrapExpression(node) {
  let current = node;
  while (
    current && (
      ts.isParenthesizedExpression(current)
      || ts.isAsExpression(current)
      || ts.isTypeAssertionExpression(current)
      || ts.isNonNullExpression(current)
      || (ts.isSatisfiesExpression && ts.isSatisfiesExpression(current))
    )
  ) current = current.expression;
  return current;
}

function staticAccessPath(node) {
  const current = unwrapExpression(node);
  if (!current) return null;
  if (ts.isIdentifier(current)) return [current.text];
  if (ts.isPropertyAccessExpression(current)) {
    const base = staticAccessPath(current.expression);
    return base ? [...base, current.name.text] : null;
  }
  if (ts.isElementAccessExpression(current)) {
    const base = staticAccessPath(current.expression);
    const arg = unwrapExpression(current.argumentExpression);
    if (!base || !arg || (!ts.isStringLiteral(arg) && !ts.isNoSubstitutionTemplateLiteral(arg))) return null;
    return [...base, arg.text];
  }
  return null;
}

                                                                                    
function collectBridgeMethods(preloadText) {
  const source = sourceFileFor('electron/preload.ts', preloadText);
  let apiObject = null;
  let exposesApi = false;
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === 'api'
      && node.initializer
      && ts.isObjectLiteralExpression(unwrapExpression(node.initializer))
    ) apiObject = unwrapExpression(node.initializer);
    if (ts.isCallExpression(node)) {
      const callee = staticAccessPath(node.expression);
      const nameArg = unwrapExpression(node.arguments[0]);
      const apiArg = unwrapExpression(node.arguments[1]);
      if (
        callee?.join('.') === 'contextBridge.exposeInMainWorld'
        && ts.isStringLiteral(nameArg)
        && nameArg.text === 'api'
        && ts.isIdentifier(apiArg)
        && apiArg.text === 'api'
      ) exposesApi = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!apiObject || !exposesApi) throw new Error('could not structurally find const api = {...} exposed by contextBridge.exposeInMainWorld');

  const bridges = new Map();
  for (const nsNode of apiObject.properties) {
    if (!ts.isPropertyAssignment(nsNode)) continue;
    const namespace = staticPropertyName(nsNode.name);
    const namespaceValue = unwrapExpression(nsNode.initializer);
    if (!namespace || !ts.isObjectLiteralExpression(namespaceValue)) continue;
    for (const fnNode of namespaceValue.properties) {
      const fn = staticPropertyName(fnNode.name);
      if (!fn) continue;
      const callable = ts.isMethodDeclaration(fnNode)
        || (ts.isPropertyAssignment(fnNode) && (
          ts.isArrowFunction(unwrapExpression(fnNode.initializer))
          || ts.isFunctionExpression(unwrapExpression(fnNode.initializer))
        ));
      if (!callable) continue;
      const key = `${namespace}.${fn}`;
      const line = source.getLineAndCharacterOfPosition(fnNode.getStart(source)).line + 1;
      bridges.set(key, { namespace, fn, line });
    }
  }
  return bridges;
}

function lexicalScope(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isBlock(current) || ts.isSourceFile(current)) return current;
  }
  return node.getSourceFile();
}

function visibleAlias(defs, name, node) {
  const pos = node.getStart(node.getSourceFile());
  return defs
    .filter((def) => def.name === name && def.decl.getStart(def.decl.getSourceFile()) < pos
      && def.scope.getStart(def.scope.getSourceFile()) <= pos && def.scope.end >= node.end)
    .sort((a, b) => {
      const aWidth = a.scope.end - a.scope.getStart(a.scope.getSourceFile());
      const bWidth = b.scope.end - b.scope.getStart(b.scope.getSourceFile());
      return aWidth - bWidth || b.decl.getStart(b.decl.getSourceFile()) - a.decl.getStart(a.decl.getSourceFile());
    })[0] || null;
}

                                                                                       
function collectBridgeConsumers(sources, bridges) {
  const consumers = new Map();                             
  for (const { rel, text } of sources) {
    const source = sourceFileFor(rel, text);
    const apiAliasDefs = [];
    const namespaceAliasDefs = [];
    const destructured = [];

    const findAliases = (node) => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const pathParts = staticAccessPath(node.initializer);
        if (ts.isIdentifier(node.name) && pathParts) {
          if (pathParts.join('.') === 'window.api') {
            apiAliasDefs.push({ name: node.name.text, decl: node, scope: lexicalScope(node) });
          } else if (pathParts.length === 3 && pathParts[0] === 'window' && pathParts[1] === 'api') {
            namespaceAliasDefs.push({ name: node.name.text, namespace: pathParts[2], decl: node, scope: lexicalScope(node) });
          }
        } else if (ts.isObjectBindingPattern(node.name) && pathParts) {
          destructured.push({ binding: node.name, pathParts, node });
        }
      }
      ts.forEachChild(node, findAliases);
    };
    findAliases(source);

    for (const { binding, pathParts, node } of destructured) {
      if (pathParts.length !== 3 || pathParts[0] !== 'window' || pathParts[1] !== 'api') continue;
      const namespace = pathParts[2];
      for (const element of binding.elements) {
        const fn = staticPropertyName(element.propertyName || element.name);
        const key = fn ? `${namespace}.${fn}` : null;
        if (key && bridges.has(key) && !consumers.has(key)) {
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          consumers.set(key, `${rel}:${line}`);
        }
      }
    }

    const visitAccesses = (node) => {
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        const parts = staticAccessPath(node);
        let key = null;
        if (parts?.length >= 4 && parts[0] === 'window' && parts[1] === 'api') {
          key = `${parts[2]}.${parts[3]}`;
        } else if (parts?.length >= 3) {
          const apiAlias = visibleAlias(apiAliasDefs, parts[0], node);
          if (apiAlias) key = `${parts[1]}.${parts[2]}`;
        }
        if (!key && parts?.length >= 2) {
          const namespaceAlias = visibleAlias(namespaceAliasDefs, parts[0], node);
          if (namespaceAlias) key = `${namespaceAlias.namespace}.${parts[1]}`;
        }
        if (key && bridges.has(key) && !consumers.has(key)) {
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          consumers.set(key, `${rel}:${line}`);
        }
      }
      ts.forEachChild(node, visitAccesses);
    };
    visitAccesses(source);
  }
  return consumers;
}

function auditBridgeConsumers({ preloadText, consumerSources, exemptions, knownDead }) {
  const bridges = collectBridgeMethods(preloadText);
  const consumers = collectBridgeConsumers(consumerSources, bridges);
  const staleExemptions = [...exemptions.keys()].filter((key) => !bridges.has(key)).sort();
  const allowlisted = [...bridges.keys()].filter((key) => exemptions.has(key)).sort();
  const knownDeadRemaining = [...bridges.entries()]
    .filter(([key]) => knownDead.has(key) && !consumers.has(key) && !exemptions.has(key))
    .sort(([a], [b]) => a.localeCompare(b));
  const staleKnownDead = [...knownDead]
    .filter((key) => !bridges.has(key) || consumers.has(key) || exemptions.has(key))
    .sort();
  const unexpectedDead = [...bridges.entries()]
    .filter(([key]) => !consumers.has(key) && !exemptions.has(key) && !knownDead.has(key))
    .sort(([a], [b]) => a.localeCompare(b));
  return {
    bridges,
    consumers,
    allowlisted,
    knownDeadRemaining,
    staleKnownDead,
    unexpectedDead,
    staleExemptions,
  };
}

const consumerSources = [
  ...readDir(path.join(root, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']),
  ...readDir(path.join(root, 'mobile-portal', 'web'), ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']),
].map((file) => ({
  rel: path.relative(root, file).replace(/\\/g, '/'),
  text: fs.readFileSync(file, 'utf8'),
}));

const bridgeAudit = auditBridgeConsumers({
  preloadText: preloadSrc,
  consumerSources,
  exemptions: BRIDGE_CONSUMER_EXEMPT,
  knownDead: KNOWN_DEAD_BRIDGES,
});
console.log(
  `check-dead-ipc: preload bridges checked=${bridgeAudit.bridges.size}; consumers found=${bridgeAudit.consumers.size}; exempt=${bridgeAudit.allowlisted.length}; known-dead-remaining=${bridgeAudit.knownDeadRemaining.length}.`,
);
if (bridgeAudit.knownDeadRemaining.length) {
  console.error('check-dead-ipc: known-dead-remaining must be 0; delete every unconsumed bridge and its handler cascade.');
  process.exit(1);
}
if (bridgeAudit.staleExemptions.length) {
  console.error(`check-dead-ipc: stale BRIDGE_CONSUMER_EXEMPT entries (bridge no longer exists): ${bridgeAudit.staleExemptions.join(', ')}`);
  process.exit(1);
}

                                                                                 
                                                                             
const BRIDGE_MUTATION_TEST_COUNT = 4;
{
  const failed = [];
  const bridgeMarker = 'const api = {';
  const bridgeMutantSrc = preloadSrc.replace(
    bridgeMarker,
    `${bridgeMarker}\n  mutantAudit: { orphan: () => ipcRenderer.invoke('mutant:orphan-bridge') },`,
  );

  const newBridgeMutant = auditBridgeConsumers({
    preloadText: bridgeMutantSrc,
    consumerSources,
    exemptions: BRIDGE_CONSUMER_EXEMPT,
    knownDead: KNOWN_DEAD_BRIDGES,
  });
  if (
    bridgeMutantSrc === preloadSrc
    || !newBridgeMutant.unexpectedDead.some(([key]) => key === 'mutantAudit.orphan')
  ) failed.push('brand-new bridge with no consumer and no baseline entry');

  const baselineWithMutant = new Set([...KNOWN_DEAD_BRIDGES, 'mutantAudit.orphan']);
  const baselinedMutant = auditBridgeConsumers({
    preloadText: bridgeMutantSrc,
    consumerSources,
    exemptions: BRIDGE_CONSUMER_EXEMPT,
    knownDead: baselineWithMutant,
  });
  const baselineWithoutMutant = new Set(baselineWithMutant);
  baselineWithoutMutant.delete('mutantAudit.orphan');
  const removedBaselineMutant = auditBridgeConsumers({
    preloadText: bridgeMutantSrc,
    consumerSources,
    exemptions: BRIDGE_CONSUMER_EXEMPT,
    knownDead: baselineWithoutMutant,
  });
  if (
    !baselinedMutant.knownDeadRemaining.some(([key]) => key === 'mutantAudit.orphan')
    || !removedBaselineMutant.unexpectedDead.some(([key]) => key === 'mutantAudit.orphan')
  ) failed.push('baseline name removed while its bridge is still dead');

  const consumerMutant = auditBridgeConsumers({
    preloadText: bridgeMutantSrc,
    consumerSources: [
      ...consumerSources,
      { rel: 'src/mutant-dead-ipc-consumer.ts', text: 'window.api.mutantAudit.orphan();' },
    ],
    exemptions: BRIDGE_CONSUMER_EXEMPT,
    knownDead: baselineWithMutant,
  });
  if (!consumerMutant.staleKnownDead.includes('mutantAudit.orphan')) {
    failed.push('baselined bridge gained a real consumer without shrinking the baseline');
  }

  const handlerTarget = [...invoked.keys()].find((channel) => handled.has(channel));
  const regexSpecials = '\\^$.*+?()[]{}|';
  const escapedTarget = handlerTarget
    ? [...handlerTarget].map((ch) => regexSpecials.includes(ch) ? '\\' + ch : ch).join('')
    : null;
  const handlerPattern = escapedTarget
    ? new RegExp("(ipcMain\\.(?:handle|handleOnce|on|once)\\(\\s*)(['\"`])" + escapedTarget + "\\2")
    : null;
  const handlerMutantSrc = handlerPattern
    ? mainSrc.replace(handlerPattern, (_all, prefix, quote) => `${prefix}${quote}mutant:removed-handler${quote}`)
    : mainSrc;
  const handlerMutant = auditInvokeHandlers(preloadSrc, handlerMutantSrc);
  if (
    !handlerTarget
    || handlerMutantSrc === mainSrc
    || !handlerMutant.dead.includes(handlerTarget)
  ) failed.push('existing preload invoke after its real ipcMain handler is removed');

  if (failed.length) {
    console.error('check-dead-ipc: renderer-direction ratchet has NO TEETH — mutation test(s) failed:');
    for (const name of failed) console.error(`  - ${name}`);
    process.exit(1);
  }
}

console.log(`check-dead-ipc: ${BRIDGE_MUTATION_TEST_COUNT} bridge/invoke mutation tests passed (new-dead, baseline-removal, stale-baseline, missing-handler).`);

if (bridgeAudit.staleKnownDead.length) {
  console.error('check-dead-ipc: KNOWN_DEAD_BRIDGES contains stale entry(s); shrink the baseline now:');
  for (const key of bridgeAudit.staleKnownDead) {
    const reason = !bridgeAudit.bridges.has(key)
      ? 'bridge no longer exists'
      : bridgeAudit.consumers.has(key)
        ? `bridge gained consumer at ${bridgeAudit.consumers.get(key)}`
        : 'bridge is now exempt';
    console.error(`  - '${key}': ${reason}`);
  }
  process.exit(1);
}

if (bridgeAudit.unexpectedDead.length) {
  console.error(`check-dead-ipc (bridge direction): ${bridgeAudit.unexpectedDead.length} NEW preload bridge method(s) have NO renderer/mobile consumer and are outside the shrink-only baseline:`);
  for (const [key, info] of bridgeAudit.unexpectedDead) {
    console.error(`  - '${key}'  (exposed at electron/preload.ts:${info.line})`);
  }
  console.error('\nGive each new bridge a real consumer, document a real indirect consumer in BRIDGE_CONSUMER_EXEMPT, or delete it. Never add it to KNOWN_DEAD_BRIDGES.');
  process.exit(1);
}
                                                                   
                                                                    
const PUSH_EXEMPT = new Map([
  [
    'main-process-message',
    'electron-vite scaffold boilerplate (a one-shot did-finish-load ping). Not a feature; kept only so the template diff stays small.',
  ],
]);
for (const [ch, why] of PUSH_EXEMPT) {
  if (!why || why.length < 20) {
    console.error(`check-dead-ipc: PUSH_EXEMPT entry '${ch}' has no real reason. Justify it or wire the channel.`);
    process.exit(1);
  }
}

                                                                                 
                                                                   
const SEND_RE = /(?:webContents|sender|wc)\s*(?:\?\.)?\.?send\(\s*(['"`])([^'"`]+)\1/;
const SEND_SHAPE_RE = /\.(?:webContents|sender)\s*(?:\?\.)?\s*\.?send\(/;

/** @param sources [{ rel, text }] main-process files */
function collectPushed(sources) {
  const pushed = new Map();                                        
  for (const { rel, text } of sources) {
    const src = stripLineComments(text);
    const re = new RegExp(SEND_RE.source, 'g');
    let mm;
    while ((mm = re.exec(src))) {
                                                                               
      const lineHead = src.slice(src.lastIndexOf('\n', mm.index) + 1, mm.index + 20);
      if (!SEND_SHAPE_RE.test(lineHead)) continue;
      const ch = mm[2];
                                                                                
                                                                               
                                                     
      if (ch.includes('${')) continue;
      if (!pushed.has(ch)) pushed.set(ch, `${rel}:${src.slice(0, mm.index + 1).split('\n').length}`);
    }
  }
  return pushed;
}

                                                                              
                                                                             
                                                                             
function collectPreloadSurface(preloadText) {
  const text = stripLineComments(preloadText);
  const cabList = /const CAB_CHANNELS = \[([\s\S]*?)\] as const;/.exec(text);
  const bridged = new Set(
    cabList ? [...cabList[1].matchAll(/(['"`])([^'"`]+)\1/g)].map((x) => x[2]) : [],
  );
  const wrapped = new Map();
                                                                                
                                                                               
                                                                             
                                                        
  let candidates = [];
  const PROP_RE = /^(\s*)(?:async\s+)?([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?\(/;
  const ON_RE = /ipcRenderer\.(?:on|once|addListener)\(\s*(['"`])([^'"`]+)\1/;
  for (const line of text.split('\n')) {
    const p = PROP_RE.exec(line);
    if (p) candidates.push({ indent: p[1].length, name: p[2] });
    const o = ON_RE.exec(line);
    if (o) {
      const set = wrapped.get(o[2]) || new Set();
      if (candidates.length) {
        const minIndent = Math.min(...candidates.map((c) => c.indent));
        for (const c of candidates) if (c.indent === minIndent) set.add(c.name);
      }
      wrapped.set(o[2], set);
      candidates = [];
    }
  }
  return { bridged, wrapped };
}

                                                                             
                                                                  
function auditPush({ sources, preloadText, rendererText }) {
  const pushed = collectPushed(sources);
  const { bridged, wrapped } = collectPreloadSurface(preloadText);
  const noWhitelist = [];
  const noListener = [];
  for (const [ch, where] of pushed) {
    if (PUSH_EXEMPT.has(ch)) continue;
    if (!bridged.has(ch) && !wrapped.has(ch)) {
      noWhitelist.push([ch, where]);
      continue;
    }
                                                                                 
    const literal = new RegExp(`['"\`]${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
    if (literal.test(rendererText)) continue;
                                                                   
    const methods = wrapped.get(ch);
    if (methods && [...methods].some((n) => new RegExp(`\\.${n}\\s*(?:\\?\\.)?\\(`).test(rendererText))) continue;
    noListener.push([ch, where]);
  }
  return { pushed, noWhitelist, noListener };
}

const electronSources = readDir(path.join(root, 'electron'), ['.ts'])
  .filter((f) => !f.endsWith(`${path.sep}preload.ts`))                           
  .map((f) => ({ rel: path.relative(root, f).replace(/\\/g, '/'), text: fs.readFileSync(f, 'utf8') }));
const rendererText = readDir(path.join(root, 'src'), ['.ts', '.tsx'])
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');

const push = auditPush({ sources: electronSources, preloadText: preloadSrc, rendererText });

if (push.noWhitelist.length || push.noListener.length) {
  console.error('check-dead-ipc (push direction): main pushes IPC that the renderer can never receive.');
  for (const [ch, where] of push.noWhitelist.sort()) {
    console.error(`  - '${ch}'  sent at ${where}  — NOT in the preload whitelist (CAB_CHANNELS or an ipcRenderer.on wrapper); the payload is dropped at the preload boundary.`);
  }
  for (const [ch, where] of push.noListener.sort()) {
    console.error(`  - '${ch}'  sent at ${where}  — whitelisted in electron/preload.ts but NO renderer listener in src/; the feature it drives does nothing.`);
  }
  console.error('\nGive the channel a real consumer (subscribe on mount, unsubscribe on unmount), or delete the emit. Do not add an empty handler to silence this.');
  process.exit(1);
}

                                                                               
                                                                          
const SWEEP_4_CHANNELS = [
  'elxr:approval-new',
  'elxr:approval-resolved',
  'browser:net-capture-changed',
  'skills:catalog-changed',
  'github:signedIn',
];
{
  const missing = SWEEP_4_CHANNELS.filter((ch) => !push.pushed.has(ch));
  if (missing.length) {
    console.error(`check-dead-ipc: expected sweep-#4 push channel(s) not found in electron/: ${missing.join(', ')}. If an emit was removed on purpose, drop it from SWEEP_4_CHANNELS too.`);
    process.exit(1);
  }
}

                                                                              
                                                                               
                                                  
                                                                              
{
  const mutants = [
    {
      name: 'new emit, no preload whitelist entry (the finding #4 shape)',
      run: () => auditPush({
        sources: [{ rel: 'electron/mutant.ts', text: `win.webContents.send('mutant:dead-push', payload);\n` }],
        preloadText: preloadSrc,
        rendererText,
      }),
      detected: (r) => r.noWhitelist.some(([ch]) => ch === 'mutant:dead-push'),
    },
    {
      name: 'whitelisted emit with no renderer listener',
      run: () => auditPush({
        sources: [{ rel: 'electron/mutant.ts', text: `w.webContents.send('mutant:orphan', 1);\n` }],
        preloadText: `const CAB_CHANNELS = [\n  'mutant:orphan',\n] as const;\n`,
        rendererText,
      }),
      detected: (r) => r.noListener.some(([ch]) => ch === 'mutant:orphan'),
    },
    {
      name: 'wrapper method exposed but never called in src/',
      run: () => auditPush({
        sources: [{ rel: 'electron/mutant.ts', text: `win.webContents.send('mutant:wrapped', 1);\n` }],
        preloadText: `  mut: {\n    onMutantNeverCalled: (cb: (x: unknown) => void) => {\n      ipcRenderer.on('mutant:wrapped', h);\n    },\n  },\n`,
        rendererText,
      }),
      detected: (r) => r.noListener.some(([ch]) => ch === 'mutant:wrapped'),
    },
    {
      name: 'CONTROL: fully wired channel must stay clean (no false positive)',
      run: () => auditPush({
        sources: [{ rel: 'electron/mutant.ts', text: `win.webContents.send('mutant:wired', 1);\n` }],
        preloadText: `const CAB_CHANNELS = [\n  'mutant:wired',\n] as const;\n`,
        rendererText: `window.addEventListener('mutant:wired', onWired);\n`,
      }),
      detected: (r) => r.noWhitelist.length === 0 && r.noListener.length === 0,
    },
  ];
  const failed = [];
  for (const m of mutants) {
    let ok = false;
    try { ok = m.detected(m.run()); } catch (err) { ok = false; }
    if (!ok) failed.push(m.name);
  }
  if (failed.length) {
    console.error('check-dead-ipc: the push-direction audit has NO TEETH — these mutation tests did not behave:');
    for (const n of failed) console.error(`  - ${n}`);
    process.exit(1);
  }
}

console.log(`check-dead-ipc: all ${invoked.size} renderer IPC channels have a main-process handler (${handled.size} handlers registered).`);
console.log(`check-dead-ipc: all ${push.pushed.size} main->renderer push channels are whitelisted in preload AND consumed in src/ (${SWEEP_4_CHANNELS.length} sweep-#4 channels verified live; 4 mutation tests passed).`);
