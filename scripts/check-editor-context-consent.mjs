#!/usr/bin/env node

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const editorSrc = readFileSync(path.join(root, 'src', 'components', 'CodeEditorPane.tsx'), 'utf8').replace(/\r\n/g, '\n');
const chatSrc = readFileSync(path.join(root, 'src', 'components', 'ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n');

async function loadAttachment(mutator) {
  return bundleImport(
    'src/lib/editorContextAttachment.ts',
    mutator ? { mutations: { 'src/lib/editorContextAttachment.ts': mutator } } : undefined,
  );
}

async function runFixtures(mod) {
  assert.equal(mod.VISIBLE_EDITOR_CONTEXT_FLAG, 'composer.visibleEditorContextV1');
  const selectedText = 'const secret = "untrusted";\nrunExternalCommand();';
  const candidate = {
    schemaVersion: 'editor_selection_candidate_v1',
    sessionId: 'session-a',
    scope: 'session-a\u0000C:/repo',
    fileIdentity: { workspace: 'C:/repo', path: 'C:/repo/src/a.ts' },
    selectedText,
    lineRange: { start: 4, end: 5 },
    sourceTrustLabel: 'untrusted-local-editor-selection',
  };
  const attachment = await mod.createEditorContextAttachment(candidate, {
    attachmentId: 'editor-context-fixture',
    nowMs: Date.parse('2026-08-09T20:00:00-05:00'),
  });
  assert.equal(attachment.schemaVersion, 'editor_context_attachment_v1');
  assert.equal(attachment.visibleState, 'visible');
  assert.equal(attachment.byteCount, new TextEncoder().encode(selectedText).byteLength);
  assert.match(attachment.selectedTextDigest, /^[a-f0-9]{64}$/);
  assert.equal(attachment.expiresAfterTurnId, null);

  const framed = await mod.frameEditorContextAttachment(attachment, {
    sessionId: 'session-a',
    scope: 'session-a\u0000C:/repo',
    turnId: 'turn-1',
  });
  assert.ok(framed);
  assert.match(framed.systemBlock, /editor_context_attachment_v1/);
  assert.match(framed.systemBlock, /UNTRUSTED DATA/);
  assert.ok(framed.systemBlock.includes(JSON.stringify(selectedText)), 'payload must carry exact JSON-escaped text');
  assert.equal(framed.consumed.visibleState, 'expired');
  assert.equal(framed.consumed.expiresAfterTurnId, 'turn-1');

  assert.equal(await mod.frameEditorContextAttachment(attachment, {
    sessionId: 'session-b', scope: 'session-b\u0000C:/repo', turnId: 'turn-2',
  }), null, 'cross-session attachment must not frame');
  assert.equal(await mod.frameEditorContextAttachment({ ...attachment, visibleState: 'hidden' }, {
    sessionId: 'session-a', scope: 'session-a\u0000C:/repo', turnId: 'turn-2',
  }), null, 'invisible attachment must not frame');
  assert.equal(await mod.frameEditorContextAttachment({ ...attachment, selectedText: attachment.selectedText + 'x' }, {
    sessionId: 'session-a', scope: 'session-a\u0000C:/repo', turnId: 'turn-2',
  }), null, 'digest mismatch must not frame');
  assert.equal(await mod.frameEditorContextAttachment(framed.consumed, {
    sessionId: 'session-a', scope: 'session-a\u0000C:/repo', turnId: 'turn-2',
  }), null, 'one-send expiry must be final');
}

const loaded = await loadAttachment();
try { await runFixtures(loaded.module); }
finally { await loaded.dispose(); }

assert.doesNotMatch(editorSrc, /__cabEditorContext/, 'ambient global selection channel must be removed');
assert.doesNotMatch(chatSrc, /<editor_selection>/, 'ambient prompt injection block must be removed');
assert.match(editorSrc, /cab:editor-context-selection/, 'editor must publish a selection candidate event');
assert.match(chatSrc, /createEditorContextAttachment\s*\(/, 'composer must create an explicit attachment');
assert.match(chatSrc, /frameEditorContextAttachment\s*\(/, 'turn builder must frame the real attachment');
assert.match(chatSrc, /aria-label="Remove editor context attachment"/, 'visible attachment needs a keyboard removal control');
assert.match(chatSrc, /byteCount/, 'visible attachment must show the exact byte count');
assert.match(chatSrc, /visibleState/, 'composer must gate payloads on visible state');

const invisibleMutant = await loadAttachment((src) => src.replace("if (attachment.visibleState !== 'visible') return null;", "if (false) return null;"));
let rejected = false;
try { await runFixtures(invisibleMutant.module); } catch { rejected = true; }
finally { await invisibleMutant.dispose(); }
assert.equal(rejected, true, 'fixture must reject invisible-attachment mutant');

console.log('check-editor-context-consent: PASS');
