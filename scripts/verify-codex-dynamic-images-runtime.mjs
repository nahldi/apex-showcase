#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import {
  ProbeFailure,
  bindDevArtifact,
  connectBoundDevRenderer,
  emitJson,
  evaluate,
  installConsoleFailureCapture,
  option,
  parseArgs,
  publicArtifactSummary,
  resolveProbeConfig,
  safeError,
  selfTestCommon,
} from './runtime-cdp-probe-lib.mjs';

const PROBE = 'codex-dynamic-images-runtime';
const HELP = `
Verify two live Codex browser_screenshot image deliveries and exact thread resume
against an already-running hidden Apex Dev artifact.

Usage:
  node scripts/verify-codex-dynamic-images-runtime.mjs --help
  node scripts/verify-codex-dynamic-images-runtime.mjs --self-test
  node scripts/verify-codex-dynamic-images-runtime.mjs --dry-run [artifact options]
  node scripts/verify-codex-dynamic-images-runtime.mjs --live \\
    --cdp-port <port> --build-id <dev-build-id> --artifact-sha <sha256> \\
    [--model gpt-5.6-sol] [--effort ascend]

Environment equivalents:
  APEX_DEV_RUNTIME_PROBE=1
  APEX_CDP_PORT=<port>
  APEX_EXPECTED_BUILD_ID=<dev-build-id>
  APEX_EXPECTED_ARTIFACT_SHA=<sha256>
  APEX_RUNTIME_TIMEOUT_MS=<10000..900000>
  APEX_CODEX_MODEL=gpt-5.6-sol
  APEX_CODEX_EFFORT=ascend

The probe starts only an ephemeral loopback fixture server. It never launches
or stops Apex, copies auth files, or prints tokens, screenshot data, model text,
fixture secrets, Codex thread ids, cookies, or credentials.
`;

function assert(condition, code, message, detail = undefined) {
  if (!condition) throw new ProbeFailure(code, message, detail);
}

