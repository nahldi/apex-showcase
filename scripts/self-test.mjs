                                
  
                                                                                      
                                                                                     
                                                                                        
                                                                                      
                                                                                          
                                                                              
  
                                       
                                                                                                         
                                                                                                 
                                                                                                            
  
                                                                                      
                                                                                       
                                                                             
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';
import { writeApexTransientOwnershipManifest, removeApexTransientOwnershipManifest } from './lib/apex-owned-transient.mjs';
import { fileURLToPath } from 'node:url';
import { resolveDevArtifact } from './dev-package-artifact.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d; };
const PORT = String(arg('port', '9337'));
const KEEP = !!arg('keep', false);
const FIXTURE = String(arg('fixture', 'default'));
if (!['default', 'context-intelligence'].includes(FIXTURE)) {
  throw new Error(`unknown self-test fixture: ${FIXTURE}`);
}
const OUT = path.join(root, '.apex-artifacts', 'self-test');
const REQUIRED_SHOTS = [
  '01-main-populated',
  '02-second-session',
  '03-participant-popover',
  '04-interrupted-turn-restart',
];
if (FIXTURE === 'context-intelligence') REQUIRED_SHOTS.push('05-context-inspector');
const SCREENSHOT_READINESS_ATTEMPTS = 3;
const SCREENSHOT_READINESS_RETRY_MS = 300;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const INTERRUPTED_PARTIAL = 'SELFTEST_INTERRUPTED_PARTIAL_7F3A: the durable answer tail survived restart.';
const INTERRUPTED_RECEIPT = 'SELFTEST_TOOL_RECEIPT_7F3A: completed before interruption.';
const INTERRUPTED_TOOL_FILE = 'interrupted-receipt-proof-7f3a.txt';
const CONTEXT_SESSION_ID = 'selftest_context_intelligence';
const CONTEXT_HIDDEN_SENTINEL = 'SELFTEST_CONTEXT_HIDDEN_PAYLOAD_91C4';
const DEV_ARTIFACT = resolveDevArtifact(root);
const DEV_EXE = DEV_ARTIFACT.executablePath;

