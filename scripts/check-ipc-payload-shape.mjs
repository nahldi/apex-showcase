#!/usr/bin/env node
                                                                               
                                                                         
                                                                         
                                                                           
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';

const root = process.cwd();

function walkFiles(dir, exts) {
  const out = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
    }
  };
  visit(dir);
  return out;
}

function sourceFile(rel, text) {
  const ext = path.extname(rel).toLowerCase();
  const kind = ext === '.tsx' ? ts.ScriptKind.TSX
    : ext === '.jsx' ? ts.ScriptKind.JSX
      : ext === '.js' || ext === '.mjs' || ext === '.cjs' ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;
  return ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
}

function unwrap(node) {
  let value = node;
  while (value && (
    ts.isParenthesizedExpression(value)
    || ts.isAsExpression(value)
    || ts.isTypeAssertionExpression(value)
    || ts.isNonNullExpression(value)
    || (ts.isSatisfiesExpression && ts.isSatisfiesExpression(value))
  )) value = value.expression;
  return value;
}

function staticName(node) {
  const value = unwrap(node);
  if (!value) return null;
  if (ts.isIdentifier(value) || ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) || ts.isNumericLiteral(value)) {
    return value.text;
  }
  if (ts.isComputedPropertyName(value)) return staticName(value.expression);
  return null;
}

function accessPath(node) {
  const value = unwrap(node);
  if (!value) return null;
  if (ts.isIdentifier(value)) return [value.text];
  if (ts.isPropertyAccessExpression(value)) {
    const base = accessPath(value.expression);
    return base ? [...base, value.name.text] : null;
  }
  if (ts.isElementAccessExpression(value)) {
    const base = accessPath(value.expression);
    const key = staticName(value.argumentExpression);
    return base && key != null ? [...base, key] : null;
  }
  return null;
}

function declarations(source) {
  const defs = new Map();
  const functions = new Map();
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const rows = defs.get(node.name.text) || [];
      rows.push({ pos: node.getStart(source), init: node.initializer });
      defs.set(node.name.text, rows);
      const init = unwrap(node.initializer);
      if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
        const fns = functions.get(node.name.text) || [];
        fns.push({ pos: node.getStart(source), fn: init });
        functions.set(node.name.text, fns);
      }
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      const fns = functions.get(node.name.text) || [];
      fns.push({ pos: node.getStart(source), fn: node });
      functions.set(node.name.text, fns);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { defs, functions };
}

function preceding(rows, node) {
  if (!rows?.length) return null;
  const pos = node.getStart(node.getSourceFile());
  return rows.filter((row) => row.pos < pos).sort((a, b) => b.pos - a.pos)[0] || null;
}

function mergeVariants(left, right) {
  const out = [];
  for (const a of left) for (const b of right) out.push(new Set([...a, ...b]));
  return out;
}

function payloadVariants(node, defs, depth = 0) {
  const value = unwrap(node);
  if (!value || depth > 10) return null;
  if (ts.isIdentifier(value)) {
    if (value.text === 'undefined' || value.text === 'null') return [new Set()];
    const def = preceding(defs.get(value.text), value);
    return def ? payloadVariants(def.init, defs, depth + 1) : null;
  }
  if (ts.isConditionalExpression(value)) {
    const yes = payloadVariants(value.whenTrue, defs, depth + 1);
    const no = payloadVariants(value.whenFalse, defs, depth + 1);
    return yes && no ? [...yes, ...no] : null;
  }
  if (ts.isBinaryExpression(value) && (
    value.operatorToken.kind === ts.SyntaxKind.BarBarToken
    || value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  )) {
    const left = payloadVariants(value.left, defs, depth + 1);
    const right = payloadVariants(value.right, defs, depth + 1);
    return left && right ? [...left, ...right] : null;
  }
  if (ts.isObjectLiteralExpression(value)) {
    let variants = [new Set()];
    for (const property of value.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = payloadVariants(property.expression, defs, depth + 1);
        if (!spread) return null;
        variants = mergeVariants(variants, spread);
        continue;
      }
      const key = staticName(property.name);
      if (key == null) return null;
      for (const variant of variants) variant.add(key);
    }
    return variants;
  }
  if (ts.isCallExpression(value) && accessPath(value.expression)?.join('.') === 'Object.assign') {
    let variants = [new Set()];
    for (const arg of value.arguments) {
      const next = payloadVariants(arg, defs, depth + 1);
      if (!next) return null;
      variants = mergeVariants(variants, next);
    }
    return variants;
  }
  if (
    ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)
    || ts.isNumericLiteral(value) || value.kind === ts.SyntaxKind.TrueKeyword
    || value.kind === ts.SyntaxKind.FalseKeyword || value.kind === ts.SyntaxKind.NullKeyword
  ) return [new Set()];
  return null;
}

