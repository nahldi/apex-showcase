#!/usr/bin/env node
                                                                                  
                                                              
                                                                                 
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
const appSource = read('src/App.tsx');

const modalRoutes = [
  ['apps', 'setAppsOpen(true)', 'AppLauncherModal', 'appsOpen', './components/AppLauncherModal', true],
  ['layout', "setSettingsPageTab('layout')", 'SettingsPage', 'settingsPageOpen', './components/SettingsPage', true],
  ['profile', 'setProfileOpen(true)', 'ProfileDashboardModal', 'profileOpen', './components/ProfileDashboardModal', true],
  ['routines', 'setRoutinesOpen(true)', 'RoutinesModal', 'routinesOpen', './components/RoutinesModal', true],
  ['persona', 'setPersonaOpen(true)', 'PersonaModal', 'personaOpen', './components/PersonaModal', false],
  ['skills', 'setSkillsOpen(true)', 'SkillMarketplaceModal', 'skillsOpen', './components/SkillMarketplaceModal', true],
  ['plugins', 'setPluginsOpen(true)', 'PluginsModal', 'pluginsOpen', './components/PluginsModal', true],
  ['git', 'setGitOpen(true)', 'GitModal', 'gitOpen', './components/GitModal', true],
  ['terminal', 'setTerminalOpen(true)', 'TerminalModal', 'terminalOpen', './components/TerminalModal', true],
  ['memory', 'setMemoryOpen(true)', 'MemoryModal', 'memoryOpen', './components/MemoryModal', true],
  ['theme', 'setThemeOpen(true)', 'ThemeModal', 'themeOpen', './components/ThemeModal', true],
  ['mcp', 'setMcpOpen(true)', 'MCPModal', 'mcpOpen', './components/MCPModal', true],
  ['create', 'setGrokStudioOpen(true)', 'GrokStudioModal', 'grokStudioOpen', './components/grok/GrokStudioModal', true],
  ['grok-create', 'setGrokStudioOpen(true)', 'GrokStudioModal', 'grokStudioOpen', './components/grok/GrokStudioModal', true],
  ['grok-voice', 'setGrokVoiceOpen(true)', 'VoiceCallModal', 'grokVoiceOpen', './components/grok/VoiceCallModal', true],
  ['hooks', 'setHooksOpen(true)', 'HooksModal', 'hooksOpen', './components/HooksModal', true],
  ['spaces', 'setSpacesOpen(true)', 'SpacesModal', 'spacesOpen', './components/SpacesModal', true],
  ['history', 'setHistoryOpen(true)', 'HistoryModal', 'historyOpen', './components/HistoryModal', true],
  ['usage', 'setUsageOpen(true)', 'UsageModal', 'usageOpen', './components/UsageModal', true],
  ['orientation', 'setOrientationOpen(true)', 'AgentOrientationModal', 'orientationOpen', './components/AgentOrientationModal', true],
  ['orient', 'setOrientationOpen(true)', 'AgentOrientationModal', 'orientationOpen', './components/AgentOrientationModal', true],
  ['tool-reliability', 'setToolReliabilityOpen(true)', 'ToolReliabilityModal', 'toolReliabilityOpen', './components/ToolReliabilityModal', true],
  ['tools-health', 'setToolReliabilityOpen(true)', 'ToolReliabilityModal', 'toolReliabilityOpen', './components/ToolReliabilityModal', true],
  ['task-graph', 'setTaskGraphOpen(true)', 'TaskGraphModal', 'taskGraphOpen', './components/TaskGraphModal', true],
  ['graph', 'setTaskGraphOpen(true)', 'TaskGraphModal', 'taskGraphOpen', './components/TaskGraphModal', true],
  ['eval-harness', 'setEvalHarnessOpen(true)', 'AgentEvalHarnessModal', 'evalHarnessOpen', './components/AgentEvalHarnessModal', true],
  ['eval', 'setEvalHarnessOpen(true)', 'AgentEvalHarnessModal', 'evalHarnessOpen', './components/AgentEvalHarnessModal', true],
  ['provider-router', 'setProviderRouterOpen(true)', 'ProviderRouterModal', 'providerRouterOpen', './components/ProviderRouterModal', true],
  ['router', 'setProviderRouterOpen(true)', 'ProviderRouterModal', 'providerRouterOpen', './components/ProviderRouterModal', true],
  ['settings', "setSettingsPageTab('general')", 'SettingsPage', 'settingsPageOpen', './components/SettingsPage', true],
  ['about', 'setAboutOpen(true)', 'AboutModal', 'aboutOpen', './components/AboutModal', true],
  ['help', 'setHelpOpen(true)', 'HelpModal', 'helpOpen', './components/HelpModal', true],
  ['checkpoints', 'setCheckpointsOpen(true)', 'CheckpointsModal', 'checkpointsOpen', './components/CheckpointsModal', true],
  ['account', 'setAccountOpen(true)', 'AccountModal', 'accountOpen', './components/AccountModal', true],
  ['diff', 'setDiffOpen(true)', 'DiffModal', 'diffOpen', './components/DiffModal', true],
  ['trust', 'setTrustOpen(true)', 'TrustedFoldersModal', 'trustOpen', './components/TrustedFoldersModal', true],
  ['library', 'setLibraryOpen(true)', 'LibraryModal', 'libraryOpen', './components/LibraryModal', true],
  ['customize', 'setCustomizeOpen(true)', 'CustomizeModal', 'customizeOpen', './components/CustomizeModal', true],
  ['remote', 'setMobileServerOpen(true)', 'MobileServerModal', 'mobileServerOpen', './components/MobileServerModal', true],
  ['mobile', 'setMobileServerOpen(true)', 'MobileServerModal', 'mobileServerOpen', './components/MobileServerModal', true],
  ['browser-history', 'setBrowserHistoryOpen(true)', 'BrowserHistoryModal', 'browserHistoryOpen', './components/BrowserHistoryModal', true],
  ['browser-extensions', 'setBrowserExtsOpen(true)', 'BrowserExtensionsModal', 'browserExtsOpen', './components/BrowserExtensionsModal', true],
  ['projects', 'setProjectsOpen(true)', 'ProjectsModal', 'projectsOpen', './components/ProjectsModal', true],
  ['notifications', 'setNotificationsOpen(true)', 'NotificationsModal', 'notificationsOpen', './components/NotificationsModal', true],
  ['notes', 'setNotesOpen(true)', 'NotesModal', 'notesOpen', './components/NotesModal', true],
  ['bookmarks', 'setBookmarksOpen(true)', 'BookmarksModal', 'bookmarksOpen', './components/BookmarksModal', true],
  ['elxr', 'setElxrOpen(true)', 'ElxrControlPanel', 'elxrOpen', './components/ElxrControlPanel', true],
  ['cookie-sync', 'setCookieSyncOpen(true)', 'CookieSyncModal', 'cookieSyncOpen', './components/CookieSyncModal', true],
  ['email-config', 'setEmailConfigOpen(true)', 'EmailConfigModal', 'emailConfigOpen', './components/EmailConfigModal', true],
  ['bounty-platforms', 'setPlatformsOpen(true)', 'PlatformsModal', 'platformsOpen', './components/PlatformsModal', true],
  ['pair-phone', 'setPairPhoneOpen(true)', 'PairPhoneModal', 'pairPhoneOpen', './components/PairPhoneModal', true],
  ['keybindings', 'setKeybindingsOpen(true)', 'KeybindingsModal', 'keybindingsOpen', './components/KeybindingsModal', true],
  ['background-tasks', 'setBackgroundTasksOpen(true)', 'BackgroundTasksModal', 'backgroundTasksOpen', './components/BackgroundTasksModal', true],
  ['artifacts', 'setArtifactsOpen(true)', 'ArtifactsModal', 'artifactsOpen', './components/ArtifactsModal', true],
  ['github', 'setGithubOpen(true)', 'GitHubModal', 'githubOpen', './components/GitHubModal', true],
  ['templates', 'setTemplatesOpen(true)', 'SessionTemplatesModal', 'templatesOpen', './components/SessionTemplatesModal', true],
  ['onboarding', 'setOnboardingOpen(true)', 'OnboardingTour', 'onboardingOpen', './components/OnboardingTour', true],
];