function fixtureHtml(label, hiddenToken, colorA, colorB) {
  const safeLabel = String(label).replace(/[^A-Z0-9_-]/g, '');
  const safeToken = String(hiddenToken).replace(/[^A-Z0-9_-]/g, '');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Apex image fixture ${safeLabel}</title>
  <style>html,body{width:100%;height:100%;margin:0;overflow:hidden}body{display:grid;place-items:center;background:${colorA};color:${colorB};font-family:Arial,sans-serif}.card{padding:64px;border:18px solid currentColor;border-radius:36px;text-align:center}.label{font-size:38px;font-weight:700}.token{margin-top:24px;font:900 78px/1 monospace;letter-spacing:4px}</style></head>
  <body><main class="card"><div class="label">APEX SCREENSHOT ${safeLabel}</div><div class="token">${safeToken}</div></main></body></html>`;
}

async function startFixtureServer(secretA, secretB) {
  const pages = new Map([
    ['/a', fixtureHtml('A', secretA, '#081A33', '#F5D36A')],
    ['/b', fixtureHtml('B', secretB, '#F4EEE4', '#4B176D')],
  ]);
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
    const html = pages.get(pathname);
    if (!html) {
      response.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      response.end('not found');
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
    });
    response.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  server.unref();
  const address = server.address();
  if (!address || typeof address !== 'object') throw new ProbeFailure('fixture-listen', 'Loopback fixture server did not bind.');
  return {
    urls: [`http://127.0.0.1:${address.port}/a`, `http://127.0.0.1:${address.port}/b`],
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

async function rendererCodexImageProbe(opts) {
  const api = window.api;
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const hash = (value) => {
    let out = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      out ^= value.charCodeAt(index);
      out = Math.imul(out, 16777619);
    }
    return (out >>> 0).toString(16).padStart(8, '0');
  };
  const threadIdOf = (event) => event?.state?.openai?.codexThreadId || event?.openai?.codexThreadId || null;
  const poisonPattern = /output\[\d+\]\.image_url|\b400\b|rebuild(?:ing)?|reconnect(?:ing)?|invalid\s+image[_ ]?url|poison/i;

  async function runTurn({ label, prompt, sessionId, messages, providerState, maxTokens }) {
    const requestId = `runtime_${label}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    let output = '';
    const toolUses = [];
    const toolResults = [];
    const providerStates = [];
    const errors = [];
    let resetCount = 0;
    let done = null;
    let timedOut = false;
    const off = [
      api.claude.onChunk(requestId, (text) => { output += String(text || ''); }),
      api.claude.onReset(requestId, () => { resetCount += 1; }),
      api.claude.onToolUse(requestId, (info) => {
        toolUses.push({ id: String(info?.id || ''), name: String(info?.name || '') });
      }),
      api.claude.onToolResult(requestId, (info) => {
        const raw = String(info?.result || '');
        toolResults.push({
          id: String(info?.id || ''),
          name: String(info?.name || ''),
          length: raw.length,
          hash: hash(raw),
          poison: poisonPattern.test(raw),
        });
      }),
      api.claude.onProviderState(requestId, (info) => { providerStates.push(info || {}); }),
      api.claude.onDone(requestId, (info) => { done = info || {}; }),
      api.claude.onError(requestId, (error) => { errors.push(String(error || '')); }),
    ];
    try {
      const call = api.claude.chat({
        requestId,
        model: opts.model,
        provider: 'openai',
        providerState,
        cwd: '',
        latestUserText: prompt,
        messages,
        maxTokens,
        effort: opts.effort,
        sessionId,
        enableTools: true,
        permissionMode: 'bypassPermissions',
      }).then((result) => ({ result })).catch((error) => ({ result: { ok: false, error: error?.message || String(error) } }));
      const timeout = delay(opts.turnTimeoutMs).then(() => {
        timedOut = true;
        return { result: { ok: false, error: 'runtime turn timeout' } };
      });
      const { result } = await Promise.race([call, timeout]);
      if (timedOut) await api.claude.cancel(requestId).catch(() => false);
      if (result?.error) errors.push(String(result.error));
      const stateEvent = [...providerStates].reverse().find((event) => threadIdOf(event)) || null;
      return {
        ok: !!result?.ok,
        output,
        outputLength: output.length,
        toolUses,
        toolResults,
        providerState: stateEvent?.state || stateEvent || null,
        threadId: threadIdOf(stateEvent),
        resetCount,
        done: !!done,
        timedOut,
        poisonDetected: poisonPattern.test(output) || errors.some((error) => poisonPattern.test(error)) || toolResults.some((item) => item.poison),
        errorCount: errors.length,
      };
    } finally {
      for (const dispose of off) {
        try { dispose(); } catch {}
      }
    }
  }

  const auth = await api.openai.status().catch(() => null);
  const models = await api.claude.listModels().catch(() => []);
  const modelAvailable = Array.isArray(models) && models.some((model) => model?.id === opts.model && model?.provider === 'openai');
  if (!auth?.signedIn || !modelAvailable) {
    return {
      authSignedIn: !!auth?.signedIn,
      authMode: auth?.mode || null,
      modelAvailable,
      first: null,
      second: null,
    };
  }

  const sessionId = `codex_image_runtime_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const firstPrompt = [
    'STRICT APEX RUNTIME IMAGE TRANSPORT TEST.',
    'Use exactly these four Apex HOST tool calls, in this order, with no other tool calls:',
    `1. browser_navigate to ${opts.urls[0]}`,
    '2. browser_screenshot with empty arguments',
    `3. browser_navigate to ${opts.urls[1]}`,
    '4. browser_screenshot with empty arguments',
    'Do not use browser_get_text, browser_observe, browser_eval, shell, files, web search, collaboration, or any text/DOM extraction.',
    'Read the large token on each page visually from the screenshot pixels.',
    `After both screenshots, reply with exactly: ${opts.finalNonce} <first-page-token> <second-page-token>`,
    'No markdown or extra text.',
  ].join('\n');
  const first = await runTurn({
    label: 'images',
    prompt: firstPrompt,
    sessionId,
    messages: [{ role: 'user', content: firstPrompt }],
    maxTokens: 1200,
  });
  const expectedFirst = `${opts.finalNonce} ${opts.secretA} ${opts.secretB}`;
  const browserSequence = first.toolUses.filter((item) => item.name.startsWith('browser_')).map((item) => item.name);
  const screenshotResults = first.toolResults.filter((item) => item.name === 'browser_screenshot');
  const firstSummary = {
    ok: first.ok,
    done: first.done,
    timedOut: first.timedOut,
    finalNonceExact: first.output.trim() === expectedFirst,
    hiddenImageSecretsRecovered: first.output.includes(opts.secretA) && first.output.includes(opts.secretB),
    outputLength: first.outputLength,
    browserSequence,
    allToolCount: first.toolUses.length,
    screenshotResultCount: screenshotResults.length,
    screenshotResultIdsDistinct: screenshotResults.length === 2 && screenshotResults[0].id && screenshotResults[0].id !== screenshotResults[1].id,
    screenshotResultHashes: screenshotResults.map((item) => item.hash),
    screenshotResultLengths: screenshotResults.map((item) => item.length),
    threadIdPresent: !!first.threadId,
    resetCount: first.resetCount,
    errorCount: first.errorCount,
    poisonDetected: first.poisonDetected,
  };

  const secondPrompt = `Resume this exact Codex thread and reply with exactly ${opts.resumeNonce} and no other text. Do not call a tool.`;
  const second = await runTurn({
    label: 'resume',
    prompt: secondPrompt,
    sessionId,
    providerState: first.providerState,
    messages: [
      { role: 'user', content: firstPrompt },
      { role: 'assistant', content: first.output },
      { role: 'user', content: secondPrompt },
    ],
    maxTokens: 200,
  });
  const secondSummary = {
    ok: second.ok,
    done: second.done,
    timedOut: second.timedOut,
    resumeNonceExact: second.output.trim() === opts.resumeNonce,
    outputLength: second.outputLength,
    toolCount: second.toolUses.length,
    threadIdPresent: !!second.threadId,
    exactThreadResumed: !!first.threadId && second.threadId === first.threadId,
    resetCount: second.resetCount,
    errorCount: second.errorCount,
    poisonDetected: second.poisonDetected,
  };

  return {
    authSignedIn: true,
    authMode: auth?.mode || null,
    modelAvailable: true,
    first: firstSummary,
    second: secondSummary,
  };
}

function runSelfTest() {
  const one = fixtureHtml('A', 'ALPHA-1234-ABCD', '#000000', '#ffffff');
  const two = fixtureHtml('B', 'BRAVO-5678-EFGH', '#ffffff', '#000000');
  assert(one.includes('ALPHA-1234-ABCD') && two.includes('BRAVO-5678-EFGH') && one !== two,
    'fixture-html', 'Distinct fixture HTML generation failed.');
  assert(!one.includes('<script') && !two.includes('<script'), 'fixture-script', 'Fixture unexpectedly contains script.');
  return { ...selfTestCommon(), distinctFixturePages: true, scriptlessFixture: true };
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
let model;
let effort;
try {
  config = resolveProbeConfig(cli, PROBE);
  model = option(cli, 'model', 'APEX_CODEX_MODEL', 'gpt-5.6-sol');
  effort = option(cli, 'effort', 'APEX_CODEX_EFFORT', 'ascend');
  assert(/^[a-z0-9._-]{2,80}$/i.test(model), 'bad-model', 'Invalid --model value.');
  assert(/^(?:low|medium|high|xhigh|ascend)$/i.test(effort), 'bad-effort', 'Invalid --effort value.');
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
    startedFixtureServer: false,
    artifact: publicArtifactSummary(artifact),
    model,
    effort,
    planned: ['two distinct browser screenshots', 'hidden-token pixel recovery', 'top-level image delivery', 'exact Codex thread resume'],
  });
  process.exit(0);
}

