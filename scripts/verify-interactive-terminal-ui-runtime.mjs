#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import {
  ProbeFailure,
  bindDevArtifact,
  connectBoundDevRenderer,
  emitJson,
  evaluate,
  forceKillOwnedProcessTree,
  installConsoleFailureCapture,
  parseArgs,
  processExists,
  publicArtifactSummary,
  resolveProbeConfig,
  safeError,
  scanRelevantVisibleWindows,
  selfTestCommon,
  sleep,
  waitFor,
  waitForProcessGone,
  waitForRendererApi,
} from './runtime-cdp-probe-lib.mjs';

const PROBE = 'interactive-terminal-ui-runtime';
const HELP = `
Verify the exact already-running hidden Apex Dev terminal UI lifecycle.

Usage:
  node scripts/verify-interactive-terminal-ui-runtime.mjs --help
  node scripts/verify-interactive-terminal-ui-runtime.mjs --self-test
  node scripts/verify-interactive-terminal-ui-runtime.mjs --dry-run [artifact options]
  node scripts/verify-interactive-terminal-ui-runtime.mjs --live \\
    --cdp-port <port> --build-id <dev-build-id> --artifact-sha <sha256>

Environment equivalents:
  APEX_DEV_RUNTIME_PROBE=1
  APEX_CDP_PORT=<port>
  APEX_EXPECTED_BUILD_ID=<dev-build-id>
  APEX_EXPECTED_ARTIFACT_SHA=<sha256>
  APEX_RUNTIME_TIMEOUT_MS=<10000..900000>

The script never launches or stops Apex. It creates both CMD and PowerShell
through the packaged terminal API and always attempts to close what it creates.
`;

function countText(value, needle) {
  return String(value || '').split(needle).length - 1;
}

function encodedMarkerExpression(marker) {
  const encoded = Buffer.from(marker, 'utf8').toString('base64');
  return `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))`;
}

function markerCommand(shell, marker) {
  const expression = encodedMarkerExpression(marker);
  if (shell === 'powershell') return `$v=${expression};[Console]::WriteLine($v)\r`;
  if (shell === 'cmd') {
    return `powershell.exe -NoLogo -NoProfile -NonInteractive -Command "[Console]::WriteLine(${expression})"\r`;
  }
  throw new ProbeFailure('bad-shell', `Unsupported terminal shell: ${shell}`);
}

function makeMarker(shell, phase) {
  return `APEX_${shell.toUpperCase()}_${phase}_${randomBytes(9).toString('hex').toUpperCase()}`;
}

function assert(condition, code, message, detail = undefined) {
  if (!condition) throw new ProbeFailure(code, message, detail);
}

async function terminalApi(cdp, method, args = [], timeoutMs = 10_000) {
  const serialized = await evaluate(cdp, `(async () => {
    const api = window.api?.terminal;
    if (!api || typeof api[${JSON.stringify(method)}] !== 'function') throw new Error('terminal API unavailable');
    return JSON.stringify(await api[${JSON.stringify(method)}](...${JSON.stringify(args)}));
  })()`, timeoutMs);
  let value;
  try { value = JSON.parse(serialized); } catch { throw new ProbeFailure('terminal-result-shape', `${method} returned non-JSON data.`); }
  if (value && value.ok === false) {
    throw new ProbeFailure('terminal-api-failed', `${method} failed: ${String(value.error || 'unknown terminal error').slice(0, 300)}`);
  }
  return value;
}

async function waitForSnapshot(cdp, id, needle, timeoutMs) {
  return await waitFor(async () => {
    const attached = await terminalApi(cdp, 'attach', [id]);
    const snapshot = String(attached?.snapshotAnsi || '');
    return snapshot.includes(needle) ? attached : null;
  }, { timeoutMs, intervalMs: 100, label: `terminal snapshot marker for ${id}` });
}

async function listExactTerminal(cdp, id, pid) {
  const list = await terminalApi(cdp, 'list');
  assert(Array.isArray(list), 'terminal-list-shape', 'terminal.list did not return an array.');
  const matches = list.filter((item) => item?.id === id);
  assert(matches.length === 1, 'terminal-identity', 'terminal.list did not contain exactly one matching id.', { matches: matches.length });
  assert(matches[0]?.pid === pid, 'terminal-pid-changed', 'terminal.list changed the shell PID.');
  return matches[0];
}