function typedPayloadVariants(checker, node) {
  if (!checker || !node) return null;
  try {
    const rootType = checker.getTypeAtLocation(node);
    const types = rootType.isUnion?.() ? rootType.types : [rootType];
    const variants = [];
    for (const type of types) {
      if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) continue;
      const keys = new Set(checker.getPropertiesOfType(type).map((symbol) => symbol.getName()));
      if (keys.size) variants.push(keys);
    }
    return variants.length ? variants : null;
  } catch {
    return null;
  }
}

function isWebContentsSend(call) {
  const callee = unwrap(call.expression);
  if (!callee || !ts.isPropertyAccessExpression(callee) || callee.name.text !== 'send') return false;
  const receiver = accessPath(callee.expression);
  if (!receiver?.length) return false;
  return receiver.includes('webContents')
    || receiver[receiver.length - 1] === 'sender'
    || (receiver.length === 1 && (receiver[0] === 'wc' || receiver[0] === 'webContents'));
}

function collectSends(sources, checker = null) {
  const channels = new Map();
  for (const { rel, text, ast } of sources) {
    const source = ast || sourceFile(rel, text);
    const { defs } = declarations(source);
    const visit = (node) => {
      if (ts.isCallExpression(node) && isWebContentsSend(node)) {
        const channel = staticName(node.arguments[0]);
        if (channel && !channel.includes('${')) {
          const row = channels.get(channel) || { variants: [], unresolved: [], sites: [] };
          const payload = node.arguments[1];
          const variants = payload ? payloadVariants(payload, defs) : [new Set()];
          const typedVariants = payload ? typedPayloadVariants(checker, payload) : null;
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          row.sites.push(`${rel}:${line}`);
          if (variants) row.variants.push(...variants);
          if (typedVariants) row.variants.push(...typedVariants);
          if (!variants && !typedVariants) row.unresolved.push(`${rel}:${line}`);
          channels.set(channel, row);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return channels;
}

function preloadCallbackContract(fnProp, source) {
  const contract = { optional: new Set(), transformed: new Set(), array: false };
  if (!ts.isPropertyAssignment(fnProp)) return contract;
  const fn = unwrap(fnProp.initializer);
  if (!fn || (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn))) return contract;
  const cbParam = fn.parameters[0];
  const cbType = cbParam?.type;
  if (cbType && ts.isFunctionTypeNode(cbType)) {
    const payloadType = cbType.parameters[0]?.type;
    if (payloadType && (ts.isArrayTypeNode(payloadType)
      || (ts.isTypeReferenceNode(payloadType) && staticName(payloadType.typeName) === 'Array'))) {
      contract.array = true;
    }
    if (payloadType && ts.isTypeLiteralNode(payloadType)) {
      for (const member of payloadType.members) {
        const key = staticName(member.name);
        if (key && member.questionToken) contract.optional.add(key);
      }
    }
  }
  if (cbParam && ts.isIdentifier(cbParam.name)) {
    const callbackName = cbParam.name.text;
    const { defs } = declarations(source);
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
        && node.expression.text === callbackName && node.arguments[0]) {
        const arg = unwrap(node.arguments[0]);
        if (arg && ts.isObjectLiteralExpression(arg)) {
          const variants = payloadVariants(arg, defs) || [];
          for (const variant of variants) for (const key of variant) contract.transformed.add(key);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(fn.body);
  }
  return contract;
}

function preloadSurface(text) {
  const source = sourceFile('electron/preload.ts', text);
  const cab = new Set();
  const wrappers = new Map();
  const contracts = new Map();
  let api = null;
  const findApi = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'api') {
      const init = unwrap(node.initializer);
      if (init && ts.isObjectLiteralExpression(init)) api = init;
    }
    ts.forEachChild(node, findApi);
  };
  findApi(source);

  const cabMatch = /const CAB_CHANNELS = \[([\s\S]*?)\] as const;/.exec(text);
  if (cabMatch) {
    for (const match of cabMatch[1].matchAll(/(['"`])([^'"`]+)\1/g)) cab.add(match[2]);
  }

  if (api) {
    for (const nsProp of api.properties) {
      if (!ts.isPropertyAssignment(nsProp)) continue;
      const namespace = staticName(nsProp.name);
      const ns = unwrap(nsProp.initializer);
      if (!namespace || !ns || !ts.isObjectLiteralExpression(ns)) continue;
      for (const fnProp of ns.properties) {
        const fnName = staticName(fnProp.name);
        if (!fnName) continue;
        const visit = (node) => {
          if (ts.isCallExpression(node)) {
            const p = accessPath(node.expression);
            const channel = p?.[0] === 'ipcRenderer' && ['on', 'once', 'addListener'].includes(p[1] || '')
              ? staticName(node.arguments[0]) : null;
            if (channel) {
              const methods = wrappers.get(channel) || new Set();
              methods.add(`${namespace}.${fnName}`);
              wrappers.set(channel, methods);
              const current = contracts.get(channel) || { optional: new Set(), transformed: new Set(), array: false };
              const next = preloadCallbackContract(fnProp, source);
              for (const key of next.optional) current.optional.add(key);
              for (const key of next.transformed) current.transformed.add(key);
              current.array ||= next.array;
              contracts.set(channel, current);
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(fnProp);
      }
    }
  }
  return { cab, wrappers, contracts };
}

function resolveFunction(expr, functions) {
  const value = unwrap(expr);
  if (!value) return null;
  if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value;
  if (ts.isIdentifier(value)) return preceding(functions.get(value.text), value)?.fn || null;
  return null;
}

function bindingKeys(binding, out) {
  if (!ts.isObjectBindingPattern(binding)) return;
  for (const element of binding.elements) {
    const key = staticName(element.propertyName || element.name);
    if (key) out.add(key);
  }
}

function callbackKeys(fn, mode) {
  const out = new Set();
  const param = fn.parameters[0]?.name;
  if (!param) return out;

  let rootName = '';
  const aliases = new Set();
  const directAliases = new Set();
  if (ts.isIdentifier(param)) {
    rootName = param.text;
    directAliases.add(rootName);
  } else if (ts.isObjectBindingPattern(param)) {
    if (mode === 'direct') bindingKeys(param, out);
    else {
      for (const element of param.elements) {
        const sourceKey = staticName(element.propertyName || element.name);
        if (sourceKey === 'detail' && ts.isIdentifier(element.name)) aliases.add(element.name.text);
      }
    }
  } else {
    return out;
  }

  const seedAliases = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const p = accessPath(node.initializer);
      if (mode === 'detail' && rootName && p?.join('.') === `${rootName}.detail`) aliases.add(node.name.text);
      if (mode === 'direct' && rootName && p?.join('.') === rootName) directAliases.add(node.name.text);
    }
    ts.forEachChild(node, seedAliases);
  };
  seedAliases(fn.body);

  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      const p = accessPath(node.initializer);
      if (
        (mode === 'detail' && ((rootName && p?.join('.') === `${rootName}.detail`) || (p?.length === 1 && aliases.has(p[0]))))
        || (mode === 'direct' && p?.length === 1 && directAliases.has(p[0]))
      ) bindingKeys(node.name, out);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const p = accessPath(node);
      if (mode === 'detail') {
        if (rootName && p?.length >= 3 && p[0] === rootName && p[1] === 'detail') out.add(p[2]);
        else if (p?.length >= 2 && aliases.has(p[0])) out.add(p[1]);
      } else if (p?.length >= 2 && directAliases.has(p[0])) {
        out.add(p[1]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return out;
}

function collectConsumerKeys(sources, surface, channels) {
  const required = new Map();
  const add = (channel, keys, where) => {
    if (!channels.has(channel) || !keys.size) return;
    const row = required.get(channel) || { keys: new Set(), sites: [] };
    for (const key of keys) row.keys.add(key);
    row.sites.push(where);
    required.set(channel, row);
  };

  const methodToChannels = new Map();
  for (const [channel, methods] of surface.wrappers) {
    for (const method of methods) {
      const rows = methodToChannels.get(method) || [];
      rows.push(channel);
      methodToChannels.set(method, rows);
    }
  }

  for (const { rel, text } of sources) {
    const source = sourceFile(rel, text);
    const { functions } = declarations(source);
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const p = accessPath(node.expression);
        if (p?.join('.') === 'window.addEventListener') {
          const channel = staticName(node.arguments[0]);
          const fn = resolveFunction(node.arguments[1], functions);
          if (channel && surface.cab.has(channel) && fn) {
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            add(channel, callbackKeys(fn, 'detail'), `${rel}:${line}`);
          }
        }
        if (p?.length >= 4 && p[0] === 'window' && p[1] === 'api') {
          const method = `${p[2]}.${p[3]}`;
          const fn = resolveFunction(node.arguments[0], functions);
          if (fn) {
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            for (const channel of methodToChannels.get(method) || []) {
              add(channel, callbackKeys(fn, 'direct'), `${rel}:${line}`);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return required;
}

function collectNamedCallVariants(sources, functionName, argIndex, checker, targetSymbol = null) {
  const out = [];
  for (const { rel, text, ast } of sources) {
    const source = ast || sourceFile(rel, text);
    const { defs } = declarations(source);
    const visit = (node) => {
      if (ts.isCallExpression(node) && accessPath(node.expression)?.join('.') === functionName) {
        if (targetSymbol && checker?.getSymbolAtLocation(node.expression) !== targetSymbol) {
          ts.forEachChild(node, visit);
          return;
        }
        const arg = node.arguments[argIndex];
        if (arg) {
          const variants = payloadVariants(arg, defs);
          const typed = typedPayloadVariants(checker, arg);
          if (variants) out.push(...variants);
          if (typed) out.push(...typed);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return out;
}

function collectForwardedSendVariants(sources, checker) {
  const out = new Map();
  for (const sourceRecord of sources) {
    const source = sourceRecord.ast || sourceFile(sourceRecord.rel, sourceRecord.text);
    const { functions } = declarations(source);
    for (const [functionName, rows] of functions) {
      for (const row of rows) {
        if (!row.fn.body) continue;
        const targetSymbol = checker && row.fn.name ? checker.getSymbolAtLocation(row.fn.name) : null;
        const parameters = row.fn.parameters.map((parameter) => ts.isIdentifier(parameter.name) ? parameter.name.text : null);
        const visit = (node) => {
          if (node !== row.fn.body && (
            ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)
            || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)
          )) return;
          if (ts.isCallExpression(node) && isWebContentsSend(node)) {
            const channel = staticName(node.arguments[0]);
            const payload = unwrap(node.arguments[1]);
            const parameterIndex = payload && ts.isIdentifier(payload) ? parameters.indexOf(payload.text) : -1;
            if (channel && parameterIndex >= 0) {
              const variants = collectNamedCallVariants([sourceRecord], functionName, parameterIndex, checker, targetSymbol);
              if (variants.length) out.set(channel, [...(out.get(channel) || []), ...variants]);
            }
          }
          ts.forEachChild(node, visit);
        };
        visit(row.fn.body);
      }
    }
  }
  return out;
}

function audit({ electronSources, rendererSources, preloadText, checker = null }) {
  const sends = collectSends(electronSources, checker);
  for (const [channel, variants] of collectForwardedSendVariants(electronSources, checker)) {
    const row = sends.get(channel);
    if (row) row.variants.push(...variants);
  }
  const cursor = sends.get('agent-cursor:event');
  if (cursor) {
    for (const variant of collectNamedCallVariants(electronSources, 'emitAgentCursor', 1, checker)) {
      cursor.variants.push(new Set([...variant, 'sessionId']));
    }
  }
  const surface = preloadSurface(preloadText);
  const required = collectConsumerKeys(rendererSources, surface, sends);
  const missing = [];
  const unproved = [];
  let proved = 0;
  for (const [channel, consumer] of required) {
    const sender = sends.get(channel);
    const contract = surface.contracts.get(channel);
    const union = new Set();
    for (const variant of sender?.variants || []) for (const key of variant) union.add(key);
    for (const key of contract?.transformed || []) union.add(key);
    const requiredKeys = [...consumer.keys].filter((key) => !contract?.optional?.has(key));
    if (contract?.array) {
      proved++;
      continue;
    }
    if (!sender?.variants?.length && !contract?.transformed?.size) {
      unproved.push({ channel, keys: requiredKeys.sort(), sites: sender?.unresolved || [] });
      continue;
    }
    const absent = requiredKeys.filter((key) => !union.has(key)).sort();
    if (absent.length) missing.push({ channel, keys: absent, sender: sender.sites, consumer: consumer.sites });
    else proved++;
  }
  return { sends, required, missing, unproved, proved };
}

const configPath = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json');
if (!configPath) throw new Error('tsconfig.json not found');
const configRead = ts.readConfigFile(configPath, ts.sys.readFile);
if (configRead.error) throw new Error(ts.flattenDiagnosticMessageText(configRead.error.messageText, '\n'));
const parsedConfig = ts.parseJsonConfigFileContent(configRead.config, ts.sys, root);
const program = ts.createProgram({ rootNames: parsedConfig.fileNames, options: parsedConfig.options });
const checker = program.getTypeChecker();

const electronSources = walkFiles(path.join(root, 'electron'), ['.ts'])
  .filter((file) => !file.endsWith(path.sep + 'preload.ts'))
  .map((file) => ({
    rel: path.relative(root, file).replace(/\\/g, '/'),
    text: fs.readFileSync(file, 'utf8'),
    ast: program.getSourceFile(file),
  }));
const rendererSources = [
  ...walkFiles(path.join(root, 'src'), ['.ts', '.tsx', '.js', '.jsx']),
  ...walkFiles(path.join(root, 'mobile-portal', 'web'), ['.js', '.mjs']),
].map((file) => ({ rel: path.relative(root, file).replace(/\\/g, '/'), text: fs.readFileSync(file, 'utf8') }));
const preloadText = fs.readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8');

const result = audit({ electronSources, rendererSources, preloadText, checker });
if (result.missing.length || result.unproved.length) {
  console.error('check-ipc-payload-shape FAIL:');
  for (const row of result.missing) {
    console.error(`  - ${row.channel}: consumer reads absent sender key(s) ${row.keys.join(', ')}; sender=${row.sender.join(', ')} consumer=${row.consumer.join(', ')}`);
  }
  for (const row of result.unproved) {
    console.error(`  - ${row.channel}: consumer reads ${row.keys.join(', ')} but every sender payload shape is dynamic/unresolved at ${row.sites.join(', ')}`);
  }
  process.exit(1);
}

                            
const syntheticPreload = `
const CAB_CHANNELS = ['mutant:missing', 'mutant:union', 'mutant:spread', 'mutant:forwarded'] as const;
for (const ch of CAB_CHANNELS) ipcRenderer.on(ch, (_e, detail) => window.dispatchEvent(new CustomEvent(ch, { detail })));
const api = { demo: { onShape: (cb) => ipcRenderer.on('mutant:wrapper', (_e, info) => cb(info)) } };
contextBridge.exposeInMainWorld('api', api);
`;
const syntheticElectron = [{
  rel: 'electron/mutant.ts',
  text: `
    const shared = { present: true };
    win.webContents.send('mutant:missing', { present: true });
    win.webContents.send('mutant:union', flag ? { wanted: 1 } : { other: 1 });
    win.webContents.send('mutant:spread', { ...shared });
    win.webContents.send('mutant:wrapper', { wrapped: true });
    function forwardShape(payload) { win.webContents.send('mutant:forwarded', payload); }
    forwardShape({ forwarded: true });
  `,
}];
const syntheticRenderer = [{
  rel: 'src/mutant.ts',
  text: `
    window.addEventListener('mutant:missing', (event) => void event.detail.absent);
    window.addEventListener('mutant:union', (event) => void event.detail.wanted);
    window.addEventListener('mutant:spread', ({ detail }) => void detail.present);
    window.api.demo.onShape((info) => void info.wrapped);
    window.addEventListener('mutant:forwarded', (event) => void event.detail.forwarded);
  `,
}];
const mutant = audit({ electronSources: syntheticElectron, rendererSources: syntheticRenderer, preloadText: syntheticPreload });
if (!mutant.missing.some((row) => row.channel === 'mutant:missing' && row.keys.includes('absent'))) {
  throw new Error('payload mutation tooth failed: absent consumer key survived');
}
if (mutant.missing.some((row) => row.channel === 'mutant:union')
  || mutant.missing.some((row) => row.channel === 'mutant:spread')
  || mutant.missing.some((row) => row.channel === 'mutant:wrapper')
  || mutant.missing.some((row) => row.channel === 'mutant:forwarded')
  || mutant.unproved.length) {
  throw new Error('payload control failed: union/spread/wrapper shape was not resolved');
}

console.log(`check-ipc-payload-shape OK (all ${result.sends.size} static push channels inventoried; ${result.required.size} keyed consumer contract(s), ${result.proved} proved; missing=0; unproved=0; mutation bitten)`);
