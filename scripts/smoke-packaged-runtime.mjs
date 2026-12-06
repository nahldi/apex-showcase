import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig } from './channel-config.mjs';
import { resolveDevArtifact } from './dev-package-artifact.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      values.set(key, next);
      i += 1;
    } else {
      flags.add(key);
    }
  }
  return { values, flags };
}

const cli = parseArgs(process.argv.slice(2));

function option(name, fallback) {
  return cli.values.get(name) || fallback;
}

function currentCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capText(value, max = 12000) {
  if (!value) return '';
  return value.length > max ? value.slice(value.length - max) : value;
}

async function fetchJson(url, timeoutMs = 2000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: ac.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (event) => this.onMessage(event));
    ws.addEventListener('close', () => this.rejectAll(new Error('CDP socket closed')));
    ws.addEventListener('error', () => this.rejectAll(new Error('CDP socket error')));
  }

  static async connect(url, timeoutMs = 5000) {
    if (typeof WebSocket !== 'function') {
      throw new Error('Node global WebSocket is unavailable; use Node 22+');
    }
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting to CDP')), timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket connection failed'));
      }, { once: true });
    });
    return new CdpClient(ws);
  }

  async onMessage(event) {
    let text = '';
    if (typeof event.data === 'string') {
      text = event.data;
    } else if (event.data instanceof ArrayBuffer) {
      text = Buffer.from(event.data).toString('utf8');
    } else if (event.data && typeof event.data.text === 'function') {
      text = await event.data.text();
    } else {
      text = String(event.data || '');
    }
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!message.id) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
    else pending.resolve(message.result);
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  send(method, params = {}, timeoutMs = 10000) {
    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(payload);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  closeSocket() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function evaluate(cdp, expression, timeoutMs = 10000) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (result?.exceptionDetails) {
    const text = result.exceptionDetails.text || result.exceptionDetails.exception?.description || 'Runtime.evaluate failed';
    throw new Error(text);
  }
  return result?.result?.value;
}

