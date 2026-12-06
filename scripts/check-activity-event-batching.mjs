#!/usr/bin/env node
                                                                           
                                                                        
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const panelPath = path.join(root, 'src', 'components', 'ActivityPanel.tsx');
let panel = fs.readFileSync(panelPath, 'utf8').replace(/\r\n/g, '\n');

                                                                            
                          
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixtureMutation = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

function fail(message) {
  throw new Error(`check-activity-event-batching: ${message}`);
}

function matchingDelimiter(source, openAt, openChar, closeChar) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === openChar) depth += 1;
    else if (char === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function directCallNames(source) {
  const names = [];
  const call = /(?:^|[\[{,;])\s*(?:(?:await|void)\s+)*([A-Za-z_$][\w$]*)\s*\(/g;
  let match;
  while ((match = call.exec(source))) names.push(match[1]);
  return names;
}

function callSlice(source, marker, from = 0) {
  const markerAt = source.indexOf(marker, from);
  if (markerAt < 0) return null;
  const open = source.indexOf('(', markerAt + marker.length);
  const close = open < 0 ? -1 : matchingDelimiter(source, open, '(', ')');
  return open >= 0 && close > open ? { start: markerAt, end: close + 1, body: source.slice(open + 1, close) } : null;
}

function containsInOrder(source, markers) {
  let cursor = 0;
  for (const marker of markers) {
    const at = source.indexOf(marker, cursor);
    if (at < 0) return false;
    cursor = at + marker.length;
  }
  return true;
}

async function activityRefreshShape(source) {
  const initialAt = source.indexOf('Promise.all(');
  if (initialAt < 0) fail('could not find the ActivityPanel initial Promise.all load');
  const arrayOpen = source.indexOf('[', initialAt);
  const arrayClose = arrayOpen < 0 ? -1 : matchingDelimiter(source, arrayOpen, '[', ']');
  if (arrayOpen < 0 || arrayClose < 0) fail('could not parse the ActivityPanel initial-load array');

  const intervalAt = source.indexOf('setInterval(', arrayClose);
  const intervalOpen = intervalAt < 0 ? -1 : source.indexOf('(', intervalAt);
  const intervalClose = intervalOpen < 0 ? -1 : matchingDelimiter(source, intervalOpen, '(', ')');
  if (intervalOpen < 0 || intervalClose < 0) fail('could not parse the ActivityPanel polling interval');
  const intervalArgs = source.slice(intervalOpen + 1, intervalClose);
  if (!/,\s*3_?000\s*$/.test(intervalArgs)) fail('ActivityPanel polling interval must remain 3 seconds');

  const initial = directCallNames(source.slice(arrayOpen + 1, arrayClose));
  const polling = directCallNames(intervalArgs);
  if (!initial.length || !polling.length) fail('ActivityPanel refresh lists must contain direct function calls');
  if (new Set(initial).size !== initial.length || new Set(polling).size !== polling.length) {
    fail('ActivityPanel refresh lists must not call the same refresher twice');
  }
                                                                              
                                                                               
                                        
  const names = [...new Set([...initial, ...polling])];
  const stubs = names.map((name) =>
    `const ${name} = () => { calls[phase].push(${JSON.stringify(name)}); return Promise.resolve(); };`,
  ).join('\n');
  const harness = `
    const calls = { initial: [], polling: [] };
    let phase = 'initial';
    let registered = null;
    ${stubs}
    const setInterval = (callback, ms) => { registered = { callback, ms }; return 1; };
    export async function observeRefreshWiring() {
      phase = 'initial';
      await Promise.all(${source.slice(arrayOpen, arrayClose + 1)});
      phase = 'registration';
      setInterval(${intervalArgs});
      if (!registered) throw new Error('polling interval was not registered');
      phase = 'polling';
      await registered.callback();
      return { initial: calls.initial, polling: calls.polling, intervalMs: registered.ms };
    }
  `;
  const compiled = await transform(harness, { loader: 'ts', format: 'esm', target: 'es2022' });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`);
  const observed = await mod.observeRefreshWiring();
  return { ...observed, arrayOpen, arrayClose, intervalOpen, intervalClose };
}

function swapFirstTwoCallNames(source, start, end, names) {
  if (names.length < 2) throw new Error('fixture setup failed: fewer than two refreshers');
  const body = source.slice(start, end);
  const [first, second] = names;
  const firstPattern = new RegExp(`\\b${first}\\b`);
  const secondPattern = new RegExp(`\\b${second}\\b`);
  if (!firstPattern.test(body) || !secondPattern.test(body)) {
    throw new Error('fixture setup failed: refresher names were not found in their structural range');
  }
  const marker = '__APEX_GUARD_SWAP__';
  const swapped = body.replace(firstPattern, marker).replace(secondPattern, first).replace(marker, second);
  return `${source.slice(0, start)}${swapped}${source.slice(end)}`;
}

async function applyActivityFixture(source, fixture) {
  if (!fixture) return source;
  const shape = await activityRefreshShape(source);
  if (fixture === 'reorder-activity-refreshers') {
                                                                                
    let mutated = swapFirstTwoCallNames(source, shape.intervalOpen + 1, shape.intervalClose, shape.polling);
    mutated = swapFirstTwoCallNames(mutated, shape.arrayOpen + 1, shape.arrayClose, shape.initial);
    return mutated;
  }
  if (fixture === 'missing-activity-poller' || fixture === 'drop-activity-poller') {
    const name = shape.polling.at(-1);
    if (!name) throw new Error('fixture setup failed: no ActivityPanel poller to remove');
    const args = source.slice(shape.intervalOpen + 1, shape.intervalClose);
    const callPattern = new RegExp(`\\b${name}\\s*\\([^;{}]*\\)\\s*;?`);
    const mutatedArgs = args.replace(callPattern, '');
    if (mutatedArgs === args) throw new Error('fixture setup failed: ActivityPanel poller call not found');
    return `${source.slice(0, shape.intervalOpen + 1)}${mutatedArgs}${source.slice(shape.intervalClose)}`;
  }
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

panel = await applyActivityFixture(panel, fixtureMutation);

const helperStart = panel.indexOf('export interface FrameEventBatcher');
const helperEnd = panel.indexOf('\nexport function ActivityPanel', helperStart);
if (helperStart < 0 || helperEnd <= helperStart) {
  fail('could not isolate the production FrameEventBatcher helper');
}

let createFrameEventBatcher;
try {
  const source = panel.slice(helperStart, helperEnd);
  const transformed = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  ({ createFrameEventBatcher } = await import(
    `data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`
  ));
} catch (error) {
  fail(`production batcher must execute in isolation: ${error?.message || error}`);
}

function frameHarness(commit) {
  let nextHandle = 1;
  let scheduleCount = 0;
  const callbacks = new Map();
  const canceled = [];
  const schedule = (callback) => {
    const handle = nextHandle++;
    scheduleCount += 1;
    callbacks.set(handle, callback);
    return handle;
  };
  const cancel = (handle) => {
    canceled.push(handle);
    callbacks.delete(handle);
  };
  const runNext = () => {
    const entry = callbacks.entries().next().value;
    if (!entry) fail('expected a scheduled frame');
    const [handle, callback] = entry;
    callbacks.delete(handle);
    callback();
  };
  return {
    batcher: createFrameEventBatcher(commit, schedule, cancel),
    callbacks,
    canceled,
    runNext,
    scheduleCount: () => scheduleCount,
  };
}

                                                                             
                                                                              
const burstCommits = [];
const burst = frameHarness((events) => burstCommits.push([...events]));
for (let seq = 0; seq < 200; seq += 1) burst.batcher.enqueue({ seq });
if (burst.scheduleCount() !== 1 || burst.callbacks.size !== 1) {
  fail('a same-frame burst scheduled more than one animation frame');
}
if (burstCommits.length !== 0) fail('burst committed before the scheduled frame');
burst.runNext();
if (burstCommits.length !== 1 || burstCommits[0].length !== 200) {
  fail('same-frame burst did not produce exactly one lossless commit');
}
burst.batcher.enqueue({ seq: 200 });
burst.batcher.enqueue({ seq: 201 });
if (burst.scheduleCount() !== 2 || burst.callbacks.size !== 1) {
  fail('the next burst did not schedule exactly one new frame');
}
burst.runNext();
const burstOrder = burstCommits.flat().map((event) => event.seq);
if (burstOrder.length !== 202 || burstOrder.some((seq, index) => seq !== index)) {
  fail(`burst order or event count changed: ${JSON.stringify(burstOrder)}`);
}

                                                                             
                                                       
const nestedOrder = [];
let nested;
nested = frameHarness((events) => {
  nestedOrder.push(...events.map((event) => event.seq));
  if (events[0]?.seq === 1) nested.batcher.enqueue({ seq: 3 });
});
nested.batcher.enqueue({ seq: 1 });
nested.batcher.enqueue({ seq: 2 });
nested.runNext();
if (nested.callbacks.size !== 1) fail('an event delivered during commit did not schedule the next frame');
nested.runNext();
if (nestedOrder.join(',') !== '1,2,3') fail(`re-entrant event order changed: ${nestedOrder.join(',')}`);

                                                                             
                                                                              
const afterUnmount = [];
const unmount = frameHarness((events) => afterUnmount.push(...events));
unmount.batcher.enqueue({ seq: 1 });
const staleCallback = unmount.callbacks.values().next().value;
const schedulesBeforeDispose = unmount.scheduleCount();
unmount.batcher.dispose();
if (unmount.canceled.length !== 1 || unmount.callbacks.size !== 0) {
  fail('dispose did not cancel the pending animation frame');
}
staleCallback();
unmount.batcher.enqueue({ seq: 2 });
unmount.batcher.dispose();
if (afterUnmount.length !== 0) fail('disposed batcher committed queued or late events');
if (unmount.scheduleCount() !== schedulesBeforeDispose || unmount.canceled.length !== 1) {
  fail('disposed batcher scheduled work or repeated cancellation');
}

                                                                      
const batcherWiring = callSlice(panel, 'createFrameEventBatcher<WorkflowEvent>');
if (!batcherWiring || !containsInOrder(batcherWiring.body, [
  '(events) => {',
  'setAgents((prev) => {',
  'for (const event of events) next = foldAgentEvent(next, event);',
])) {
  fail('ActivityPanel must fold each frame batch through one functional setAgents update');
}
const workflowSubscription = callSlice(panel, 'window.api.workflow.onEvent');
if (!workflowSubscription || !containsInOrder(workflowSubscription.body, ['(ev) => {', 'workflowEvents.enqueue(ev);'])) {
  fail('the workflow subscription must enqueue managed events instead of updating React per event');
}
const cleanupAt = workflowSubscription ? panel.indexOf('return () => {', workflowSubscription.end) : -1;
const cleanupOpen = cleanupAt < 0 ? -1 : panel.indexOf('{', cleanupAt);
const cleanupClose = cleanupOpen < 0 ? -1 : matchingDelimiter(panel, cleanupOpen, '{', '}');
const cleanupBody = cleanupOpen >= 0 && cleanupClose > cleanupOpen ? panel.slice(cleanupOpen + 1, cleanupClose) : '';
if (!containsInOrder(cleanupBody, ['workflowEvents.dispose();', 'for (const u of unsubs)'])) {
  fail('effect cleanup must dispose the batcher and unsubscribe live listeners');
}
                                                                                
                                                                                 
                                                                                
                                        
const refreshShape = await activityRefreshShape(panel);
if (refreshShape.intervalMs !== 3000) fail(`ActivityPanel polling interval changed: ${refreshShape.intervalMs}`);
const initialSet = new Set(refreshShape.initial);
const pollingSet = new Set(refreshShape.polling);
const pollingOnly = refreshShape.polling.filter((name) => !initialSet.has(name));
const initialOnly = refreshShape.initial.filter((name) => !pollingSet.has(name));
if (pollingOnly.length || initialOnly.length !== 4) {
  fail(`polling refresher shape mismatch: expected every poller in the initial load and exactly four initial-only live/static loaders; initial-only=${JSON.stringify(initialOnly)} polling-only=${JSON.stringify(pollingOnly)}`);
}
if (/setAgents\(\(prev\) => foldAgentEvent\(prev, ev\)\)/.test(panel)) {
  fail('the old one-React-update-per-workflow-event path returned');
}

                                                                             
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
if (!/"check:activity-event-batching"\s*:\s*"node scripts\/check-activity-event-batching\.mjs"/.test(pkg)) {
  fail('package.json must register check:activity-event-batching');
}

console.log('check-activity-event-batching: OK (bursts coalesced, FIFO lossless, re-entrant safe, unmount clean, polling intact)');
