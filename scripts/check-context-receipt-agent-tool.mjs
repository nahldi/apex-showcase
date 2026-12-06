#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { bundleImport, loadRuntime } from './check-context-conservation.mjs';
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
};

const moduleSource = read('electron/tools/contextReceipt.ts');
const mainSource = read('electron/main.ts');
const approvalSource = read('electron/actionApproval.ts');
const failures = [];
const need = (ok, message) => { if (!ok) failures.push(message); };

need(moduleSource.length > 0, 'electron/tools/contextReceipt.ts is missing');
need(/CONTEXT_RECEIPT_TOOL_DEFS/.test(moduleSource), 'Context receipt tool definition is missing');
need(/CONTEXT_RECEIPT_PAGE_MAX_BYTES\s*=\s*6\s*\*\s*1024/.test(moduleSource), 'Context receipt page cap must fit below the smallest real provider budget');
need(!/session_?id/i.test(moduleSource.match(/input_schema[\s\S]{0,1000}/)?.[0] || ''), 'tool schema must not accept a model-supplied session id');
need(/CONTEXT_RECEIPT_TOOL_DEFS/.test(mainSource), 'main does not register the Context receipt tool');
need(/CONTEXT_RECEIPT_TOOL_NAMES[\s\S]{0,1800}runContextReceiptTool/.test(mainSource), 'main does not dispatch the Context receipt tool');
need(/resolveTerminalReceipt\((?:sessionId|actingSessionId),\s*spillRef\)/.test(mainSource), 'main does not bind receipt resolution to the acting session');
need(/context_receipt_read:\s*'readonly'/.test(approvalSource), 'Context receipt tool is not classified read-only');