async function scanAllTerminalWindows(cdp, artifact, extraPids = []) {
  const list = await terminalApi(cdp, 'list');
  assert(Array.isArray(list), 'terminal-list-shape', 'terminal.list did not return an array during window scan.');
  const pids = [
    ...list.map((item) => item?.pid),
    ...extraPids,
  ].filter((pid) => Number.isInteger(pid) && pid > 0);
  return scanRelevantVisibleWindows(artifact.executablePath, [...new Set(pids)]);
}

async function waitForTerminalDetached(cdp, id, pid, timeoutMs) {
  return await waitFor(async () => {
    const terminal = await listExactTerminal(cdp, id, pid);
    return terminal.attached === false ? terminal : null;
  }, { timeoutMs, intervalMs: 100, label: `terminal ${id} to detach after modal close` });
}

async function waitForTerminalUi(cdp, name, pid, timeoutMs) {
  return await waitFor(async () => await evaluate(cdp, `(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    const dialog = dialogs.find((node) => [...node.querySelectorAll('h1,h2,h3')].some((h) => h.textContent?.trim() === 'Terminal'));
    if (!dialog) return null;
    const view = [...dialog.querySelectorAll('[aria-label^="Terminal view "]')]
      .find((node) => String(node.getAttribute('aria-label') || '').includes(${JSON.stringify(name)}));
    return {
      dialog: true,
      requestedView: !!view,
      xterm: !!view?.querySelector('.xterm'),
      xtermScreen: !!view?.querySelector('.xterm-screen'),
      pidShown: String(dialog.textContent || '').includes(${JSON.stringify(`PID ${pid}`)}),
      tabShown: [...dialog.querySelectorAll('button[aria-label^="Open terminal "]')]
        .some((button) => String(button.getAttribute('aria-label') || '').includes(${JSON.stringify(name)})),
    };
  })()`), {
    timeoutMs,
    intervalMs: 100,
    label: `TerminalModal/xterm for ${name}`,
  });
}

async function closeTerminalModal(cdp, timeoutMs) {
  const clicked = await evaluate(cdp, `(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')];
    const dialog = dialogs.find((node) => [...node.querySelectorAll('h1,h2,h3')].some((h) => h.textContent?.trim() === 'Terminal'));
    const close = dialog?.querySelector('button[aria-label="Close modal"]');
    if (!(close instanceof HTMLElement)) return false;
    close.click();
    return true;
  })()`);
  assert(clicked === true, 'terminal-modal-close', 'Terminal modal close button was not available.');
  await waitFor(async () => await evaluate(cdp, `(() => {
    return ![...document.querySelectorAll('[role="dialog"]')]
      .some((node) => [...node.querySelectorAll('h1,h2,h3')].some((h) => h.textContent?.trim() === 'Terminal'));
  })()`), { timeoutMs, intervalMs: 75, label: 'Terminal modal to unmount' });
}

async function modalIsOpen(cdp) {
  return await evaluate(cdp, `(() => [...document.querySelectorAll('[role="dialog"]')]
    .some((node) => [...node.querySelectorAll('h1,h2,h3')].some((h) => h.textContent?.trim() === 'Terminal')))()`);
}