const log = (...a) => console.log('[self-test]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

                                                                                         
                                                                                  
function seedSandbox() {
  const ud = path.join(os.tmpdir(), `apex-smoke-selftest-${Date.now()}`);
  fs.mkdirSync(ud, { recursive: true });
  writeApexTransientOwnershipManifest(ud);
  const now = Date.now();
  const msg = (role, content, dt) => ({ id: 'm_' + Math.random().toString(36).slice(2, 10), role, content, ts: now - dt });
                                                                                   
                                                                              
  const mkSession = (id, title, model, provider, msgs) => ({
    id, cliSessionId: 'cli_' + id, cwd: root, originCwd: root,
    title, titleSource: 'auto', model, provider, effort: 'high',
    permissionMode: 'default', isArchived: false, toolsEnabled: true,
    messages: msgs, createdAt: now - 86400000, updatedAt: now - 60000, lastActivityAt: now - 60000,
  });
  const sessions = [
    mkSession('selftest_a', 'Develop Apex', 'claude-opus-4-8', 'claude', [
      msg('user', 'Add a live token meter to the composer.', 900000),
      msg('assistant', 'Done. The composer now shows a live token meter that updates as you type, using the same clay-ink tokens as the rest of the UI. It reads the model context window and colours calm -> warm -> hot as you approach the limit.', 880000),
      msg('user', 'Nice. Now make the session tabs feel less flat.', 300000),
      msg('assistant', 'The active tab now rests on its own soft shadow plane and every tab lifts a hair on hover, so the bar reads as layered instead of one flat strip.', 280000),
      msg('user', 'Show me the inline `~/.codex` path and a code block.', 200000),
      msg('assistant', 'Inline refs like `~/.codex`, `package.json`, and `useState` now render as small pills, and fenced blocks stay full-width with a working Copy button:\n\n```ts\nconst ok = await copyText(code);\nif (!ok) toast({ body: \'Copy failed\', tone: \'error\' });\n```\n\nThat inline-vs-block split is the react-markdown v9 fix.', 180000),
      msg('user', 'Now audit every modal for dead buttons.', 90000),
                                                                                     
                                                                                
                                                      

      { ...msg('assistant', 'Starting the modal audit. Checked AboutModal, AccountModal, and CommandPalette so far - every button is wired to a real IPC handler. Continuing through the remaining 27 modals now', 80000), error: 'You hit your Claude plan rate limit. Wait for the reset, or switch to a lighter model or effort. This is your account limit, not an Apex bug.', limitInterrupted: true },
                                                                            
                                                                                  
                                                                                 
      { ...msg('user', 'Background work finished. Continue with the next step.', 41000), wakeMarker: true },
      { ...msg('assistant', 'Picked the worker result back up and finished the next release gate.', 40000), autoContinued: true, thinking: 'Mapping the last integration edge and checking the release evidence.', thinkingMs: 38000 },
    ]),
    mkSession('selftest_b', 'Trading terminal', 'gpt-5.5', 'openai', [
      msg('user', 'Scan for oversold large-caps under a 30 RSI.', 120000),
      msg('assistant', 'Scanning the live market for large-cap names with RSI below 30 on the daily. Found 4 candidates; pulling fundamentals now.', 110000),
    ]),
                                                                               
                                                                            
                                                                             
                                                                     
    mkSession('selftest_interrupted', 'Interrupted recovery', 'gpt-5.6-sol', 'openai', [
      msg('user', 'Inspect the checkpoint and keep completed effects intact.', 60000),
      {
        ...msg('assistant', INTERRUPTED_PARTIAL, 50000),
        error: 'Self-test simulated provider disconnect after the completed tool receipt.',
        toolCalls: [{
          id: 'selftest-tool-call-7f3a',
          name: 'read_file',
          input: { path: path.join(root, INTERRUPTED_TOOL_FILE) },
          result: INTERRUPTED_RECEIPT,
          inProgress: false,
          seq: INTERRUPTED_PARTIAL.length,
        }],
        turnCheckpoint: {
          requestId: 'selftest-request-7f3a',
          seq: 2,
          provider: 'openai',
          model: 'gpt-5.6-sol',
          updatedAt: now - 50000,
          receipts: [{
            requestId: 'selftest-request-7f3a',
            toolCallId: 'selftest-tool-call-7f3a',
            toolName: 'read_file',
            result: INTERRUPTED_RECEIPT,
            completedAt: now - 51000,
          }],
          interrupted: {
            status: 'interrupted',
            reason: 'provider-error',
            error: 'Self-test simulated provider disconnect after the completed tool receipt.',
            at: now - 50000,
          },
        },
      },
    ]),
    mkSession(CONTEXT_SESSION_ID, 'Context intelligence', 'gpt-5.6-sol', 'openai', [
      msg('user', 'Show the canonical receipt without leaking hidden payloads.', 45000),
      msg('assistant', 'The Context Inspector exposes hashes, dispositions, lineage, recovery, and deletion status only.', 40000),
    ]),
  ];
                                                                                 
                                                                              
                                                                               
                                                                               
                                                                                 
  sessions[0].primaryName = 'Nova';
  sessions[0].primaryHandle = 'nova';
  sessions[0].participants = [{
    id: 'p_fable1', name: 'Fable', handle: 'fable', provider: 'claude',
    model: 'claude-fable-5', effort: 'high', color: '#f59e0b', active: true,
  }];
  sessions[0].chatMode = 'mention';
  const contextSession = sessions.find((session) => session.id === CONTEXT_SESSION_ID);
  if (contextSession) {
    contextSession.compactionCount = 3;
    contextSession.providerState = {
      openai: {
        threadId: 'selftest-openai-thread-context',
        lastModel: 'gpt-5.6-sol',
        lastTurnId: 'selftest-context-turn-2',
      },
    };
  }
  fs.writeFileSync(path.join(ud, 'store.json'), JSON.stringify({
    sessions,
    activeId: 'selftest_a',
  }, null, 2));
                                                            
  fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ onboardingDismissed: true }, null, 2));
  return ud;
}

