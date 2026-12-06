import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const desktop = fs.readFileSync(path.join(root, 'electron', 'mobilePortal.ts'), 'utf8');
const phone = fs.readFileSync(path.join(root, 'mobile-portal', 'web', 'app.js'), 'utf8');

const failures = [];
const requireMatch = (source, pattern, label) => {
  if (!pattern.test(source)) failures.push(label);
};
const caseBlock = (name, nextName) => {
  const start = desktop.indexOf(`case '${name}'`);
  const end = desktop.indexOf(`case '${nextName}'`, start + 1);
  if (start < 0 || end < 0) {
    failures.push(`${name}: case block not found`);
    return '';
  }
  return desktop.slice(start, end);
};

                                                                              
                                                                 
for (const ackType of [
  'ask.answer.result',
  'session.stop.result',
  'send.ack',
  'worker.action.result',
  'session.clear.result',
]) {
  const escaped = ackType.replaceAll('.', '\\.');
  requireMatch(phone, new RegExp(`ackTypes:\\s*\\[[^\\]]*['"]${escaped}['"]`), `phone waits for ${ackType}`);
}
requireMatch(
  phone,
  /ackTypes:\s*\[type \+ ['"]\.result['"]\]/,
  'phone waits for each typed rename/archive/delete result',
);
requireMatch(desktop, /private reply\(req: Frame,[\s\S]{0,220}id: req\.id/, 'reply() correlates the original frame id');

const ask = caseBlock('ask.answer', 'presence');
requireMatch(ask, /askId/, 'M06 ask.answer addresses the widget askId');
requireMatch(ask, /resolveWidget\?\.\(askId, result\)/, 'M06 ask.answer resolves askId, not the request id');
requireMatch(ask, /reply\(f, 'ask\.answer\.result'/, 'M06 ask.answer returns its typed result');

const send = caseBlock('message.send', 'message.retry');
requireMatch(send, /reply\(f, 'delivery\.ack',[\s\S]*ok:\s*false/, 'M06/M07 failed send returns a correlated rejection');
requireMatch(send, /reply\(f, 'send\.ack',[\s\S]*ok:\s*true/, 'M06/M07 accepted send returns a correlated acceptance');
requireMatch(send, /retryable/, 'M06/M07 send rejection preserves retryability');

const stop = caseBlock('session.stop', 'update.status');
requireMatch(stop, /reply\(f, 'session\.stop\.result',[\s\S]*ok:\s*false/, 'M07 stop returns a correlated rejection');
requireMatch(stop, /reply\(f, 'session\.stop\.result',[\s\S]*ok:\s*true/, 'M07 stop returns a correlated acceptance');

const worker = desktop.slice(desktop.indexOf("case 'worker.stop'"), desktop.indexOf("case 'session.compact'"));
requireMatch(worker, /reply\(f, 'worker\.action\.result'/, 'M17 worker actions return typed correlated results');

for (const [name, next] of [
  ['session.rename', 'session.archive'],
  ['session.archive', 'session.delete'],
  ['session.delete', 'files.list'],
]) {
  const block = caseBlock(name, next);
  const escaped = name.replaceAll('.', '\\.');
  requireMatch(block, new RegExp(`reply\\(f, '${escaped}\\.result'`), `M17 ${name} returns its typed result`);
  requireMatch(block, /ok:\s*(?:true|false|result\.ok)/, `M17 ${name} result carries outcome`);
}

const clear = caseBlock('session.clear', 'session.stop');
requireMatch(clear, /validateRelaySession/, 'M20 clear validates the target session');
requireMatch(clear, /runChatControl/, 'M20 clear uses the receipt-backed renderer control');
requireMatch(clear, /reply\(f, 'session\.clear\.result'/, 'M20 clear returns its typed result');
requireMatch(
  clear,
  /const historyRevision = \[result\.historyRevision, result\.revision\]\.find/,
  'M20 clear accepts only an authoritative renderer history revision',
);
requireMatch(
  clear,
  /replyResult\(historyRevision == null \? \{ ok: true \} : \{ ok: true, historyRevision \}\)/,
  'M20 clear returns the authoritative revision only when the renderer supplies one',
);
if (/baseRevision/.test(clear)) failures.push('M20 clear must not invent baseRevision + 1');

if (failures.length) {
  console.error(`mobile ack contract oracle: FAIL (${failures.length})`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}

console.log('mobile ack contract oracle: PASS (M06 M07 M17 M20)');