async function runShellLifecycle({ cdp, artifact, shell, timeoutMs, checks, windowChecks, created }) {
  const name = `runtime-${shell}-${Date.now()}-${randomBytes(3).toString('hex')}`;
  const firstMarker = makeMarker(shell, 'ONE');
  const secondMarker = makeMarker(shell, 'TWO');

  const createResult = await terminalApi(cdp, 'create', [{ shell, name, cols: 120, rows: 32 }], timeoutMs);
  const terminal = createResult?.terminal;
  assert(terminal?.id && Number.isInteger(terminal?.pid), 'terminal-create-shape', `${shell} create did not return id and PID.`);
  const id = terminal.id;
  const pid = terminal.pid;
  created.set(id, pid);
  checks.push(`${shell}:created`);

  const checkWindows = async (stage) => {
    const scan = await scanAllTerminalWindows(cdp, artifact, [pid]);
    windowChecks.push({ shell, stage, ...scan });
  };
  await checkWindows('created');
  assert(processExists(pid), 'terminal-pid-missing', `${shell} PID did not exist after create.`);

  await listExactTerminal(cdp, id, pid);
  const firstAttach = await terminalApi(cdp, 'attach', [id]);
  assert(firstAttach?.terminal?.id === id && firstAttach?.terminal?.pid === pid, 'terminal-attach-identity', `${shell} attach changed id or PID.`);
  await terminalApi(cdp, 'detach', [id]);
  checks.push(`${shell}:list-attach-same-id-pid`);

  await terminalApi(cdp, 'input', [id, markerCommand(shell, firstMarker)]);
  const firstSnapshot = await waitForSnapshot(cdp, id, firstMarker, timeoutMs);
  assert(countText(firstSnapshot.snapshotAnsi, firstMarker) === 1, 'terminal-first-marker-count', `${shell} first marker was not exact-once.`);
  await terminalApi(cdp, 'detach', [id]);
  checks.push(`${shell}:first-marker-exact-once`);

  await terminalApi(cdp, 'show', [id]);
  const ui = await waitForTerminalUi(cdp, name, pid, timeoutMs);
  assert(ui.dialog && ui.requestedView && ui.xterm && ui.xtermScreen && ui.pidShown && ui.tabShown,
    'terminal-ui-incomplete', `${shell} TerminalModal/xterm did not render the requested terminal.`, ui);
  await checkWindows('modal-open');
  checks.push(`${shell}:show-renders-terminal-modal-xterm`);

  await closeTerminalModal(cdp, timeoutMs);
  await waitForTerminalDetached(cdp, id, pid, timeoutMs);
  assert(processExists(pid), 'terminal-modal-killed-process', `${shell} PID exited when only the modal closed.`);
  await checkWindows('modal-closed-process-alive');
  checks.push(`${shell}:modal-close-detaches-process-alive`);

  await cdp.send('Page.reload', { ignoreCache: true }, timeoutMs);
  await waitForRendererApi(cdp, artifact, timeoutMs);
  assert(await modalIsOpen(cdp) === false, 'terminal-modal-restored-open', `${shell} modal unexpectedly reopened after renderer reload.`);
  await listExactTerminal(cdp, id, pid);
  const reattached = await terminalApi(cdp, 'attach', [id]);
  assert(reattached?.terminal?.id === id && reattached?.terminal?.pid === pid, 'terminal-reload-identity', `${shell} reload changed terminal identity.`);
  assert(countText(reattached.snapshotAnsi, firstMarker) === 1, 'terminal-reload-first-marker-count', `${shell} reload duplicated or lost the first marker.`);
  await terminalApi(cdp, 'detach', [id]);
  await checkWindows('renderer-reloaded');
  checks.push(`${shell}:reload-reattaches-same-id-pid-exact-once`);

  await terminalApi(cdp, 'input', [id, markerCommand(shell, secondMarker)]);
  const secondSnapshot = await waitForSnapshot(cdp, id, secondMarker, timeoutMs);
  assert(countText(secondSnapshot.snapshotAnsi, firstMarker) === 1, 'terminal-second-first-marker-count', `${shell} second snapshot changed the first marker count.`);
  assert(countText(secondSnapshot.snapshotAnsi, secondMarker) === 1, 'terminal-second-marker-count', `${shell} second marker was not exact-once.`);
  await terminalApi(cdp, 'detach', [id]);
  checks.push(`${shell}:second-marker-exact-once`);

  await terminalApi(cdp, 'close', [id]);
  await waitForProcessGone(pid, timeoutMs);
  created.delete(id);
  const finalList = await terminalApi(cdp, 'list');
  assert(Array.isArray(finalList) && !finalList.some((item) => item?.id === id), 'terminal-close-registry', `${shell} remained in terminal.list after close.`);
  await scanAllTerminalWindows(cdp, artifact, []);
  windowChecks.push({ shell, stage: 'explicit-close', visibleCount: 0 });
  checks.push(`${shell}:explicit-close-removes-os-pid`);

  return {
    shell,
    idStable: true,
    pidStable: true,
    firstMarkerExactOnce: true,
    secondMarkerExactOnce: true,
    modalRendered: true,
    reloadReattached: true,
    pidGoneAfterClose: true,
  };
}