async function seedContextIntelligence(ud) {
  if (FIXTURE !== 'context-intelligence') return;
  const { loadFabric, completeIdentity, userIntentInput } = await import('./check-context-conservation.mjs');
  const loaded = await loadFabric();
  try {
    const { ContextFabric } = loaded.module;
    const fabric = await ContextFabric.open({
      directory: path.join(ud, 'context-fabric'),
      sessionId: CONTEXT_SESSION_ID,
      now: () => Date.parse('2026-08-05T07:00:00.000Z'),
    });
    const identity = completeIdentity({
      requestId: 'selftest-context-request-1',
      actorKind: 'user',
      actorId: 'operator',
      accountHash: 'selftest-account-hash',
      threadHash: 'selftest-thread-hash',
    });
    const base = await fabric.append(userIntentInput({
      sourceEventId: 'selftest-context-intent',
      identity,
      goal: 'SELFTEST_CONTEXT_GOAL conserve every eligible atom.',
      constraints: ['SELFTEST_CONTEXT_CONSTRAINT never replay unknown effects.'],
      claims: [
        { key: 'context-mode', value: 'canonical', confidence: 1 },
        { key: 'hidden-fixture', value: CONTEXT_HIDDEN_SENTINEL, confidence: 1 },
        ...Array.from({ length: 36 }, (_, index) => ({
          key: `fixture-fact-${index}`,
          value: `SELFTEST_RECOVERABLE_${index}_${'x'.repeat(220)}`,
          confidence: 0.6,
        })),
      ],
    }));
    const conflict = await fabric.append({
      kind: 'assistant_checkpoint',
      sourceTime: '2026-08-05T06:50:00.000Z',
      requestId: 'selftest-context-request-2',
      identity: completeIdentity({ requestId: 'selftest-context-request-2', attemptId: 'attempt-2' }),
      scope: 'workspace:workspace-alpha/branch:branch-main',
      provenance: { actor: 'assistant', source: 'self-test-context', sourceEventId: 'selftest-context-conflict' },
      data: {
        summary: 'SELFTEST_CONTEXT_CHECKPOINT partial lifecycle state.',
        claims: [{ key: 'context-mode', value: 'shadow-verifying', scope: 'workspace:workspace-alpha/branch:branch-main', confidence: 1 }],
        openLoops: ['SELFTEST_CONTEXT_OPEN_LOOP reconcile the unknown effect.'],
        resolvedLoops: [],
        evidenceRefs: [{ eventId: base.id, contentHash: base.contentHash }],
      },
    });
    await fabric.append({
      kind: 'correction',
      sourceTime: '2026-08-05T06:00:00.000Z',
      requestId: 'selftest-context-correction',
      identity: completeIdentity({ requestId: 'selftest-context-correction', attemptId: 'attempt-3' }),
      supersedes: [base.id],
      provenance: { actor: 'user', source: 'self-test-context', sourceEventId: 'selftest-context-correction' },
      data: {
        targetEventIds: [base.id],
        reason: 'Explicit causal correction.',
        claim: { key: 'context-mode', value: 'verified', scope: 'workspace:workspace-alpha/branch:branch-main', confidence: 1 },
      },
    });
    await fabric.append({
      kind: 'completed_tool_receipt',
      sourceTime: '2026-08-05T06:52:00.000Z',
      requestId: 'selftest-context-tool-request',
      toolCallId: 'selftest-context-tool-call',
      identity: completeIdentity({ requestId: 'selftest-context-tool-request', toolCallId: 'selftest-context-tool-call', actorKind: 'tool', actorId: 'read_file' }),
      provenance: { actor: 'tool', source: 'self-test-context', sourceEventId: 'selftest-context-tool-receipt' },
      data: {
        toolName: 'read_file',
        status: 'completed',
        summary: 'SELFTEST_CONTEXT_TOOL_RECEIPT completed before interruption.',
        resultHash: 'a'.repeat(64),
        toolIdentityHash: 'b'.repeat(64),
      },
    });
    await fabric.append({
      kind: 'terminal_error',
      sourceTime: '2026-08-05T06:53:00.000Z',
      requestId: 'selftest-context-terminal',
      identity: completeIdentity({ requestId: 'selftest-context-terminal', attemptId: 'attempt-2' }),
      provenance: { actor: 'system', source: 'self-test-context', sourceEventId: 'selftest-context-terminal' },
      data: {
        code: 'SELFTEST_CONTEXT_TERMINAL',
        message: 'Provider disconnected after the terminal tool receipt.',
        retryable: true,
        provider: 'openai',
        model: 'gpt-5.6-sol',
      },
    });
                                                                       
                                                                               
                                                                            
    const deliveryIdentity = completeIdentity({
      requestId: 'selftest-context-delivery',
      actorKind: 'user',
      actorId: 'operator',
      accountHash: 'selftest-account-hash',
      threadHash: 'selftest-thread-hash',
    });
    await fabric.append({
      kind: 'provider_cursor',
      sourceTime: '2026-08-05T06:54:00.000Z',
      requestId: 'selftest-context-delivery',
      identity: deliveryIdentity,
      consumer: { ...deliveryIdentity, consumerId: 'selftest-openai-consumer', projectionEpoch: 2 },
      provenance: { actor: 'system', source: 'provider-accepted', provider: 'openai', model: 'gpt-5.6-sol', sourceEventId: 'selftest-context-delivery' },
      data: { provider: 'openai', seq: conflict.seq, opaqueCursorHash: 'c'.repeat(64) },
    });
    await fabric.writeSnapshot();
    await fabric.close();
  } finally {
    await loaded.dispose();
  }
}

                                                                                          
async function cdp(port) {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const list = await (await fetch(`http://localhost:${port}/json`)).json();
      page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
    } catch {                  }
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('dev app CDP page target never appeared on port ' + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const consoleErrors = [];
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws error')); });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const request = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        request.reject(new Error(`CDP ${request.method} failed (${msg.error.code ?? 'unknown'}): ${msg.error.message || 'unknown error'}`));
      } else {
        request.resolve(msg.result);
      }
    }
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
    }
  };
                                                                                
                                                                                
                                                                                   
  const send = (method, params = {}, timeoutMs = 8000) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => {
      if (!pending.has(mid)) return;
      pending.delete(mid);
      reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    pending.set(mid, {
      method,
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    try {
      ws.send(JSON.stringify({ id: mid, method, params }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(mid);
      reject(error);
    }
  });
  await send('Runtime.enable');
  return { send, consoleErrors, close: () => { try { ws.close(); } catch {              } } };
}

async function main() {
  if (!fs.existsSync(DEV_EXE)) { console.error('[self-test] dev exe not found - run `npm run package:dev` first: ' + DEV_EXE); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
                                                                                    
  for (const name of REQUIRED_SHOTS) fs.rmSync(path.join(OUT, name + '.png'), { force: true });
  fs.rmSync(path.join(OUT, 'result.json'), { force: true });
  log(`using ${DEV_ARTIFACT.source} Dev artifact:`, DEV_ARTIFACT.artifactPath);
  const ud = seedSandbox();
  await seedContextIntelligence(ud);
  log('seeded populated sandbox:', ud);
  const child = spawn(DEV_EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], {
    detached: true, stdio: 'ignore',
    env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: ud },
  });
  const childIdentity = await captureProcessIdentity(child.pid);
  if (!childIdentity) throw new Error('could not capture ownership of the self-test process');
    const shots = [];
    const shotMeta = {};
  let errCount = 0;
  try {
    const c = await cdp(PORT);
    await sleep(1500);                                             
    const evalJs = async (expr) => {
      const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      return r?.result?.value;
    };
    const shot = async (name) => {
      let png = null;
      let lastCaptureError = null;
      for (let attempt = 1; attempt <= SCREENSHOT_READINESS_ATTEMPTS; attempt++) {
        try {
          const r = await c.send('Page.captureScreenshot', { format: 'png' });
          if (typeof r?.data !== 'string' || r.data.length === 0) {
            throw new Error('CDP Page.captureScreenshot returned no PNG data');
          }
          const candidate = Buffer.from(r.data, 'base64');
          if (candidate.length < PNG_SIGNATURE.length || !candidate.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
            throw new Error('CDP Page.captureScreenshot returned invalid PNG data');
          }
          png = candidate;
          break;
        } catch (error) {
          lastCaptureError = error instanceof Error ? error : new Error(String(error));
          if (attempt < SCREENSHOT_READINESS_ATTEMPTS) {
            log(`CDP Page.captureScreenshot readiness retry ${attempt}/${SCREENSHOT_READINESS_ATTEMPTS} for ${name}: ${lastCaptureError.message}`);
            await sleep(SCREENSHOT_READINESS_RETRY_MS);
          }
        }
      }
      if (!png) {
        throw new Error(`CDP Page.captureScreenshot failed for ${name} after ${SCREENSHOT_READINESS_ATTEMPTS} readiness attempts: ${lastCaptureError?.message || 'unknown error'}`);
      }
      const p = path.join(OUT, name + '.png');
      fs.writeFileSync(p, png);
      shots.push(name);
      const width = png.length >= 24 ? png.readUInt32BE(16) : 0;
      const height = png.length >= 24 ? png.readUInt32BE(20) : 0;
      shotMeta[name] = { bytes: png.length, width, height };
    };
                                                                                     
                                                                                      
                                                                                    
    for (let i = 0; i < 3; i++) {
      await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27 });
      await sleep(300);
    }
                                                                    
    const populated = await evalJs(`(() => {
      const txt = document.body.innerText || '';
      return { hasSessions: /Develop Apex|Trading terminal/.test(txt),
               hasTranscript: /token meter|oversold|less flat/i.test(txt),
               tabs: [...document.querySelectorAll('[draggable=true]')].length,
               modalOpen: !!document.querySelector('[role=dialog], .modal-overlay, [class*=modal]') };
    })()`);
    await shot('01-main-populated');
                                                                                    
    await evalJs(`(() => { const t=[...document.querySelectorAll('[draggable=true]')].find(x=>/Trading terminal/.test(x.textContent||'')); if(t) t.click(); return true; })()`);
    await sleep(600);
    const secondPopulated = await evalJs(`(() => {
      const txt = document.body.innerText || '';
      return { hasSession: /Trading terminal/.test(txt),
               hasTranscript: /oversold|momentum|paper position/i.test(txt),
               tabs: [...document.querySelectorAll('[draggable=true]')].length,
               modalOpen: !!document.querySelector('[role=dialog], .modal-overlay, [class*=modal]') };
    })()`);
    await shot('02-second-session');
                                                                             
                                                                                  
                                                                               
    await evalJs(`(() => { const t=[...document.querySelectorAll('[draggable=true]')].find(x=>/Develop Apex/.test(x.textContent||'')); if(t) t.click(); return true; })()`);
    await sleep(500);
    await evalJs(`(() => { const chip=[...document.querySelectorAll('[role=toolbar][aria-label="Chatroom participants"] button')].find(b=>/Fable/.test(b.textContent||'')); if(chip) chip.click(); return !!chip; })()`);
    await sleep(450);
    const popover = await evalJs(`(() => {
      const menu = document.querySelector('[role=menu][aria-label^="Options for"]');
      if (!menu) return { found: false, reason: 'popover did not render' };
      const r = menu.getBoundingClientRect();
      return { found: true,
               portaledToBody: menu.parentElement === document.body,
               inViewport: r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth && r.height > 4,
               rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
               viewport: { w: window.innerWidth, h: window.innerHeight } };
    })()`);
    await shot('03-participant-popover');
                                                                               
                                                                                
    const interruptedTabOpened = await evalJs(`(() => {
      const tab = [...document.querySelectorAll('[draggable=true]')]
        .find((node) => /Interrupted recovery/.test(node.textContent || ''));
      if (!tab) return false;
      tab.click();
      return true;
    })()`);
    await sleep(500);
    const completedToolExpanded = await evalJs(`(() => {
      const button = [...document.querySelectorAll('button[aria-expanded]')]
        .find((node) => (node.textContent || '').includes(${JSON.stringify(INTERRUPTED_TOOL_FILE)}));
      if (!button) return false;
      if (button.getAttribute('aria-expanded') !== 'true') button.click();
      return true;
    })()`);
    await sleep(300);
    const interruptedTurnProbe = await evalJs(`(() => {
      const visibleText = (needle) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!(node.nodeValue || '').includes(needle)) continue;
          const el = node.parentElement;
          if (!el) continue;
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
            && rect.width > 0 && rect.height > 0
            && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth) return true;
        }
        return false;
      };
      const resume = [...document.querySelectorAll('button')]
        .find((button) => button.getAttribute('aria-label') === 'Resume this turn'
          && button.textContent?.trim() === 'Resume');
      return {
        tabOpened: ${Boolean(interruptedTabOpened)},
        completedToolExpanded: ${Boolean(completedToolExpanded)},
        partialVisible: visibleText(${JSON.stringify(INTERRUPTED_PARTIAL)}),
        toolReceiptVisible: visibleText(${JSON.stringify(INTERRUPTED_RECEIPT)}),
        resumeVisible: !!resume,
        resumeLabel: resume?.textContent?.trim() || null,
      };
    })()`);
    await shot('04-interrupted-turn-restart');
    const interruptedTurn = {
      partialVisible: interruptedTurnProbe?.partialVisible === true,
      toolReceiptVisible: interruptedTurnProbe?.toolReceiptVisible === true,
      resumeVisible: interruptedTurnProbe?.resumeVisible === true
        && interruptedTurnProbe?.resumeLabel === 'Resume',
    };
    let contextInspector = null;
    if (FIXTURE === 'context-intelligence') {
      const contextTabOpened = await evalJs(`(() => {
        const tab = [...document.querySelectorAll('[draggable=true]')]
          .find((node) => /Context intelligence/.test(node.textContent || ''));
        if (!tab) return false;
        tab.click();
        return true;
      })()`);
      await sleep(500);
      const meterOpened = await evalJs(`(() => {
        const button = document.querySelector('button[aria-label="Context window usage. Click for details"]');
        if (!button) return false;
        button.click();
        return true;
      })()`);
      await sleep(350);
      const inspectorOpened = await evalJs(`(() => {
        const button = [...document.querySelectorAll('button')]
          .find((node) => node.textContent?.trim() === 'Inspect canonical context');
        if (!button) return false;
        button.click();
        return true;
      })()`);
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const state = await evalJs(`document.querySelector('[data-testid="context-inspector"]')?.getAttribute('data-context-status') || null`);
        if (state && state !== 'idle' && state !== 'loading') break;
        await sleep(200);
      }
      contextInspector = await evalJs(`(() => {
        const root = document.querySelector('[data-testid="context-inspector"]');
        const frontier = document.querySelector('[data-testid="context-inspector-frontier"]');
        const partitions = [...document.querySelectorAll('[data-partition]')];
        const deletion = document.querySelector('[data-testid="context-inspector-deletion-replicas"]');
        const bodyText = document.body.innerText || '';
        const rootRect = root?.getBoundingClientRect();
        const frontierRect = frontier?.getBoundingClientRect();
        const partitionRects = partitions.map((node) => {
          const rect = node.getBoundingClientRect();
          return { name: node.getAttribute('data-partition'), width: Math.round(rect.width), height: Math.round(rect.height) };
        });
        return {
          tabOpened: ${Boolean(contextTabOpened)},
          meterOpened: ${Boolean(meterOpened)},
          inspectorOpened: ${Boolean(inspectorOpened)},
          found: !!root,
          payloadSafe: root?.getAttribute('data-payload-safe') === 'metadata-only',
          status: root?.getAttribute('data-context-status') || null,
          rootVisible: !!rootRect && rootRect.width > 400 && rootRect.height > 250,
          frontierVisible: !!frontierRect && frontierRect.width > 150 && frontierRect.height > 60,
          partitions: partitionRects,
          hasFourPartitions: new Set(partitionRects.map((item) => item.name)).size === 4
            && partitionRects.every((item) => item.width > 80 && item.height > 45),
          hasLineage: /Provider and worker lineage/.test(bodyText),
          hasEffects: /Effects and recovery/.test(bodyText),
          hasPoison: /Quarantine and producer isolation/.test(bodyText),
          hasDeletion: /Cutover and deletion replicas/i.test(bodyText),
          hasExternalHonesty: /external unverifiable|Unknowable/i.test(bodyText),
          hasCanonicalFrontier: /Canonical frontier/i.test(bodyText),
          deletionRows: deletion?.children.length || 0,
          // A live populated session CANNOT show replica rows: the kernel
          // fail-closes partial deletion by design, so the only honest
          // deletion state here is the explicit no-active-transaction text.
          // It lives inside a collapsed <details> (innerText excludes that),
          // so read the deletion container's textContent directly. The full
          // deletion lifecycle (replicas, tombstones, external honesty) is
          // proven by check-context-deletion-redaction and
          // check-context-inspector-audit against real receipts.
          deletionHonestyVisible: /No deletion transaction is active/i.test(
            document.querySelector('[data-testid="context-inspector-deletion"]')?.textContent || ''),
          hiddenPayloadAbsent: !bodyText.includes(${JSON.stringify(CONTEXT_HIDDEN_SENTINEL)}),
          transcriptPreserved: /Context Inspector exposes hashes, dispositions, lineage, recovery, and deletion status only/.test(bodyText),
        };
      })()`);
      await shot('05-context-inspector');
      const pixels = shotMeta['05-context-inspector'];
      contextInspector.pixels = pixels;
      contextInspector.pixelProof = pixels?.bytes > 30_000 && pixels?.width >= 900 && pixels?.height >= 600;
    }
    errCount = c.consoleErrors.length;
    const ok = errCount === 0
      && populated?.hasSessions === true
      && populated?.hasTranscript === true
      && Number(populated?.tabs) >= 2
      && populated?.modalOpen === false
      && secondPopulated?.hasSession === true
      && secondPopulated?.hasTranscript === true
      && Number(secondPopulated?.tabs) >= 2
      && secondPopulated?.modalOpen === false
      && popover?.found === true
      && popover?.portaledToBody === true
      && popover?.inViewport === true
      && interruptedTurnProbe?.tabOpened === true
      && interruptedTurnProbe?.completedToolExpanded === true
      && interruptedTurn.partialVisible === true
      && interruptedTurn.toolReceiptVisible === true
      && interruptedTurn.resumeVisible === true
      && (FIXTURE !== 'context-intelligence' || (
        contextInspector?.tabOpened === true
        && contextInspector?.meterOpened === true
        && contextInspector?.inspectorOpened === true
        && contextInspector?.found === true
        && contextInspector?.payloadSafe === true
        && ['ready', 'quarantined', 'floor_failure'].includes(contextInspector?.status)
        && contextInspector?.rootVisible === true
        && contextInspector?.frontierVisible === true
        && contextInspector?.hasFourPartitions === true
        && contextInspector?.hasLineage === true
        && contextInspector?.hasEffects === true
        && contextInspector?.hasPoison === true
        && contextInspector?.hasDeletion === true
        && contextInspector?.hasExternalHonesty === true
        && contextInspector?.hasCanonicalFrontier === true
        && (contextInspector?.deletionRows >= 1 || contextInspector?.deletionHonestyVisible === true)
        && contextInspector?.hiddenPayloadAbsent === true
        && contextInspector?.transcriptPreserved === true
        && contextInspector?.pixelProof === true
      ))
      && REQUIRED_SHOTS.every((name) => shots.includes(name));
    const summary = { ok, fixture: FIXTURE, port: PORT, devArtifact: { source: DEV_ARTIFACT.source, path: DEV_ARTIFACT.artifactPath }, sandbox: ud, populated, secondPopulated, popover, interruptedTurn, interruptedTurnProbe, contextInspector, shots, shotMeta, errorCount: errCount, errors: c.consoleErrors.slice(0, 10), outDir: OUT };
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    c.close();
    if (!KEEP) {
      await killOwnedProcessTree(childIdentity);
      try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
      removeApexTransientOwnershipManifest(ud);
    } else {
      log('--keep: owned dev app intentionally left running on port', PORT);
    }
    process.exit(summary.ok ? 0 : 1);
  } catch (e) {
    console.error('[self-test] FAILED:', e instanceof Error ? e.message : String(e));
    if (!KEEP) {
      await killOwnedProcessTree(childIdentity);
      try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
      removeApexTransientOwnershipManifest(ud);
    }
    process.exit(2);
  }
}

main();
