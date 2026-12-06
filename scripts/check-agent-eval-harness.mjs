#!/usr/bin/env node
                                                                           
                                                                                
                                                                              
                                                               

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const modalPath = path.join(root, 'src', 'components', 'AgentEvalHarnessModal.tsx');
let modal = fs.readFileSync(modalPath, 'utf8').replace(/\r\n/g, '\n');
const fixtureMutation = process.env.APEX_GUARD_FIXTURE_MUTATION || '';

if (fixtureMutation === 'eval-unbounded-workers') {
  const before = 'Math.min(2, initial.length)';
  const mutated = modal.replace(before, 'initial.length');
  if (mutated === modal) throw new Error('fixture setup failed: bounded worker expression not found');
  modal = mutated;
} else if (fixtureMutation) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixtureMutation}`);
}

function extractFunction(source, name) {
  const sourceFile = ts.createSourceFile('AgentEvalHarnessModal.tsx', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let found = null;
  const visit = (node) => {
    if (!found && ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node.getText(sourceFile);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!found) throw new Error(`production helper ${name} not found`);
  return found;
}

const extracted = ['parsePromptVariants', 'defaultSelection', 'runOne', 'runEval']
  .map((name) => extractFunction(modal, name))
  .join('\n\n');

const harnessSource = `
  const SETTINGS_KEY = 'agentEvalRuns';
  let selected = [];
  let prompt = '';
  let promptVariantsText = '';
  let running = false;
  let effort = 'low';
  let toolsEnabled = false;
  let savedRuns = [];
  let rows = [];
  let runningState = false;
  let savedState = [];
  const currentRunIdRef = { current: '' };
  const activeRequestsRef = { current: [] };
  const cancelledRef = { current: false };
  let active = null;
  let runtime = null;

  const providerForModel = (id) => id.startsWith('gpt-') ? 'openai'
    : id.startsWith('grok-') ? 'xai'
      : id.startsWith('kimi-') ? 'moonshot'
        : 'claude';
  const providerLabel = (provider) => ({ openai: 'OpenAI', xai: 'xAI', moonshot: 'Moonshot', claude: 'Claude' }[provider] || provider);
  const setRows = (next) => { rows = typeof next === 'function' ? next(rows) : next; };
  const setRunning = (next) => { runningState = next; };
  const setSavedRuns = (next) => { savedState = next; };

  const listener = (kind, requestId, callback) => {
    const key = kind + ':' + requestId;
    runtime.listeners.set(key, callback);
    return () => { runtime.unsubscribed += 1; runtime.listeners.delete(key); };
  };
  const emit = (kind, requestId, value) => runtime.listeners.get(kind + ':' + requestId)?.(value);
  const window = {
    api: {
      settings: {
        set: async (value) => { runtime.settingWrites.push(value); return true; },
      },
      claude: {
        onChunk: (id, cb) => listener('chunk', id, cb),
        onReset: (id, cb) => listener('reset', id, cb),
        onUsage: (id, cb) => listener('usage', id, cb),
        onToolUse: (id, cb) => listener('toolUse', id, cb),
        onToolResult: (id, cb) => listener('toolResult', id, cb),
        onError: (id, cb) => listener('error', id, cb),
        cancel: async () => true,
        chat: async (payload) => {
          runtime.payloads.push(payload);
          runtime.active += 1;
          runtime.maxActive = Math.max(runtime.maxActive, runtime.active);
          emit('chunk', payload.requestId, 'answer:' + payload.latestUserText);
          emit('usage', payload.requestId, { input_tokens: 11, output_tokens: 7 });
          emit('toolUse', payload.requestId, { name: 'read_file' });
          emit('toolResult', payload.requestId, { result: 'ok' });
          if (runtime.cancelOnFirst && !runtime.interrupted) {
            runtime.interrupted = true;
            cancelledRef.current = true;
          }
          if (runtime.supersedeOnFirst && !runtime.interrupted) {
            runtime.interrupted = true;
            currentRunIdRef.current = 'newer-run';
          }
          await new Promise((resolve) => setTimeout(resolve, runtime.delayMs));
          runtime.active -= 1;
          return { ok: true };
        },
      },
    },
  };

  ${extracted}

  export { parsePromptVariants, defaultSelection };
  export async function exerciseRunEval(options = {}) {
    selected = options.selected || [];
    prompt = options.prompt || '';
    promptVariantsText = options.variants || '';
    running = options.running || false;
    effort = options.effort || 'high';
    toolsEnabled = options.toolsEnabled || false;
    savedRuns = options.savedRuns || [];
    rows = [];
    runningState = false;
    savedState = [];
    active = { id: 'session-1', workspaceDir: 'C:/repo', model: 'claude-fable-5' };
    currentRunIdRef.current = '';
    activeRequestsRef.current = [];
    cancelledRef.current = false;
    runtime = {
      active: 0,
      maxActive: 0,
      delayMs: options.delayMs ?? 4,
      payloads: [],
      listeners: new Map(),
      unsubscribed: 0,
      settingWrites: [],
      cancelOnFirst: !!options.cancelOnFirst,
      supersedeOnFirst: !!options.supersedeOnFirst,
      interrupted: false,
    };
    await runEval();
    return {
      rows,
      runningState,
      savedState,
      activeRequests: [...activeRequestsRef.current],
      cancelled: cancelledRef.current,
      currentRunId: currentRunIdRef.current,
      maxActive: runtime.maxActive,
      payloads: runtime.payloads,
      unsubscribed: runtime.unsubscribed,
      settingWrites: runtime.settingWrites,
    };
  }
