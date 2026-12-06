import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

const assertions = [
  ['bounded recovery attempts', /const CODEX_SERVER_RECOVERY_MAX_RETRIES = 3;/],
  ['exponential recovery base delay', /const CODEX_SERVER_RECOVERY_BASE_DELAY_MS = [\d_]+;/],
  ['epoch-owned single-flight recovery promise', /private recoveryPromise: \{ epoch: number; promise: Promise<void> \} \| null = null;/],
  ['automatic recovery entry point', /private beginBridgeRecovery\(/],
  ['exponential backoff', /CODEX_SERVER_RECOVERY_BASE_DELAY_MS \* 2 \*\* \(attempt - 1\)/],
  ['reconnecting state', /status: 'reconnecting'/],
  ['reconnecting state is retriable', /retriable: true/],
  ['operator reconnecting label', /message: 'Reconnecting to Codex…'/],
  ['pre-thread recovery heartbeat repeats', /const recoveryHeartbeat = setInterval\([\s\S]*?30_000\);/],
  ['recovery heartbeat keeps renderer watchdog alive', /detail: 'Codex transport recovery keepalive'/],
  ['stale server-response fence', /private serverRequestContext = new AsyncLocalStorage<number>\(\);[\s\S]*?responseGeneration !== this\.serverGeneration/],
  ['protocol frame clock', /lastProtocolFrameAt:/],
  ['all inbound frames renew transport liveness', /private noteInboundProtocolFrame\(/],
  ['onMessage records every frame', /private onMessage\(msg: any\) \{\n\s*this\.noteInboundProtocolFrame\(\);/],
  ['stream start is tracked', /streamStarted: false/],
  ['automatic reissue is pre-stream and per-turn bounded',
    /let preStreamRecoveryReissues = 0;[\s\S]*?while \(!ac\.signal\.aborted\)[\s\S]*?if \(!providerAccepted && !active\.streamStarted && preStreamRecoveryReissues < CODEX_SERVER_RECOVERY_MAX_RETRIES\) \{\s*preStreamRecoveryReissues \+= 1;[\s\S]*?continue;/],
  ['exact child tree is reaped during recovery', /private beginExactTeardown[\s\S]{0,1800}?stopExactChildAndConfirm\(child\)/],
  ['unexpected exit enters serialized recovery', /private onExit[\s\S]*?this\.queueBridgeRecovery\(err\.message, ownershipBarrier\)/],
  ['serialized recovery invokes the bounded recovery loop', /private queueBridgeRecovery[\s\S]*?await this\.beginBridgeRecovery\(reason, epoch\)/],
  ['transport teardown gates replacement recovery', /private disconnectBridgeForRecovery[\s\S]{0,900}?beginExactTeardown\(child, true\)[\s\S]{0,420}?queueBridgeRecovery\(reason, ownershipBarrier\)/],
];

let failed = 0;
for (const [label, pattern] of assertions) {
  if (!pattern.test(main)) {
    console.error('FAIL:', label);
    failed++;
  }
}

const onExit = main.match(/private onExit\([\s\S]*?\n  }\n\n  private onMessage/)?.[0] || '';
if (/a\.emit\('error', err\.message\)/.test(onExit)) {
  console.error('FAIL: unexpected exit still emits the terminal dead-card error');
  failed++;
}
if (/beginBridgeRecovery\(/.test(onExit)) {
  console.error('FAIL: unexpected exit bypasses the serialized recovery queue');
  failed++;
}
if (/disconnectBridgeForRecovery\([^)]*\);[\s\S]{0,220}await this\.beginBridgeRecovery\(/.test(main)) {
  console.error('FAIL: caller bypasses the ownership-gated recovery promise');
  failed++;
}

if (failed) {
  console.error(`check:codex-selfheal failed (${failed} assertion(s))`);
  process.exit(1);
}
console.log(`check:codex-selfheal passed (${assertions.length + 1} assertions)`);