const specialRoutes = [
  ['workflow', 'setWorkflowOpen(true)', '<WorkflowPanel'],
  ['missionControl', 'window.api.window.openMissionControlWindow()', '<MissionControlPanel'],
  ['mission-control', 'window.api.window.openMissionControlWindow()', '<MissionControlPanel'],
  ['grok', 'ensureGrokSession()', 'ensureGrokSession'],
  ['collab', 'openCollabSession()', '<CollabSessionModal'],
  ['share', 'openCollabSession()', '<CollabSessionModal'],
];

const nestedControlContracts = [
  ['src/components/AppLauncherModal.tsx', ['window.api.apps.detect(', 'window.api.apps.spawn(', 'window.api.apps.stop(']],
  ['src/components/CookieSyncModal.tsx', ['window.api.cookieSync.start(', 'window.api.cookieSync.import(', 'window.api.cookieSync.cancel(']],
  ['src/components/EmailConfigModal.tsx', ["window.api.mcp.call('gmail', 'accounts_add'", "window.api.mcp.call('gmail', 'accounts_switch'", "window.api.mcp.call('gmail', 'accounts_remove'"]],
  ['src/components/PlatformsModal.tsx', ['window.api.platform.config(', 'window.api.platform.test(', 'window.api.platform.remove(']],
  ['src/components/PairPhoneModal.tsx', ['window.api.mobile.start(', 'window.api.mobile.stop(', 'window.api.mobile.rotateToken(', 'window.api.push.test(']],
  ['src/components/MobileServerModal.tsx', ['window.api.remoteControl.detect(', 'window.api.remoteControl.start(', 'window.api.remoteControl.stop(', 'window.api.remoteControl.key(']],
  ['src/components/HooksModal.tsx', ['window.api.settings.get(', 'window.api.settings.set(']],
  ['src/components/TrustedFoldersModal.tsx', ['window.api.trust.list(', 'window.api.trust.add(', 'window.api.trust.remove(']],
  ['src/components/ElxrControlPanel.tsx', ['window.api.elxr.panel(', 'window.api.elxr.daemon(', 'window.api.elxr.approve(']],
  ['src/components/ProviderRouterModal.tsx', ['window.api.providerAuth.status(', 'window.api.providerAuth.save(', 'window.api.providerAuth.clear(']],
  ['src/components/SettingsPage.tsx', ['window.api.settings.get(', 'window.api.settings.set(', 'window.api.computerUsePolicy.list(', 'window.api.computerUsePolicy.set(']],
];