async function connectRenderer(port, timeoutMs, childState) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    if (childState.exited) {
      throw new Error(`Packaged app exited before CDP was ready (code=${childState.code}, signal=${childState.signal})`);
    }
    try {
      const targets = await fetchJson(`http://127.0.0.1:${port}/json/list`, 1500);
      const pages = targets.filter((target) => target.webSocketDebuggerUrl && target.type === 'page');
      for (const target of pages) {
        let cdp = null;
        try {
          cdp = await CdpClient.connect(target.webSocketDebuggerUrl, 2500);
          const hasApi = await evaluate(cdp, '!!window.api', 2500);
          if (hasApi) return { target, cdp };
        } catch (err) {
          lastError = err;
        }
        cdp?.closeSocket();
      }
    } catch (err) {
      lastError = err;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for packaged renderer API${lastError ? `: ${lastError.message}` : ''}`);
}

async function waitForExit(child, timeoutMs) {
  if (!child || child.exitCode !== null || child.killed) return true;
  return await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });
}

async function gracefulClose(cdp, child) {
  try {
    await cdp.send('Browser.close', {}, 1500);
  } catch {
                                                                                
  }
  return await waitForExit(child, 5000);
}

async function fallbackKill(child) {
  if (!child || child.exitCode !== null || child.killed || !child.pid) return true;
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.once('exit', resolve);
      killer.once('error', resolve);
    });
  } else {
    try {
      child.kill('SIGKILL');
    } catch {}
  }
  return await waitForExit(child, 3000);
}

function expect(condition, message, failures) {
  if (!condition) failures.push(message);
}

function summarizeClaude(value) {
  return {
    signedIn: !!value?.signedIn,
    mode: value?.mode || null,
    apiKeySet: !!value?.apiKeySet,
    savedIdentityCount: Number(value?.savedIdentityCount || 0),
    error: value?.error || null,
  };
}

function summarizeOpenAI(value) {
  return {
    signedIn: !!value?.signedIn,
    mode: value?.mode || null,
    email: value?.email || null,
    planType: value?.planType || null,
    hasSavedAccount: !!value?.hasSavedAccount,
    inferenceVerified: !!value?.inferenceVerified,
    needsReauth: !!value?.needsReauth,
    requiresOpenaiAuth: !!value?.requiresOpenaiAuth,
    error: value?.error || null,
  };
}

async function rendererDeepChatSmoke(opts) {
  const api = window.api;
  const models = await api.claude.listModels().catch(() => []);
  const claudeModel =
    opts.claudeModel ||
    models.find((m) => m.id === 'claude-haiku-4-5')?.id ||
    models.find((m) => m.provider === 'claude')?.id ||
    'claude-haiku-4-5';
  const openaiModel =
    opts.openaiModel ||
    models.find((m) => m.provider === 'openai' && m.source === 'codex-app-server' && !m.hidden)?.id ||
    models.find((m) => m.provider === 'openai' && !m.hidden)?.id ||
    models.find((m) => /^(codex|gpt-|o\d|chatgpt)/i.test(m.id || ''))?.id ||
    'gpt-5.5';

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const tail = (text, max = 4000) => (text || '').length > max ? text.slice(text.length - max) : (text || '');
  const last = (arr) => Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null;
  const stateThreadId = (state) => state?.state?.openai?.codexThreadId || state?.openai?.codexThreadId || null;

  async function runChat({
    label,
    provider,
    model,
    prompt,
    marker,
    enableTools = false,
    providerState,
    sessionId,
    messages,
    maxTokens = 256,
    cancelAfterMs = 0,
    timeoutMs = 90_000,
  }) {
    const requestId = `smoke_${label}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    const sid = sessionId || `smoke_session_${label}_${Date.now().toString(36)}`;
    let output = '';
    let usage = null;
    let done = null;
    let error = '';
    let cancelOk = null;
    const toolUses = [];
    const toolResults = [];
    const providerStates = [];
    const off = [
      api.claude.onChunk(requestId, (chunk) => {
        output += chunk || '';
      }),
      api.claude.onToolUse(requestId, (info) => {
        toolUses.push(info || {});
      }),
      api.claude.onToolResult(requestId, (info) => {
        toolResults.push(info || {});
      }),
      api.claude.onUsage(requestId, (info) => {
        usage = info || usage;
      }),
      api.claude.onProviderState(requestId, (info) => {
        providerStates.push(info || {});
      }),
      api.claude.onDone(requestId, (info) => {
        done = info || {};
      }),
      api.claude.onError(requestId, (err) => {
        error = err || error;
      }),
    ];
    let cancelTimer = null;
    let timedOut = false;
    try {
      if (cancelAfterMs > 0) {
        cancelTimer = setTimeout(() => {
          api.claude.cancel(requestId)
            .then((ok) => {
              cancelOk = !!ok;
            })
            .catch(() => {
              cancelOk = false;
            });
        }, cancelAfterMs);
      }
      const chatPromise = api.claude.chat({
        requestId,
        model,
        provider,
        providerState,
        cwd: '',
        latestUserText: prompt,
        messages: messages || [{ role: 'user', content: prompt }],
        maxTokens,
        effort: 'low',
        sessionId: sid,
        enableTools,
        permissionMode: enableTools ? 'bypassPermissions' : 'default',
      }).then((result) => ({ result })).catch((err) => ({
        result: { ok: false, error: err && err.message ? err.message : String(err) },
      }));
      const timeoutPromise = delay(timeoutMs).then(() => {
        timedOut = true;
        return { result: { ok: false, error: `timeout after ${timeoutMs}ms` } };
      });
      const { result } = await Promise.race([chatPromise, timeoutPromise]);
      if (timedOut) {
        await api.claude.cancel(requestId).catch(() => false);
      }
      if (cancelTimer) {
        clearTimeout(cancelTimer);
        if (cancelOk === null && cancelAfterMs > 0) {
          await delay(100);
        }
      }
      const finalError = result?.error || error || '';
      return {
        label,
        provider,
        model,
        ok: !!result?.ok,
        error: finalError || null,
        done,
        markerFound: marker ? output.includes(marker) : false,
        outputTail: tail(output),
        outputLength: output.length,
        toolNames: toolUses.map((tool) => String(tool?.name || '')).filter(Boolean),
        toolUses: toolUses.length,
        toolResults: toolResults.length,
        usage,
        providerState: last(providerStates),
        threadId: stateThreadId(last(providerStates)),
        cancelOk,
        timedOut,
      };
    } finally {
      if (cancelTimer) clearTimeout(cancelTimer);
      for (const fn of off) {
        try { fn(); } catch {}
      }
    }
  }

  async function readClaudeRateLimits() {
    try {
      const response = await api.account.rateLimits();
      const data = response?.data || {};
      const unified = String(data['anthropic-ratelimit-unified-status'] || '').toLowerCase();
      const weekly = String(data['anthropic-ratelimit-unified-7d-status'] || '').toLowerCase();
      const overage = String(data['anthropic-ratelimit-unified-overage-status'] || '').toLowerCase();
      const retryAfterSeconds = Number.parseInt(data['retry-after'] || '', 10);
      const rateLimited =
        unified === 'rejected' ||
        weekly === 'rejected' ||
        overage === 'rejected' ||
        (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 60);
      return {
        ok: !!response?.ok,
        rateLimited,
        unifiedStatus: data['anthropic-ratelimit-unified-status'] || null,
        weeklyStatus: data['anthropic-ratelimit-unified-7d-status'] || null,
        overageStatus: data['anthropic-ratelimit-unified-overage-status'] || null,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
        error: response?.error || null,
      };
    } catch (err) {
      return {
        ok: false,
        rateLimited: false,
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  function skippedClaudeTurn(label, model, reason) {
    return {
      label,
      provider: 'claude',
      model,
      ok: false,
      skipped: true,
      rateLimited: true,
      error: reason,
      markerFound: false,
      outputTail: '',
      outputLength: 0,
      toolNames: [],
      toolUses: 0,
      toolResults: 0,
      usage: null,
      providerState: null,
      threadId: null,
      cancelOk: null,
      timedOut: false,
    };
  }

  async function runToolChatWithRetry({
    label,
    provider,
    model,
    prompt,
    marker,
    toolName,
    timeoutMs,
    maxTokens = 260,
  }) {
    const attempts = [];
    const prompts = [
      prompt,
      `STRICT TOOL REGRESSION TEST. You must call the ${toolName} tool with empty JSON arguments before your final answer. A direct answer without a ${toolName} tool call is a test failure. After the tool result arrives, reply with exactly ${marker} and no other text.`,
      `Call ${toolName} now. Do not explain, do not answer from memory, and do not print ${marker} until the ${toolName} tool result has been returned. Then print exactly ${marker}.`,
    ];
    for (let i = 0; i < prompts.length; i += 1) {
      const result = await runChat({
        label: i === 0 ? label : `${label}_retry_${i}`,
        provider,
        model,
        prompt: prompts[i],
        marker,
        enableTools: true,
        maxTokens,
        timeoutMs,
      });
      attempts.push({
        label: result.label,
        ok: result.ok,
        markerFound: result.markerFound,
        toolNames: result.toolNames,
        error: result.error,
        outputTail: result.outputTail,
      });
      if ((result.toolNames || []).includes(toolName)) {
        return { ...result, label, toolAttempts: attempts };
      }
    }
    const lastResult = attempts.length ? attempts[attempts.length - 1] : null;
    return {
      label,
      provider,
      model,
      ok: false,
      error: `missing ${toolName} tool call after ${attempts.length} attempt(s)`,
      done: null,
      markerFound: !!lastResult?.markerFound,
      outputTail: lastResult?.outputTail || '',
      outputLength: (lastResult?.outputTail || '').length,
      toolNames: lastResult?.toolNames || [],
      toolUses: 0,
      toolResults: 0,
      usage: null,
      providerState: null,
      threadId: null,
      cancelOk: null,
      timedOut: false,
      toolAttempts: attempts,
    };
  }

  const out = {
    models: { claude: claudeModel, openai: openaiModel, count: models.length },
    claudeRateLimits: null,
    claudeGenerationSkipped: false,
    claude: null,
    openaiFirst: null,
    openaiSecond: null,
    claudeTool: null,
    openaiTool: null,
    cancel: null,
  };

  if (!opts.skipClaudeChat) {
    out.claudeRateLimits = await readClaudeRateLimits();
    out.claudeGenerationSkipped = !!out.claudeRateLimits?.rateLimited && !opts.requireClaudeGeneration;
  }

  if (!opts.skipClaudeChat && !out.claudeGenerationSkipped) {
    out.claude = await runChat({
      label: 'claude_chat',
      provider: 'claude',
      model: claudeModel,
      prompt: 'Reply with exactly CAB_CLAUDE_SMOKE_OK and no other text.',
      marker: 'CAB_CLAUDE_SMOKE_OK',
      maxTokens: 80,
      timeoutMs: opts.turnTimeoutMs,
    });
  } else if (!opts.skipClaudeChat) {
    out.claude = skippedClaudeTurn('claude_chat', claudeModel, 'Claude generation skipped because account usage is rate-limited');
  }

  if (!opts.skipOpenaiChat) {
    const sessionId = `smoke_codex_persistent_${Date.now().toString(36)}`;
    out.openaiFirst = await runChat({
      label: 'openai_first',
      provider: 'openai',
      model: openaiModel,
      sessionId,
      prompt: 'Reply with exactly CAB_CODEX_SMOKE_ONE and no other text.',
      marker: 'CAB_CODEX_SMOKE_ONE',
      maxTokens: 120,
      timeoutMs: opts.turnTimeoutMs,
    });
    const providerState = out.openaiFirst?.providerState?.state || out.openaiFirst?.providerState || null;
    out.openaiSecond = await runChat({
      label: 'openai_second',
      provider: 'openai',
      model: openaiModel,
      sessionId,
      providerState,
      prompt: 'Reply with exactly CAB_CODEX_SMOKE_TWO and no other text.',
      marker: 'CAB_CODEX_SMOKE_TWO',
      messages: [
        { role: 'user', content: 'Reply with exactly CAB_CODEX_SMOKE_ONE and no other text.' },
        { role: 'assistant', content: out.openaiFirst?.outputTail || 'CAB_CODEX_SMOKE_ONE' },
        { role: 'user', content: 'Reply with exactly CAB_CODEX_SMOKE_TWO and no other text.' },
      ],
      maxTokens: 120,
      timeoutMs: opts.turnTimeoutMs,
    });
  }

  if (!opts.skipToolChat) {
    if (!opts.skipClaudeChat && !out.claudeGenerationSkipped) {
      out.claudeTool = await runToolChatWithRetry({
        label: 'claude_tool',
        provider: 'claude',
        model: claudeModel,
        prompt: 'Call the get_runtime tool exactly once. After the tool result, reply with exactly CAB_CLAUDE_TOOL_SMOKE_OK.',
        marker: 'CAB_CLAUDE_TOOL_SMOKE_OK',
        toolName: 'get_runtime',
        maxTokens: 260,
        timeoutMs: opts.turnTimeoutMs,
      });
    } else if (!opts.skipClaudeChat) {
      out.claudeTool = skippedClaudeTurn('claude_tool', claudeModel, 'Claude tool smoke skipped because account usage is rate-limited');
    }
    if (!opts.skipOpenaiChat) {
      out.openaiTool = await runToolChatWithRetry({
        label: 'openai_tool',
        provider: 'openai',
        model: openaiModel,
        prompt: 'Call the get_runtime tool exactly once. After the tool result, reply with exactly CAB_CODEX_TOOL_SMOKE_OK.',
        marker: 'CAB_CODEX_TOOL_SMOKE_OK',
        toolName: 'get_runtime',
        maxTokens: 260,
        timeoutMs: opts.turnTimeoutMs,
      });
    }
  }

  if (!opts.skipCancelChat && !opts.skipOpenaiChat) {
    out.cancel = await runChat({
      label: 'openai_cancel',
      provider: 'openai',
      model: openaiModel,
      prompt: 'Count upward from 1 to 100000, one number per line. Keep going until you hit the limit.',
      marker: 'CAB_CANCEL_SHOULD_NOT_APPEAR',
      maxTokens: 4000,
      cancelAfterMs: opts.cancelAfterMs,
      timeoutMs: Math.min(opts.turnTimeoutMs, 45_000),
    });
  }

  return out;
}

const channelName = option('channel', 'dev');
const timeoutMs = Number(option('timeout-ms', '45000'));
const deepTimeoutMs = Number(option('deep-timeout-ms', '240000'));
const deepTurnTimeoutMs = Number(option('deep-turn-timeout-ms', '90000'));
const bootOnly = cli.flags.has('boot-only');
const requireClaude = !bootOnly && !cli.flags.has('skip-claude-auth');
const requireOpenAI = !bootOnly && !cli.flags.has('skip-openai-auth');
const requireChatGpt = !bootOnly && !cli.flags.has('allow-api-key');
const runDeepChat = !bootOnly && cli.flags.has('deep-chat');
const channel = channelConfig(channelName);
const explicitExe = option('exe', '');
const devArtifact = !explicitExe && channel.channel === 'dev'
  ? resolveDevArtifact(root, { strictPointer: true })
  : null;
if (!explicitExe && channel.channel !== 'dev') {
  throw new Error('Production smoke requires --exe inside the publisher transaction; canonical prod output is never used.');
}
const exe = path.resolve(explicitExe || devArtifact.executablePath);
const expectedCommit = option(
  'expected-commit',
  devArtifact?.pointer?.sourceCommit || currentCommit() || 'any',
);

if (!fs.existsSync(exe)) {
  console.error(`Packaged executable not found: ${exe}`);
  console.error(`Run npm.cmd run package:${channel.channel === 'dev' ? 'dev' : 'prod'} first.`);
  process.exit(1);
}

const port = Number(option('port', '0')) || await freePort();
const appArgs = [`--remote-debugging-port=${port}`];
const isolatedUserData = option('user-data-dir', '');
if (isolatedUserData) appArgs.push(`--user-data-dir=${path.resolve(isolatedUserData)}`);
const child = spawn(exe, appArgs, {
  cwd: path.dirname(exe),
  windowsHide: true,
  env: {
    ...process.env,
    APEX_PACKAGED_SMOKE: '1',
    ...(isolatedUserData ? { APEX_USER_DATA_DIR: path.resolve(isolatedUserData) } : {}),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
const childState = { exited: false, code: null, signal: null };
child.stdout.on('data', (chunk) => { stdout = capText(stdout + chunk.toString('utf8')); });
child.stderr.on('data', (chunk) => { stderr = capText(stderr + chunk.toString('utf8')); });
child.once('exit', (code, signal) => {
  childState.exited = true;
  childState.code = code;
  childState.signal = signal;
});

let cdp = null;
try {
  const connected = await connectRenderer(port, timeoutMs, childState);
  cdp = connected.cdp;

  const snapshot = await evaluate(cdp, `
    (async () => {
      if (!window.api) return { hasApi: false, title: document.title, href: location.href };
      const call = async (name, fn) => {
        try {
          return { ok: true, value: await fn() };
        } catch (err) {
          return { ok: false, error: err && err.message ? err.message : String(err) };
        }
      };
      const channel = await call('channel', () => window.api.app.channelInfo());
      const openai = await call('openai', () => window.api.openai.status());
      const claude = await call('claude', () => window.api.auth.status());
      const tools = await call('tools', () => window.api.agentTools.list());
      const usageOpenai = await call('usageOpenai', () => window.api.usage.openai.get());
      return {
        hasApi: true,
        hasHeartbeat: typeof window.api.claude?.onHeartbeat === 'function',
        title: document.title,
        href: location.href,
        channel,
        openai,
        claude,
        tools,
        usageOpenai,
      };
    })()
  `, timeoutMs);

  const failures = [];
  const toolNames = Array.isArray(snapshot?.tools?.value)
    ? snapshot.tools.value.map((tool) => String(tool?.name || '')).filter(Boolean)
    : [];
  const requiredTools = [
    'browser_observe',
    'request_replay',
    'file_dialog_respond',
    'browser_set_headless',
    'computer_use',
    'run_routine',
    'routine_trigger',
  ];
  const channelInfo = snapshot?.channel?.value || {};
  const openaiStatus = snapshot?.openai?.value || {};
  const claudeProfile = snapshot?.claude?.value || {};

  expect(snapshot?.hasApi, 'renderer window.api is unavailable', failures);
  expect(snapshot?.hasHeartbeat, 'renderer heartbeat bridge is unavailable', failures);
  expect(snapshot?.channel?.ok, `channelInfo failed: ${snapshot?.channel?.error || 'unknown error'}`, failures);
  expect(channelInfo.channel === channel.channel, `expected channel ${channel.channel}, got ${channelInfo.channel || 'missing'}`, failures);
  expect(channelInfo.packageName === channel.packageName, `expected package ${channel.packageName}, got ${channelInfo.packageName || 'missing'}`, failures);
  expect(snapshot?.title === channelInfo.displayName, `expected window title ${channelInfo.displayName || 'missing'}, got ${snapshot?.title || 'missing'}`, failures);
  if (expectedCommit !== 'any') {
    expect(channelInfo.sourceCommit === expectedCommit, `expected sourceCommit ${expectedCommit}, got ${channelInfo.sourceCommit || 'missing'}`, failures);
  }

  expect(snapshot?.tools?.ok, `agentTools.list failed: ${snapshot?.tools?.error || 'unknown error'}`, failures);
  expect(toolNames.length >= 100, `expected a full tool catalog, got ${toolNames.length}`, failures);
  for (const name of requiredTools) {
    expect(toolNames.includes(name), `tool catalog is missing ${name}`, failures);
  }

  if (requireOpenAI) {
    expect(snapshot?.openai?.ok, `openai.status failed: ${snapshot?.openai?.error || 'unknown error'}`, failures);
    const openaiAuthReason = openaiStatus.needsReauth
      ? 'saved account needs sign-in again'
      : openaiStatus.hasSavedAccount
        ? 'saved account has not passed inference verification'
        : 'no saved account';
    expect(openaiStatus.signedIn, `OpenAI/Codex is not inference-ready: ${openaiStatus.error || openaiAuthReason}`, failures);
    if (requireChatGpt) {
      expect(openaiStatus.mode === 'chatgpt', `OpenAI/Codex must use ChatGPT subscription auth, got ${openaiStatus.mode || 'unknown'}`, failures);
    }
  }

  if (requireClaude) {
    expect(snapshot?.claude?.ok, `Claude auth status failed: ${snapshot?.claude?.error || 'unknown error'}`, failures);
    const claudeApiKeyReady = claudeProfile.apiKeySet && claudeProfile.mode === 'apiKey';
    const claudeSubscriptionReady = claudeProfile.mode === 'oauth'
      && String(claudeProfile.scope || '').split(/\s+/).includes('user:sessions:claude_code');
    expect(claudeProfile.signedIn && (claudeApiKeyReady || claudeSubscriptionReady),
      `Claude inference needs subscription sign-in or a Console API key: ${claudeProfile.error || 'connect one in Settings'}`, failures);
  }

  const summary = {
    exe,
    title: snapshot?.title || null,
    href: snapshot?.href || null,
    channel: {
      channel: channelInfo.channel || null,
      displayName: channelInfo.displayName || null,
      packageName: channelInfo.packageName || null,
      buildId: channelInfo.buildId || null,
      sourceCommit: channelInfo.sourceCommit || null,
    },
    openai: summarizeOpenAI(openaiStatus),
    claude: summarizeClaude(claudeProfile),
    toolCount: toolNames.length,
    requiredTools: Object.fromEntries(requiredTools.map((name) => [name, toolNames.includes(name)])),
    usageOpenaiOk: !!snapshot?.usageOpenai?.ok,
    heartbeatBridgeOk: !!snapshot?.hasHeartbeat,
  };

  if (runDeepChat && failures.length === 0) {
    const deep = await evaluate(cdp, `(${rendererDeepChatSmoke.toString()})(${JSON.stringify({
      claudeModel: option('claude-model', ''),
      openaiModel: option('openai-model', ''),
      skipClaudeChat: cli.flags.has('skip-claude-chat'),
      skipOpenaiChat: cli.flags.has('skip-openai-chat'),
      skipToolChat: cli.flags.has('skip-tool-chat'),
      skipCancelChat: cli.flags.has('skip-cancel-chat'),
      requireClaudeGeneration: cli.flags.has('require-claude-generation'),
      turnTimeoutMs: deepTurnTimeoutMs,
      cancelAfterMs: Number(option('cancel-after-ms', '800')),
    })})`, deepTimeoutMs);
    summary.deepChat = deep;
    const claudeRateLimited =
      !cli.flags.has('require-claude-generation') &&
      (deep?.claudeGenerationSkipped || deep?.claude?.rateLimited || deep?.claudeRateLimits?.rateLimited);
    if (!cli.flags.has('skip-claude-chat')) {
      if (!claudeRateLimited) {
        expect(deep?.claude?.ok && deep.claude.markerFound, `Claude chat smoke failed: ${deep?.claude?.error || deep?.claude?.outputTail || 'no marker'}`, failures);
      } else {
        expect(deep?.claude?.skipped && deep?.claudeRateLimits?.rateLimited, 'Claude chat smoke skipped without explicit rate-limit evidence', failures);
      }
    }
    if (!cli.flags.has('skip-openai-chat')) {
      expect(deep?.openaiFirst?.ok && deep.openaiFirst.markerFound, `Codex/OpenAI first chat smoke failed: ${deep?.openaiFirst?.error || deep?.openaiFirst?.outputTail || 'no marker'}`, failures);
      expect(deep?.openaiFirst?.threadId, 'Codex/OpenAI first turn did not emit a persistent thread id', failures);
      expect(deep?.openaiSecond?.ok && deep.openaiSecond.markerFound, `Codex/OpenAI resumed chat smoke failed: ${deep?.openaiSecond?.error || deep?.openaiSecond?.outputTail || 'no marker'}`, failures);
      expect(deep?.openaiSecond?.threadId && deep.openaiSecond.threadId === deep.openaiFirst.threadId, 'Codex/OpenAI resumed turn did not keep the same thread id', failures);
    }
    if (!cli.flags.has('skip-tool-chat')) {
      if (!cli.flags.has('skip-claude-chat')) {
        if (!claudeRateLimited) {
          expect(deep?.claudeTool?.ok && deep.claudeTool.markerFound, `Claude tool-call smoke failed: ${deep?.claudeTool?.error || deep?.claudeTool?.outputTail || 'no marker'}`, failures);
          expect((deep?.claudeTool?.toolNames || []).includes('get_runtime'), `Claude tool-call smoke did not call get_runtime (called: ${(deep?.claudeTool?.toolNames || []).join(', ') || 'none'})`, failures);
        } else {
          expect(deep?.claudeTool?.skipped && deep?.claudeRateLimits?.rateLimited, 'Claude tool-call smoke skipped without explicit rate-limit evidence', failures);
        }
      }
      if (!cli.flags.has('skip-openai-chat')) {
        expect(deep?.openaiTool?.ok && deep.openaiTool.markerFound, `Codex/OpenAI tool-call smoke failed: ${deep?.openaiTool?.error || deep?.openaiTool?.outputTail || 'no marker'}`, failures);
        expect((deep?.openaiTool?.toolNames || []).includes('get_runtime'), `Codex/OpenAI tool-call smoke did not call get_runtime (called: ${(deep?.openaiTool?.toolNames || []).join(', ') || 'none'})`, failures);
      }
    }
    if (!cli.flags.has('skip-cancel-chat') && !cli.flags.has('skip-openai-chat')) {
      expect(deep?.cancel?.cancelOk === true, 'Codex/OpenAI cancellation smoke did not acknowledge cancel', failures);
      expect(!deep?.cancel?.ok || /cancel|abort|interrupt/i.test(deep?.cancel?.error || ''), 'Codex/OpenAI cancellation smoke completed like a normal turn', failures);
    }
  }

  console.log(JSON.stringify(summary, null, 2));

  if (failures.length) {
    console.error('\nPackaged runtime smoke failed:');
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
} catch (err) {
  console.error(`Packaged runtime smoke failed: ${err instanceof Error ? err.message : String(err)}`);
  if (stdout) console.error(`\nstdout tail:\n${stdout}`);
  if (stderr) console.error(`\nstderr tail:\n${stderr}`);
  process.exit(1);
} finally {
  let closed = false;
  if (cdp) {
    closed = await gracefulClose(cdp, child);
    cdp.closeSocket();
  }
  if (!closed) {
    await fallbackKill(child);
  }
}