if (moduleSource) {
  let loaded;
  let runtimeLoaded;
  let budgetLoaded;
  let runtimeRoot;
  try {
    loaded = await bundleImport('electron/tools/contextReceipt.ts');
    const api = loaded.module;
    assert.equal(api.CONTEXT_RECEIPT_TOOL_DEFS?.[0]?.name, 'context_receipt_read');
    runtimeRoot = await mkdtemp(path.join(os.tmpdir(), 'apex-context-receipt-tool-'));
    writeApexTransientOwnershipManifest(runtimeRoot);
    runtimeLoaded = await loadRuntime();
    budgetLoaded = await bundleImport('electron/toolResultBudget.ts');
    const runtime = new runtimeLoaded.module.ContextFabricRuntime({
      rootDir: runtimeRoot,
      onError: () => undefined,
      sanitizeToolResult: (value) => value,
      isSuccessfulToolResult: () => true,
    });
    const ownerSession = 'session-owner';
    const identity = { requestId: 'receipt-tool-request', toolCallId: 'receipt-tool-call', toolName: 'bash', args: { exact: true } };
    const calls = [];
    const content = `prefix:${'x'.repeat(180_000)}:suffix`;
    await runtime.executeToolExactlyOnce(ownerSession, identity, async () => content);
    await runtime.compactTerminalSidecars(ownerSession, true);
    await runtime.flushAndCloseAll();
    const [sessionDirectoryName] = await readdir(runtimeRoot);
    const sessionDirectory = path.join(runtimeRoot, sessionDirectoryName);
    const eventNames = (await readdir(sessionDirectory)).filter((name) => /^events-\d+\.jsonl$/.test(name));
    const events = [];
    for (const name of eventNames) {
      for (const line of (await readFile(path.join(sessionDirectory, name), 'utf8')).split(/\r?\n/).filter(Boolean)) events.push(JSON.parse(line));
    }
    const actualRef = String(events.find((event) => event.kind === 'completed_tool_receipt')?.data?.spillRef || '');
    assert.match(actualRef, /^context-receipt:\/\/sha256\/[a-f0-9]{64}\/[a-f0-9]{64}$/);
    const resolverRuntime = new runtimeLoaded.module.ContextFabricRuntime({
      rootDir: runtimeRoot,
      onError: () => undefined,
      sanitizeToolResult: (value) => value,
      isSuccessfulToolResult: () => true,
    });
    const ctx = {
      sessionId: ownerSession,
      resolve: async (sessionId, spillRef) => {
        calls.push({ sessionId, spillRef });
        return resolverRuntime.resolveTerminalReceipt(sessionId, spillRef);
      },
    };
    const first = JSON.parse(await api.runContextReceiptTool('context_receipt_read', {
      ref: actualRef,
      offset: 0,
      session_id: 'attacker-session',
    }, ctx));
    assert.equal(first.ok, true);
    assert.equal(first.offset, 0);
    assert.equal(first.done, false);
    assert.ok(Buffer.byteLength(JSON.stringify(first), 'utf8') <= api.CONTEXT_RECEIPT_PAGE_MAX_BYTES);
    const firstBudgeted = budgetLoaded.module.budgetToolResult(JSON.stringify(first), { maxChars: 8_000 });
    assert.equal(firstBudgeted.truncated, false, 'real Codex tool budgeting must preserve a receipt page intact');
    assert.deepEqual(JSON.parse(firstBudgeted.text), first);
    assert.equal(first.sha256.length, 64);
    let reconstructedContent = first.chunk;
    let nextOffset = first.nextOffset;
    while (nextOffset < content.length) {
      const pageText = await api.runContextReceiptTool('context_receipt_read', { ref: first.ref, offset: nextOffset }, ctx);
      assert.ok(Buffer.byteLength(pageText, 'utf8') <= api.CONTEXT_RECEIPT_PAGE_MAX_BYTES);
      const budgeted = budgetLoaded.module.budgetToolResult(pageText, { maxChars: 8_000 });
      assert.equal(budgeted.truncated, false);
      const page = JSON.parse(budgeted.text);
      assert.equal(page.ok, true);
      reconstructedContent += page.chunk;
      nextOffset = page.nextOffset;
      if (page.done) break;
    }
    assert.equal(reconstructedContent, content);
    assert.ok(calls.length > 2, 'small provider-safe pages must continue until the full result is reconstructed');
    assert.ok(calls.every((row) => row.sessionId === ownerSession));
    await assert.rejects(
      resolverRuntime.resolveTerminalReceipt('attacker-session', actualRef),
      /missing from loose and packed storage|not advertised by this session/,
    );

    const objectResult = JSON.parse(await api.runContextReceiptTool('context_receipt_read', {
      ref: `${actualRef.slice(0, -64)}${'b'.repeat(64)}`,
    }, { sessionId: 'session-owner', resolve: async () => ({ nested: ['exact', 7] }) }));
    assert.equal(objectResult.contentType, 'application/json');
    assert.equal(objectResult.chunk, '{"nested":["exact",7]}');

    for (const hostileContent of ['"'.repeat(300_000), '\0'.repeat(300_000)]) {
      let offset = 0;
      let reconstructed = '';
      do {
        const pageText = await api.runContextReceiptTool('context_receipt_read', {
          ref: `${actualRef.slice(0, -64)}${'c'.repeat(64)}`,
          offset,
        }, { sessionId: ownerSession, resolve: async () => hostileContent });
        assert.ok(Buffer.byteLength(pageText, 'utf8') <= api.CONTEXT_RECEIPT_PAGE_MAX_BYTES,
          'the complete JSON-encoded tool result must stay within the provider-safe page bound');
        const page = JSON.parse(pageText);
        assert.equal(page.ok, true);
        assert.ok(page.nextOffset > offset || page.done, 'bounded paging must always advance');
        reconstructed += page.chunk;
        offset = page.nextOffset;
        if (page.done) break;
      } while (offset < hostileContent.length);
      assert.equal(reconstructed, hostileContent, 'escaped page reconstruction must remain exact');
    }

    const badRef = JSON.parse(await api.runContextReceiptTool('context_receipt_read', { ref: '../receipts/private.json' }, ctx));
    assert.equal(badRef.ok, false);
    assert.equal(badRef.code, 'invalid_receipt_ref');
    const missingSession = JSON.parse(await api.runContextReceiptTool('context_receipt_read', { ref: first.ref }, { sessionId: '', resolve: ctx.resolve }));
    assert.equal(missingSession.ok, false);
    assert.equal(missingSession.code, 'session_required');
  } catch (error) {
    failures.push(`behavior fixture failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await loaded?.dispose?.();
    await runtimeLoaded?.dispose?.();
    await budgetLoaded?.dispose?.();
    if (runtimeRoot) {
      await rm(runtimeRoot, { recursive: true, force: true });
      removeApexTransientOwnershipManifest(runtimeRoot);
    }
  }
}

if (failures.length) {
  console.error(`check-context-receipt-agent-tool: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('check-context-receipt-agent-tool: PASS (session-bound encoded paging, exact reconstruction, foreign-session schema exclusion, readonly wiring)');