function routeEntries(source) {
  const start = source.indexOf('const openMap: Record<string, () => void> = {');
  const end = start < 0 ? -1 : source.indexOf('\n    };\n    function onOpenSettingsPage', start);
  if (start < 0 || end < 0) return new Map();
  const block = source.slice(start, end + 7);
  const entries = new Map();
  const pattern = /^ {6}(?:'([^']+)'|([A-Za-z][\w-]*)):\s*([\s\S]*?)(?=^ {6}(?:'[^']+'|[A-Za-z][\w-]*):|^ {4}\};)/gm;
  for (const match of block.matchAll(pattern)) entries.set(match[1] || match[2], match[3]);
  return entries;
}

function sourceContractFailures(source, componentOverride = new Map()) {
  const failures = [];
  const entries = routeEntries(source);
  const expectedNames = new Set([...modalRoutes, ...specialRoutes].map((contract) => contract[0]));
  for (const name of entries.keys()) {
    if (!expectedNames.has(name)) failures.push(`openMap route is not covered: ${name}`);
  }
  for (const name of expectedNames) {
    if (!entries.has(name)) failures.push(`covered openMap route is missing: ${name}`);
  }

  const suspenseStart = source.indexOf('<Suspense fallback={null}>');
  const suspenseEnd = suspenseStart < 0 ? -1 : source.indexOf('</Suspense>', suspenseStart);
  const suspense = suspenseStart >= 0 && suspenseEnd > suspenseStart ? source.slice(suspenseStart, suspenseEnd) : '';
  if (!suspense) failures.push('lazy modal Suspense boundary is missing');

  for (const [route, action, component, state, importPath, isLazy] of modalRoutes) {
    const body = entries.get(route) || '';
    if (!body.includes(action)) failures.push(`${route} does not execute ${action}`);
    const renderPattern = new RegExp(`<${component}\\b[\\s\\S]{0,320}?open=\\{${state}\\}`);
    if (!renderPattern.test(source)) failures.push(`${route} does not render ${component} from ${state}`);
    if (isLazy) {
      const escapedImportPath = importPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const lazyPattern = new RegExp(`const ${component} = lazy\\(\\(\\) => import\\('${escapedImportPath}'\\)`);
      if (!lazyPattern.test(source)) failures.push(`${component} is not lazy-loaded from ${importPath}`);
      if (!new RegExp(`<${component}\\b`).test(suspense)) failures.push(`${component} is outside the modal Suspense boundary`);
    } else if (!source.includes(`import { ${component} } from '${importPath}';`)) {
      failures.push(`${component} eager exception is not an explicit import`);
    }
  }
  for (const [route, action, renderToken] of specialRoutes) {
    const body = entries.get(route) || '';
    if (!body.includes(action)) failures.push(`${route} special route does not execute ${action}`);
    if (!source.includes(renderToken)) failures.push(`${route} special route has no ${renderToken} surface`);
  }

  for (const [relative, tokens] of nestedControlContracts) {
    const componentSource = componentOverride.has(relative) ? componentOverride.get(relative) : read(relative);
    for (const token of tokens) {
      if (!componentSource.includes(token)) failures.push(`${relative} is missing nested control endpoint ${token}`);
    }
    if (!/onClick=|onChange=/.test(componentSource)) failures.push(`${relative} has no actionable nested control`);
  }
  return failures;
}

