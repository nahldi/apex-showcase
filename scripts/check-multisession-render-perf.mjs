                                                                          
                                                                               
                                                                               
                                                                                 
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

async function staticGuard() {
  const chat = rd('src/components/ChatPane.tsx');
  const sessions = rd('src/stores/sessions.ts');
  const helperSource = rd('src/lib/transcriptWindow.ts');
  const fails = [];
  const need = (condition, message) => { if (!condition) fails.push(message); };

  need(/import \{[^}]*sessionOneEqual[^}]*useSessions[^}]*\} from '\.\.\/stores\/sessions'/.test(chat),
    'ChatPane must import the content-churn-immune sessionOneEqual selector');
  need(/function chatPaneSessionEqual[\s\S]{0,420}sessionOneEqual\(a, b\)/.test(chat) &&
       /const session = useSessions\([\s\S]{0,180}chatPaneSessionEqual\);/.test(chat),
    'ChatPane shell must select metadata through the sessionOneEqual comparator');
  need(!/const session = useSessions\(\(s\) => s\.sessions\.find\(\(x\) => x\.id === targetId\)\);/.test(chat),
    'ChatPane shell must not subscribe to the whole changing session object');
  need(/const MemoizedChatPaneShell = memo\(ChatPaneShell\)/.test(chat) &&
       /export function ChatPane\(props: Props\)[\s\S]{0,1200}<MemoizedChatPaneShell/.test(chat),
    'the large shell must stay memoized behind a small stable-callback adapter');
  need(/const liveMessages = useSessions\([\s\S]{0,220}sessionId[\s\S]{0,100}\) \?\? EMPTY_MESSAGES/.test(chat),
    'MessageList must own the narrow live-message subscription');
  need(/import \{ buildOffsets, computeTranscriptWindow, MAX_MOUNTED_ROWS, WINDOW_THRESHOLD \} from '\.\.\/lib\/transcriptWindow'/.test(chat),
    'ChatPane must use the bounded variable-height transcript window');
  need(/const shouldWindow = virtualize \|\| messages\.length > WINDOW_THRESHOLD/.test(chat),
    'transcripts over the shared threshold must auto-enable windowing');
  need(/messages\.slice\(windowed\.start, windowed\.end\)/.test(chat)
       && /windowed\.topSpacer > 0/.test(chat)
       && /windowed\.bottomSpacer > 0/.test(chat),
    'windowing must mount only the computed slice with top and bottom spacers');
  need(/maxMounted: MAX_MOUNTED_ROWS/.test(chat),
    'concurrent panes must preserve the hard mounted-row cap');
  need(/const \[followLatest, setFollowLatest\] = useState\(true\)/.test(chat)
       && /followLatest=\{followLatest\}/.test(chat),
    'the exact bottom-follow contract must reach MessageList as an explicit boolean');
  need(/const forceIndex = forceMessageId[\s\S]{0,160}: followLatest && ids\.length > 0[\s\S]{0,80}: -1;/.test(chat),
    'bottom-follow must force the newest row while scrolled-up mode leaves the historical window unforced');
  need(/export const WINDOW_THRESHOLD = 40;/.test(helperSource)
       && /export const MAX_MOUNTED_ROWS = 64;/.test(helperSource),
    'shared transcript window thresholds must remain 40/64');
  need(/appendToMessage\(sessionId, messageId, chunk\)[\s\S]*?schedulePersist\(true\);[\s\S]*?resetMessageStream/.test(sessions) &&
       /appendThinking\(sessionId, messageId, chunk\)[\s\S]*?schedulePersist\(true\);[\s\S]*?setMessageAttachments/.test(sessions),
    'stream content and thinking must stay on the slow coalesced persistence tier');
  need(/function waitForRendererIdle\([\s\S]{0,900}requestIdleCallback/.test(sessions),
    'persist serialization/IPC must wait for renderer idle time');
  need(/const pipeline = \(async \(\) => \{[\s\S]{0,180}waitForRendererIdle\(\)[\s\S]{0,180}flushPersist\(\)/.test(sessions),
    'the coalesced persist pipeline must idle-schedule before snapshot IPC');
  need(/const messages = sess\.messages\.slice\(\);[\s\S]{0,800}sessions\[si\] = \{ \.\.\.sess, messages \};/.test(sessions),
    'per-token appends must preserve sibling session/message references');

  if (fails.length) {
    console.error('check-multisession-render-perf: FAIL');
    for (const fail of fails) console.error('  - ' + fail);
    process.exitCode = 1;
    return false;
  }
  console.log('check-multisession-render-perf: OK');
  return true;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function boundedFetchJson(url, timeoutMs = 3_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`CDP discovery returned HTTP ${response.status}`);
  return response.json();
}

function killSpawnedTreeWithoutIdentity(spawned, label) {
  if (!spawned?.pid || spawned.exitCode !== null || spawned.signalCode !== null) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/PID', String(spawned.pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    });
    let stillAlive = true;
    try { process.kill(spawned.pid, 0); } catch { stillAlive = false; }
    if (result.error || (result.status !== 0 && stillAlive)) {
      throw new Error(`${label} fallback tree cleanup failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    }
    return;
  }
  try { process.kill(-spawned.pid, 'SIGKILL'); }
  catch (error) {
    let stillAlive = true;
    try { process.kill(spawned.pid, 0); } catch { stillAlive = false; }
    if (stillAlive) throw new Error(`${label} fallback process-group cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function cdp(port) {
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    try {
      const pages = await boundedFetchJson(`http://127.0.0.1:${port}/json`);
      page = pages.find((p) => p.type === 'page' && p.url.includes('index.html'));
    } catch {}
    if (!page) await sleep(300);
  }
  if (!page) throw new Error(`CDP page did not appear on ${port}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('CDP websocket open timed out'));
    }, 10_000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP websocket failed')); };
  });
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); }
    catch { rejectPending('CDP websocket emitted malformed JSON'); return; }
    const done = pending.get(msg.id);
    if (done) {
      pending.delete(msg.id);
      clearTimeout(done.timer);
      if (msg.error) done.reject(new Error(msg.error.message || 'CDP command failed'));
      else done.resolve(msg.result);
    }
  };
  const rejectPending = (message) => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(message));
    }
    pending.clear();
  };
  ws.onclose = () => rejectPending('CDP websocket closed');
  const send = (method, params = {}, timeoutMs = 15_000) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try { ws.send(JSON.stringify({ id, method, params })); }
    catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
  await send('Runtime.enable');
  return {
    send,
    close: () => {
      rejectPending('CDP client closed');
      try { ws.close(); } catch {}
    },
  };
}

async function measure() {
  const exe = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');
  if (!existsSync(exe)) throw new Error('dev package missing; run npm run package:dev first');
  const userData = mkdtempSync(path.join(os.tmpdir(), 'apex-render-perf-'));
  const now = Date.now();
  const ids = ['perf_a', 'perf_b', 'perf_c'];
  const sessions = ids.map((id, index) => ({
    id,
    cliSessionId: `cli_${id}`,
    cwd: root,
    originCwd: root,
    title: `Perf ${index + 1}`,
    titleSource: 'auto',
    model: 'gpt-5.6-sol',
    provider: 'openai',
    effort: 'high',
    permissionMode: 'default',
    isArchived: false,
    toolsEnabled: true,
    messages: Array.from({ length: 45 }, (_, messageIndex) => ({
      id: `seed_${id}_${messageIndex}`,
      role: messageIndex % 2 === 0 ? 'user' : 'assistant',
      content: `benchmark seed ${messageIndex}`,
      ts: now - 1000 + messageIndex,
    })),
    createdAt: now - 2000,
    updatedAt: now - 1000,
    lastActivityAt: now - 1000,
  }));
  const chatTree = {
    kind: 'split', dir: 'horizontal', ratio: 0.5,
    a: { kind: 'leaf', sessionId: ids[0] },
    b: {
      kind: 'split', dir: 'vertical', ratio: 0.5,
      a: { kind: 'leaf', sessionId: ids[1] },
      b: { kind: 'leaf', sessionId: ids[2] },
    },
  };
  let child = null;
  let childIdentity = null;
  let client = null;
  try {
    mkdirSync(userData, { recursive: true });
    writeFileSync(path.join(userData, 'store.json'), JSON.stringify({ sessions, activeId: ids[0] }));
    writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
      onboardingDismissed: true,
      layout: {
        hSplit: 0.62, vSplit: 0.55,
        browserVisible: false, codeVisible: false, chatVisible: true, scratchpadVisible: false,
        leftRailExpanded: false, immersive: false,
        paneSlots: { left: 'none', topRight: 'none', bottomRight: 'chat' },
        chatTree,
      },
    }));
    const port = String(9460 + Math.floor(Math.random() * 200));
    child = spawn(exe, [
      `--remote-debugging-port=${port}`,
      '--no-first-run',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ], {
      detached: process.platform !== 'win32',
      stdio: 'ignore',
      env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: userData },
    });
    childIdentity = await captureProcessIdentity(child.pid);
    if (!childIdentity) {
      killSpawnedTreeWithoutIdentity(child, 'renderer benchmark process');
      throw new Error('could not capture ownership of the renderer benchmark process; spawned tree was reaped');
    }
    client = await cdp(port);
    const evalJs = async (expression) => {
      const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text || 'runtime evaluation failed');
      return result?.result?.value;
    };
    await evalJs(`localStorage.setItem('apex.debug.chatPanePerf','1'); location.reload(); true`);
    client.close();
    client = null;
    await sleep(1200);
    client = await cdp(port);
    await sleep(1200);
    const paneCount = await evalJs(`document.querySelectorAll('[data-apex-chat-pane]').length`);
    const baseline = await evalJs(`window.__apexRunChatPanePerf?.({sessionIds:${JSON.stringify(ids)},durationMs:1200,mode:'baseline'})`);
    const optimized = await evalJs(`window.__apexRunChatPanePerf?.({sessionIds:${JSON.stringify(ids)},durationMs:1200,mode:'optimized'})`);
    if (!baseline || !optimized) throw new Error('ChatPane perf probe was not installed');
    const windowing = await evalJs(`(() => {
      const panes = [...document.querySelectorAll('[data-transcript-windowed="true"]')];
      return {
        windowedPanes: panes.length,
        mountedRowsByPane: panes.map((pane) => pane.querySelectorAll('[data-mid]').length),
        liveTailMounted: ${JSON.stringify(ids)}.every(id => !!document.querySelector('[data-mid="__apex_perf_' + id + '"]')),
      };
    })()`);
                                                                            
                                                                               
                                                                                 
                                                         
    const losslessBaseline = baseline.storedContentLengths.every((n, i) => baseline.renderedContentLengths[i] >= n);
    const losslessOptimized = optimized.storedContentLengths.every((n, i) => optimized.renderedContentLengths[i] >= n);
    if (paneCount !== 3) throw new Error(`expected 3 mounted ChatPanes, got ${paneCount}`);
    if (baseline.commitsPerSecond <= 0) throw new Error('baseline mode did not reproduce whole-session shell churn');
    if (optimized.commitsPerSecond > baseline.commitsPerSecond * 0.1) {
      throw new Error(`optimized shell commit rate ${optimized.commitsPerSecond}/s is not at least 90% below baseline ${baseline.commitsPerSecond}/s`);
    }
    if (!losslessBaseline || !losslessOptimized) {
      const domState = await evalJs(`([...document.querySelectorAll('[data-apex-chat-pane]')].map((pane) => ({ sessionId: pane.getAttribute('data-apex-chat-pane'), mounted: pane.querySelector('[data-transcript-windowed]')?.getAttribute('data-transcript-mounted'), total: pane.querySelector('[data-transcript-windowed]')?.getAttribute('data-transcript-total'), tail: [...pane.querySelectorAll('[data-mid]')].at(-1)?.getAttribute('data-mid') || null, scrollTop: pane.querySelector('.overflow-y-auto')?.scrollTop ?? null, scrollHeight: pane.querySelector('.overflow-y-auto')?.scrollHeight ?? null })))`);
      throw new Error(`streamed store content and rendered DOM content diverged: baseline=${JSON.stringify({ stored: baseline.storedContentLengths, rendered: baseline.renderedContentLengths })} optimized=${JSON.stringify({ stored: optimized.storedContentLengths, rendered: optimized.renderedContentLengths })} dom=${JSON.stringify(domState)}`);
    }
    if (windowing.windowedPanes !== 3) throw new Error(`expected 3 windowed transcripts, got ${windowing.windowedPanes}`);
    if (windowing.mountedRowsByPane.some((count) => count <= 0 || count > 64)) {
      throw new Error(`mounted transcript rows escaped the 1..64 bound: ${windowing.mountedRowsByPane.join(',')}`);
    }
    if (!windowing.liveTailMounted) throw new Error('the live newest row was not mounted');
    console.log(JSON.stringify({ paneCount, baseline, optimized, windowing }, null, 2));
    client.close();
    client = null;
  } finally {
    try { client?.close(); } catch {}
    if (childIdentity) await killOwnedProcessTree(childIdentity);
    else if (child) killSpawnedTreeWithoutIdentity(child, 'renderer benchmark process');
    rmSync(userData, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}

if (process.argv.includes('--measure')) {
  measure().catch((error) => {
    console.error('check-multisession-render-perf: MEASURE FAIL - ' + (error?.message || error));
    process.exitCode = 2;
  });
} else {
  staticGuard();
}
