                                                                             
  
                                                                               
                                                                                
                                                                                 
                                                                                  
                                                                            
                                                                   
  
                                        
                                                                                          
                                                                                 
                                                                                   
                                                                          
                                                                                   
                                                                                 
                                                                                
  
                                           
import fs from 'node:fs';
import ts from 'typescript';

const HELPER = 'src/components/chat/attachmentResult.ts';
const PANE = 'src/components/ChatPane.tsx';
const fail = (m) => { throw new Error(`check-attachment-contract: ${m}`); };

const helperSource = fs.readFileSync(HELPER, 'utf8');
const paneSource = fs.readFileSync(PANE, 'utf8');

const parse = (text, file, tsx) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

                                                                              
                                                     
                                                                              

function loadHelper(text) {
  const stripped = text.replace(/^import\s+type[^;]*;$/gm, '');
  const js = ts.transpileModule(
    `${stripped}\nmodule.exports = { readAttachmentOutcome, isAttachment, attachmentOrReason };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: 'ar.ts' },
  ).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}

const REAL_IMAGE = { type: 'image', name: 'clipboard-1.png', mediaType: 'image/png', data: 'AAAA', size: 1234 };
const OVERSIZE_LEGACY = { error: 'clipboard image too large (6291456 bytes > 4194304)' };

                                                        
function assertBehaviour(text) {
  const h = loadHelper(text);

                                   
  const ok = h.readAttachmentOutcome(REAL_IMAGE);
  if (ok.kind !== 'ok') fail(`a valid Attachment must be accepted, got ${JSON.stringify(ok)}`);
  if (ok.attachment !== REAL_IMAGE) fail('the accepted outcome must carry the original attachment object');

                                                                              
  for (const empty of [null, undefined]) {
    const out = h.readAttachmentOutcome(empty);
    if (out.kind !== 'empty') fail(`${String(empty)} must map to kind:'empty', got ${JSON.stringify(out)}`);
  }

                                                                            
  const legacy = h.readAttachmentOutcome(OVERSIZE_LEGACY);
  if (legacy.kind !== 'error') fail(`{error} must be rejected, got ${JSON.stringify(legacy)}`);
  if (!/6\.0 MB/.test(legacy.reason)) fail(`oversize reason must state the ACTUAL size, got: ${legacy.reason}`);
  if (!/4\.0 MB/.test(legacy.reason)) fail(`oversize reason must state the LIMIT, got: ${legacy.reason}`);

                                                                               
                                                                  
  const typed = h.readAttachmentOutcome({ ok: false, error: 'clipboard image too large', size: 6291456, limit: 4194304 });
  if (typed.kind !== 'error') fail(`{ok:false} must be rejected, got ${JSON.stringify(typed)}`);
  if (!/6\.0 MB/.test(typed.reason) || !/4\.0 MB/.test(typed.reason)) {
    fail(`typed oversize reason must state size + limit, got: ${typed.reason}`);
  }

                                                          
  const wrapped = h.readAttachmentOutcome({ ok: true, attachment: REAL_IMAGE });
  if (wrapped.kind !== 'ok' || wrapped.attachment !== REAL_IMAGE) {
    fail(`{ok:true,attachment} must unwrap, got ${JSON.stringify(wrapped)}`);
  }

                                                                
  const junk = [
    {},                                                             
    { error: 'boom' },                                               
    { error: new Error('boom') },                                           
    { type: 'image' },                                                     
    { type: 'image', name: 'a.png' },                               
    { type: 'image', name: '', size: 1 },                         
    { type: 'sqlite', name: 'a.db', size: 1 },                                
    { type: 'image', name: 'a.png', size: 'big' },                      
    { type: 'image', name: 'a.png', size: NaN },                       
    'a string',
    42,
    true,
    { ok: false },                                                               
    { ok: true },                                                                
  ];
  for (const bad of junk) {
    const out = h.readAttachmentOutcome(bad);
    if (out.kind === 'ok') fail(`junk accepted as an attachment: ${JSON.stringify(bad)}`);
    if (out.kind === 'error' && (typeof out.reason !== 'string' || !out.reason)) {
      fail(`a rejection must carry a non-empty reason: ${JSON.stringify(bad)}`);
    }
  }

                                                                                  
                                           
  const both = h.readAttachmentOutcome({ error: 'too large', type: 'image', name: 'x.png', size: 9 });
  if (both.kind !== 'error') fail('a result carrying an error must lose to failure, not be accepted');

                                                        
  const conv = h.attachmentOrReason(OVERSIZE_LEGACY);
  if (conv.attachment !== null) fail('attachmentOrReason must not hand back a failure object as an attachment');
  if (!conv.reason) fail('attachmentOrReason must hand back a reason on failure');
  const convEmpty = h.attachmentOrReason(null);
  if (convEmpty.attachment !== null || convEmpty.reason !== null) fail('empty must be attachment:null + reason:null');
}

assertBehaviour(helperSource);

                                                                                   
const helperMutants = [
  {
    label: 'accept anything truthy as an attachment (the original API-04 bug)',
    from: 'if (isAttachment(res)) return { kind: \'ok\', attachment: res };',
    to: 'return { kind: \'ok\', attachment: res as Attachment };',
  },
  {
    label: 'drop the size field check',
    from: "  if (typeof v.size !== 'number' || !Number.isFinite(v.size)) return false;",
    to: '',
  },
  {
    label: 'drop the type-union check',
    from: "  if (typeof v.type !== 'string' || !ATTACHMENT_TYPES.has(v.type)) return false;",
    to: '',
  },
  {
    label: 'stop reporting the actual size + limit on an oversize failure',
    from: '    return `Image too large to attach — ${bytes(actual)} exceeds the ${bytes(limit)} clipboard limit. Save it to a file and attach the file instead.`;',
    to: '    return \'Image too large.\';',
  },
  {
    label: 'stop parsing the legacy message for size + limit',
    from: '    const m = raw.match(/(\\d{3,})\\s*bytes?\\s*>\\s*(\\d{3,})/);',
    to: '    const m = null;',
  },
  {
    label: 'silently swallow a typed {ok:false} failure instead of reporting it',
    from: "    const raw = failureMessage(res) || 'Could not read that attachment.';\n    return { kind: 'error', reason: describeFailure(res, raw) };",
    to: "    return { kind: 'empty' };",
  },
  {
    label: 'let an error-bearing payload through when it also looks attachment-ish',
    from: '  if (raw !== null) {',
    to: '  if (raw !== null && !isAttachment(res)) {',
  },
  {
    label: 'treat a missing/null IPC result as a valid attachment',
    from: "  if (res === null || res === undefined) return { kind: 'empty' };",
    to: "  if (res === null || res === undefined) return { kind: 'ok', attachment: res as any };",
  },
];

for (const mutant of helperMutants) {
  if (!helperSource.includes(mutant.from)) fail(`mutation setup failed: ${JSON.stringify(mutant.from.slice(0, 60))} not in ${HELPER}`);
  const mutated = helperSource.replace(mutant.from, mutant.to);
  if (mutated === helperSource) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try { assertBehaviour(mutated); } catch (err) { caught = err; }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
}

                                                                              
                                      
                                                                              

const IPC_READS = [
  { object: 'attachment', method: 'read' },
  { object: 'clipboard', method: 'readImage' },
];

                                                                                   
function assertCallSites(text) {
  const sf = parse(text, PANE, true);
  const sites = [];

  const walk = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const objText = node.expression.expression.getText(sf);
      const match = IPC_READS.find((r) => r.method === method && objText.endsWith(`.${r.object}`));
      if (match) sites.push(node);
    }
    node.forEachChild(walk);
  };
  walk(sf);

  if (sites.length === 0) fail(`no attachment IPC read call sites found in ${PANE} — did the API move?`);

  for (const call of sites) {
                                                                               
                                                  
    let cur = call.parent;
    while (cur && (ts.isAwaitExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur))) cur = cur.parent;
    const wrapped =
      cur &&
      ts.isCallExpression(cur) &&
      /(^|\.)readAttachmentOutcome$|(^|\.)attachmentOrReason$/.test(cur.expression.getText(sf));
    if (!wrapped) {
      const line = sf.getLineAndCharacterOfPosition(call.getStart(sf)).line + 1;
      fail(
        `${PANE}:${line} — \`${call.getText(sf).replace(/\s+/g, ' ').slice(0, 60)}\` result is used without ` +
          'readAttachmentOutcome(); a raw IPC attachment result must never be trusted on truthiness',
      );
    }
  }

                                                                               
                                       
  if (!/from '\.\/chat\/attachmentResult'/.test(text)) fail(`${PANE} must import the shared attachmentResult contract`);
  return sites.length;
}