function verifySourceContract() {
  const failures = sourceContractFailures(appSource);
  const routeMutant = appSource.replace('setCookieSyncOpen(true)', 'void 0');
  if (routeMutant === appSource || !sourceContractFailures(routeMutant).some((failure) => failure.startsWith('cookie-sync '))) {
    failures.push('route wiring mutant survived');
  }
  const nestedPath = 'src/components/PairPhoneModal.tsx';
  const nestedLive = read(nestedPath);
  const nestedMutant = nestedLive.replace('window.api.mobile.rotateToken(', 'window.api.mobile.status(');
  const overrides = new Map([[nestedPath, nestedMutant]]);
  if (nestedMutant === nestedLive || !sourceContractFailures(appSource, overrides).some((failure) => failure.includes('rotateToken'))) {
    failures.push('nested control endpoint mutant survived');
  }
  if (failures.length) throw new Error(`modal source contract failed:\n  - ${failures.join('\n  - ')}`);
  const uniqueComponents = new Set(modalRoutes.map((contract) => contract[2]));
  console.log(`shot-modals: PASS source contract (${routeEntries(appSource).size} routes, ${uniqueComponents.size} modal surfaces, ${nestedControlContracts.length} nested control files, 2 mutants rejected)`);
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function killSpawnedTreeWithoutIdentity(child, label) {
  if (!child?.pid || !processAlive(child.pid)) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    });
    if ((result.error || result.status !== 0) && processAlive(child.pid)) {
      throw new Error(`${label} fallback tree cleanup failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    }
    return;
  }
  try { process.kill(-child.pid, 'SIGKILL'); }
  catch (error) { if (processAlive(child.pid)) throw error; }
}

async function cleanupOwnedChild(child, identity, label) {
  if (identity) {
    killOwnedProcessTree(identity);
    return;
  }
  killSpawnedTreeWithoutIdentity(child, label);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runCleanupFixture() {
  const grandchildCode = 'setInterval(() => {}, 1000)';
  const parentCode = `const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e',${JSON.stringify(grandchildCode)}],{stdio:'ignore'});process.stdout.write(String(c.pid)+'\\n');setInterval(()=>{},1000);`;
  const child = spawn(process.execPath, ['-e', parentCode], {
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  let grandchildPid = 0;
  try {
    grandchildPid = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cleanup fixture descendant PID timeout')), 5_000);
      child.stdout.once('data', (chunk) => {
        clearTimeout(timer);
        resolve(Number(String(chunk).trim()));
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`cleanup fixture parent exited early (${code})`));
      });
    });
    if (!Number.isSafeInteger(grandchildPid) || grandchildPid <= 0 || !processAlive(grandchildPid)) {
      throw new Error('cleanup fixture descendant was not live');
    }
    killSpawnedTreeWithoutIdentity(child, 'cleanup fixture');
    await delay(300);
    if (processAlive(child.pid) || processAlive(grandchildPid)) throw new Error('identity-failure cleanup left a parent or descendant alive');
    console.log('shot-modals: PASS identity-failure descendant cleanup fixture');
  } finally {
    if (processAlive(child.pid)) killSpawnedTreeWithoutIdentity(child, 'cleanup fixture finalizer');
    if (grandchildPid && processAlive(grandchildPid)) {
      killSpawnedTreeWithoutIdentity({ pid: grandchildPid }, 'cleanup fixture orphan finalizer');
    }
  }
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

async function fetchJson(url, timeoutMs = 3_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`CDP discovery HTTP ${response.status}`);
  return response.json();
}

