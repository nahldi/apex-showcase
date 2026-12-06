import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

const coreStart = main.indexOf('// CODEX_STRUCTURED_OUTPUT_CORE_START');
const coreEnd = main.indexOf('// CODEX_STRUCTURED_OUTPUT_CORE_END', coreStart);
need(coreStart >= 0 && coreEnd > coreStart, 'could not extract the Codex protocol core');

if (coreStart >= 0 && coreEnd > coreStart) {
  try {
    const source = main.slice(coreStart, coreEnd)
      + '\n;globalThis.__classifyCodexRpcFrame = classifyCodexRpcFrame;';
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { Buffer, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const classify = context.__classifyCodexRpcFrame;
    need(classify({ id: 7, method: 'item/tool/call', params: {} }) === 'server-request',
      'method+id must route as a server request even when the id can collide');
    need(classify({ method: 'turn/completed', params: {} }) === 'notification',
      'method without id must route as a notification');
    need(classify({ id: 7, result: { ok: true } }) === 'client-response',
      'id without method must route as a client response');
    need(classify({ id: 7, method: '', result: {} }) === 'client-response',
      'an empty method must not steal a client response');
    need(classify({ result: {} }) === 'invalid' && classify(null) === 'invalid',
      'frames without method or id must be ignored');
  } catch (error) {
    failures.push(`executable RPC classifier threw: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const onMessageStart = main.indexOf('private onMessage(msg: any)');
const onMessageEnd = main.indexOf('private respondToServerRequest', onMessageStart);
const onMessage = main.slice(onMessageStart, onMessageEnd);
const classifyAt = onMessage.indexOf('classifyCodexRpcFrame(msg)');
const serverAt = onMessage.indexOf("kind === 'server-request'");
const notificationAt = onMessage.indexOf("kind === 'notification'");
const responseAt = onMessage.indexOf("kind === 'client-response'");
need(onMessageStart >= 0 && onMessageEnd > onMessageStart, 'could not isolate CodexAppServerBridge.onMessage');
need(classifyAt >= 0 && serverAt > classifyAt && notificationAt > serverAt && responseAt > notificationAt,
  'onMessage must classify server requests and notifications before client responses');
need(/kind === 'client-response' && this\.pending\.has\(String\(msg\.id\)\)/.test(onMessage),
  'only an id-without-method client response may settle a pending request');
need(!/msg\?\.id !== undefined && this\.pending\.has/.test(onMessage),
  'the old id-first direction collision must stay removed');

if (failures.length) {
  console.error('check-codex-rpc-routing: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-codex-rpc-routing: OK');
