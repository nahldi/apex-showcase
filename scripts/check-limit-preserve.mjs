#!/usr/bin/env node
                                                                                 
                                                                               
                                                                              
                                                                              
                                                                                 

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const body = (source, start, end) => {
  const from = source.indexOf(start);
  const to = from < 0 ? -1 : source.indexOf(end, from + start.length);
  return from < 0 ? '' : source.slice(from, to < 0 ? source.length : to);
};

const actual = {
  chat: read('src/components/ChatPane.tsx'),
  store: read('src/stores/sessions.ts'),
  types: read('src/types.ts'),
};

function contractFailures(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const resume = body(source.chat, 'async function resumeInterruptedTurn()', '\n  }\n\n');
  const bubble = body(source.chat, 'const hasPartialWork = !isUser', 'const isEmptyTerminalTurn');
  const boot = body(source.store, 'export function reconcileInterruptedMessageOnBoot(', '\n}\n');

  need(source.types.includes('export interface TurnCheckpoint'), 'Message needs the durable TurnCheckpoint contract');
  need(source.types.includes('turnCheckpoint?: TurnCheckpoint'), 'Message must persist turnCheckpoint');
  need(source.types.includes("status: 'interrupted' | 'resuming' | 'resumed'"), 'checkpoint must persist interruption lifecycle state');
  need(resume.includes('turnCheckpoint?.interrupted'), 'Resume must use generalized interruption state');
  need(resume.includes('resumeMarker: true'), 'Resume must append a marked continuation');
  need(resume.includes('const resumableEmptyInterruption = !!interruption;'), 'any durable empty interruption must remain resumable');
  need(!resume.includes('removeMessagesAfter'), 'Resume must never truncate the interrupted transcript');
  need(resume.includes('forcePersistNow(sess.id)'), 'Resume transition must cross a durability barrier before continuing');
  need(source.chat.includes('buildResumeInterruptedText(checkpoint, hasPartial)'), 'Resume must carry checkpoint receipts into the continuation');
  need(bubble.includes('!!m.turnCheckpoint?.interrupted'), 'Resume control must render from generic durable interruption state');
  need(source.chat.includes('(!m.error || hasPartialWork) &&'), 'partial body must render additively under the interruption notice');
  need(boot.includes("reason: 'restart'"), 'boot must convert stale live turns to generic resumable interruptions');
  need(boot.includes('receipts: prior?.receipts'), 'boot repair must retain completed-effect receipts');
  return failures;
}

const failures = contractFailures(actual);

const mutations = [
  ['checkpoint field removal', { ...actual, types: actual.types.replace('turnCheckpoint?: TurnCheckpoint;', 'turnCheckpointRemoved?: never;') }],
  ['resume marker removal', { ...actual, chat: actual.chat.replace('resumeMarker: true', 'resumeMarker: false') }],
  ['destructive resume injection', { ...actual, chat: actual.chat.replace('async function resumeInterruptedTurn()', 'async function resumeInterruptedTurn() { void removeMessagesAfter(); }\n  async function ignoredResumeInterruptedTurn()') }],
  ['generic Resume control removal', { ...actual, chat: actual.chat.replace('|| !!m.turnCheckpoint?.interrupted', '|| false') }],
];
for (const [name, mutant] of mutations) {
  if (contractFailures(mutant).length === 0) failures.push(`mutation survived: ${name}`);
}

try {
  const helperSource = [
    body(actual.chat, 'function hasUsefulPartialWork(', '\n}\n')
      .replace(/^function /, 'export function ') + '\n}',
    body(actual.chat, 'function buildResumeInterruptedText(', '\n}\n')
      .replace(/^function /, 'export function ') + '\n}',
  ].join('\n');
  if (!helperSource.trim()) throw new Error('resume helper source missing');
  const built = ts.transpileModule(helperSource, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  const hardDiagnostics = (built.diagnostics || []).filter((diagnostic) =>
    diagnostic.category === ts.DiagnosticCategory.Error);
  if (hardDiagnostics.length) throw new Error('resume helpers did not transpile');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(built.outputText).toString('base64');
  const { hasUsefulPartialWork, buildResumeInterruptedText } = await import(moduleUrl);
  const checkpoint = {
    requestId: 'limit-turn',
    seq: 3,
    updatedAt: 10,
    receipts: [{ requestId: 'limit-turn', toolCallId: 'tool-7', completedAt: 9 }],
    interrupted: { status: 'interrupted', reason: 'rate-limit', error: 'limit', at: 10 },
  };
  const partial = { content: 'kept partial', thinking: 'kept reasoning', toolCalls: [{ id: 'tool-7' }] };
  if (!hasUsefulPartialWork(partial)) failures.push('runtime: rate-limit partial work was not recognized');
  const continuation = buildResumeInterruptedText(checkpoint, true);
  if (!continuation.includes('limit-turn:tool-7') || !continuation.includes('do not repeat')) {
    failures.push('runtime: Resume continuation lost exactly-once receipt guidance');
  }
} catch (error) {
  failures.push(`runtime fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error(`check-limit-preserve: ${failures.length} assertion(s) FAILED`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('check-limit-preserve: generalized interruption keeps partial + receipts and exposes non-destructive Resume (4 mutations killed)');
