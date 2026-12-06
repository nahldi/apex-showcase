import './check-liquid-glass-motion.mjs';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';
import { writeApexTransientOwnershipManifest, removeApexTransientOwnershipManifest } from './lib/apex-owned-transient.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const externalPreview = process.env.APEX_MOBILE_PREVIEW;
const previewPort = 9800 + Math.floor(Math.random() * 300);
const preview = externalPreview || `http://127.0.0.1:${previewPort}/?mock=1`;
const artifactDir = path.join(root, '.apex-artifacts', 'mobile-optic');
mkdirSync(artifactDir, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const browserExe = candidates.find(existsSync);
if (!browserExe) throw new Error('Chrome/Edge executable not found');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const port = 9520 + Math.floor(Math.random() * 300);
const profile = mkdtempSync(path.join(os.tmpdir(), 'apex-mobile-optic-'));
writeApexTransientOwnershipManifest(profile);

let previewChild = null;
let previewIdentity = null;
let child = null;
let childIdentity = null;

function killSpawnedTreeWithoutIdentity(spawned, label) {
  if (!spawned?.pid || spawned.exitCode !== null || spawned.signalCode !== null) return;
  if (process.platform === 'win32') {
    const killed = spawnSync('taskkill.exe', ['/PID', String(spawned.pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    });
    let stillAlive = true;
    try { process.kill(spawned.pid, 0); } catch { stillAlive = false; }
    if (killed.error || (killed.status !== 0 && stillAlive)) {
      throw new Error(`${label} fallback tree cleanup failed: ${killed.error?.message || killed.stderr || killed.stdout || `exit ${killed.status}`}`);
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

async function cleanupSpawnedTree(spawned, identity, label) {
  if (identity) {
    await killOwnedProcessTree(identity);
    return;
  }
  killSpawnedTreeWithoutIdentity(spawned, label);
}

let socket;
const pending = new Map();
const consoleErrors = [];
const networkFailures = [];
let seq = 0;

async function waitForPreview() {
  if (externalPreview) return;
                                                                          
                                                                               
                                                                               
                                                                           
                                                                             
                                                                         
  for (let i = 0; i < 240; i++) {
    if (previewChild?.exitCode != null) {
      throw new Error(`mobile preview exited before ready (${previewChild.exitCode})`);
    }
    try {
      const response = await fetch(preview, { signal: AbortSignal.timeout(5000) });
      if (response.ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error(`mobile preview did not become ready at ${preview}`);
}

async function connect() {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(2000) })).json();
      page = pages.find((candidate) => candidate.type === 'page');
    } catch {}
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('CDP page did not appear');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { socket.close(); } catch {} reject(new Error('CDP websocket open timed out')); }, 30000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('CDP websocket failed')); };
  });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const item = pending.get(message.id);
      if (item) {
        pending.delete(message.id);
        if (message.error) item.reject(new Error(message.error.message));
        else item.resolve(message.result);
      }
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params?.exceptionDetails?.text || 'runtime exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      consoleErrors.push((message.params.args || []).map((arg) => arg.value || arg.description || '').join(' '));
    }
    if (message.method === 'Log.entryAdded' && message.params?.entry?.level === 'error') {
      consoleErrors.push(message.params.entry.text);
    }
    if (message.method === 'Network.loadingFailed' && !message.params?.canceled) {
      networkFailures.push(message.params?.errorText + ' ' + (message.params?.type || ''));
    }
  };
}

