import fs from 'node:fs';
import ts from 'typescript';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const files = {
  prompt: read('src/components/PromptProvider.tsx'),
  modal: read('src/components/Modal.tsx'),
  editor: read('src/components/CodeEditorPane.tsx'),
  mobile: read('src/components/MobilePortalButton.tsx'),
  settings: read('src/components/SettingsPage.tsx'),
  sideChat: read('src/components/chat/SideChat.tsx'),
  clipboard: read('src/lib/clipboard.ts'),
  app: read('src/App.tsx'),
  browser: read('src/components/BrowserPane.tsx'),
  elxrPanel: read('src/components/ElxrControlPanel.tsx'),
  elxrView: read('src/components/elxr/ElxrView.tsx'),
  vantage: read('src/components/vantage/VantageView.tsx'),
  terminal: read('src/components/TerminalModal.tsx'),
};

const failures = [];
const need = (source, pattern, message) => {
  if (!(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern))) failures.push(message);
};
const before = (source, first, second, message) => {
  const a = source.indexOf(first);
  const b = source.indexOf(second);
  if (a < 0 || b < 0 || a >= b) failures.push(message);
};

                                                                             
                                                                           
need(files.prompt, /interface PendingPrompt\s*\{[\s\S]{0,100}?id:\s*number;/, 'prompt items need stable identities');
need(files.prompt, /settlingIdRef\.current\s*===\s*expectedId/, 'prompt settlement needs a same-item busy gate');
need(files.prompt, /head\.id\s*!==\s*expectedId/, 'prompt settlement must reject a stale queued-item identity');
need(files.prompt, /readyId\s*!==\s*pending\.id/, 'prompt controls must stay disabled until the rendered item is ready');
need(files.prompt, /close\(pending\.id,/g, 'prompt close vectors must pass the rendered item identity');

                                                 
need(files.modal, /modalStack/, 'Modal needs a shared open-instance stack');
need(files.modal, /modalStack\[modalStack\.length\s*-\s*1\]\s*!==\s*modalTokenRef\.current/, 'Modal Escape must check top-stack ownership');
need(files.modal, /stopImmediatePropagation\(\)/, 'top Modal must stop the handled Escape from reaching lower overlays');
need(files.modal, /modalStack\.splice\(/, 'Modal stack entries must be removed on teardown');

                                                                    
const editorSave = files.editor.slice(
  files.editor.indexOf('async function save()'),
  files.editor.indexOf('async function deleteFile('),
);
const editorDelete = files.editor.slice(
  files.editor.indexOf('async function deleteFile('),
  files.editor.indexOf('function parentDir('),
);
need(files.editor, /const\s+writeConfirmed\s*=\s*await\s+window\.api\.workspace\.writeFile/, 'editor save must capture the write receipt');
need(files.editor, /if\s*\(!writeConfirmed\)/, 'editor save must reject a false write receipt');
before(editorSave, 'if (!writeConfirmed)', 'dirty: false', 'editor must validate the write before clearing dirty state');
need(files.editor, /const\s+deleteConfirmed\s*=\s*await\s+window\.api\.workspace\.delete/, 'editor delete must capture the delete receipt');
need(files.editor, /if\s*\(!deleteConfirmed\)/, 'editor delete must reject a false delete receipt');
before(editorDelete, 'if (!deleteConfirmed)', 'setTabs((c) => c.filter', 'editor must validate deletion before removing the tab');
need(files.editor, /mutationError/, 'editor mutation failures need a visible state');

                                                                   
need(files.mobile, /refreshGenerationRef/, 'mobile refresh needs stale-generation protection');
need(files.mobile, /enabled:\s*info\.status\s*===\s*'live'\s*\|\|\s*info\.status\s*===\s*'connecting'/, 'mobile status events must keep status and enabled consistent');
need(files.mobile, /const\s+receipt\s*=\s*await\s+window\.api\.mobilePortal\.signOut\(\);[\s\S]{0,160}?if\s*\(!receipt\.ok\)/, 'mobile sign-out must reject a false receipt');
need(files.mobile, /const\s+receipt\s*=\s*await\s+window\.api\.mobilePortal\.save\(patch as any\);[\s\S]{0,160}?if\s*\(!receipt\.ok\)/, 'mobile preference save must reject a false receipt');
need(files.mobile, /preferenceWriteRef/, 'mobile preference save needs an in-flight identity gate');
need(files.mobile, /setCfg\(\(current\)\s*=>\s*\(\{\s*\.\.\.current,\s*\.\.\.previousValues\s*\}\)\)/, 'mobile preference rollback must preserve newer authoritative status fields');

                                                                          
need(files.settings, /function\s+requireSavedReceipt\(/, 'settings need one false-receipt assertion helper');
for (const label of [
  'setContentProtection',
  'setIncognitoMode',
  'historyEnabled',
  'toolsEnabledDefault',
  'autoScreenshotOnNavigate',
  'sandboxMode',
  'cancelStreamOnSessionSwitch',
]) {
  need(files.settings, new RegExp(`requireSavedReceipt\\([\\s\\S]{0,220}?${label}|${label}[\\s\\S]{0,220}?requireSavedReceipt\\(`), `settings false receipt is not guarded for ${label}`);
}
need(files.settings, /privacyErr/, 'privacy failures need a visible error state');
need(files.settings, /privacyWriteRef/, 'privacy writes need an identity and busy gate');
need(files.settings, /capabilityWriteRef/, 'capability writes need an identity and busy gate');

                                                                               
need(files.sideChat, /reqRef\.current\)/, 'side chat ask needs an in-flight identity gate');
need(files.sideChat, /function\s+finishRequest\(/, 'side chat needs one identity-bound settlement path');
need(files.sideChat, /if\s*\(!receipt\.ok\)/, 'side chat must handle a resolved-false start receipt');
need(files.sideChat, /receipt\.error\s*\|\|/, 'side chat must show the exact refusal when supplied');

                                                             
need(files.clipboard, /const\s+written\s*=\s*await\s+api\.clipboard\.writeText\(s\)/, 'clipboard helper must capture the IPC receipt');
need(files.clipboard, /if\s*\(written\s*===\s*true\)\s*return\s+true/, 'clipboard helper must require a confirmed IPC write');
need(files.app, /import\s*\{\s*copyText\s*\}\s*from\s*['"]\.\/lib\/clipboard['"]/, 'App remote URL copy must use the truthful clipboard helper');
need(files.app, /copyText\(m\.sessionUrl\)[\s\S]{0,500}?copied\s*\?/, 'App copy toast must branch on the clipboard receipt');

async function exerciseClipboardHelper() {
  const js = ts.transpileModule(files.clipboard, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(js).toString('base64')}#renderer-failure-truth`;
  const { copyText } = await import(moduleUrl);
  const saved = new Map();
  for (const key of ['window', 'navigator', 'document']) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const install = (key, value) => Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value,
  });
  let navigatorCalls = 0;
  const run = async ({ ipc, navigatorResult, execResult }) => {
    navigatorCalls = 0;
    let appended = 0;
    let removed = 0;
    let restored = 0;
    install('window', { api: { clipboard: { writeText: async () => {
      if (ipc instanceof Error) throw ipc;
      return ipc;
    } } } });
    install('navigator', { clipboard: { writeText: async () => {
      navigatorCalls += 1;
      if (navigatorResult instanceof Error) throw navigatorResult;
    } } });
    const textarea = {
      setAttribute() {},
      style: {},
      focus() {},
      select() {},
      value: '',
    };
    install('document', {
      activeElement: { focus() { restored += 1; } },
      body: {
        appendChild() { appended += 1; },
        removeChild() { removed += 1; },
      },
      createElement: () => textarea,
      execCommand: () => {
        if (execResult instanceof Error) throw execResult;
        return execResult;
      },
    });
    const result = await copyText('receipt-probe');
    return { result, appended, removed, restored };
  };
  try {
    if ((await run({ ipc: false, navigatorResult: new Error('denied'), execResult: false })).result) {
      failures.push('real clipboard helper claimed success after every write path returned false or rejected');
    }
    if (!(await run({ ipc: false, navigatorResult: undefined, execResult: false })).result) {
      failures.push('real clipboard helper did not use the browser fallback after false IPC');
    }
    if (!(await run({ ipc: true, navigatorResult: new Error('must not run'), execResult: false })).result || navigatorCalls !== 0) {
      failures.push('real clipboard helper did not stop after a confirmed IPC write');
    }
    if ((await run({ ipc: new Error('ipc down'), navigatorResult: new Error('denied'), execResult: false })).result) {
      failures.push('real clipboard helper claimed success after rejected IPC and fallbacks');
    }
    const thrownLegacy = await run({
      ipc: false,
      navigatorResult: new Error('denied'),
      execResult: new Error('legacy copy failed'),
    });
    if (thrownLegacy.result || thrownLegacy.appended !== 1 || thrownLegacy.removed !== 1 || thrownLegacy.restored !== 1) {
      failures.push('real clipboard helper did not remove its textarea and restore focus after legacy copy threw');
    }
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

await exerciseClipboardHelper();

                                                                            
need(files.browser, /runDownloadAction/, 'downloads shelf needs one receipt-aware action path');
need(files.browser, /if\s*\(!receipt\.ok\)/, 'downloads shelf must reject false action receipts');
need(files.browser, /actionErr/, 'downloads shelf must display action errors');
for (const verb of ['open', 'reveal', 'cancel']) {
  need(files.browser, new RegExp(`runDownloadAction\\([\\s\\S]{0,180}?downloads\\.${verb}\\(`), `download ${verb} must use the receipt-aware action path`);
}

function needSerializedPoller(source, label, prefixes, generation) {
  need(source, `${generation}Ref`, `${label} needs a lifecycle generation`);
  need(source, new RegExp(`${generation}Ref\\.current\\s*\\+=\\s*1`), `${label} must invalidate stale work during lifecycle changes`);
  for (const prefix of prefixes) {
    need(source, `${prefix}InFlightRef`, `${label} ${prefix} poll needs one in-flight promise`);
    need(source, `${prefix}QueuedRef`, `${label} ${prefix} poll needs trailing refresh coalescing`);
    need(source, new RegExp(`if\\s*\\(${prefix}InFlightRef\\.current\\)`), `${label} ${prefix} poll must join an in-flight request`);
    need(source, new RegExp(`${prefix}InFlightRef\\.current\\s*=\\s*task`), `${label} ${prefix} poll must publish its owned promise`);
  }
  need(source, /clearInterval\(/, `${label} must clear its timer on teardown`);
}

function needRequestInvalidation(source, label, functionName, prefix, requestRef) {
  need(
    source,
    new RegExp(`const\\s+${functionName}\\s*=\\s*useCallback\\([\\s\\S]{0,180}?${requestRef}\\.current\\s*\\+=\\s*1[\\s\\S]{0,180}?if\\s*\\(${prefix}InFlightRef\\.current\\)`),
    `${label} must invalidate the active receipt before joining its in-flight request`,
  );
}

needSerializedPoller(files.elxrPanel, 'ELXR control panel', ['refresh'], 'refreshGeneration');
needSerializedPoller(files.elxrView, 'ELXR view', ['refresh'], 'refreshGeneration');
needSerializedPoller(files.terminal, 'Terminal modal', ['refresh'], 'refreshGeneration');
needSerializedPoller(files.vantage, 'VANTAGE view', ['load', 'desk'], 'pollGeneration');
needRequestInvalidation(files.elxrPanel, 'ELXR control panel refresh', 'refresh', 'refresh', 'refreshGenerationRef');
needRequestInvalidation(files.elxrView, 'ELXR view refresh', 'refresh', 'refresh', 'refreshGenerationRef');
needRequestInvalidation(files.terminal, 'Terminal modal refresh', 'refresh', 'refresh', 'refreshGenerationRef');
needRequestInvalidation(files.vantage, 'VANTAGE portfolio refresh', 'load', 'load', 'loadRequestRef');
needRequestInvalidation(files.vantage, 'VANTAGE desk refresh', 'loadDesk', 'desk', 'deskRequestRef');

if (failures.length) {
  console.error(`check-renderer-failure-truth: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('check-renderer-failure-truth: PASS');