`;

let evalHarness;
try {
  const compiled = await transform(harnessSource, { loader: 'ts', format: 'esm', target: 'es2022' });
  evalHarness = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`);
} catch (error) {
  throw new Error(`check-agent-eval-harness: production eval helpers must execute in isolation: ${error?.message || error}`);
}

const variants = evalHarness.parsePromptVariants(
  ' base prompt ',
  Array.from({ length: 10 }, (_, index) => `variant ${index + 1}`).join('\n---\n'),
);
assert.equal(variants.length, 8, 'prompt variants must stay capped at eight total prompts');
assert.deepEqual(variants.map((variant) => variant.label), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 'variant labels must be stable and ordered');
assert.equal(variants[0].text, 'base prompt', 'the base prompt must be trimmed and remain first');
assert.deepEqual(evalHarness.parsePromptVariants('', '  alternate  '), [{ label: 'A', text: 'alternate' }], 'a non-empty alternate must run even when the base is blank');

const defaults = evalHarness.defaultSelection([
  { id: 'claude-fable-5' },
  { id: 'gpt-5.6-sol' },
  { id: 'grok-4.5' },
], 'gpt-5.6-sol');
assert.deepEqual(defaults, ['gpt-5.6-sol', 'claude-fable-5'], 'active model plus one co-equal provider default must be selected without duplicates');

const run = await evalHarness.exerciseRunEval({
  selected: ['claude-fable-5', 'gpt-5.6-sol', 'grok-4.5'],
  prompt: 'base',
  variants: 'variant B\n---\nvariant C',
  toolsEnabled: true,
});
assert.equal(run.rows.length, 9, 'three models by three variants must create nine result rows');
assert.ok(run.rows.every((row) => row.status === 'done' && row.output.startsWith('answer:')), 'every scheduled row must stream and settle');
assert.ok(run.rows.every((row) => row.inputTokens === 11 && row.outputTokens === 7 && row.toolUses === 1), 'usage and tool telemetry must reach every row');
assert.equal(run.maxActive, 2, 'the real worker pool must never exceed two concurrent provider requests');
assert.equal(run.payloads.length, 9, 'every model x variant row must call the provider exactly once');
assert.ok(run.payloads.every((payload) => payload.enableTools === true && payload.permissionMode === 'plan'), 'tool-enabled evals must use plan-mode safety');
assert.equal(run.savedState.length, 1, 'a completed matrix must be retained as one saved run');
assert.equal(run.savedState[0].rows.length, 9, 'the saved run must contain every completed row');
assert.equal(run.settingWrites.length, 1, 'a completed run must persist exactly once');
assert.equal(run.activeRequests.length, 0, 'settled provider requests must be removed from the active registry');
assert.equal(run.unsubscribed, 9 * 6, 'every stream listener must unsubscribe after its request settles');
assert.equal(run.runningState, false, 'the current completed run must clear its running state');

const cancelled = await evalHarness.exerciseRunEval({
  selected: ['claude-fable-5', 'gpt-5.6-sol'],
  prompt: 'cancel me',
  cancelOnFirst: true,
});
assert.ok(cancelled.rows.some((row) => row.status === 'cancelled'), 'cancellation during a request must settle the affected row as cancelled');
assert.equal(cancelled.settingWrites.length, 0, 'cancelled runs must not be saved');
assert.equal(cancelled.runningState, false, 'the cancelled current run must clear its running state');

const superseded = await evalHarness.exerciseRunEval({
  selected: ['claude-fable-5', 'gpt-5.6-sol'],
  prompt: 'old run',
  supersedeOnFirst: true,
});
assert.equal(superseded.settingWrites.length, 0, 'a superseded run must never overwrite saved state');
assert.equal(superseded.runningState, true, 'a superseded run must not clear the newer run\'s running state');
assert.equal(superseded.currentRunId, 'newer-run', 'the newer run identity must survive late settlement');

const empty = await evalHarness.exerciseRunEval({ selected: [], prompt: 'nothing' });
assert.equal(empty.payloads.length, 0, 'an empty model selection must not call a provider');

                                                                        
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
assert.match(pkg, /"check:agent-eval"\s*:\s*"node scripts\/check-agent-eval-harness\.mjs"/, 'package.json must register check:agent-eval');

console.log('check-agent-eval-harness: OK (real scheduler, provider path, telemetry, cancellation, and supersede behavior executed)');