const report = {
  ok: false,
  probe: PROBE,
  artifact: publicArtifactSummary(artifact),
  model,
  effort,
  first: null,
  second: null,
  rendererFailures: [],
  cleanup: { fixtureServerClosed: false, cdpClosed: true },
};
const secretA = `ALPHA-${randomBytes(4).toString('hex').toUpperCase()}`;
const secretB = `BRAVO-${randomBytes(4).toString('hex').toUpperCase()}`;
const finalNonce = `APEX_IMAGE_FINAL_${randomBytes(6).toString('hex').toUpperCase()}`;
const resumeNonce = `APEX_IMAGE_RESUME_${randomBytes(6).toString('hex').toUpperCase()}`;
let fixture;
let cdp;
let consoleCapture;

try {
  fixture = await startFixtureServer(secretA, secretB);
  const connected = await connectBoundDevRenderer(config, artifact);
  cdp = connected.cdp;
  report.cleanup.cdpClosed = false;
  consoleCapture = installConsoleFailureCapture(cdp);
  await consoleCapture.enable();

  const result = await evaluate(cdp, `(${rendererCodexImageProbe.toString()})(${JSON.stringify({
    urls: fixture.urls,
    secretA,
    secretB,
    finalNonce,
    resumeNonce,
    model,
    effort,
    turnTimeoutMs: config.timeoutMs,
  })})`, Math.min(900_000, config.timeoutMs * 2 + 30_000));
  report.first = result?.first || null;
  report.second = result?.second || null;
  report.auth = { signedIn: !!result?.authSignedIn, mode: result?.authMode || null };
  report.modelAvailable = !!result?.modelAvailable;
  report.rendererFailures = consoleCapture.failures;

  assert(result?.authSignedIn, 'codex-signed-out', 'Apex Dev OpenAI/Codex account is not signed in.');
  assert(result?.modelAvailable, 'codex-model-missing', 'Requested Codex model is not available in the bound artifact.');
  assert(report.first?.ok && report.first?.done && !report.first?.timedOut, 'codex-first-turn', 'First Codex image turn did not complete cleanly.');
  assert(JSON.stringify(report.first?.browserSequence) === JSON.stringify([
    'browser_navigate', 'browser_screenshot', 'browser_navigate', 'browser_screenshot',
  ]), 'codex-browser-sequence', 'Codex did not execute the exact four-call browser sequence.', report.first?.browserSequence);
  assert(report.first?.allToolCount === 4, 'codex-extra-tools', 'Codex used an unexpected tool during the image proof.');
  assert(report.first?.screenshotResultCount === 2 && report.first?.screenshotResultIdsDistinct,
    'codex-screenshot-results', 'Two distinct browser_screenshot dynamic responses were not observed.');
  assert(report.first?.hiddenImageSecretsRecovered && report.first?.finalNonceExact,
    'codex-image-pixels-missing', 'Codex did not recover both unprompted fixture tokens from screenshot pixels.');
  assert(report.first?.threadIdPresent, 'codex-thread-missing', 'First Codex turn did not emit a codexThreadId.');
  assert(report.first?.resetCount === 0 && report.first?.errorCount === 0 && !report.first?.poisonDetected,
    'codex-image-recovery-loop', 'First turn emitted reset/error/400/image-url/rebuild/reconnect evidence.');
  assert(report.second?.ok && report.second?.done && !report.second?.timedOut && report.second?.resumeNonceExact,
    'codex-second-turn', 'Second Codex nonce turn did not complete exactly.');
  assert(report.second?.exactThreadResumed && report.second?.threadIdPresent,
    'codex-thread-not-resumed', 'Second user turn did not resume the exact codexThreadId.');
  assert(report.second?.toolCount === 0, 'codex-second-turn-tool', 'Second Codex turn unexpectedly called a tool.');
  assert(report.second?.resetCount === 0 && report.second?.errorCount === 0 && !report.second?.poisonDetected,
    'codex-second-recovery-loop', 'Second turn emitted reset/error/400/image-url/rebuild/reconnect evidence.');
  assert(report.rendererFailures.length === 0, 'renderer-errors', 'Renderer emitted errors during Codex image probe.', report.rendererFailures);
  report.ok = true;
} catch (error) {
  report.error = safeError(error);
  report.code = error?.code || 'runtime-probe-failed';
} finally {
  consoleCapture?.dispose();
  if (cdp) {
    cdp.close();
    report.cleanup.cdpClosed = true;
  }
  if (fixture) {
    try {
      await fixture.close();
      report.cleanup.fixtureServerClosed = true;
    } catch {}
  }
}

if (!report.cleanup.fixtureServerClosed || !report.cleanup.cdpClosed) {
  report.ok = false;
  report.code ||= 'cleanup-failed';
  report.error ||= 'Probe cleanup did not close every owned resource.';
}
emitJson(report, report.ok ? 0 : 1);