async function connectWebSocket(url, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      try { socket.close(); } catch {}
      reject(new Error('CDP WebSocket open timeout'));
    }, timeoutMs);
    socket.onopen = () => { clearTimeout(timer); resolve(socket); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('CDP WebSocket error')); };
  });
}

async function captureModals() {
  const channel = channelConfig('dev');
  const exe = executablePath(root, channel, 'win32', 'x64');
  if (!existsSync(exe)) throw new Error(`Apex Dev executable is missing: ${exe}`);
  const outDir = path.join(root, '.apex-artifacts', 'modals');
  const userData = mkdtempSync(path.join(os.tmpdir(), 'apex-modal-capture-'));
  mkdirSync(outDir, { recursive: true });
  const port = await freePort();
  let child = null;
  let identity = null;
  let socket = null;
  let seq = 0;
  const pending = new Map();
  const send = (method, params = {}, timeoutMs = 15_000) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timeout`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'renderer evaluation failed');
    return result?.result?.value;
  };

  try {
    child = spawn(exe, [`--remote-debugging-port=${port}`], {
      cwd: path.dirname(exe),
      detached: process.platform !== 'win32',
      windowsHide: true,
      env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: userData },
      stdio: 'ignore',
    });
    identity = captureProcessIdentity(child.pid);
    if (!identity) {
      killSpawnedTreeWithoutIdentity(child, 'modal capture identity failure');
      throw new Error(`could not capture Apex Dev process identity for PID ${child.pid}`);
    }
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && !socket) {
      try {
        const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`);
        const target = targets.find((item) => item.type === 'page' && /index\.html/.test(item.url || ''));
        if (target) {
          const candidate = await connectWebSocket(target.webSocketDebuggerUrl);
          candidate.onmessage = (event) => {
            let message;
            try { message = JSON.parse(event.data); } catch { return; }
            if (!message.id || !pending.has(message.id)) return;
            const item = pending.get(message.id);
            pending.delete(message.id);
            clearTimeout(item.timer);
            if (message.error) item.reject(new Error(message.error.message || 'CDP command failed'));
            else item.resolve(message.result);
          };
          candidate.onclose = () => {
            for (const item of pending.values()) {
              clearTimeout(item.timer);
              item.reject(new Error('CDP socket closed'));
            }
            pending.clear();
          };
          socket = candidate;
          await send('Runtime.enable');
          await send('Page.enable');
          if (!await evaluate('!!window.api')) {
            socket.close();
            socket = null;
          }
        }
      } catch {}
      if (!socket) await delay(300);
    }
    if (!socket) throw new Error('Apex Dev renderer did not become CDP-ready');
    await evaluate("document.querySelectorAll('[role=dialog]').forEach(() => window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))); true");
    await delay(500);

    const uniqueRoutes = [];
    const seenComponents = new Set();
    for (const [route, , component] of modalRoutes) {
      if (seenComponents.has(component)) continue;
      seenComponents.add(component);
      uniqueRoutes.push(route);
    }
    const report = [];
    for (const route of uniqueRoutes) {
      await evaluate(`window.dispatchEvent(new CustomEvent('cab:open-modal',{detail:${JSON.stringify(route)}})); true`);
      const openDeadline = Date.now() + 8_000;
      let stats = null;
      while (Date.now() < openDeadline) {
        stats = await evaluate(`(() => { const d=document.querySelector('[role=dialog]'); return d ? {open:true,buttons:d.querySelectorAll('button').length,inputs:d.querySelectorAll('input,select,textarea').length} : {open:false}; })()`);
        if (stats.open) break;
        await delay(100);
      }
      if (!stats?.open) throw new Error(`${route} did not render a dialog`);
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const bytes = Buffer.from(shot.data || '', 'base64');
      if (bytes.length < 5_000) throw new Error(`${route} screenshot was unexpectedly small (${bytes.length} bytes)`);
      writeFileSync(path.join(outDir, `${route}.png`), bytes);
      report.push({ route, bytes: bytes.length, buttons: stats.buttons, inputs: stats.inputs });
      await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); true");
      await delay(150);
    }
    console.log(JSON.stringify({ ok: true, captures: report }, null, 2));
    try { await send('Browser.close', {}, 5_000); } catch {}
  } finally {
    try { socket?.close(); } catch {}
    await delay(300);
    if (child) await cleanupOwnedChild(child, identity, 'modal capture finalizer');
    rmSync(userData, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

verifySourceContract();
if (process.argv.includes('--cleanup-fixture')) await runCleanupFixture();
if (process.argv.includes('--capture')) await captureModals();
