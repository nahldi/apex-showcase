                                       
                                                                                   
import fs from 'node:fs';
import ts from 'typescript';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const composer = read('src/components/chat/Composer.tsx');
const drain = read('src/lib/queueDrain.ts');

                                                                               
assert(/const pendingSteers = new Map<string, PendingSteer\[\]>\(\)/.test(main), 'pendingSteers map must exist');
assert(/function enqueueSteer\(/.test(main), 'enqueueSteer() helper must exist');
assert(/function enqueueSteer\([\s\S]{0,500}closedSteerRequests\.has\(requestId\)/.test(main), 'enqueueSteer must reject a request after its terminal acceptance gate closes');
assert(/function coalesceMessages</.test(main), 'coalesceMessages() helper must exist');
assert(
  /let messages = coalesceMessages\(payload\.messages\.slice\(\)\)/.test(main),
  'incoming messages must be coalesced at loop entry (prevents user->user adjacency)',
);
assert(/ipcMain\.handle\('claude:steer'/.test(main), 'claude:steer IPC handler must exist');
                                                                      
assert(/const steers = pendingSteers\.get\(payload\.requestId\)/.test(main), 'loop must drain pendingSteers each round');
assert(/safeEmit\('steer', \{ injected: true/.test(main), 'must emit steer{injected} when a steer lands');
                                                            
assert(/safeEmit\('steer', \{ unconsumed:/.test(main), 'must hand back unconsumed steers');
                               
assert(
  /ipcMain\.handle\('claude:cancel'[\s\S]{0,180}cancelLiveRequest\(requestId\)/.test(main)
    && /function takePendingSteersForCancel[\s\S]{0,300}pendingSteers\.delete\(requestId\)/.test(main),
  'claude:cancel must atomically take+clear pendingSteers before abort',
);
assert(
  /finally \{[\s\S]{0,200}pendingSteers\.delete\(payload\.requestId\)/.test(main),
  'finally must clear pendingSteers for the request',
);

                                                                               
assert(/steer: \(requestId: string, text: string, opts\?: \{ assistantMessageId\?: string; mode\?: 'note' \| 'redirect' \}\) =>/.test(preload), 'preload must expose claude.steer');
assert(/ipcRenderer\.invoke\('claude:steer', \{ requestId, text, assistantMessageId: opts\?\.assistantMessageId, mode: opts\?\.mode \}\)/.test(preload), 'preload steer must invoke claude:steer (segment id + tone mode)');
assert(/onSteer: \(id: string/.test(preload), 'preload must expose claude.onSteer');
assert(/claude:steer:\$\{id\}/.test(preload), 'preload onSteer must subscribe to claude:steer:<id>');
assert(/steer: \(\s*requestId: string,\s*text: string,\s*opts\?: \{ assistantMessageId\?: string; mode\?: 'note' \| 'redirect' \},\s*\) => Promise<\{ accepted: boolean/.test(types), 'types must declare claude.steer');
assert(/onSteer: \(/.test(types), 'types must declare claude.onSteer');
assert(/steered\?: boolean/.test(types), 'Message type must have steered? flag');

                                                                               
                                                                                  
                                                                                   
                                                                                     
                                                                               
                                                                     
assert(
  /if \(!streamManager\.isActive\(sessionId\)\)\s*\{[\s\S]{0,400}return true;/.test(drain),
  'isIdle must key off streamManager (not the stuck-able store flag)',
);
                                                                                  
                                                         
assert(
  /streamManager\.stop\(sessionId\)/.test(drain),
  'isIdle must reap a stale/wedged streamManager handle (streamManager.stop)',
);
assert(
  /streamingSessions\[s\.id\] && !streamManager\.isActive\(s\.id\)/.test(drain),
  'backstop loop must self-heal a stale streaming flag',
);
assert(/state\.setStreaming\(s\.id, false\)/.test(drain), 'stale flag must be cleared via setStreaming');

                                                                               
assert(/async function steerCurrent\(/.test(chat), 'ChatPane must have steerCurrent()');
assert(/async function steerText\(/.test(chat), 'ChatPane must have steerText()');
assert(/async function steerQueuedAt\(/.test(chat), 'ChatPane must let a queued chip be promoted to a steer');
assert(/streamManager\.activeReqId\(sid\)/.test(chat), 'steerText must target the live request id');
assert(/window\.api\.claude\.steer\(reqId, t, \{ assistantMessageId: segmentId, mode: steerTone \}\)/.test(chat), 'steerText must call claude.steer (segment id + steer tone)');
assert(
  /window\.api\.claude\.onSteer\(reqId, \(info\) =>/.test(chat),
  'sendCore must subscribe to onSteer to re-queue unconsumed steers',
);
assert(/info\?\.unconsumed\?\.length/.test(chat), 'unconsumed steers must be re-queued');
function composerInputProblems(source) {
  const sourceFile = ts.createSourceFile('Composer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handleKeyDown = null;
  let textarea = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleKeyDown') handleKeyDown = node;
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(sourceFile) === 'textarea') textarea = node;
    node.forEachChild(visit);
  };
  visit(sourceFile);
  if (!handleKeyDown?.body) return ['Composer.handleKeyDown missing'];
  const directIfs = handleKeyDown.body.statements.filter(ts.isIfStatement);
  const findIf = (parts) => directIfs.find((statement) => {
    const condition = statement.expression.getText(sourceFile);
    return parts.every((part) => condition.includes(part));
  });
  const altEnter = findIf(["event.key === 'Enter'", 'event.altKey', 'streaming']);
  const sendEnter = findIf(["event.key === 'Enter'", '!event.shiftKey']);
  const escape = findIf(["event.key === 'Escape'"]);
  const problems = [];
  if (!altEnter || altEnter.expression.getText(sourceFile).includes('!event.altKey')
    || !altEnter.thenStatement.getText(sourceFile).includes('onSteer()')) {
    problems.push('Alt+Enter while streaming must call onSteer');
  }
  if (!sendEnter || !sendEnter.thenStatement.getText(sourceFile).includes('onSend()')) {
    problems.push('plain Enter must send while Shift+Enter remains a textarea newline');
  }
  if (altEnter && sendEnter && altEnter.getStart(sourceFile) >= sendEnter.getStart(sourceFile)) {
    problems.push('Alt+Enter steer branch must run before plain Enter send');
  }
  const escapeText = escape?.thenStatement.getText(sourceFile) || '';
  const popoverAt = escapeText.indexOf('dismissPopovers()');
  const dismissAt = escapeText.indexOf('onDismissSteerDock()');
  const stopAt = escapeText.indexOf('onStop()');
  if (popoverAt < 0 || dismissAt <= popoverAt || stopAt <= dismissAt) {
    problems.push('Escape must dismiss menus, then guidance dock, before stopping the turn');
  }
  const textareaAttrs = new Map(textarea?.attributes.properties
    .filter(ts.isJsxAttribute)
    .map((attribute) => [attribute.name.getText(sourceFile), attribute.initializer?.getText(sourceFile) || '']) || []);
  if (textareaAttrs.get('onPaste') !== '{onPaste}'
    || textareaAttrs.get('onKeyDown') !== '{handleKeyDown}'
    || !textareaAttrs.has('onChange')) {
    problems.push('composer textarea must retain paste, keyboard, and text-change wiring');
  }
  const allIfs = [];
  const collectIfs = (node) => {
    if (ts.isIfStatement(node)) allIfs.push(node);
    node.forEachChild(collectIfs);
  };
  handleKeyDown.body.forEachChild(collectIfs);
  const menuEnter = allIfs.find((statement) => {
    const condition = statement.expression.getText(sourceFile);
    const body = statement.thenStatement.getText(sourceFile);
    return condition.includes("event.key === 'Enter'") && condition.includes('!event.shiftKey')
      && body.includes('runSlashHint(popoverIdx)') && body.includes('pickMention(popoverIdx)');
  });
  if (!menuEnter) problems.push('slash and mention menu Enter selection must remain wired');
  const keyText = handleKeyDown.getText(sourceFile);
  if (!keyText.includes('onPickAttachments()')) problems.push('composer attachment shortcut must remain wired');
  if (!source.includes('{slashHints.length > 0 && (')
    || !source.includes('{mentionState && mentionState.results.length > 0 && (')) {
    problems.push('slash and mention menu result surfaces must remain rendered');
  }
  return problems;
}

const composerProblems = composerInputProblems(composer);
for (const problem of composerProblems) assert(false, problem);

function replaceLast(source, from, to) {
  const at = source.lastIndexOf(from);
  return at < 0 ? source : source.slice(0, at) + to + source.slice(at + from.length);
}

const composerMutations = [
  ['disable Alt+Enter steering', (source) => source.replace("event.altKey && streaming", '!event.altKey && streaming')],
  ['capture Shift+Enter as send', (source) => replaceLast(source, "event.key === 'Enter' && !event.shiftKey", "event.key === 'Enter'")],
  ['skip guidance dismissal', (source) => source.replace('onDismissSteerDock();', 'onStop();')],
  ['remove paste wiring', (source) => source.replace('onPaste={onPaste}', 'onPaste={undefined}')],
  ['remove attachment shortcut', (source) => source.replace('void onPickAttachments();', 'onSend();')],
  ['remove slash selection', (source) => source.replace('void runSlashHint(popoverIdx);', 'onSend();')],
  ['remove mention selection', (source) => replaceLast(source, 'else pickMention(popoverIdx);', 'else onSend();')],
  ['remove slash result surface', (source) => source.replace('{slashHints.length > 0 && (', '{false && (')],
  ['remove mention result surface', (source) => source.replace('{mentionState && mentionState.results.length > 0 && (', '{false && (')],
];
for (const [label, mutate] of composerMutations) {
  const mutant = mutate(composer);
  assert(mutant !== composer && composerInputProblems(mutant).length > 0, `mutation survived: ${label}`);
}
                                                                               
                                                                                
                                                                               
                                                        
assert(/mode === 'steer' \? <Zap /.test(chat), 'the Steer|Queue toggle must render a Zap glyph in steer mode');
assert(/import \{ ContextMenu, type CtxItem \} from '\.\/ContextMenu'/.test(chat), 'ChatPane must import ContextMenu');
assert(/Steered mid-turn/.test(chat), 'steered user messages must show a badge');

                                                                               
                                                                                
                                                                              
                                      
assert(
  /type PendingSteer = \{ text: string; assistantMessageId\?: string; mode\?: 'note' \| 'redirect' \}/.test(main),
  'PendingSteer must carry a tone mode',
);
assert(
  /const isRedirect = steers\.some\(\(s\) => s\.mode === 'redirect'\)/.test(main),
  'injection must branch framing on the batch tone (redirect wins, else note)',
);
assert(/added a NOTE while you were working/.test(main), 'note framing must exist (added item, not a replacement)');
assert(/honor any answer you just received/.test(main), 'note framing must protect a just-given answer (the ask_user override fix)');
assert(/mode: mode === 'redirect' \? 'redirect' : 'note'/.test(main), 'enqueueSteer must default an absent tone to note');
assert(
  /const \[steerTone, setSteerToneRaw\] = useState<'note' \| 'redirect'>/.test(chat),
  'ChatPane must have a steerTone state',
);
assert(/=== 'redirect' \? 'redirect' : 'note'/.test(chat), 'steerTone must default to note');
assert(/aria-label="Steer tone"/.test(chat), 'ChatPane must render the Note/Redirect tone toggle');
assert(/tone === 'note' \? <StickyNote /.test(chat), 'tone toggle must render a StickyNote glyph for note');

                                                                                  
                                                                                   
                                                                              
                                                                                
assert(
  /Explicit cancel: hand the pending steer back/.test(main),
  'abort path must hand a pending steer back (re-queued -> sends), not drop it',
);
assert(
  /const pendSteers = pendingSteers\.get\(payload\.requestId\);[\s\S]{0,200}safeEmit\('steer', \{ unconsumed: pendSteers\.map/.test(main),
  'abort path must emit the pending steer as unconsumed so the renderer re-queues it',
);
                                                                                          
assert(
  /info\?\.unconsumed\?\.length[\s\S]{0,180}queueDrain\.queueUnconsumedSteers\(sId, reqId, info\.unconsumed\)/.test(chat)
    && /cancelStreamPreservingSteers[\s\S]{0,700}receipt\?\.unconsumed[\s\S]{0,300}queueDrain\.queueUnconsumedSteers/.test(chat),
  'ChatPane must re-queue an unconsumed steer onto the session queue',
);

                                                                                    
                                                                                      
                                                                                
assert(/function armForceFinish\(/.test(main), 'execBash must have a force-finish backstop');
assert(/if \(killGrace \|\| settled\) return;[\s\S]{0,160}finish\(\{ stdout, stderr:/.test(main), 'execBash force-finish must resolve after a grace (no infinite hang)');
assert(/let settled = false;/.test(main) && /if \(settled\) return;\s*\n\s*settled = true;/.test(main), 'execBash must settle exactly once (settled guard)');

if (process.exitCode) {
  console.error('\ncheck-steer-queue: FAILED');
} else {
  console.log(`check-steer-queue: OK (${composerMutations.length} mutations)`);
}