const send = (method, params = {}, timeoutMs = 45000) => new Promise((resolve, reject) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP ${method} timed out`)); }, timeoutMs);
  pending.set(id, {
    resolve: (value) => { clearTimeout(timer); resolve(value); },
    reject: (error) => { clearTimeout(timer); reject(error); },
  });
  socket.send(JSON.stringify({ id, method, params }));
});

const evalJs = async (expression) => {
  const output = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (output?.exceptionDetails) throw new Error(output.exceptionDetails.text || 'runtime evaluation failed');
  return output?.result?.value;
};

async function waitFor(selector, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evalJs('!!document.querySelector(' + JSON.stringify(selector) + ')')) return;
    await sleep(100);
  }
  throw new Error('Timed out waiting for ' + selector);
}

async function screenshot(name) {
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const output = path.join(artifactDir, name + '.png');
  writeFileSync(output, Buffer.from(shot.data, 'base64'));
  return output;
}

async function setViewport(width, height = 874, reduced = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 3,
    mobile: true,
    screenWidth: width,
    screenHeight: height,
  });
  await send('Emulation.setUserAgentOverride', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
  });
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
  });
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(500);
  await evalJs('new Promise(r => document.readyState === "complete" ? r(true) : addEventListener("load", () => r(true), {once:true}))');
}

                                                                              
                                                                                
                                                        
                                                                                 
                                                              








const isOpticRetry = process.argv.includes('--optic-retry');
const LIVENESS_FAILURE = [
  /did not become ready at/i,
  /CDP page did not appear/i,
  /CDP [A-Za-z.]+ timed out/i,
  /Timed out waiting for /i,
  /could not capture ownership of/i,
  /mobile preview exited before ready/i,
];
const isLivenessFailure = (err) => {
  const msg = String(err?.message || err || '');
  return LIVENESS_FAILURE.some((re) => re.test(msg));
};
let deferredLivenessFailure = null;

try {
  previewChild = externalPreview ? null : spawn(process.execPath, [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'mobile-portal/web',
    '--host', '127.0.0.1',
    '--port', String(previewPort),
    '--strictPort',
  ], { cwd: root, detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
  if (previewChild) {
    previewIdentity = await captureProcessIdentity(previewChild.pid);
    if (!previewIdentity) {
      killSpawnedTreeWithoutIdentity(previewChild, 'mobile preview server');
      throw new Error('could not capture ownership of mobile preview server; spawned tree was reaped before retry');
    }
  }
  child = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    '--window-size=430,932',
    'about:blank',
  ], { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
  childIdentity = await captureProcessIdentity(child.pid);
  if (!childIdentity) {
    killSpawnedTreeWithoutIdentity(child, 'mobile optic browser');
    throw new Error('could not capture ownership of mobile optic browser; spawned tree was reaped before retry');
  }
  await waitForPreview();
  await connect();
  await Promise.all([
    send('Runtime.enable'),
    send('Page.enable'),
    send('Network.enable'),
    send('Log.enable'),
  ]);
  await setViewport(402);
  await navigate(preview + (preview.includes('?') ? '&' : '?') + 'visual=optic-runtime');
  await waitFor('.now-inbox');

  const widths = [320, 375, 390, 402, 430, 768, 1264];
  const overflow = {};
  const dockBounds = {};
  for (const width of widths) {
    await setViewport(width);
    await sleep(120);
    overflow[width] = await evalJs('document.documentElement.scrollWidth - window.innerWidth');
    dockBounds[width] = await evalJs(`(() => {
      const value = document.querySelector('.deck-dock')?.getBoundingClientRect();
      return value ? { x: value.x, right: value.right, width: value.width } : null;
    })()`);
  }
  await setViewport(402);

  const home = await evalJs(`(() => {
    const q = (selector) => document.querySelector(selector);
    const rect = (selector) => {
      const value = q(selector)?.getBoundingClientRect();
      return value ? { w: value.width, h: value.height, x: value.x, y: value.y } : null;
    };
    const targets = [...document.querySelectorAll('.bar-orb,.dock-util,.dock-new,.row')].map((node) => {
      const value = node.getBoundingClientRect();
      return { c: node.className, w: value.width, h: value.height };
    });
    const head = q('.now-inbox');
    const style = head && getComputedStyle(head);
    return {
      title: head?.textContent || '',
      rows: document.querySelectorAll('.row').length,
      presence: rect('.liquid-glass-status.liquid-glass-status-hero'),
      dock: rect('.deck-dock'),
      minTarget: Math.min(...targets.map((item) => Math.min(item.w, item.h))),
      titleOpacity: style?.opacity,
      titleColor: style?.color,
      font: style?.fontFamily,
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  })()`);

  if (home.rows < 4) throw new Error('home did not render the seeded session register');
  if (!home.presence || home.presence.w < 56) throw new Error('thinking lens is missing or undersized');
  if (home.minTarget < 43.5) throw new Error('home touch target below 44px: ' + home.minTarget);
  if (home.overflow > 0 || Object.values(overflow).some((value) => value > 0)) {
    throw new Error('horizontal overflow: ' + JSON.stringify(overflow));
  }
  for (const width of widths) {
    const dock = dockBounds[width];
    if (!dock || dock.x < -0.5 || dock.right > width + 0.5) {
      throw new Error('dock escaped viewport at ' + width + 'px: ' + JSON.stringify(dock));
    }
  }
  if (!/Apple|SF Pro|BlinkMacSystemFont/.test(home.font || '')) {
    throw new Error('native type stack not active: ' + home.font);
  }
	  const homeShot = await screenshot('home-402x874-pass1');

	  const interactions = await evalJs(`(async () => {
	    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	    const closeSheet = async () => {
	      document.querySelector('.sheet-scrim')?.click();
	      await pause(80);
	      if (document.querySelector('.sheet-scrim')) throw new Error('sheet did not dismiss');
	    };
	    const openControl = async () => {
	      document.querySelector('.deck-menu-btn')?.click();
	      await pause(120);
	      const control = [...document.querySelectorAll('.drawer .drawer-item')]
	        .find((button) => /Control center/.test(button.textContent));
	      if (!control) throw new Error('drawer lost the progressive settings entry');
	      control.click();
	      await pause(160);
	    };
	    const chooseControl = async (label) => {
	      await openControl();
	      const target = [...document.querySelectorAll('.control-center-sheet .drawer-item')]
	        .find((button) => button.textContent.trim().startsWith(label));
	      if (!target) throw new Error('control center lost ' + label);
	      target.click();
	      await pause(220);
	    };
	    await chooseControl('Usage');
	    await pause(320);
	    const usage = document.querySelector('.usage-sheet')?.innerText || '';
	    if (!/Claude/.test(usage) || !/ChatGPT/.test(usage) || !/Grok/.test(usage) || !/Kimi/.test(usage) || !/Not reported/.test(usage)) {
	      throw new Error('usage sheet lost provider/account truth');
	    }
	    await closeSheet();
	    await chooseControl('Accounts');
	    await pause(320);
	    const accounts = document.querySelector('.accounts-sheet')?.innerText || '';
		    if (!/Claude/.test(accounts) || !/ChatGPT/.test(accounts) || !/Grok/.test(accounts) || !/Kimi/.test(accounts)) {
		      throw new Error('accounts sheet lost provider cards');
		    }
		    await closeSheet();
		    document.querySelector('.deck-menu-btn')?.click();
		    await pause(220);
		    const drawerButtons = [...document.querySelectorAll('.drawer .drawer-item')];
		    const drawerLabels = drawerButtons.map((button) => button.textContent.trim());
		    if (drawerButtons.length > 5 || drawerLabels.some((label) => /^(Accounts|Usage|Appearance|Desktop update|Diagnostics)$/.test(label))) {
		      throw new Error('drawer is still a settings dump: ' + JSON.stringify(drawerLabels));
		    }
		    const control = drawerButtons.find((button) => /Control center/.test(button.textContent));
		    if (!control) throw new Error('drawer lost the progressive settings entry');
		    control.click();
		    await pause(220);
		    const controlCenter = document.querySelector('.control-center-sheet')?.innerText || '';
		    if (!/Accounts/.test(controlCenter) || !/Usage/.test(controlCenter)
		        || !/Appearance/.test(controlCenter) || !/Desktop update/.test(controlCenter)
		        || !/Diagnostics/.test(controlCenter)) {
		      throw new Error('control center lost settings capability');
		    }
		    await closeSheet();
		    return {
		      usageProviders: 4,
		      accountProviders: 4,
		      drawerItems: drawerButtons.length,
		      controlCenter: true,
		      sheetsDismissed: true,
		    };
		  })()`);

	  await evalJs(`document.querySelector('.row')?.click(); true`);
  await waitFor('.chat-body');
  await sleep(600);
  await waitFor('.think-head');

  const beforeExpanded = await evalJs(`document.querySelector('.think-head')?.getAttribute('aria-expanded')`);
  await evalJs(`document.querySelector('.think-head')?.click(); true`);
  await sleep(180);
  const afterExpanded = await evalJs(`document.querySelector('.think-head')?.getAttribute('aria-expanded')`);
	  if (beforeExpanded !== 'false' || afterExpanded !== 'true') {
	    throw new Error('thinking disclosure aria state did not toggle');
	  }
	  const chatInteractions = await evalJs(`(async () => {
	    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	    document.querySelector('#agents-badge')?.click();
	    await pause(120);
	    const agents = document.querySelector('.agents-sheet')?.innerText || '';
	    if (!/Styles lane/.test(agents) || !/renderChats wiring/.test(agents) || !/Steer/.test(agents) || !/Stop/.test(agents)) {
	      throw new Error('agent controls sheet incomplete');
	    }
	    document.querySelector('.sheet-scrim')?.click();
	    await pause(80);
	    const tool = document.querySelector('.tool-row-wrap .tool-chip');
	    tool?.click();
	    await pause(360);
	    if (!document.querySelector('.tool-row-wrap.open .tool-detail')) throw new Error('tool detail did not open');
	    tool?.click();
	    await pause(80);
		    if (document.querySelector('.tool-row-wrap.open .tool-detail')) throw new Error('tool detail did not close');
		    return { agents: 2, toolDetail: true, sheetsDismissed: true };
		  })()`);

      const aggregateMotion = await evalJs(`(async () => {
        const cluster = document.querySelector('.tool-run.cluster.live');
        const head = cluster?.querySelector('.tool-run-head');
        const aggregate = head?.querySelector(':scope > .liquid-glass-status');
        const before = {
          found: !!cluster,
          aggregateCount: head?.querySelectorAll(':scope > .liquid-glass-status').length || 0,
          static: aggregate?.getAttribute('data-motion-static') || '',
        };
        head?.click();
        await new Promise((resolve) => setTimeout(resolve, 120));
        return {
          ...before,
          expanded: !!cluster?.classList.contains('open'),
          expandedStatic: aggregate?.getAttribute('data-motion-static') || '',
          expandedPaused: aggregate?.getAttribute('data-motion-paused') || '',
          aggregateAnimation: aggregate ? getComputedStyle(aggregate, '::before').animationName : '',
          childObjects: cluster?.querySelectorAll('.tool-run-body .tool-row-wrap .liquid-glass-status').length || 0,
        };
      })()`);
      if (!aggregateMotion.found || aggregateMotion.aggregateCount !== 1
          || aggregateMotion.static !== 'false' || !aggregateMotion.expanded
          || aggregateMotion.expandedStatic !== 'true' || aggregateMotion.expandedPaused !== 'true'
          || aggregateMotion.aggregateAnimation !== 'none' || aggregateMotion.childObjects < 2) {
        throw new Error('expanded live tool aggregate motion diverged: ' + JSON.stringify(aggregateMotion));
      }

  const steerLiveness = await evalJs(`(async () => {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const input = document.querySelector('.comp-input');
    const sendButton = document.querySelector('.comp-send');
    const steerText = 'keep the current turn moving';
    const beforeAssistant = [...document.querySelectorAll('.msg.assistant')]
      .find((node) => node._msg && node._msg._closed !== true);
    const beforeLabel = beforeAssistant?.querySelector('.think-label')?.textContent || '';
    const beforeCount = window.__apex.state.messages.length;
    const activeTurnIdBefore = window.__apex.state.activeTurnId;
    const steerFrames = [];
    const ackFrames = [];
    const originalRelaySend = window.__apex.relay.send;
    window.__apex.relay.send = function (type, payload, wantReply) {
      if (type !== 'message.send') return originalRelaySend.call(this, type, payload, wantReply);
      const frame = { t: type, ...payload };
      steerFrames.push(frame);
      const ack = {
        t: 'send.ack',
        id: payload.id,
        deliveryId: payload.deliveryId,
        sessionId: payload.sessionId,
        mode: payload.mode,
        turnId: payload.turnId,
        liveRequestId: payload.liveRequestId,
        ok: true,
        accepted: true,
      };
      ackFrames.push(ack);
      setTimeout(() => window.__apex.relay.dispatch(ack), 40);
      return payload.id;
    };
    try {
      input.value = steerText;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      sendButton.click();
      const steerDeadline = Date.now() + 1_250;
      while (Date.now() < steerDeadline && !window.__apex.state.messages
        .slice(beforeCount).some((message) => message.role === 'user' && message.steered === true)) {
        await pause(25);
      }
    } finally {
      window.__apex.relay.send = originalRelaySend;
    }
    const liveAssistant = [...document.querySelectorAll('.msg.assistant')]
      .find((node) => node._msg && node._msg._closed !== true);
    const afterLabel = liveAssistant?.querySelector('.think-label')?.textContent || '';
    const steered = window.__apex.state.messages
      .slice(beforeCount)
      .some((message) => message.role === 'user' && message.steered === true);
    const thread = document.querySelector('.thread');
    if (thread) {
      thread.scrollTop = 0;
      thread.dispatchEvent(new Event('scroll'));
      await pause(180);
    }
    const jump = document.querySelector('.jump-latest');
    const jumpRect = jump?.getBoundingClientRect();
    const composerRect = document.querySelector('.composer')?.getBoundingClientRect();
    const steerBadgeRect = document.querySelector('.steer-badge')?.getBoundingClientRect();
    const steerBubble = document.querySelector('.msg.user[data-motion-phase="steered"] .bubble');
    const steerBubbleRect = steerBubble?.getBoundingClientRect();
    const steerFrame = steerFrames.find((frame) => frame.mode === 'steer');
    const ackFrame = ackFrames.find((frame) => frame.id === steerFrame?.id);
    const jumpVisible = !!jump?.classList.contains('show');
    return {
      streaming: window.__apex.state.streaming,
      activeTurnId: window.__apex.state.activeTurnId,
      steered,
      steerFrame: steerFrame ? {
        mode: steerFrame.mode,
        id: steerFrame.id,
        deliveryId: steerFrame.deliveryId,
        turnId: steerFrame.turnId,
        liveRequestId: steerFrame.liveRequestId,
        text: steerFrame.text,
      } : null,
      ackCorrelated: !!(ackFrame && steerFrame && ackFrame.id === steerFrame.id
        && ackFrame.deliveryId === steerFrame.deliveryId),
      frameBoundToLiveTurn: !!(steerFrame && activeTurnIdBefore
        && steerFrame.turnId === activeTurnIdBefore && steerFrame.liveRequestId === activeTurnIdBefore),
      optimisticBubble: !!(steerBubble && steerBubble.textContent.includes(steerText)),
      liveAssistant: !!liveAssistant,
      motionPhase: liveAssistant?.getAttribute('data-motion-phase') || '',
      hasActions: !!liveAssistant?.querySelector('.msg-more'),
      beforeLabel,
      afterLabel,
      jumpVisible,
      jumpHeight: jumpRect?.height || 0,
      jumpPointer: jump ? getComputedStyle(jump).pointerEvents : '',
      jumpOverlapsComposer: !!(jumpRect && composerRect && jumpRect.bottom > composerRect.top),
      jumpOverlapsSteerBadge: !!(jumpRect && steerBadgeRect
        && jumpRect.left < steerBadgeRect.right && jumpRect.right > steerBadgeRect.left
        && jumpRect.top < steerBadgeRect.bottom && jumpRect.bottom > steerBadgeRect.top),
      jumpOverlapsSteerBubble: !!(jumpRect && steerBubbleRect
        && jumpRect.left < steerBubbleRect.right && jumpRect.right > steerBubbleRect.left
        && jumpRect.top < steerBubbleRect.bottom && jumpRect.bottom > steerBubbleRect.top),
      strayUserStateMarks: document.querySelectorAll('.msg.user .chat-state-mark').length,
    };
  })()`);
  if (!steerLiveness.streaming || !steerLiveness.activeTurnId || !steerLiveness.steered
      || steerLiveness.steerFrame?.mode !== 'steer' || !steerLiveness.ackCorrelated
      || !steerLiveness.frameBoundToLiveTurn || !steerLiveness.optimisticBubble
      || !steerLiveness.liveAssistant || steerLiveness.motionPhase === 'done'
      || steerLiveness.hasActions || !/thinking/i.test(steerLiveness.afterLabel)) {
    throw new Error('mid-steer liveness regressed: ' + JSON.stringify(steerLiveness));
  }
  if (steerLiveness.strayUserStateMarks || (steerLiveness.jumpVisible && (steerLiveness.jumpHeight < 43.5
      || steerLiveness.jumpPointer !== 'auto' || steerLiveness.jumpOverlapsComposer
      || steerLiveness.jumpOverlapsSteerBadge || steerLiveness.jumpOverlapsSteerBubble))) {
    throw new Error('jump-to-latest geometry regressed: ' + JSON.stringify(steerLiveness));
  }

	  const chat = await evalJs(`(() => {
	    const target = document.querySelector('.comp-input');
	    target.value = 'runtime visual probe';
	    target.dispatchEvent(new Event('input', { bubbles: true }));
	    const composer = document.querySelector('.composer');
	    const composerAnimations = composer
	      ? composer.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running')
	      : [];
    const sendButton = document.querySelector('.comp-send');
    const typedMode = {
      label: sendButton?.textContent,
      disabled: !!sendButton?.disabled,
      streamTools: getComputedStyle(document.querySelector('.comp-stream-tools')).display,
    };
    target.value = '';
    target.dispatchEvent(new Event('input', { bubbles: true }));
    const stopMode = { label: sendButton?.textContent, disabled: !!sendButton?.disabled };
    return {
      messages: document.querySelectorAll('.msg').length,
      thinking: document.querySelectorAll('.think-head').length,
      tools: document.querySelectorAll('.tool-chip,.tool-run').length,
	      composer: !!target,
	      composerBeam: document.querySelectorAll('.composer-beam').length,
	      composerAnimations: composerAnimations.map((animation) => ({
	        name: animation.animationName || '',
	        iterations: animation.effect?.getTiming?.().iterations ?? 0,
	      })),
	      typedMode,
          composerTransitions: {
            row: getComputedStyle(document.querySelector('.comp-row')).transitionProperty,
            send: getComputedStyle(sendButton).transitionProperty,
          },
	      stopMode,
      overflow: document.documentElement.scrollWidth - innerWidth,
      viewport: { w: innerWidth, h: innerHeight },
    };
  })()`);

	  if (chat.messages < 4 || !chat.thinking || !chat.tools || !chat.composer) {
	    throw new Error('chat/log surface incomplete: ' + JSON.stringify(chat));
	  }
	  if (chat.composerBeam || chat.composerAnimations.some((animation) => animation.iterations === Infinity)) {
	    throw new Error('composer retained radar/infinite motion: ' + JSON.stringify(chat));
	  }
      if (!/border-color/.test(chat.composerTransitions.row)
          || !/box-shadow/.test(chat.composerTransitions.row)
          || !/transform/.test(chat.composerTransitions.send)
          || /\ball\b/.test(chat.composerTransitions.row + ' ' + chat.composerTransitions.send)) {
        throw new Error('composer lost restrained functional transitions: ' + JSON.stringify(chat.composerTransitions));
      }
  if (chat.typedMode.label !== '↑' || chat.typedMode.disabled) {
    throw new Error('typed live composer did not expose send/steer');
  }
	  if (chat.stopMode.label !== '■' || chat.stopMode.disabled) {
	    throw new Error('empty live composer did not expose Stop');
	  }
	  if (chat.overflow > 0) throw new Error('chat has horizontal overflow');

	  const typing = await evalJs(`new Promise(async (resolve) => {
	    const target = document.querySelector('.comp-input');
	    const samples = [];
	    for (let index = 0; index < 80; index += 1) {
	      const started = performance.now();
	      target.value = 'typing latency probe ' + index;
	      target.dispatchEvent(new Event('input', { bubbles: true }));
	      samples.push(performance.now() - started);
	      if (index % 8 === 7) await new Promise(requestAnimationFrame);
	    }
	    target.value = '';
	    target.dispatchEvent(new Event('input', { bubbles: true }));
	    samples.sort((a, b) => a - b);
	    resolve({
	      p95: samples[Math.floor(samples.length * 0.95)],
	      max: samples[samples.length - 1],
	    });
	  })`);
	  if (typing.p95 > 8 || typing.max > 24) {
	    throw new Error('composer input latency too high: ' + JSON.stringify(typing));
	  }

	  const raf = await evalJs(`new Promise((resolve) => {
    const durations = [];
    let last = performance.now();
    function step(now) {
      durations.push(now - last);
      last = now;
      if (durations.length >= 90) {
        durations.shift();
        durations.sort((a, b) => a - b);
        resolve({
          p95: durations[Math.floor(durations.length * 0.95)],
          max: durations[durations.length - 1],
        });
      } else {
        requestAnimationFrame(step);
      }
    }
    requestAnimationFrame(step);
  })`);
  if (raf.p95 > 34 || raf.max > 120) {
    throw new Error('animation frame latency too high: ' + JSON.stringify(raf));
  }
  const chatShot = await screenshot('chat-402x874-pass1');

  await setViewport(402, 874, true);
  await sleep(120);
			  const reduced = await evalJs(`(() => {
            const optics = [...document.querySelectorAll('.liquid-glass-status')];
			    return {
              running: optics.flatMap((node) => node.getAnimations({ subtree: true }))
                .filter((animation) => animation.playState === 'running').length,
              promoted: optics.filter((node) => getComputedStyle(node, '::before').willChange !== 'auto').length,
			    };
			  })()`);
		  if (reduced.running !== 0 || reduced.promoted !== 0) {
		    throw new Error('reduced-motion optics regressed: ' + JSON.stringify(reduced));
		  }

  await setViewport(402, 874, false);
  await evalJs(`localStorage.setItem('apex.theme', 'aether'); location.reload(); true`);
  await waitFor('.now-inbox');
  await sleep(300);
  const aether = await evalJs(`(() => {
    const headline = document.querySelector('.now-inbox');
    const style = getComputedStyle(headline);
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      color: style.color,
      opacity: style.opacity,
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  })()`);
  if (aether.theme !== 'aether' || aether.opacity !== '1' || aether.overflow > 0) {
    throw new Error('Aether first paint is not legible: ' + JSON.stringify(aether));
  }
  const aetherShot = await screenshot('home-aether-402x874-pass2');
  await evalJs(`document.querySelector('.row')?.click(); true`);
  await waitFor('.chat-body');
  await sleep(360);
  const aetherChatShot = await screenshot('chat-aether-402x874-pass2');

  const resources = await evalJs(`performance.getEntriesByType('resource').map((resource) => ({
    name: resource.name,
    duration: Math.round(resource.duration),
    size: resource.transferSize || 0,
  }))`);
  const criticalSlow = resources.filter((resource) =>
    /app\\.js|styles\\.css|supabase\\.js/.test(resource.name) && resource.duration > 1000);
  if (criticalSlow.length) throw new Error('critical asset over 1s: ' + JSON.stringify(criticalSlow));
  const actionableConsoleErrors = consoleErrors.filter((message) =>
    !/Blocked call to navigator\.vibrate/.test(message));
  if (actionableConsoleErrors.length) {
    throw new Error('console errors: ' + actionableConsoleErrors.join(' | '));
  }
  if (networkFailures.length) throw new Error('network failures: ' + networkFailures.join(' | '));

  console.log(JSON.stringify({
    ok: true,
    browser: browserExe,
	    home,
	    chat,
		    interactions: { ...interactions, ...chatInteractions, steerLiveness, aggregateMotion },
    overflow,
    dockBounds,
	    raf,
	    typing,
    reduced,
    aether,
    resources: resources.filter((resource) => /app\\.js|styles\\.css|supabase\\.js/.test(resource.name)),
    screenshots: [homeShot, chatShot, aetherShot, aetherChatShot],
  }, null, 2));
} catch (err) {
                                                                            
                                                                           
                                                                            
                                                     
  if (!isOpticRetry && isLivenessFailure(err)) {
    deferredLivenessFailure = err;
  } else {
    throw err;
  }
} finally {
  try { socket?.close(); } catch {}
  for (const item of pending.values()) item.reject(new Error('mobile optic verifier stopped'));
  pending.clear();
  await cleanupSpawnedTree(previewChild, previewIdentity, 'mobile preview server');
  await cleanupSpawnedTree(child, childIdentity, 'mobile optic browser');
  let profileCleanupError = null;
  for (let attempt = 0; attempt < 40 && existsSync(profile); attempt += 1) {
    try { rmSync(profile, { recursive: true, force: true }); }
    catch (error) { profileCleanupError = error; }
    if (existsSync(profile)) await sleep(100);
  }
  if (!existsSync(profile)) {
    removeApexTransientOwnershipManifest(profile);
  } else {
    throw new Error(`mobile optic profile cleanup failed: ${profileCleanupError instanceof Error ? profileCleanupError.message : String(profileCleanupError || profile)}`);
  }
}

if (deferredLivenessFailure) {
  console.error(`[mobile-optic] liveness failure on attempt 1 (${deferredLivenessFailure.message}); teardown complete, retrying ONCE in a fresh process.`);
  const retry = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), ...process.argv.slice(2), '--optic-retry'],
    { detached: process.platform !== 'win32', stdio: 'inherit', cwd: root },
  );
  const retryIdentity = captureProcessIdentity(retry.pid);
  if (!retryIdentity) {
    killSpawnedTreeWithoutIdentity(retry, 'mobile optic retry');
    throw new Error('could not capture ownership of the mobile optic retry; spawned tree was reaped');
  }
  let retryTimedOut = false;
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      retryTimedOut = true;
      try { killOwnedProcessTree(retryIdentity); } catch {}
      resolve(1);
    }, 180_000);
    retry.on('exit', (c) => { clearTimeout(timer); resolve(typeof c === 'number' ? c : 1); });
    retry.on('error', () => { clearTimeout(timer); resolve(1); });
  });
  await cleanupSpawnedTree(retry, retryIdentity, 'mobile optic retry');
  if (retryTimedOut) console.error('[mobile-optic] retry exceeded the 180-second bound and its owned process tree was reaped.');
  if (code !== 0) {
    console.error('[mobile-optic] retry also failed; reporting FAILURE (not a transient).');
  }
  process.exit(code);
}