function runSelfTest() {
  const marker = 'APEX_CMD_ONE_0123456789ABCDEF';
  const cmd = markerCommand('cmd', marker);
  const powershell = markerCommand('powershell', marker);
  assert(!cmd.includes(marker) && !powershell.includes(marker), 'fixture-command-leak', 'Marker command fixture contains the literal marker.');
  assert(countText(`${marker}\n${marker}`, marker) === 2, 'fixture-counter', 'Marker counter fixture failed.');
  return { ...selfTestCommon(), encodedCommands: true, exactCounter: true };
}

let cli;
try {
  cli = parseArgs();
} catch (error) {
  emitJson({ ok: false, probe: PROBE, stage: 'arguments', error: safeError(error), code: error?.code || 'bad-argument' }, 1);
  process.exit();
}
if (cli.flags.has('help')) {
  process.stdout.write(HELP.trimStart());
  process.exit(0);
}

let config;
try {
  config = resolveProbeConfig(cli, PROBE);
} catch (error) {
  emitJson({ ok: false, probe: PROBE, stage: 'configuration', error: safeError(error), code: error?.code || 'bad-configuration' }, 1);
  process.exit();
}
if (config.selfTest) {
  emitJson({ ok: true, probe: PROBE, mode: 'self-test', checks: runSelfTest() });
  process.exit(0);
}

let artifact;
try {
  artifact = bindDevArtifact(config);
} catch (error) {
  emitJson({ ok: false, probe: PROBE, stage: 'artifact-bind', error: safeError(error), code: error?.code || 'error' }, 1);
  process.exit();
}

if (config.dryRun) {
  emitJson({
    ok: true,
    probe: PROBE,
    mode: 'dry-run',
    launchedApp: false,
    artifact: publicArtifactSummary(artifact),
    planned: ['cmd lifecycle', 'powershell lifecycle', 'TerminalModal/xterm', 'reload persistence', 'Win32 invisibility'],
  });
  process.exit(0);
}

const report = {
  ok: false,
  probe: PROBE,
  artifact: publicArtifactSummary(artifact),
  checks: [],
  shells: [],
  windowChecks: [],
  rendererFailures: [],
  cleanup: { attempted: 0, closed: 0, failed: 0 },
};
const created = new Map();
let cdp;
let consoleCapture;

try {
  const connected = await connectBoundDevRenderer(config, artifact);
  cdp = connected.cdp;
  consoleCapture = installConsoleFailureCapture(cdp);
  await consoleCapture.enable();
  await scanAllTerminalWindows(cdp, artifact, []);
  report.windowChecks.push({ stage: 'initial', visibleCount: 0 });

  for (const shell of ['cmd', 'powershell']) {
    report.shells.push(await runShellLifecycle({
      cdp,
      artifact,
      shell,
      timeoutMs: config.timeoutMs,
      checks: report.checks,
      windowChecks: report.windowChecks,
      created,
    }));
  }

  report.rendererFailures = consoleCapture.failures;
  assert(report.rendererFailures.length === 0, 'renderer-errors', 'Renderer emitted errors during terminal lifecycle.', report.rendererFailures);
  report.ok = true;
} catch (error) {
  report.error = safeError(error);
  report.code = error?.code || 'runtime-probe-failed';
} finally {
  report.cleanup.attempted = created.size;
  if (cdp) {
    for (const [id, pid] of created) {
      try {
        await terminalApi(cdp, 'close', [id], 5000);
        await waitForProcessGone(pid, 10_000);
        report.cleanup.closed += 1;
      } catch {
        if (forceKillOwnedProcessTree(pid)) report.cleanup.closed += 1;
        else report.cleanup.failed += 1;
      }
    }
  }
  consoleCapture?.dispose();
  cdp?.close();
}

if (report.cleanup.failed > 0) {
  report.ok = false;
  report.code ||= 'cleanup-failed';
  report.error ||= 'One or more probe-created terminals could not be closed.';
}
emitJson(report, report.ok ? 0 : 1);