const siteCount = assertCallSites(paneSource);

                               
const paneMutants = [
  {
    label: 'paste re-trusts the raw clipboard result',
    from: 'imgOutcome = readAttachmentOutcome(await window.api.clipboard.readImage());',
    to: 'imgOutcome = { kind: \'ok\', attachment: (await window.api.clipboard.readImage())! };',
  },
  {
    label: 'drop re-trusts the raw attachment read',
    from: 'const outcome = readAttachmentOutcome(await window.api.attachment.read(fp));\n        if (outcome.kind === \'ok\') out.push(outcome.attachment);',
    to: 'const outcome = await window.api.attachment.read(fp);\n        if (outcome) out.push(outcome as any);',
  },
];

for (const mutant of paneMutants) {
  if (!paneSource.includes(mutant.from)) fail(`mutation setup failed: ${JSON.stringify(mutant.from.slice(0, 60))} not in ${PANE}`);
  const mutated = paneSource.replace(mutant.from, mutant.to);
  let caught = null;
  try { assertCallSites(mutated); } catch (err) { caught = err; }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
}

                                                                              
                                                                 
                                                                              
{
  const sf = parse(paneSource, PANE, true);
  let onPaste = null;
  let onDrop = null;
  const walk = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      if (node.name.text === 'onPaste') onPaste = node;
      if (node.name.text === 'onDrop') onDrop = node;
    }
    node.forEachChild(walk);
  };
  walk(sf);
  if (!onPaste) fail(`onPaste not found in ${PANE}`);
  if (!onDrop) fail(`onDrop not found in ${PANE}`);
  for (const [name, fn] of [['onPaste', onPaste], ['onDrop', onDrop]]) {
    const body = fn.getText(sf);
    if (!/tone:\s*'error'/.test(body)) fail(`${name} must surface an honest error toast when an attachment fails`);
    if (/catch\s*\{\s*\}/.test(body)) fail(`${name} still has an empty catch — an attachment failure must never be swallowed`);
  }
}

console.log('check-attachment-contract: OK');
console.log(`  behaviour: ${HELPER} rejects {error}, {ok:false}, Error-valued and partial shapes; oversize reason names size + limit`);
console.log(`  behaviour mutations killed: ${helperMutants.length}`);
console.log(`  call sites: ${siteCount} attachment IPC reads in ${PANE}, all routed through readAttachmentOutcome`);
console.log(`  call-site mutations killed: ${paneMutants.length}`);
console.log('  no-swallow: onPaste + onDrop both surface an error toast and hold no empty catch');
